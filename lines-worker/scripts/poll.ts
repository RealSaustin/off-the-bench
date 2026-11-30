/**
 * Box poller for real lines. Polls Unabated (Free API: one odds request per 5 s per key, shared by every odds endpoint),
 * slims each props board against real ESPN games and our own roster files, and POSTs the slim feed to the otb-lines Worker.
 * The Unabated key is read from the environment and is only ever placed in the X-Api-Key request header. Never logged.
 *
 *   cd /workspace/propedge && nohup ./node_modules/.bin/tsx lines-worker/scripts/poll.ts >> logs/lines-poller.log 2>&1 &
 *   ONCE=nba,nfl  runs one pass over those leagues and exits.
 *
 * Hung-fetch history: AbortSignal.timeout on fetch has failed to abort a stalled Unabated body
 * (nfl board fail TypeError 11329s, and the 2026-11-28 12:36 PT hang). Every outbound fetch is
 * also raced against a timer, and each sport cycle has an OS-level sleep/kill (90s) so a stuck
 * native read cannot freeze the process. start-poller.sh --loop restarts us in 2s if we exit.
 * The outer watchdog restarts us if the log goes quiet for 90s (check every 15s). Heartbeats
 * every 15s, including idle and backoff, so a living poller is never mistaken for a hang.
 * Sports are polled every 2 minutes, stalest first, so a hang plus restart keeps any sport's
 * lines under about 5 minutes old.
 *
 * Stall fix (2026-11-28 18:15 PT, "cfb board fail TypeError 1109s"): the box itself gets paused
 * (every process, the watchdog too, stops for minutes; 15 gaps of 1.5 to 17.5 min in one evening).
 * Node timers and `sleep` run on the monotonic clock, which does not advance while paused, so the
 * 90s timers measured 90s of running time, not wall time. Each cycle now has a wall-clock guard
 * (Date.now(), checked every 2s) that aborts the cycle on a clock jump (box resumed) or after 85s of
 * wall time, so no sport cycle outlives ~90s of real time and the next sport runs right after.
 * Unabated "Unexpected error" (transient) gets up to 2 quick retries inside the cycle, limited by a
 * global budget of 24 odds requests per 10 minutes (2.4/min, retries included, 20% of the 12/min cap).
 * The poller writes logs/lines-poller.cycle (sport + start time) so watchdog.sh can kill a cycle
 * that runs past 120s of wall time even while heartbeats continue.
 */
import { readFileSync, writeFileSync, mkdirSync, statSync, existsSync, writeSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { betTypeQuery, slimBoard, mergeClosing, LEAGUES, UA_LEAGUE, type League, type UaPerson, type RosterPlayer, type EspnGame, type UaBoard, type Feed } from '../src/slim.ts'
import { espnGames } from '../src/espn.ts'

const ROOT = '/workspace/propedge'
const CACHE = `${ROOT}/lines-worker/cache`
const WORKER = process.env.LINES_WORKER ?? 'https://otb-lines.offthebench.workers.dev'
const TOKEN_FILE = process.env.INGEST_TOKEN_FILE ?? 'secrets/otb-lines.ingest'
const BASE = 'https://data.unabated.com'
const KEY = process.env.UNABATED_API_KEY
if (!KEY) { console.error('UNABATED_API_KEY is not set'); process.exit(1) }
const RES: Record<League, string> = { nba: 'public/data/research.json', nfl: 'public/data/nfl/research.json', cbb: 'public/data/cbb/research.json', cfb: 'public/data/cfb/research.json' }
/** Milliseconds between boards per league when healthy. 2 minutes stays well under Unabated's one-odds-request-per-5s cap. */
const EVERY_MS: Record<League, number> = { nba: 120_000, cbb: 120_000, nfl: 120_000, cfb: 120_000 }
const ODDS_GAP_MS = 5_500
const ODDS_TIMEOUT_MS = 90_000
const META_MS = 30 * 60_000
const ESPN_MS = 10 * 60_000
const PULSE_MS = 15_000
/** If one sport cycle is still running after this, an OS-level watchdog kills the process. */
const CYCLE_MAX_MS = 90_000
/** Wall-clock budget for one sport cycle. Checked with Date.now() so a box pause cannot stretch it. */
const CYCLE_WALL_MS = 85_000
const TICK_MS = 2_000
/** A 2s tick arriving this late means the box was paused; the in-flight request is abandoned. */
const JUMP_MS = 20_000
const ODDS_WINDOW_MS = 10 * 60_000
/** Odds requests allowed per 10 minutes across all sports, retries included. Healthy polling uses 20. */
const ODDS_BUDGET = 24
const RETRY_MAX = 2
const STATE_FILE = `${ROOT}/logs/lines-poller.cycle`
const oddsLog: number[] = []
const oddsUsed = () => { const cut = Date.now() - ODDS_WINDOW_MS; while (oddsLog.length && oddsLog[0] < cut) oddsLog.shift(); return oddsLog.length }
const writeState = (v: string) => { try { writeFileSync(STATE_FILE, v + '\n') } catch { /* ignore */ } }
/** Rejects when the signal aborts, so any await can be cut short by the cycle guard. */
const aborted = (sig?: AbortSignal) => new Promise<never>((_, rej) => {
  if (!sig) return
  const fail = () => rej(Object.assign(new Error('cycle aborted'), { name: 'AbortError' }))
  if (sig.aborted) fail(); else sig.addEventListener('abort', fail, { once: true })
})
const sleepA = (ms: number, sig?: AbortSignal) => sig ? Promise.race([sleep(ms), aborted(sig)]) : sleep(ms)

mkdirSync(CACHE, { recursive: true })
const log = (...a: unknown[]) => {
  const line = [new Date().toISOString(), ...a.map(x => typeof x === 'string' ? x : String(x))].join(' ') + '\n'
  try { writeSync(1, line) } catch { try { process.stdout.write(line) } catch { /* ignore */ } }
}
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, Math.max(0, ms)))
let lastOdds = 0
let cancelCycle: (() => void) | undefined

/** Promise.race timer. AbortSignal alone has not been enough to unblock a hung Unabated fetch. */
async function withTimeout<T>(p: Promise<T>, ms: number, sig?: AbortSignal): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      p,
      ...(sig ? [aborted(sig)] : []),
      new Promise<never>((_, rej) => {
        t = setTimeout(() => rej(Object.assign(new Error(`timeout ${ms}ms`), { name: 'TimeoutError' })), ms)
      }),
    ])
  } finally { if (t) clearTimeout(t) }
}

/**
 * OS-level kill: a detached `sleep; kill $pid` that does not need the Node event loop.
 * Cancel by killing the process group so the leftover sleep cannot fire later.
 */
function armCycleWatchdog(lg: League): () => void {
  const sec = Math.ceil(CYCLE_MAX_MS / 1000)
  const logf = `${ROOT}/logs/lines-poller.log`
  const pid = process.pid
  // Only fire if this pid is still the poller that armed us (avoids a leftover kill after SIGTERM skipped finally).
  const killer = spawn('sh', ['-c', [
    `sleep ${sec}`,
    `if grep -q poll.ts /proc/${pid}/cmdline 2>/dev/null; then`,
    `  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) ${lg} cycle watchdog timeout after ${sec}s, exiting" >> "${logf}"`,
    `  kill -TERM ${pid} 2>/dev/null || true`,
    `  sleep 5`,
    `  kill -KILL ${pid} 2>/dev/null || true`,
    `fi`,
  ].join('\n')], { detached: true, stdio: 'ignore' })
  const kpid = killer.pid
  killer.unref()
  const js = setTimeout(() => { log(lg, 'cycle watchdog (js) timeout, exiting'); process.exit(1) }, CYCLE_MAX_MS)
  let armed = true
  return () => {
    if (!armed) return
    armed = false
    clearTimeout(js)
    if (kpid) {
      try { process.kill(-kpid, 'SIGKILL') } catch {
        try { process.kill(kpid, 'SIGKILL') } catch { /* already gone */ }
      }
    }
  }
}

async function ua(path: string, timeoutMs: number, outer?: AbortSignal): Promise<{ status: number; body: any; err?: string }> {
  const ac = new AbortController()
  const sig = outer ? AbortSignal.any([ac.signal, outer]) : ac.signal
  const deadline = Date.now() + timeoutMs
  const left = () => Math.max(1, deadline - Date.now())
  const t = setTimeout(() => ac.abort(), timeoutMs)
  try {
    const r = await withTimeout(fetch(BASE + path, { headers: { 'X-Api-Key': KEY!, Accept: 'application/json' }, signal: sig }), left(), outer)
    const text = await withTimeout(r.text(), left(), outer)
    let body: any = null
    try { body = JSON.parse(text) } catch { /* html error page */ }
    return { status: r.status, body, err: r.ok ? undefined : `HTTP ${r.status}${r.headers.get('Retry-After') ? ` retry-after ${r.headers.get('Retry-After')}` : ''}` }
  } catch (e) {
    const name = (e as Error).name || 'Error'
    return { status: 0, body: null, err: name === 'TimeoutError' || name === 'AbortError' || sig.aborted ? 'TimeoutError' : name }
  } finally { clearTimeout(t) }
}
const list = (b: any): any[] => (Array.isArray(b?.data) ? b.data : Object.values(b?.data ?? {}))

interface Meta { teams: Map<number, string>; people: Map<number, UaPerson>; at: number }
const meta = new Map<League, Meta>()
function loadMetaDisk(lg: League): Meta | null {
  const f = `${CACHE}/meta-${lg}.json`
  if (!existsSync(f)) return null
  const d = JSON.parse(readFileSync(f, 'utf8'))
  return { teams: new Map(d.teams), people: new Map(d.people), at: 0 }
}
async function refreshMeta(lg: League): Promise<Meta> {
  const cur = meta.get(lg) ?? loadMetaDisk(lg) ?? { teams: new Map(), people: new Map(), at: 0 }
  if (Date.now() - cur.at < META_MS) return cur
  const L = UA_LEAGUE[lg]
  const t = await ua(`/market/${L}/props/teams`, 10_000)
  if (t.body?.success) for (const x of list(t.body)) cur.teams.set(x.id, x.name)
  const p = await ua(`/market/${L}/props/people`, 10_000)
  if (p.body?.success) for (const x of list(p.body)) cur.people.set(x.id, { id: x.id, firstName: x.firstName, lastName: x.lastName })
  log(lg, 'meta', `teams ${t.body?.success ? 'ok' : t.err ?? 'fail'}`, `people ${p.body?.success ? 'ok' : p.err ?? 'fail'}`, cur.teams.size, cur.people.size)
  if (t.body?.success && p.body?.success) cur.at = Date.now()
  else cur.at = Date.now() - META_MS + 5 * 60_000 // retry in 5 minutes, keep what we have
  meta.set(lg, cur)
  writeFileSync(`${CACHE}/meta-${lg}.json`, JSON.stringify({ teams: [...cur.teams], people: [...cur.people] }))
  return cur
}

const espn = new Map<League, { games: EspnGame[]; at: number }>()
async function games(lg: League): Promise<EspnGame[]> {
  const c = espn.get(lg)
  if (c && Date.now() - c.at < ESPN_MS) return c.games
  try { const g = await espnGames(lg, Date.now()); espn.set(lg, { games: g, at: Date.now() }); return g } catch (e) { log(lg, 'espn fail', (e as Error).message); return c?.games ?? [] }
}

const rosters = new Map<League, { mtime: number; players: RosterPlayer[] }>()
function roster(lg: League): RosterPlayer[] {
  const f = `${ROOT}/${RES[lg]}`
  const m = statSync(f).mtimeMs
  const c = rosters.get(lg)
  if (c && c.mtime === m) return c.players
  const players = JSON.parse(readFileSync(f, 'utf8')).players.map((p: any) => ({ id: String(p.id), name: p.name, team: p.team }))
  rosters.set(lg, { mtime: m, players })
  return players
}

async function push(lg: League, text: string, outer?: AbortSignal): Promise<string> {
  if (!existsSync(TOKEN_FILE)) return 'no token'
  const token = readFileSync(TOKEN_FILE, 'utf8').trim()
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), 30_000)
  try {
    const r = await withTimeout(fetch(`${WORKER}/ingest/${lg}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: text, signal: outer ? AbortSignal.any([ac.signal, outer]) : ac.signal }), 30_000, outer)
    return `push ${r.status}`
  } catch (e) {
    const name = (e as Error).name || 'Error'
    return `push ${name === 'TimeoutError' || name === 'AbortError' || ac.signal.aborted ? 'TimeoutError' : name}`
  } finally { clearTimeout(t) }
}

type Outcome = 'ok' | 'fail' | 'jump'
const transient = (r: { status: number; body: any; err?: string }, msg: string) =>
  /unexpected error/i.test(msg) || r.status >= 500 || r.status === 429 || r.err === 'TypeError'

async function board(lg: League, retries = RETRY_MAX): Promise<Outcome> {
  const disarm = armCycleWatchdog(lg)
  const cac = new AbortController()
  const start = Date.now()
  let jumped = false
  let lastTick = start, lastPulse = start
  writeState(`${lg} ${Math.floor(start / 1000)}`)
  // Wall-clock guard. Timers stall while the box is paused, so compare Date.now() on every tick.
  const tick = setInterval(() => {
    const now = Date.now()
    if (!cac.signal.aborted && now - lastTick > JUMP_MS) {
      jumped = true
      log(lg, 'clock jump', `${((now - lastTick) / 1000).toFixed(0)}s (box was paused), aborting cycle`)
      cac.abort()
    } else if (!cac.signal.aborted && now - start > CYCLE_WALL_MS) {
      log(lg, 'cycle over', `${CYCLE_WALL_MS / 1000}s wall, aborting`)
      cac.abort()
    }
    lastTick = now
    if (now - lastPulse >= PULSE_MS) { lastPulse = now; log('heartbeat', 'cycle', lg) }
  }, TICK_MS)
  cancelCycle = () => { clearInterval(tick); cac.abort(); disarm() }
  const sig = cac.signal
  const secs = () => `${((Date.now() - start) / 1000).toFixed(0)}s`
  try {
    return await Promise.race([run(), aborted(sig)])
  } catch (e) {
    log(lg, 'board fail', jumped ? 'aborted after box pause' : sig.aborted ? 'cycle wall timeout' : `${(e as Error).name} ${(e as Error).message}`, secs())
    return jumped ? 'jump' : 'fail'
  } finally { cancelCycle = undefined; clearInterval(tick); cac.abort(); disarm(); writeState(`idle ${Math.floor(Date.now() / 1000)}`) }

  async function run(): Promise<Outcome> {
    const m = await refreshMeta(lg)
    const g = await games(lg)
    let r: { status: number; body: any; err?: string } = { status: 0, body: null }
    let t0 = Date.now()
    for (let tries = 0; ; tries++) {
      const wait = lastOdds + ODDS_GAP_MS - Date.now()
      if (wait > 0) await sleepA(Math.min(ODDS_GAP_MS, wait), sig)
      if (sig.aborted) throw new Error('aborted')
      t0 = Date.now()
      oddsLog.push(t0)
      r = await ua(`/market/${UA_LEAGUE[lg]}/props/odds?${betTypeQuery(lg)}`, Math.min(ODDS_TIMEOUT_MS, Math.max(1_000, start + CYCLE_WALL_MS - Date.now())), sig)
      lastOdds = Date.now()
      if (sig.aborted) throw new Error('aborted')
      if (r.body?.success) break
      const msg = r.err ?? (r.body?.messages ?? []).join('; ').slice(0, 120)
      const room = start + CYCLE_WALL_MS - Date.now()
      if (!transient(r, msg) || tries >= retries || oddsUsed() >= ODDS_BUDGET - 2 || room < 25_000) {
        log(lg, 'board fail', msg, `status ${r.status}`, `tries ${tries + 1}`, `${((Date.now() - t0) / 1000).toFixed(0)}s`, `budget ${oddsUsed()}/${ODDS_BUDGET}`)
        return 'fail'
      }
      log(lg, 'retry', tries + 1, msg, `status ${r.status}`, `budget ${oddsUsed()}/${ODDS_BUDGET}`)
      if (r.status === 429 || r.status === 503) await sleepA(5_000, sig)
    }
    writeFileSync(`${CACHE}/raw-${lg}.json`, JSON.stringify(r.body))
    const prevPath = `${CACHE}/feed-${lg}.json`
    let prev: Feed | null = null
    try { if (existsSync(prevPath)) prev = JSON.parse(readFileSync(prevPath, 'utf8')) as Feed } catch { prev = null }
    const now = Date.now()
    const feed = mergeClosing(prev, slimBoard({ league: lg, board: r.body as UaBoard, teams: m.teams, people: m.people, games: g, roster: roster(lg), now }), now)
    const text = JSON.stringify(feed)
    if (sig.aborted) throw new Error('aborted')
    writeFileSync(prevPath, text)
    const res = feed.props.length ? await push(lg, text, sig) : 'push skipped (0 rows)'
    const st = feed.stats
    log(lg, 'ok', `${((Date.now() - t0) / 1000).toFixed(0)}s`, `events ${st.eventsMatched}/${st.events}`, `players ${st.playersMatched}/${st.players}`, `rows ${st.rows}`, `lines ${st.lines}`, `${text.length}B`, res, `budget ${oddsUsed()}/${ODDS_BUDGET}`)
    return 'ok'
  }
}

function feedFetchedAt(lg: League): number | null {
  const f = `${CACHE}/feed-${lg}.json`
  try {
    if (!existsSync(f)) return null
    const at = (JSON.parse(readFileSync(f, 'utf8')) as Feed).fetchedAt
    return Number.isFinite(at) ? at : null
  } catch { return null }
}

/** Among sports that are due, the one with the oldest feed, so a restart always refreshes the stalest sport first. */
function pickSport(next: Map<League, number>): League {
  const now = Date.now()
  const due = LEAGUES.filter(l => (next.get(l) ?? 0) <= now)
  const pool = due.length ? due : LEAGUES
  return [...pool].sort((a, b) => {
    if (!due.length) return (next.get(a) ?? 0) - (next.get(b) ?? 0)
    return (feedFetchedAt(a) ?? 0) - (feedFetchedAt(b) ?? 0)
  })[0]
}

async function main() {
  const once = process.env.ONCE?.split(',').filter(x => LEAGUES.includes(x as League)) as League[] | undefined
  if (once?.length) { for (const lg of once) log(lg, 'once', await board(lg)); return }
  const next = new Map<League, number>()
  for (const l of LEAGUES) {
    const at = feedFetchedAt(l)
    next.set(l, at != null ? at + EVERY_MS[l] : Date.now())
  }
  const fails = new Map<League, number>()
  log('poller start', LEAGUES.join(','), 'every', `${EVERY_MS.nba / 1000}s`)
  process.on('unhandledRejection', e => { log('unhandledRejection', e instanceof Error ? (e.name + ' ' + e.message) : String(e)); process.exit(1) })
  process.on('uncaughtException', e => { log('uncaughtException', e instanceof Error ? (e.name + ' ' + e.message) : String(e)); process.exit(1) })
  process.on('SIGTERM', () => { try { cancelCycle?.() } catch { /* ignore */ } log('got SIGTERM, exiting'); process.exit(1) })
  for (;;) {
    const lg = pickSport(next)
    const waitFor = (next.get(lg) ?? 0) - Date.now()
    if (waitFor > 0) {
      log('heartbeat', 'idle', lg, `in ${Math.max(1, Math.ceil(waitFor / 1000))}s`)
      await sleep(Math.min(waitFor, PULSE_MS))
      continue
    }
    if (oddsUsed() >= ODDS_BUDGET) {
      const freeIn = oddsLog[0] + ODDS_WINDOW_MS - Date.now()
      log('heartbeat', 'budget', `${oddsUsed()}/${ODDS_BUDGET}`, lg, `in ${Math.max(1, Math.ceil(freeIn / 1000))}s`)
      await sleep(Math.min(Math.max(1_000, freeIn), PULSE_MS))
      continue
    }
    log('heartbeat', lg)
    let out: Outcome = 'fail'
    try { out = await board(lg, (fails.get(lg) ?? 0) < 2 ? RETRY_MAX : 0) } catch (e) { log(lg, 'error', (e as Error).name, (e as Error).message) }
    const f = out === 'ok' ? 0 : (fails.get(lg) ?? 0) + 1
    fails.set(lg, f)
    // ok: 2 min. Box pause: retry now (stalest first). Fail: 1 min, then 2 min with no in-cycle retries,
    // so a sport Unabated keeps failing costs 1 request per 2 min, the same as a healthy one.
    next.set(lg, Date.now() + (out === 'ok' ? EVERY_MS[lg] : out === 'jump' ? 0 : Math.min(EVERY_MS[lg], 60_000 * 2 ** (f - 1))))
  }
}
main().catch(e => { log('main', e instanceof Error ? e.message : String(e)); process.exit(1) })

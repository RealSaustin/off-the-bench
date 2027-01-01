/**
 * In-Worker Unabated poll: all sports every cron tick, one odds request at a time.
 * Unabated allows one odds request per 5 s per key, so the four boards (and any retries) take turns.
 * Writes through the same D1 lines_feed path as POST /ingest. Box poller stays running.
 */
import { betTypeQuery, slimBoard, mergeClosing, LEAGUES, UA_LEAGUE, type League, type UaPerson, type RosterPlayer, type EspnGame, type UaBoard, type Feed } from './slim'
import { espnGames } from './espn'

export interface PollEnv {
  DB: D1Database
  UNABATED_API_KEY?: string
}

const BASE = 'https://data.unabated.com'
const SITE = 'https://lilac-cipher-r42e.here.now'
const RES: Record<League, string> = {
  nba: '/data/research.json',
  nfl: '/data/nfl/research.json',
  cbb: '/data/cbb/research.json',
  cfb: '/data/cfb/research.json',
}
const META_MS = 30 * 60_000
const AUX_MS = 10 * 60_000
const ODDS_MS = 90_000
const AUX_FETCH_MS = 20_000
/** Start to start gap between odds requests. The limit is one per 5 s, the rest is headroom. */
export const ODDS_GAP_MS = 6_500
/** No odds request starts later than this into a tick, so it cannot run into the next minute's requests. */
export const ODDS_WINDOW_MS = 42_000

export type Gate = () => Promise<boolean>
/** Hands out odds request slots, spaced apart. Resolves false when the tick has no room left. */
export function oddsGate(
  gap = ODDS_GAP_MS,
  window = ODDS_WINDOW_MS,
  now: () => number = Date.now,
  sleep: (ms: number) => Promise<unknown> = ms => new Promise(res => setTimeout(res, ms)),
): Gate {
  const t0 = now()
  let next = t0
  return async () => {
    const at = Math.max(next, now())
    if (at - t0 > window) return false
    next = at + gap
    const wait = at - now()
    if (wait > 0) await sleep(wait)
    return true
  }
}

export async function ensurePollTables(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS poll_cache (
      key TEXT PRIMARY KEY,
      json TEXT NOT NULL,
      fetched_at INTEGER NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cron_runs (
      league TEXT PRIMARY KEY,
      fetched_at INTEGER,
      rows INTEGER,
      ok INTEGER,
      error TEXT,
      ran_at INTEGER
    )`),
  ])
}

export async function writeFeed(
  env: PollEnv,
  lg: League,
  text: string,
  fetchedAt: number,
  rows: number,
  ctx?: ExecutionContext,
): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO lines_feed (league, json, fetched_at, rows) VALUES (?, ?, ?, ?) ON CONFLICT(league) DO UPDATE SET json = excluded.json, fetched_at = excluded.fetched_at, rows = excluded.rows',
  ).bind(lg, text, fetchedAt, rows).run()
  const del = caches.default.delete(new Request(`https://otb-lines.cache/${lg}`))
  if (ctx) ctx.waitUntil(del)
  else await del
}

export async function loadCronRuns(db: D1Database): Promise<{ league: string; fetched_at: number | null; rows: number; ok: number; error: string | null; ran_at: number }[]> {
  try {
    const { results } = await db.prepare('SELECT league, fetched_at, rows, ok, error, ran_at FROM cron_runs').all<{
      league: string; fetched_at: number | null; rows: number; ok: number; error: string | null; ran_at: number
    }>()
    return results ?? []
  } catch {
    return []
  }
}

async function cacheGet(db: D1Database, key: string, maxAge: number): Promise<unknown | null> {
  const row = await db.prepare('SELECT json, fetched_at FROM poll_cache WHERE key = ?').bind(key).first<{ json: string; fetched_at: number }>()
  if (!row || Date.now() - row.fetched_at > maxAge) return null
  try { return JSON.parse(row.json) } catch { return null }
}

async function cachePut(db: D1Database, key: string, value: unknown, at = Date.now()): Promise<void> {
  const json = JSON.stringify(value)
  await db.prepare(
    'INSERT INTO poll_cache (key, json, fetched_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET json = excluded.json, fetched_at = excluded.fetched_at',
  ).bind(key, json, at).run()
}

async function ua(env: PollEnv, path: string, timeoutMs: number): Promise<{ status: number; body: any; err?: string }> {
  const key = env.UNABATED_API_KEY ?? ''
  if (!key) return { status: 0, body: null, err: 'no key' }
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), timeoutMs)
  try {
    const r = await fetch(BASE + path, { headers: { 'X-Api-Key': key, Accept: 'application/json' }, signal: ac.signal })
    const text = await r.text()
    let body: any = null
    try { body = JSON.parse(text) } catch { /* html or empty */ }
    return { status: r.status, body, err: r.ok ? undefined : `HTTP ${r.status}` }
  } catch (e) {
    const name = (e as Error).name || 'Error'
    return { status: 0, body: null, err: name === 'AbortError' || name === 'TimeoutError' ? 'TimeoutError' : name }
  } finally { clearTimeout(t) }
}

const list = (b: any): any[] => (Array.isArray(b?.data) ? b.data : Object.values(b?.data ?? {}))

async function loadMeta(env: PollEnv, lg: League): Promise<{ teams: Map<number, string>; people: Map<number, UaPerson> }> {
  const hit = await cacheGet(env.DB, `meta:${lg}`, META_MS) as { teams: [number, string][]; people: [number, UaPerson][] } | null
  if (hit?.teams?.length && hit?.people?.length) return { teams: new Map(hit.teams), people: new Map(hit.people) }
  const L = UA_LEAGUE[lg]
  const t = await ua(env, `/market/${L}/props/teams`, AUX_FETCH_MS)
  const p = await ua(env, `/market/${L}/props/people`, AUX_FETCH_MS)
  const teams = new Map<number, string>()
  const people = new Map<number, UaPerson>()
  if (t.body?.success) for (const x of list(t.body)) teams.set(x.id, x.name)
  if (p.body?.success) for (const x of list(p.body)) people.set(x.id, { id: x.id, firstName: x.firstName, lastName: x.lastName })
  if (t.body?.success && p.body?.success) await cachePut(env.DB, `meta:${lg}`, { teams: [...teams], people: [...people] })
  else if (hit) return { teams: new Map(hit.teams), people: new Map(hit.people) }
  return { teams, people }
}

async function loadGames(env: PollEnv, lg: League): Promise<EspnGame[]> {
  const hit = await cacheGet(env.DB, `espn:${lg}`, AUX_MS) as EspnGame[] | null
  if (hit?.length) return hit
  try {
    const games = await espnGames(lg, Date.now())
    if (games.length) await cachePut(env.DB, `espn:${lg}`, games)
    return games.length ? games : (hit ?? [])
  } catch {
    return hit ?? []
  }
}

async function loadRoster(env: PollEnv, lg: League): Promise<RosterPlayer[]> {
  const hit = await cacheGet(env.DB, `roster:${lg}`, AUX_MS) as RosterPlayer[] | null
  if (hit?.length) return hit
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), AUX_FETCH_MS)
  try {
    const r = await fetch(SITE + RES[lg], { headers: { Accept: 'application/json' }, signal: ac.signal })
    if (!r.ok) return hit ?? []
    const data = await r.json() as { players?: { id: unknown; name: string; team: string }[] }
    const players: RosterPlayer[] = (data.players ?? []).map(p => ({ id: String(p.id), name: p.name, team: p.team }))
    if (players.length) await cachePut(env.DB, `roster:${lg}`, players)
    return players.length ? players : (hit ?? [])
  } catch {
    return hit ?? []
  } finally { clearTimeout(t) }
}

async function loadPrev(env: PollEnv, lg: League): Promise<Feed | null> {
  const row = await env.DB.prepare('SELECT json FROM lines_feed WHERE league = ?').bind(lg).first<{ json: string }>()
  if (!row) return null
  try { return JSON.parse(row.json) as Feed } catch { return null }
}

const transient = (r: { status: number; body: any; err?: string }) => {
  const msg = r.err ?? (r.body?.messages ?? []).join('; ')
  return /unexpected error/i.test(msg) || r.status >= 500 || r.status === 429 || r.err === 'TypeError' || r.err === 'TimeoutError'
}

async function record(env: PollEnv, lg: League, ok: boolean, fetchedAt: number | null, rows: number, error: string | null): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO cron_runs (league, fetched_at, rows, ok, error, ran_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(league) DO UPDATE SET fetched_at = excluded.fetched_at, rows = excluded.rows, ok = excluded.ok, error = excluded.error, ran_at = excluded.ran_at',
  ).bind(lg, fetchedAt, rows, ok ? 1 : 0, error, Date.now()).run()
}

export async function pickStalest(db: D1Database): Promise<League> {
  const { results } = await db.prepare('SELECT league, fetched_at FROM lines_feed').all<{ league: string; fetched_at: number }>()
  const at = new Map((results ?? []).map(r => [r.league, r.fetched_at]))
  return [...LEAGUES].sort((a, b) => (at.get(a) ?? 0) - (at.get(b) ?? 0))[0]
}

export async function pollSport(env: PollEnv, lg: League, ctx?: ExecutionContext, gate: Gate = oddsGate()): Promise<void> {
  const meta = await loadMeta(env, lg)
  const games = await loadGames(env, lg)
  const roster = await loadRoster(env, lg)
  if (!meta.people.size || !roster.length) {
    const msg = `missing aux people=${meta.people.size} roster=${roster.length} games=${games.length}`
    console.log('cron skip', lg, msg)
    await record(env, lg, false, null, 0, msg)
    return
  }
  let r: { status: number; body: any; err?: string } = { status: 0, body: null }
  for (let tries = 0; tries < 3; tries++) {
    if (!(await gate())) {
      const msg = r.err ?? 'no odds slot left this minute'
      console.log('cron fail', lg, msg, `tries ${tries}`)
      await record(env, lg, false, null, 0, msg)
      return
    }
    r = await ua(env, `/market/${UA_LEAGUE[lg]}/props/odds?${betTypeQuery(lg)}`, ODDS_MS)
    if (r.body?.success) break
    const msg = r.err ?? (r.body?.messages ?? []).join('; ').slice(0, 120)
    if (!transient(r) || tries === 2) {
      console.log('cron fail', lg, msg, `status ${r.status}`, `tries ${tries + 1}`)
      await record(env, lg, false, null, 0, msg)
      return
    }
    console.log('cron retry', lg, tries + 1, msg, `status ${r.status}`)
  }
  const now = Date.now()
  const prev = await loadPrev(env, lg)
  const slim = slimBoard({ league: lg, board: r.body as UaBoard, teams: meta.teams, people: meta.people, games, roster, now })
  const feed = { ...mergeClosing(prev, slim, now), source: 'cron' as const }
  if (!feed.props.length) {
    console.log('cron skip', lg, '0 rows')
    await record(env, lg, false, now, 0, '0 rows')
    return
  }
  const text = JSON.stringify(feed)
  await writeFeed(env, lg, text, feed.fetchedAt, feed.props.length, ctx)
  await record(env, lg, true, feed.fetchedAt, feed.props.length, null)
  const st = feed.stats
  console.log('cron ok', lg, `events ${st.eventsMatched}/${st.events}`, `players ${st.playersMatched}/${st.players}`, `rows ${st.rows}`, `lines ${st.lines}`, `${text.length}B`, 'source=cron')
}

export async function runCronTick(env: PollEnv, ctx?: ExecutionContext): Promise<void> {
  await ensurePollTables(env.DB)
  if (!env.UNABATED_API_KEY) {
    console.log('cron skip no UNABATED_API_KEY')
    return
  }
  // Every sport on every tick so each feed stays about a minute old, sharing one gate so requests never bunch up
  const gate = oddsGate()
  await Promise.allSettled([...LEAGUES].map(async lg => {
    try {
      await pollSport(env, lg, ctx, gate)
    } catch (e) {
      const msg = e instanceof Error ? `${e.name} ${e.message}`.slice(0, 200) : String(e)
      console.log('cron error', lg, msg)
      try { await record(env, lg, false, null, 0, msg) } catch { /* ignore */ }
    }
  }))
}

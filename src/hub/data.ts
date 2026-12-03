/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from 'react'
import { LiveClient } from '../live/client'
import { asset } from '../ui'
import { newsUrl, parseNews, parseScoreboard, parseSummary, scoreboardUrl, SITE, sortGames, summaryUrl, ymdOf, isFootball, type GameDetail, type HubGame, type NewsItem, type Play, type Sport, SPORTS, type CfbFilter } from './espn'
import { applyFieldSituation } from './viz'
import { corePlaysUrl, lastPage, mergeFast, noteFresh, PAGE, parseCorePlays, shareBoards, shareDetail, withFresh } from './liveFeed'
import { usePoll, type InitialHit } from './usePoll'
import { favGame, useFavs } from './favorites'
import { getBoards, setBoards, getDetail, setDetail, setSeed, getSeed } from './lastStore'
import { stoppageOf } from './stoppage'
import { getInjuryReport } from '../live/watch'
import type { NflWeek } from './scoreParams'
import { parseInjuries } from '../data/espnParse'
import { reconcileTrends, type ReportLine } from '../lib/avail'
import type { PregameFile } from './recap'
import { fillMissingWeather } from './weather'

/**
 * The hub's ESPN client: same polite rules as the slate's live refresh (shared in flight requests, ESPN hosts only, timeout, failure memory),
 * but answers are kept 10 seconds instead of 60 so a live score can move every poll.
 */
export const hubClient = new LiveClient({ ttlMs: 10_000, failTtlMs: 8_000, concurrency: 4, timeoutMs: 9_000 })

export interface Boards { games: HubGame[]; bySport: Record<Sport, HubGame[]>; failed: Sport[] }
/** One scoreboard per sport. A sport that fails keeps its last good answer and is listed in `failed`; all failing throws. */
/** `nfl`: 'week' (the default, ESPN's current week), a week (number or season/type/week), or 'date' to read the NFL by the same day as basketball.
 *  `once`: a past or future view; fetched once and not polled again unless something on it is live. */
export interface BoardOpts { nfl?: 'week' | 'date' | number | NflWeek; once?: boolean; /** CFB week (default ESPN's current week) and filter (default Top 25) */ cfb?: { week?: NflWeek; filter?: CfbFilter } }
/** `fresh`: something on the board is live, so skip cached copies (see LiveClient.getJson) */
export const BOARD_COLLEGE_MS = 16_000
/** Last successful college scoreboard fetch, keyed by URL, so we can skip a refetch for 15–20s unless a favorite is live.
 *  Games are stored with the timestamp: Home and Scores use different useBoards keys, so a skip must reuse this URL's
 *  latest rows, not the caller's possibly stale snapshot (a later kickoff would otherwise stay "Upcoming"). */
const collegeAt = new Map<string, { at: number; games: HubGame[] }>()
/** Test hook */
export const resetCollegeSkip = () => collegeAt.clear()
/** A pregame row whose tip is close or already past: the board must be refetched so it can flip to live. */
export function boardKickoffDue(games: HubGame[], now = Date.now()) {
  return games.some(g => g.state === 'pre' && Date.parse(g.start) - now < 15 * 60_000 && now - Date.parse(g.start) < 3 * 3600e3)
}
/** Apply a further-along copy from another board or game page onto every row. */
export function withFreshBoards(b: Boards, now = Date.now()): Boards {
  const bySport = { nba: [], cbb: [], nfl: [], cfb: [] } as Record<Sport, HubGame[]>
  for (const s of SPORTS) bySport[s] = sortGames((b.bySport[s] ?? []).map(g => withFresh(g, now)))
  return shareBoards(b, { games: sortGames(SPORTS.flatMap(s => bySport[s])), bySport, failed: b.failed })
}

/** `onPartial`: on a first load (nothing on screen yet) each league is handed over as soon as it lands, so Home shows usable games league by league */
export async function loadBoards(sports: Sport[], ymd: string | undefined, prev?: Boards, opts: BoardOpts = {}, fresh = false, now = Date.now(), onPartial?: (b: Boards) => void): Promise<Boards> {
  const nflUrl = () => typeof opts.nfl === 'number' || typeof opts.nfl === 'object' ? scoreboardUrl('nfl', undefined, opts.nfl) : opts.nfl === 'date' ? scoreboardUrl('nfl', ymd) : scoreboardUrl('nfl')
  const urlOf = (s: Sport) => s === 'nfl' ? nflUrl() : s === 'cfb' ? scoreboardUrl('cfb', undefined, opts.cfb?.week, opts.cfb?.filter) : scoreboardUrl(s, ymd)
  const jobs = sports.map(s => {
    const url = urlOf(s)
    const prevGames = prev?.bySport[s] ?? []
    const cached = (s === 'cbb' || s === 'cfb') ? collegeAt.get(url) : undefined
    const favLive = (s === 'cbb' || s === 'cfb') && (prevGames.some(g => g.state === 'in' && favGame(g)) || (cached?.games ?? []).some(g => g.state === 'in' && favGame(g)))
    const due = boardKickoffDue(cached?.games ?? prevGames, now)
    const skip = (s === 'cbb' || s === 'cfb') && !favLive && !due && (cached?.games.length ?? 0) > 0 && now - (cached?.at ?? 0) < BOARD_COLLEGE_MS
    const liveKnown = prevGames.some(g => g.state === 'in') || (cached?.games ?? []).some(g => g.state === 'in')
    return { s, url, skip, fresh: fresh && (liveKnown || due) }
  })
  const early: Partial<Record<Sport, HubGame[]>> = {}
  const emit = () => {
    if (!onPartial || prev) return
    const bySport = { nba: [], cbb: [], nfl: [], cfb: [] } as Record<Sport, HubGame[]>
    for (const s of sports) bySport[s] = early[s] ?? []
    const games = sortGames(sports.flatMap(s => bySport[s]))
    if (games.length) onPartial({ games, bySport, failed: [] })
  }
  const res = await Promise.allSettled(jobs.map(j => j.skip ? Promise.resolve({ skip: true as const, value: undefined as unknown }) : hubClient.getJson(j.url, { fresh: j.fresh }).then(value => {
    if (onPartial && !prev) { try { early[j.s] = sortGames(parseScoreboard(value, j.s).map(g => withFresh(g, now))); emit() } catch { /* the full pass below reports it */ } }
    return { skip: false as const, value }
  })))
  const bySport = { nba: [], cbb: [], nfl: [], cfb: [] } as Record<Sport, HubGame[]>
  const failed: Sport[] = []
  res.forEach((r, i) => {
    const s = sports[i]
    if (r.status !== 'fulfilled') { failed.push(s); bySport[s] = prev?.bySport[s] ?? []; return }
    if (r.value.skip) {
      bySport[s] = sortGames((collegeAt.get(jobs[i].url)?.games ?? prev?.bySport[s] ?? []).map(g => withFresh(g, now)))
      bySport[s].forEach(noteSeed)
      return
    }
    const gs = parseScoreboard(r.value.value, s); gs.forEach(g => noteFresh(g, undefined, now)); bySport[s] = sortGames(gs.map(g => withFresh(g, now))); bySport[s].forEach(noteSeed)
    if (s === 'cbb' || s === 'cfb') collegeAt.set(jobs[i].url, { at: now, games: bySport[s] })
  })
  if (failed.length === sports.length) throw new Error((res[0] as PromiseRejectedResult).reason?.message ?? 'Live data could not be reached')
  return shareBoards(prev, { games: sortGames(sports.flatMap(s => bySport[s])), bySport, failed })
}

const anyLive = (b?: Boards) => !!b?.games.some(g => g.state === 'in' || (g.state === 'pre' && Date.parse(g.start) - Date.now() < 10 * 60_000 && Date.parse(g.start) > Date.now() - 3 * 3600e3))

const lastBoards = new Map<string, Boards>()

/** How many games are live right now, from the latest today board any page loaded. Drives the pulse on the Scores tab. */
let liveNow = { n: 0, at: 0 }
const liveSubs = new Set<() => void>()
function noteLive(b: Boards) { const n = b.games.filter(g => g.state === 'in').length; liveNow = { n, at: Date.now() }; noteSeen(b.games); liveSubs.forEach(f => f()) }
/** Every game any board or check has seen, keyed sport:id, newest state wins: the starred-team badge counts the live ones */
const seenGames = new Map<string, HubGame>()
function noteSeen(games: HubGame[]) { let moved = false; for (const g of games) { const k = `${g.sport}:${g.id}`, o = seenGames.get(k); if (!o || o.state !== g.state) moved = true; seenGames.set(k, g) } if (moved) favSubs.forEach(f => f()) }
const favSubs = new Set<() => void>()
/** Live games of starred teams only. Fetches nothing when no team is starred; otherwise the starred sports' boards once a minute (30 s while one is on). */
export async function loadFavLive(sports: Sport[], get: (url: string) => Promise<unknown> = u => hubClient.getJson(u)): Promise<HubGame[]> {
  const today = ymdOf(new Date())
  const urls = sports.map(s => s === 'nfl' ? scoreboardUrl('nfl') : s === 'cfb' ? scoreboardUrl('cfb', undefined, undefined, 'fbs') : scoreboardUrl(s, today))
  const r = await Promise.allSettled(urls.map(u => get(u)))
  if (r.every(x => x.status === 'rejected')) throw (r[0] as PromiseRejectedResult).reason
  const games = r.flatMap((x, i) => x.status === 'fulfilled' ? parseScoreboard(x.value, sports[i]) : [])
  noteSeen(games)
  return games
}
export function useFavLiveCount(): number {
  const favs = useFavs()
  const [, bump] = useState(0)
  useEffect(() => { const f = () => bump(x => x + 1); favSubs.add(f); return () => { favSubs.delete(f) } }, [])
  const sports = [...new Set(Object.values(favs).map(f => f.sport))].sort() as Sport[]
  const count = () => [...seenGames.values()].filter(g => g.state === 'in' && favGame(g)).length
  usePoll<number>(sports.length ? `fav-live:${sports.join(',')}` : null, async prev => { await loadFavLive(sports); const n = count(); return n === prev ? prev : n }, () => count() > 0, undefined, { liveMs: 30_000 })
  return sports.length ? count() : 0
}
/** The nav's small check: NBA today, the NFL week, and CFB (current week / Top 25, a small board). CBB is the big board
 *  (up to 150 games on a busy night), so it is read only when none of those has a game on, and then ESPN's default
 *  featured list rather than every Division I game. */
export async function loadLiveSignal(get: (url: string) => Promise<unknown> = u => hubClient.getJson(u)): Promise<number> {
  const today = ymdOf(new Date())
  const count = (j: unknown, s: Sport) => parseScoreboard(j, s).filter(g => g.state === 'in').length
  const r = await Promise.allSettled([get(scoreboardUrl('nba', today)), get(scoreboardUrl('nfl')), get(scoreboardUrl('cfb'))])
  const sports: Sport[] = ['nba', 'nfl', 'cfb']
  let n = 0
  r.forEach((x, i) => { if (x.status === 'fulfilled') n += count(x.value, sports[i]) })
  if (n > 0) return n
  try { return count(await get(`${SITE}/basketball/mens-college-basketball/scoreboard?dates=${today}&limit=60`), 'cbb') } catch (e) { if (r.every(x => x.status === 'rejected')) throw e; return 0 }
}
/** Live game count for the nav, checked once a minute. Reuses a full board another page fetched in the last minute. */
export function useLiveCount(): number {
  const [n, setN] = useState(liveNow.n)
  useEffect(() => { const f = () => setN(liveNow.n); liveSubs.add(f); f(); return () => { liveSubs.delete(f) } }, [])
  usePoll<number>('live-signal', async () => {
    if (Date.now() - liveNow.at < 60_000) return liveNow.n
    const c = await loadLiveSignal()
    if (c !== liveNow.n) { liveNow = { n: c, at: Date.now() }; liveSubs.forEach(f => f()) }
    return c
  }, () => true, undefined, { liveMs: 60_000 })
  return n
}
/** Scoreboards poll every 8 seconds while a game is on (today or this NFL week only; a past or future day keeps the 15 second default) */
export const BOARD_LIVE_MS = 8_000
export function useBoards(sports: Sport[] = SPORTS, ymd?: string, opts: BoardOpts = {}) {
  const nk = typeof opts.nfl === 'object' ? `${opts.nfl.year}-${opts.nfl.type}-${opts.nfl.week}` : String(opts.nfl ?? 'week')
  const ck = opts.cfb ? `${opts.cfb.week ? `${opts.cfb.week.year}-${opts.cfb.week.type}-${opts.cfb.week.week}` : 'now'}-${opts.cfb.filter ?? 'top25'}` : ''
  const key = `${sports.join(',')}|${ymd ?? 'today'}|${nk}|${ck}`
  const [partial, setPartial] = useState<{ key: string; b: Boards } | null>(null)
  const p = usePoll<Boards>(key, async prev => {
    const before = prev ?? lastBoards.get(key)
    const b = await loadBoards(sports, ymd ?? ymdOf(new Date()), before, opts, !opts.once, Date.now(), before || getBoards<Boards>(key) ? undefined : x => setPartial({ key, b: x }))
    if (!opts.once && sports.length === SPORTS.length && (b !== prev || Date.now() - liveNow.at > 30_000)) noteLive(b)
    lastBoards.set(key, b)
    setBoards(key, b)
    return b
  }, anyLive, b => !!opts.once && !anyLive(b) && !!b && !b.failed.length, {
    liveMs: opts.once ? undefined : BOARD_LIVE_MS,
    initial: k => {
      const mem = lastBoards.get(k)
      if (mem) return { value: withFreshBoards(mem), at: Date.now(), stale: false } satisfies InitialHit<Boards>
      const env = getBoards<Boards>(k)
      return env ? { value: withFreshBoards(env.data), at: env.at, stale: true } : undefined
    },
  })
  // First open with nothing cached: show each league as it lands instead of waiting for the slowest feed. The full board replaces it.
  if (!p.data && partial && partial.key === key) return { ...p, data: partial.b }
  return p
}

/** A live game page reads the newest page of plays this often and the full summary every SUMMARY_MS (see liveFeed.ts for why) */
export const DETAIL_LIVE_MS = 3_000
export const SUMMARY_MS = 8_000
/** Slower full-summary cadence while the clock is stopped (halftime, timeout, TV / official break, end of period). Plays still poll at DETAIL_LIVE_MS. */
export const SUMMARY_STOPPED_MS = 18_000
export function summaryWait(game: HubGame | null | undefined, plays?: Play[]): number {
  if (!game || game.state !== 'in') return SUMMARY_MS
  return stoppageOf(game, plays) ? SUMMARY_STOPPED_MS : SUMMARY_MS
}
/** A game page within 15 minutes of tip (or past it, still marked pre) checks the summary this often so it flips to live quickly */
export const PRE_SOON_MS = 10_000
const preSoon = (g: HubGame | null | undefined) => !!g && g.state === 'pre' && Date.parse(g.start) - Date.now() < 15 * 60_000 && Date.now() - Date.parse(g.start) < 3 * 3600e3
export interface Lane { base?: GameDetail; at: number; count: number; fast: Play[]; fastOk: boolean }
export const newLane = (): Lane => ({ at: 0, count: 0, fast: [], fastOk: true })
type Get = (url: string, o?: { fresh?: boolean }) => Promise<unknown>

/**
 * One poll of a game page. Not live: the summary only. Live: the summary when it is 10 seconds old (or the fast lane failed), plus the newest
 * page of sports.core.api plays every time, laid over the summary. Returns `prev` itself when nothing on screen changed.
 */

async function withGameWeather(d: GameDetail): Promise<GameDetail> {
  const g = d.game
  if (!g || !isFootball(g.sport)) return d
  if (g.indoor === true || g.weather?.indoor) {
    return g.weather?.indoor ? d : { ...d, game: { ...g, weather: { label: 'Indoors', icon: 'indoor', effect: 'none', indoor: true, source: 'espn' } } }
  }
  try {
    const m = await fillMissingWeather([g])
    const w = m.get(`${g.sport}:${g.id}`)
    return w && w !== g.weather ? { ...d, game: { ...g, weather: w } } : d
  } catch { return d }
}

export async function loadDetail(sport: Sport, id: string, prev: GameDetail | undefined, lane: Lane, now = Date.now(), get: Get = (u, o) => hubClient.getJson(u, o)): Promise<GameDetail> {
  const live = prev?.game?.state === 'in'
  const summary = async () => {
    lane.base = parseSummary(await get(summaryUrl(sport, id), { fresh: live }), sport); lane.at = now
    const top = lane.base.plays[0]?.seq ?? -1
    lane.fast = lane.fast.filter(p => p.seq > top)
    if (!lane.count) lane.count = lane.base.plays.length
  }
  const wait = summaryWait(prev?.game ?? lane.base?.game, lane.base?.plays ?? prev?.plays)
  if (!lane.base || !live || now - lane.at >= wait || !lane.fastOk) {
    try { await summary() } catch (e) { if (!lane.base || !live) throw e; lane.at = now - wait + DETAIL_LIVE_MS } // live: carry on with the fast lane, try again next poll
  }
  const base = lane.base!
  if (base.game?.state !== 'in') { lane.fast = []; return shareDetail(prev, freshest(await withGameWeather(base))) }
  try {
    const page = lastPage(lane.count)
    const first: any = await get(corePlaysUrl(sport, id, page), { fresh: true })
    const count = Number(first?.count) || 0
    const items: unknown[] = [...(first?.items ?? [])]
    const end = lastPage(count)
    // a few plays past this page: read the pages after it; far behind (a wrong first guess): just the newest page
    for (const pg of end - page > 2 ? [end] : Array.from({ length: Math.max(0, end - page) }, (_, k) => page + 1 + k)) {
      const j: any = await get(corePlaysUrl(sport, id, pg), { fresh: true }); items.push(...(j?.items ?? []))
    }
    lane.count = count || lane.count
    const got = parseCorePlays({ items }, sport, base.game.home.id, { home: base.game.home.abbr, away: base.game.away.abbr })
    const top = base.plays[0]?.seq ?? -1
    const byId = new Map(lane.fast.map(p => [p.id, p]))
    for (const p of got) if (p.seq > top) byId.set(p.id, p)
    lane.fast = [...byId.values()].sort((a, b) => b.seq - a.seq).slice(0, 4 * PAGE)
    lane.fastOk = true
  } catch (e) {
    lane.fastOk = false
    if (lane.at !== now) { try { await summary() } catch { throw e } } // fall back to the summary right away
  }
  return shareDetail(prev, freshest(await withGameWeather(mergeFast(lane.base!, lane.fast))))
}
/** Share the summary's game with the scoreboard, and take the scoreboard's score and clock when it is further along than the summary */
function freshest(d: GameDetail): GameDetail {
  if (!d.game) return d
  noteFresh(d.game, d.plays[0]?.text)
  const g = withFresh(d.game)
  const last = d.plays[0]
  const drive = applyFieldSituation(
    d.drive,
    g.situation,
    last && { type: last.type, text: last.text, team: last.team, field: last.field },
    g.home.abbr,
    g.away.abbr,
  ) ?? d.drive
  if (g === d.game && drive === d.drive) return d
  return { ...d, game: g, drive }
}

// ---------- opening a game fast ----------
/** Every game seen on a scoreboard this session (real ESPN scoreboard rows), so a game page can show its header the moment it opens */
const seeds = new Map<string, { g: HubGame; at: number }>()
function noteSeed(g: HubGame, at = Date.now()) {
  seeds.set(`${g.sport}:${g.id}`, { g, at })
  if (g.state === 'in') setSeed(g.sport, g.id, g, at)
}
/** Remember a scoreboard row the user just tapped so the game header can paint before the summary arrives. */
export function rememberSeed(g: HubGame, at = Date.now()) { noteSeed(g, at) }
/** The scoreboard row for a game, if a board loaded it recently (live: 60 s, otherwise 10 minutes). Real data only: nothing is made up when there is none. */
export function seedGame(sport: Sport, id: string | undefined, opts: { allowStale?: boolean; now?: number } = {}): HubGame | undefined {
  if (!id) return
  const now = opts.now ?? Date.now()
  const e = seeds.get(`${sport}:${id}`)
  // A live row goes stale fast: only use one from a board read in the last 60 s (the Scores and Home boards poll far more often than that)
  if (e && now - e.at < (e.g.state === 'in' ? 60_000 : 10 * 60_000)) return e.g
  if (!opts.allowStale) return
  if (e) return e.g
  return getSeed<HubGame>(sport, id, now)?.data ?? getDetail<{ game?: HubGame }>(sport, id, now)?.data.game
}
/**
 * Football timeouts left from the newest scoreboard row for this game (ESPN's game summary carries none), when that row was read in the
 * last 60 s and is in the same period. Anything else (no row, stale, other sport, counts already there) returns the game unchanged.
 */
export function withBoardTimeouts<G extends HubGame | null | undefined>(g: G, now = Date.now()): G {
  if (!g || g.state !== 'in' || !isFootball(g.sport)) return g
  if (g.situation?.homeTimeouts != null && g.situation?.awayTimeouts != null) return g
  const e = seeds.get(`${g.sport}:${g.id}`)
  if (!e || now - e.at > 60_000 || e.g.state !== 'in' || e.g.period !== g.period) return g
  const h = e.g.situation?.homeTimeouts, a = e.g.situation?.awayTimeouts
  if (h == null || a == null) return g
  return { ...g, situation: { ...g.situation, homeTimeouts: h, awayTimeouts: a } }
}
/** Test hook: remember a scoreboard row as if a board read had just returned it */
export const noteSeedForTest = (g: HubGame, at = Date.now()) => seeds.set(`${g.sport}:${g.id}`, { g, at })
/** Recently opened game pages, so going back and forth shows the last answer at once while a fresh poll runs. Live: 45 s, else 10 min. */
const recentDetail = new Map<string, { d: GameDetail; lane: Lane; at: number }>()
function recent(key: string) {
  const e = recentDetail.get(key)
  if (!e) return undefined
  const ttl = e.d.game?.state === 'in' ? 45_000 : 10 * 60_000
  if (Date.now() - e.at > ttl) { recentDetail.delete(key); return undefined }
  return e
}

export function useDetail(sport: Sport, id: string | undefined) {
  const key = id ? `${sport}:${id}` : null
  const lane = useRef<{ key: string; lane: Lane }>({ key: '', lane: newLane() })
  // a final is fetched once: its box score, plays and win chance are done changing
  return usePoll<GameDetail>(key, async prev => {
    if (lane.current.key !== key) lane.current = { key: key!, lane: (prev && recent(key!)?.d === prev ? recent(key!)!.lane : undefined) ?? newLane() }
    const d = await loadDetail(sport, id!, prev, lane.current.lane)
    if (recentDetail.size > 24) recentDetail.delete(recentDetail.keys().next().value!)
    const at = Date.now()
    recentDetail.set(key!, { d, lane: lane.current.lane, at })
    if (d.game) { setDetail(sport, id!, d, at); setSeed(sport, id!, d.game, at) }
    return d
  }, d => d?.game?.state === 'in' || preSoon(d?.game), d => d?.game?.state === 'post' && Date.now() - Date.parse(d.game.start) > 6 * 3600e3, {
    liveMs: d => d?.game?.state === 'in' ? DETAIL_LIVE_MS : PRE_SOON_MS,
    initial: k => {
      const mem = recent(k)
      if (mem) return { value: mem.d, at: mem.at, stale: false } satisfies InitialHit<GameDetail>
      const parts = k.split(':')
      const env = parts.length >= 2 ? getDetail<GameDetail>(parts[0], parts.slice(1).join(':')) : undefined
      return env ? { value: env.data, at: env.at, stale: true } : undefined
    },
  })
}

/** Summaries of the live games (at most 6, the closest first), for the Feed's big plays */
export function useLiveDetails(games: HubGame[]) {
  const live = useMemo(() => games.filter(g => g.state === 'in').slice(0, 6), [games])
  const key = live.map(g => `${g.sport}:${g.id}`).join(',')
  const [ready, setReady] = useState(false)
  useEffect(() => {
    setReady(false)
    if (!key) return
    let cancelled = false
    const go = () => { if (!cancelled) setReady(true) }
    const idle = typeof requestIdleCallback === 'function' ? requestIdleCallback(go, { timeout: 800 }) : 0
    const t = idle ? 0 : window.setTimeout(go, 150)
    return () => {
      cancelled = true
      if (idle && typeof cancelIdleCallback === 'function') cancelIdleCallback(idle)
      if (t) clearTimeout(t)
    }
  }, [key])
  return usePoll<Record<string, GameDetail>>(ready && key ? key : null, async prev => {
    const out: Record<string, GameDetail> = {}
    await Promise.all(live.map(async g => { const k = `${g.sport}:${g.id}`; try { out[k] = shareDetail(prev?.[k], parseSummary(await hubClient.getJson(summaryUrl(g.sport, g.id)), g.sport)) } catch { if (prev?.[k]) out[k] = prev[k] /* one game failing keeps the rest */ } }))
    return prev && Object.keys(out).length === Object.keys(prev).length && Object.entries(out).every(([k, v]) => prev[k] === v) ? prev : out
  }, () => live.length > 0)
}

export function useNews(sports: Sport[] = SPORTS) {
  return usePoll<NewsItem[]>(`news:${sports.join(',')}`, async () => {
    const r = await Promise.allSettled(sports.map(s => hubClient.getJson(newsUrl(s, 10))))
    const items = r.flatMap((x, i) => (x.status === 'fulfilled' ? parseNews(x.value, sports[i]) : []))
    if (!items.length && r.every(x => x.status === 'rejected')) throw new Error('News could not be reached')
    return items.sort((a, b) => b.published.localeCompare(a.published))
  }, () => false)
}

// ---------- baked hub.json ----------
export interface HubTrend { headline: string; name: string; team: string; opp: string; playerId: string; stat: string; line: number; side: 'over' | 'under'; hits: number; n: number; gameId: string; tip: string; /** Questionable (or worse) when the site was baked */ injury?: string; /** Last 20 game values, oldest first, so Home can re-grade at a live market line */ recent?: number[]; season?: number[]; h2h?: number[]; statLabel?: string; /** Set when Home re-graded this row against a posted sportsbook line */ lineSrc?: 'real' }
export interface HubNext { id: string; home: string; away: string; homeName: string; awayName: string; tip: string; spreadHome?: number; total?: number; espnHome?: string; espnAway?: string }
export interface HubSport { games: number; builtAt: number; label: string; next: HubNext[]; ids: string[]; trends: HubTrend[]; /** Player ids in the baked research file: they have sim projections and props */ players?: string[] }
export interface HubBake { builtAt: number; sports: Partial<Record<Sport, HubSport | null>> }

let bakeP: Promise<HubBake | null> | undefined
export function loadBake(): Promise<HubBake | null> {
  bakeP ??= fetch(asset('data/hub.json'), { cache: 'no-cache' }).then(r => (r.ok ? (r.json() as Promise<HubBake>) : null)).catch(() => null)
  return bakeP
}
export function useBake(): HubBake | null | undefined {
  const [b, setB] = useState<HubBake | null | undefined>(undefined)
  useEffect(() => { let dead = false; loadBake().then(x => { if (!dead) setB(x) }); return () => { dead = true } }, [])
  return b
}
/** Games still ahead (or under way) from the baked slate, so a stale bake never headlines a game that already ended */
export const upcoming = (s: HubSport | null | undefined, now = Date.now()) => (s?.next ?? []).filter(g => Date.parse(g.tip) > now - 2.5 * 3600e3)
/** Baked trends for games still ahead, checked against the live ESPN injury report when one was read (see reconcileTrends) */
export const liveTrends = (s: HubSport | null | undefined, now = Date.now(), report?: Map<string, ReportLine> | null) => reconcileTrends((s?.trends ?? []).filter(t => Date.parse(t.tip) > now - 10 * 60_000), report)

/** ESPN's league injury reports the home page checks its baked trends against. College has none (ESPN posts no college report). */
const REPORT_SPORTS = ['nba', 'nfl'] as const
export type Reports = Partial<Record<'nba' | 'nfl', Map<string, ReportLine>>>
export async function loadReports(get: (url: string) => Promise<unknown> = u => hubClient.getJson(u), sports: readonly ('nba' | 'nfl')[] = REPORT_SPORTS): Promise<Reports> {
  const r = await Promise.allSettled(sports.map(s => getInjuryReport(s, u => get(u))))
  const out: Reports = {}
  r.forEach((x, i) => {
    if (x.status !== 'fulfilled') return
    const m = new Map<string, ReportLine>()
    for (const entries of Object.values(parseInjuries(x.value))) for (const e of entries) m.set(e.athleteId, { level: e.level, status: e.status })
    out[sports[i]] = m
  })
  return out
}
/** The live injury reports, read every few minutes while the page is open. Basketball screens skip the NFL report. */
export function useReports(sports: readonly ('nba' | 'nfl')[] = REPORT_SPORTS): Reports | undefined {
  return usePoll<Reports>(`hub:injuries:${sports.join(',')}`, () => loadReports(undefined, sports), () => false).data
}

// ---------- saved pregame sims (scripts/pregame-bake.ts) ----------
const pregameP: Partial<Record<Sport, Promise<PregameFile | null>>> = {}
export function loadPregame(sport: Sport): Promise<PregameFile | null> {
  pregameP[sport] ??= fetch(asset(`data/pregame/${sport}.json`), { cache: 'no-cache' }).then(r => (r.ok ? (r.json() as Promise<PregameFile>) : null)).catch(() => null)
  return pregameP[sport]!
}
/** The sport's pregame archive: undefined while loading, null when the build has none */
export function usePregame(sport: Sport): PregameFile | null | undefined {
  const [f, setF] = useState<PregameFile | null | undefined>(undefined)
  useEffect(() => { let dead = false; setF(undefined); loadPregame(sport).then(x => { if (!dead) setF(x) }); return () => { dead = true } }, [sport])
  return f
}

/** Route of our sim for an ESPN game, or the slate when we do not simulate it */
export function simPath(sport: Sport, id: string, bake: HubBake | null | undefined): { to: string; onSlate: boolean } {
  const base = sport === 'nba' ? '/nba' : `/${sport}`
  const on = !!bake?.sports[sport]?.ids.includes(id)
  return { to: on ? `${base}/game/${id}` : base, onSlate: on }
}

/** ESPN image resized by ESPN's combiner so a phone does not pull a 500px logo or a 1300px photo */
export function espnImg(url: string | undefined, w: number, h?: number): string | undefined {
  if (!url) return undefined
  const m = /^https:\/\/a\.espncdn\.com(\/(?:i|photo)\/[^?]+)$/.exec(url)
  if (!m) return url
  return `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${w}&h=${h ?? w}${h ? '&scale=crop&cquality=80' : ''}`
}

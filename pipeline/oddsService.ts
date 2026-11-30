import { cacheFresh, cacheGet, cachePut } from './diskCache'

/**
 * The Odds API, server side only. The key is read from the environment once at startup and is never returned to the
 * browser, logged, or put in an error message.
 *
 * Credit rules (free tier is 500 per month):
 *   - /events is free.
 *   - /events/{id}/odds costs (markets returned) x (regions). One region (us_dfs) and five markets is up to 5 per event.
 *   - Nothing here runs on a timer. Credits are only spent by refresh(), which the UI calls after the user confirms.
 *   - Each event is cached on disk for 60 minutes. A refresh inside that window spends nothing for that event.
 */
const BASE = 'https://api.the-odds-api.com/v4'
const SPORT = 'basketball_nba'
export const MARKETS = ['player_points', 'player_rebounds', 'player_assists', 'player_points_rebounds_assists', 'player_threes'] as const
export const REGIONS = 'us_dfs'
export const TTL_MS = 60 * 60_000
export const DEFAULT_WINDOW_HOURS = 20

export interface Credits { remaining: number | null; used: number | null; lastCost: number | null; at: number | null }
export interface OddsEvent { id: string; commence_time: string; home_team: string; away_team: string }
export interface EventOdds extends OddsEvent { bookmakers: unknown[] }
export interface SnapshotEvent { event: OddsEvent; fetchedAt: number | null; data: EventOdds | null }
export interface Snapshot {
  fetchedAt: number | null
  events: SnapshotEvent[]
  credits: Credits
  windowHours: number
  markets: string[]
  regions: string
  ttlMs: number
}
export interface Estimate { events: number; toFetch: number; cached: number; marketsPerEvent: number; maxCredits: number; ttlMinutes: number; windowHours: number; remaining: number | null }

let apiKey = ''
export function setOddsKey(k: string) { apiKey = k }
export function oddsEnabled() { return Boolean(apiKey) }

const metaKey = 'odds_credits'
export function getCredits(): Credits {
  return cacheGet<Credits>(metaKey)?.value ?? { remaining: null, used: null, lastCost: null, at: null }
}
function saveCredits(h: Headers) {
  const n = (k: string) => { const v = h.get(k); return v === null || v === '' ? null : Number(v) }
  const prev = getCredits()
  const next: Credits = { remaining: n('x-requests-remaining') ?? prev.remaining, used: n('x-requests-used') ?? prev.used, lastCost: n('x-requests-last') ?? prev.lastCost, at: Date.now() }
  cachePut(metaKey, next)
}

interface LedgerRow { at: number; event: string; cost: number | null; remaining: number | null }
function ledgerAdd(row: LedgerRow) {
  const cur = cacheGet<LedgerRow[]>('odds_ledger')?.value ?? []
  cur.push(row)
  cachePut('odds_ledger', cur.slice(-500))
}
export function ledger(): LedgerRow[] { return cacheGet<LedgerRow[]>('odds_ledger')?.value ?? [] }

async function call(path: string, params: Record<string, string>): Promise<unknown> {
  if (!apiKey) throw new Error('ODDS_API_KEY is not set on the server')
  const u = new URL(`${BASE}${path}`)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
  u.searchParams.set('apiKey', apiKey)
  const res = await fetch(u, { signal: AbortSignal.timeout(20000) })
  saveCredits(res.headers)
  if (!res.ok) {
    // Never include the url, it carries the key.
    const body = (await res.text()).slice(0, 200)
    throw new Error(`Odds API ${res.status}: ${body.replace(apiKey, '***')}`)
  }
  return res.json()
}

export function windowOf(hours: number, now = Date.now()) {
  const iso = (t: number) => new Date(t).toISOString().replace(/\.\d+Z$/, 'Z')
  return { from: iso(now), to: iso(now + hours * 3600_000) }
}

/** Upcoming games in the window. Free of charge. Cached for 10 minutes. */
export async function listEvents(hours = DEFAULT_WINDOW_HOURS): Promise<OddsEvent[]> {
  const key = `odds_events_${hours}`
  const hit = cacheFresh<OddsEvent[]>(key, 10 * 60_000)
  if (hit) return hit.value
  const w = windowOf(hours)
  const list = (await call(`/sports/${SPORT}/events`, { commenceTimeFrom: w.from, commenceTimeTo: w.to, dateFormat: 'iso' })) as OddsEvent[]
  const slim = list.map(e => ({ id: e.id, commence_time: e.commence_time, home_team: e.home_team, away_team: e.away_team }))
    .sort((a, b) => a.commence_time.localeCompare(b.commence_time))
  cachePut(key, slim)
  return slim
}

const evKey = (id: string) => `odds_event_${id}`

export async function estimate(hours = DEFAULT_WINDOW_HOURS): Promise<Estimate> {
  const events = await listEvents(hours)
  const cached = events.filter(e => cacheFresh(evKey(e.id), TTL_MS)).length
  const toFetch = events.length - cached
  return { events: events.length, toFetch, cached, marketsPerEvent: MARKETS.length, maxCredits: toFetch * MARKETS.length, ttlMinutes: TTL_MS / 60_000, windowHours: hours, remaining: getCredits().remaining }
}

/** Reads whatever is on disk. Never calls the API for odds and never spends credits. */
export async function snapshot(hours = DEFAULT_WINDOW_HOURS, offline = false): Promise<Snapshot> {
  let events: OddsEvent[] = []
  // offline: never touch the network, not even the free events call. Use the events list saved on disk.
  if (offline) events = cacheGet<OddsEvent[]>(`odds_events_${hours}`)?.value ?? []
  else try { events = await listEvents(hours) } catch { events = cacheGet<OddsEvent[]>(`odds_events_${hours}`)?.value ?? [] }
  const rows: SnapshotEvent[] = events.map(e => {
    const c = cacheGet<EventOdds>(evKey(e.id))
    return { event: e, fetchedAt: c?.fetchedAt ?? null, data: c?.value ?? null }
  })
  const times = rows.map(r => r.fetchedAt).filter((t): t is number => t !== null)
  return { fetchedAt: times.length ? Math.min(...times) : null, events: rows, credits: getCredits(), windowHours: hours, markets: [...MARKETS], regions: REGIONS, ttlMs: TTL_MS }
}

let busy = false

export interface RefreshOptions { hours?: number; force?: boolean; maxCredits: number }
export interface RefreshResult { snapshot: Snapshot; spent: number; fetched: number; reused: number; stoppedEarly?: string }

/** The only function that spends credits. Stops when the confirmed cap is reached. */
export async function refresh(opts: RefreshOptions): Promise<RefreshResult> {
  if (busy) throw new Error('A refresh is already running')
  busy = true
  try {
    const hours = opts.hours ?? DEFAULT_WINDOW_HOURS
    const events = await listEvents(hours)
    const before = getCredits().remaining
    let spent = 0, fetched = 0, reused = 0
    let stoppedEarly: string | undefined
    for (const e of events) {
      if (!opts.force && cacheFresh(evKey(e.id), TTL_MS)) { reused++; continue }
      if (spent + MARKETS.length > opts.maxCredits) { stoppedEarly = `Stopped at the confirmed cap of ${opts.maxCredits} credits`; break }
      const remainingNow = getCredits().remaining
      if (remainingNow !== null && remainingNow < MARKETS.length) { stoppedEarly = 'Odds API credits nearly exhausted'; break }
      const prev = getCredits().remaining
      const data = (await call(`/sports/${SPORT}/events/${e.id}/odds`, { regions: REGIONS, markets: MARKETS.join(','), oddsFormat: 'american', includeMultipliers: 'true', dateFormat: 'iso' })) as EventOdds
      cachePut(evKey(e.id), data)
      const c = getCredits()
      const cost = c.lastCost ?? (prev !== null && c.remaining !== null ? prev - c.remaining : null)
      spent += cost ?? 0
      fetched++
      ledgerAdd({ at: Date.now(), event: `${e.away_team} @ ${e.home_team}`, cost, remaining: c.remaining })
    }
    const after = getCredits().remaining
    if (before !== null && after !== null) spent = before - after
    return { snapshot: await snapshot(hours), spent, fetched, reused, stoppedEarly }
  } finally { busy = false }
}

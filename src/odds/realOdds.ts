import { useEffect, useSyncExternalStore } from 'react'
import { BOOK_NAME } from './BookMark'

/** Real prop prices from the otb-lines Worker (Unabated feed, slimmed on our side to ESPN game ids and our own player ids). */
export const LINES_API = 'https://otb-lines.offthebench.workers.dev'
/**
 * Gambly / Unabated partner code for utm_campaign on book deeplinks (Free API attribution).
 * Empty keeps tap to book switched off: chips show prices but do not link.
 */
export const PARTNER_CODE = 'austinperkins'
export type RealLeague = 'nba' | 'nfl' | 'cbb' | 'cfb'
/** A feed older than this counts as missing, so the app hides book prices instead of showing old numbers */
export const STALE_MS = 10 * 60_000
const REFRESH_MS = 60_000
const TICK_MS = 15_000
const STALE_RETRY_MS = 30_000
const LS = (lg: RealLeague) => `otb.real.${lg}`
const DEEPLINK = 'https://www.gambly.com/deeplink/odds/'
/** Sportsbooks first, then exchanges / prediction markets, then the pick'em apps. */
export const EX_BOOKS = ['KAL', 'PLY', 'NOV', 'PRX', 'UDP'] as const
const ORDER = ['DK', 'FD', 'MGM', 'CZR', 'FAN', 'SCR', ...EX_BOOKS, 'PP', 'UD', 'P6']
const DFS = new Set(['PP', 'UD', 'P6'])

export interface RealBook { book: string; bookId: number; line: number; over: number | null; under: number | null; ageMin: number; dfs: boolean; overRef: number | string | null; underRef: number | string | null; /** Other live pick'em payout tiers (demons, goblins, higher/lower). Absent on sportsbooks. */ alts?: RealBook[] }
export interface RealLine { line: number; books: RealBook[]; fetchedAt: number }
export interface RealFeed { league: RealLeague; fetchedAt: number; byKey: Map<string, RealLine>; games: Set<string> }

/** Reference sportsbooks whose main lines vote first for the headline number. Pick'em apps and alts never override a unique sportsbook mode. */
export const MAIN_BOOKS = ['DK', 'FD', 'MGM', 'CZR', 'FAN', 'SCR'] as const
/** Unique mode, or null when two or more numbers share the top count. */
export function uniqueMode(values: number[]): number | null {
  if (!values.length) return null
  const counts = new Map<number, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  const top = Math.max(...counts.values())
  const tied = [...counts.entries()].filter(([, c]) => c === top).map(([v]) => v)
  return tied.length === 1 ? tied[0] : null
}
/** Count tie: closest to the median of `values`, then to the mean, then the higher number (never the soft low outlier). */
export function breakLineTie(tied: number[], values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2
  const mean = values.reduce((s, v) => s + v, 0) / values.length
  return [...tied].sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || Math.abs(a - mean) - Math.abs(b - mean) || b - a)[0]
}
/**
 * Headline line. A unique sportsbook mode wins, even if pick'em apps outnumber it.
 * When sportsbooks tie (or there are none), every posted main line votes, so "most
 * at X" matches the rows. A remaining tie is broken toward the median, never the softest outlier.
 */
export function pickModalLine(sportbookLines: number[], allLines: number[]): number | null {
  if (sportbookLines.length) {
    const u = uniqueMode(sportbookLines)
    if (u != null) return u
  }
  const use = allLines.length ? allLines : sportbookLines
  if (!use.length) return null
  const u = uniqueMode(use)
  if (u != null) return u
  const counts = new Map<number, number>()
  for (const v of use) counts.set(v, (counts.get(v) ?? 0) + 1)
  const top = Math.max(...counts.values())
  return breakLineTie([...counts.entries()].filter(([, c]) => c === top).map(([v]) => v), use)
}
/** Most common main line. Alts are not on `books` and are not counted. */
export function modalMainLine(books: RealBook[]): number | null {
  const mains = books.filter(b => (MAIN_BOOKS as readonly string[]).includes(b.book) && Number.isFinite(b.line)).map(b => b.line)
  const all = books.filter(b => Number.isFinite(b.line)).map(b => b.line)
  return pickModalLine(mains, all)
}


type RawBook = [number, number, number | null, number | null, number, number | string | null, number | string | null, [number, number | null, number | null, number, number | string | null, number | string | null][]?]
type RawProp = [string, string, string, number, RawBook[]]
interface Raw { v: number; league: string; fetchedAt: number; books: Record<string, string>; games: Record<string, number>; props: RawProp[] }

export const realKey = (gameId: string, playerId: string, statId: string) => `${gameId}.${playerId}.${statId}`

export function parseFeed(lg: RealLeague, raw: unknown): RealFeed | null {
  const r = raw as Raw
  if (!r || r.v !== 1 || r.league !== lg || !Number.isFinite(r.fetchedAt) || !Array.isArray(r.props)) return null
  const byKey = new Map<string, RealLine>()
  for (const p of r.props) {
    if (!Array.isArray(p) || p.length < 5 || !Number.isFinite(p[3])) continue
    const books: RealBook[] = []
    for (const b of p[4]) {
      const short = r.books[String(b[0])]
      if (!short || !Number.isFinite(b[1])) continue
      const rec: RealBook = { book: short, bookId: b[0], line: b[1], over: b[2], under: b[3], ageMin: b[4], dfs: DFS.has(short), overRef: b[5] ?? null, underRef: b[6] ?? null }
      if (Array.isArray(b[7]) && b[7].length) {
        rec.alts = b[7].filter((t: unknown) => Array.isArray(t) && Number.isFinite(t[0])).map((t: [number, number | null, number | null, number, number | string | null, number | string | null]) => ({
          book: short, bookId: b[0], line: t[0], over: t[1], under: t[2], ageMin: t[3], dfs: rec.dfs, overRef: t[4] ?? null, underRef: t[5] ?? null,
        }))
      }
      books.push(rec)
    }
    if (!books.length) continue
    books.sort((a, b) => (ORDER.indexOf(a.book) + 99) % 99 - (ORDER.indexOf(b.book) + 99) % 99)
    const line = modalMainLine(books) ?? p[3]
    byKey.set(realKey(p[0], p[1], p[2]), { line, books, fetchedAt: r.fetchedAt })
  }
  return { league: lg, fetchedAt: r.fetchedAt, byKey, games: new Set(Object.keys(r.games ?? {})) }
}

export function isFreshFeed(f: RealFeed | null | undefined, now = Date.now()): f is RealFeed {
  return !!(f && now - f.fetchedAt <= STALE_MS)
}

const feeds = new Map<RealLeague, RealFeed | null>()
const subs = new Set<() => void>()
const inflight = new Map<RealLeague, Promise<void>>()
const lastTry = new Map<RealLeague, number>()
const emit = () => subs.forEach(f => f())

function fromStorage(lg: RealLeague): RealFeed | null {
  try { const t = localStorage.getItem(LS(lg)); return t ? parseFeed(lg, JSON.parse(t)) : null } catch { return null }
}

function peek(lg: RealLeague): RealFeed | null {
  if (!feeds.has(lg)) feeds.set(lg, fromStorage(lg))
  return feeds.get(lg) ?? null
}

let tickTimer: ReturnType<typeof setInterval> | null = null
function subscribe(cb: () => void) {
  subs.add(cb)
  if (!tickTimer) {
    tickTimer = setInterval(() => {
      emit()
      for (const lg of feeds.keys()) {
        if (isFreshFeed(peek(lg))) continue
        if (Date.now() - (lastTry.get(lg) ?? 0) >= STALE_RETRY_MS) void loadReal(lg, true)
      }
    }, TICK_MS)
  }
  return () => {
    subs.delete(cb)
    if (!subs.size && tickTimer) { clearInterval(tickTimer); tickTimer = null }
  }
}

export function loadReal(lg: RealLeague, force = false): Promise<void> {
  if (!feeds.has(lg)) feeds.set(lg, fromStorage(lg))
  const cur = inflight.get(lg)
  if (cur) return cur
  if (!force && Date.now() - (lastTry.get(lg) ?? 0) < REFRESH_MS - 5000) return Promise.resolve()
  lastTry.set(lg, Date.now())
  const p = (async () => {
    try {
      const r = await fetch(`${LINES_API}/lines/${lg}.json`, { cache: 'no-store' })
      if (!r.ok) return
      const text = await r.text()
      const f = parseFeed(lg, JSON.parse(text))
      if (!f) return
      feeds.set(lg, f)
      try { localStorage.setItem(LS(lg), text) } catch { /* storage full: memory copy only */ }
      emit()
    } catch { /* offline or blocked: keep what we have */ } finally { inflight.delete(lg) }
  })()
  inflight.set(lg, p)
  return p
}

/** The league's real lines, refreshed every minute while mounted. Null when the feed is missing or older than 5 minutes. */
export function useRealLines(lg: RealLeague | null): RealFeed | null {
  const f = useSyncExternalStore(subscribe, () => (lg ? (isFreshFeed(peek(lg)) ? peek(lg) : null) : null))
  useEffect(() => {
    if (!lg) return
    loadReal(lg)
    const t = setInterval(() => loadReal(lg), REFRESH_MS)
    return () => clearInterval(t)
  }, [lg])
  return f
}

/** True when this league has a stored feed older than 5 minutes, so the props view can show a Lines updating notice. */
export function useLinesUpdating(lg: RealLeague | null): boolean {
  return useSyncExternalStore(subscribe, () => {
    if (!lg) return false
    const f = peek(lg)
    return !!(f && !isFreshFeed(f))
  })
}

export const realFor = (f: RealFeed | null | undefined, gameId: string, playerId: string, statId: string): RealLine | undefined => f?.byKey.get(realKey(gameId, playerId, statId))

/** Tap to book link for one side of one book, or null while PARTNER_CODE is unset */
export function linkFor(b: RealBook, side: 'over' | 'under'): string | null {
  if (!PARTNER_CODE) return null
  const ref = side === 'over' ? b.overRef : b.underRef
  if (ref === null) return null
  const base = typeof ref === 'number' ? `${DEEPLINK}${b.bookId}/${ref}/${b.line.toFixed(3)}` : ref
  if (!/^https:\/\/(www\.)?gambly\.com\//.test(base)) return null
  return `${base}${base.includes('?') ? '&' : '?'}utm_campaign=${encodeURIComponent(PARTNER_CODE)}`
}

export function agoLabel(ms: number, now = Date.now()): string {
  const m = Math.max(0, Math.floor((now - ms) / 60_000))
  return m < 1 ? 'updated just now' : m < 60 ? `updated ${m} min ago` : `updated ${Math.floor(m / 60)}h ${m % 60}m ago`
}

export const priceText = (p: number | null) => (p === null ? '' : p > 0 ? `+${p}` : String(p))

/** Label for a posted sportsbook line: the one book when only one has it, otherwise "Market line" */
export function marketLineLabel(real?: RealLine | null): string {
  if (!real) return 'Market line'
  const sb = real.books.filter(b => !b.dfs)
  const one = sb.length === 1 ? sb[0] : (sb.length === 0 && real.books.length === 1 ? real.books[0] : null)
  return one ? `${BOOK_NAME[one.book] ?? one.book} line` : 'Market line'
}
/** Footer on Research cards and player pages. A typed line, a posted book line, or the Off the Bench fallback (sim / L10). */
export function lineSrcLabel(src: string, real?: RealLine | null): string {
  if (src === 'user') return 'Your line'
  if (src === 'real' || src === 'book') return marketLineLabel(real)
  return 'OTB line'
}

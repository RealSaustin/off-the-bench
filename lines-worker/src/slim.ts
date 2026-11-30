/**
 * Unabated props board -> small Off the Bench feed.
 * Pure functions, no I/O, shared by the Worker and the box poller.
 * Nothing here invents data: events and players that do not match real ESPN games and our own
 * roster files are dropped and counted, never guessed.
 */

export type League = 'nba' | 'nfl' | 'cbb' | 'cfb'
export const LEAGUES: League[] = ['nba', 'nfl', 'cbb', 'cfb']
export const UA_LEAGUE: Record<League, string> = { nba: 'NBA', nfl: 'NFL', cbb: 'CBB', cfb: 'CFB' }

const HOOPS: Record<number, string> = { 73: 'pts', 77: 'reb', 70: 'ast', 69: '3pm', 76: 'pra', 75: 'pr', 74: 'pa', 78: 'ra' }
const FOOT: Record<number, string> = { 14: 'pyds', 65: 'ptd', 12: 'ryds', 68: 'scrim', 16: 'ryd', 15: 'rec', 216: 'tds', 57: 'dtk', 60: 'kpts' }
/** Unabated bet type id -> our prop stat id (research ids used by the Props page) */
export const STAT_MAP: Record<League, Record<number, string>> = { nba: HOOPS, cbb: HOOPS, nfl: FOOT, cfb: FOOT }
export const betTypeQuery = (lg: League) => Object.keys(STAT_MAP[lg]).map(id => `betTypeId=${id}`).join('&')

export type BookKind = 'sb' | 'dfs' | 'ex'
/** Books we keep, by Unabated market source id. Sportsbooks have two sided prices; DFS apps are a line with a flat price;
 *  exchanges and prediction markets (kind 'ex') are sharp but can post odd lines, so they never vote in the first-pass
 *  sportsbook consensus — only in pickModalLine's existing all-lines fallback. */
export const BOOKS: Record<number, { short: string; name: string; kind: BookKind }> = {
  1: { short: 'DK', name: 'DraftKings', kind: 'sb' },
  2: { short: 'FD', name: 'FanDuel', kind: 'sb' },
  4: { short: 'MGM', name: 'BetMGM', kind: 'sb' },
  20: { short: 'CZR', name: 'Caesars', kind: 'sb' },
  86: { short: 'FAN', name: 'Fanatics', kind: 'sb' },
  36: { short: 'SCR', name: 'theScore', kind: 'sb' },
  72: { short: 'PP', name: 'PrizePicks', kind: 'dfs' },
  73: { short: 'UD', name: 'Underdog', kind: 'dfs' },
  84: { short: 'P6', name: 'Pick6', kind: 'dfs' },
  66: { short: 'PRX', name: 'Prophet Exchange', kind: 'ex' },
  89: { short: 'NOV', name: 'Novig', kind: 'ex' },
  105: { short: 'KAL', name: 'Kalshi', kind: 'ex' },
  111: { short: 'PLY', name: 'Polymarket', kind: 'ex' },
  121: { short: 'UDP', name: 'Underdog Prediction Market', kind: 'ex' },
}
/** Lines older than this are dropped. Unabated marks availability per line; unchanged lines stay valid for hours. */
export const MAX_LINE_AGE_MS = 36 * 3600_000
const DEEPLINK_BASE = 'https://www.gambly.com/deeplink/odds/'

export interface EspnSide { abbr: string; names: string[] }
export interface EspnGame { id: string; start: string; home: EspnSide; away: EspnSide }
export interface RosterPlayer { id: string; name: string; team: string }
export interface UaTeam { id: number; name: string }
export interface UaPerson { id: number; firstName?: string; lastName?: string }

/** [bookId, line, overPrice|null, underPrice|null, ageMinutes, overLink, underLink]. A link is a market line id when the
 *  returned URL is exactly the standard path for that id and points, else the full returned URL, else null. */
/** Optional 8th slot: other live pick'em payout tiers (demons, goblins, higher/lower). Old clients ignore it. */
export type FeedTier = [number, number | null, number | null, number, number | string | null, number | string | null]
export type FeedBook = [number, number, number | null, number | null, number, number | string | null, number | string | null, FeedTier[]?]
/** [espnGameId, ourPlayerId, statId, consensusLine, books] */
export type FeedProp = [string, string, string, number, FeedBook[]]
export interface FeedStats {
  events: number; eventsMatched: number; unmatchedEvents: string[]
  players: number; playersMatched: number; unmatchedPlayers: number
  rows: number; lines: number
  dropped: Record<string, number>
  /** Props kept from the previous feed after Unabated took the game off the pregame board (closing lines). */
  carried?: number
}
export interface Feed {
  v: 1
  league: League
  fetchedAt: number
  sourceUpdated: number | null
  books: Record<string, string>
  games: Record<string, number>
  props: FeedProp[]
  stats: FeedStats
}

// ---------- names ----------
export function normName(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[.'’`]/g, '').replace(/&/g, ' ').replace(/-/g, ' ')
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
}

const TEAM_SUBS: [RegExp, string][] = [
  [/\((fl|florida)\)/g, ' '], [/\bst\b/g, 'state'],
  [/\bbrigham young\b/g, 'byu'], [/\bconnecticut\b/g, 'uconn'], [/\bmassachusetts\b/g, 'umass'],
  [/\bnorth carolina state\b/g, 'nc state'], [/\blouisiana lafayette\b/g, 'louisiana'], [/\blouisiana monroe\b/g, 'ul monroe'],
  [/\bflorida international\b/g, 'fiu'], [/\bsam houston state\b/g, 'sam houston'], [/\bsouthern mississippi\b/g, 'southern miss'],
  [/\bmiami ohio\b/g, 'miami oh'], [/\bfightin\b/g, 'fighting'], [/\bhawaii\b/g, 'hawai i'],
]
export function normTeam(s: string): string {
  let t = ' ' + normName(s.replace(/\(([^)]*)\)/g, ' ($1) ')) + ' '
  t = t.replace(/[()]/g, ' ')
  for (const [re, to] of TEAM_SUBS) t = t.replace(re, to)
  return t.replace(/\s+/g, ' ').trim()
}
const tokenKey = (s: string) => normTeam(s).split(' ').filter(Boolean).sort().join(' ')

/** Names Unabated gives a side: its team record name, and the name inside the event title. */
export function eventSideNames(eventName: string): [string, string] | null {
  const parts = eventName.split(' @ ')
  if (parts.length !== 2) return null
  const clean = (x: string) => x.replace(/\s+-\s+\S+$/, '').replace(/\s+[A-Z0-9&]{2,5}$/, '').trim()
  return [clean(parts[0]), clean(parts[1])]
}

/** 2 = same name (in any word order), 1 = same mascot and a shared place word, 0 = no match */
export function sideScore(ua: string[], es: EspnSide): number {
  const eKeys = new Set(es.names.map(tokenKey))
  const uKeys = ua.filter(Boolean).map(tokenKey)
  if (uKeys.some(k => k && eKeys.has(k))) return 2
  const full = normTeam(es.names[0] ?? '').split(' ')
  const mascot = full[full.length - 1]
  const place = new Set(normTeam(es.names[1] ?? '').split(' ').filter(w => w.length > 2))
  for (const u of ua) {
    const toks = new Set(normTeam(u).split(' '))
    if (mascot && toks.has(mascot) && [...place].some(w => toks.has(w))) return 1
  }
  return 0
}

export interface UaEventRef { eventId: number; eventName: string; eventStart: string; awayTeamId?: number; homeTeamId?: number }
/** The ESPN game for an Unabated event: start within 45 minutes and both sides named alike, one of them exactly. Unique best only. */
export function matchEvent(ev: UaEventRef, games: EspnGame[], teams: Map<number, string>): EspnGame | null {
  const fromTitle = eventSideNames(ev.eventName)
  const awayN = [ev.awayTeamId !== undefined ? teams.get(ev.awayTeamId) ?? '' : '', fromTitle?.[0] ?? '']
  const homeN = [ev.homeTeamId !== undefined ? teams.get(ev.homeTeamId) ?? '' : '', fromTitle?.[1] ?? '']
  const t = Date.parse(ev.eventStart)
  let best: EspnGame | null = null, bestScore = 0, tie = false
  for (const g of games) {
    if (Math.abs(Date.parse(g.start) - t) > 45 * 60_000) continue
    const a = sideScore(awayN, g.away), h = sideScore(homeN, g.home)
    const sa = sideScore(awayN, g.home), sh = sideScore(homeN, g.away) // neutral sites can list sides the other way
    const s = Math.max(a && h ? a + h : 0, sa && sh ? sa + sh : 0)
    if (s < 3) continue
    if (s > bestScore) { best = g; bestScore = s; tie = false } else if (s === bestScore) tie = true
  }
  return tie ? null : best
}

// ---------- board ----------
interface UaLine { marketSourceId: number; marketLineId?: number; points?: number | null; price?: number | null; sourcePrice?: number | null; sourceFormat?: number | null; statusId?: number; disabled?: boolean; modifiedOn?: string; deepLink?: string; alternateLines?: UaLine[] }
interface UaSide { sideIndex: number; personId?: number; marketSourceLines?: Record<string, UaLine> }
interface UaGroup { eventId: number; eventName: string; eventStart: string; isLive?: boolean; statusId?: number; betTypeId: number; betSubType?: string | null; eventTeams?: Record<string, { teamId: number; sideIndex: number }>; sides?: Record<string, UaSide> }
interface UaPeriod { periodTypeId?: number; pregame?: Record<string, UaGroup>; live?: Record<string, UaGroup> }
export interface UaBoard { success?: boolean; data?: { lastUpdated?: number; odds?: Record<string, { periodTypes?: Record<string, UaPeriod> }> } }

function linkRef(l: UaLine, points: number): number | string | null {
  if (!l.deepLink) return null
  if (l.marketLineId !== undefined && l.deepLink === `${DEEPLINK_BASE}${l.marketSourceId}/${l.marketLineId}/${points.toFixed(3)}`) return l.marketLineId
  return l.deepLink
}
export const linkUrl = (bookId: number, ref: number | string | null, points: number): string | null =>
  ref === null ? null : typeof ref === 'number' ? `${DEEPLINK_BASE}${bookId}/${ref}/${points.toFixed(3)}` : ref

/** Unique mode, or null when two or more numbers share the top count. Same rule as src/odds/realOdds.ts. */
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
/** Unique sportsbook mode, else every posted main line votes; a remaining tie leans toward the median, not the soft outlier. */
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
function consensus(books: FeedBook[]): number {
  const sb = books.filter(b => BOOKS[b[0]]?.kind === 'sb' && Number.isFinite(b[1])).map(b => b[1])
  const all = books.filter(b => Number.isFinite(b[1])).map(b => b[1])
  return pickModalLine(sb, all) ?? all[0] ?? sb[0]
}

/** One quoted side of one book in a main (non alt) group, before the book's main number is chosen */
interface Cand { side: 0 | 1; pts: number; price: number | null; ageMin: number; ref: number | string | null }
/** Valid American odds we are willing to show. Drops missing, zero, probability-looking (0, 1), and extreme longshots. */
export const isAmericanPrice = (p: unknown): p is number =>
  typeof p === 'number' && Number.isFinite(p) && p !== 0 && Math.abs(p) < 5000 && !(p > 0 && p < 1)

/**
 * American price from an Unabated line. Never invents a number:
 *   sourceFormat 1 (or missing): `price` is already American, and sourcePrice matches it.
 *   sourceFormat 4 (Kalshi): `sourcePrice` is a 0-1 probability, but Unabated still sends the American equivalent in `price`.
 * Prefer the provided American `price`. Only convert a format-4 probability when no American price is present.
 */
export function americanPrice(price?: number | null, sourcePrice?: number | null, sourceFormat?: number | null): number | null {
  if (isAmericanPrice(price)) return price
  if (sourceFormat === 4 && typeof sourcePrice === 'number' && Number.isFinite(sourcePrice) && sourcePrice > 0 && sourcePrice < 1) {
    const a = sourcePrice >= 0.5 ? -Math.round(sourcePrice / (1 - sourcePrice) * 100) : Math.round((1 - sourcePrice) / sourcePrice * 100)
    return isAmericanPrice(a) ? a : null
  }
  return null
}

/** Distance of an American price from even money in implied probability (0 = +100/-100). Unknown prices count as even. */
export const offEven = (p: number | null): number => (p === null || !Number.isFinite(p) || p === 0 ? 0 : Math.abs((p < 0 ? -p / (-p + 100) : 100 / (p + 100)) - 0.5))
/** A book's main number when its sides disagree (main-lines-2026-11-27): Unabated has no main or primary flag, so keep the number
 *  quoted on both sides, else the one whose price is closest to even. Other numbers are alts and are dropped and counted. */
export function pickMain(bookId: number, cands: Cand[], drop: (k: string, n?: number) => void): FeedBook {
  const byPts = new Map<number, Cand[]>()
  for (const c of cands) { const a = byPts.get(c.pts) ?? []; a.push(c); byPts.set(c.pts, a) }
  let best: Cand[] = []
  let bestKey = [-1, Infinity]
  for (const cs of byPts.values()) {
    const sides = new Set(cs.map(c => c.side)).size
    const even = Math.min(...cs.map(c => offEven(c.price)))
    if (sides > bestKey[0] || (sides === bestKey[0] && even < bestKey[1])) { best = cs; bestKey = [sides, even] }
  }
  if (byPts.size > 1) drop('altSide', byPts.size - 1)
  const o = best.find(c => c.side === 0), u = best.find(c => c.side === 1)
  return [bookId, best[0].pts, o?.price ?? null, u?.price ?? null, Math.min(...best.map(c => c.ageMin)), o?.ref ?? null, u?.ref ?? null]
}

/**
 * Standard even-payout American prices, from the Unabated feed's dominant quote and the apps' usual 1x pick:
 *   PrizePicks -118, Underdog -122, Pick6 -125.
 * A side is standard when its implied chance is within 3 percentage points of that price (~PP -105 to -133).
 * Official sources do not publish a fixed Demon/Goblin or complete Underdog 0.7x/1.5x price map; Unabated line
 * objects also have no multiplier field (sourcePrice mirrors price). Adjusted tiers are other live numbers for
 * the same book, often in alternateLines.
 */
export const PICKEM_STANDARD_PRICE: Record<number, number> = { 72: -118, 73: -122, 84: -125 }
export const PICKEM_BAND = 0.03
export const impliedAm = (p: number) => (p < 0 ? -p / (-p + 100) : 100 / (p + 100))
export function isStandardPrice(bookId: number, price: number | null | undefined): boolean {
  if (price == null || !Number.isFinite(price) || Math.abs(price) >= 5000) return false
  const std = PICKEM_STANDARD_PRICE[bookId] ?? -118
  return Math.abs(impliedAm(price) - impliedAm(std)) <= PICKEM_BAND
}
const numberIsStandard = (bookId: number, cs: Cand[]) => cs.some(c => isStandardPrice(bookId, c.price))
const toBook = (bookId: number, cs: Cand[], tiers?: FeedTier[]): FeedBook => {
  const o = cs.find(c => c.side === 0), u = cs.find(c => c.side === 1)
  const base: FeedBook = [bookId, cs[0].pts, o?.price ?? null, u?.price ?? null, Math.min(...cs.map(c => c.ageMin)), o?.ref ?? null, u?.ref ?? null]
  if (tiers && tiers.length) base[7] = tiers
  return base
}
/** Sportsbook: one main number. Pick'em: the standard even-payout number when one exists, other live tiers in slot 8. */
export function packBook(bookId: number, cands: Cand[], drop: (k: string, n?: number) => void): FeedBook {
  if (BOOKS[bookId]?.kind !== 'dfs') return pickMain(bookId, cands, drop)
  const byPts = new Map<number, Cand[]>()
  for (const c of cands) {
    if (c.price != null && Math.abs(c.price) >= 5000) continue
    const a = byPts.get(c.pts) ?? []
    a.push(c)
    byPts.set(c.pts, a)
  }
  if (!byPts.size) return pickMain(bookId, cands, drop)
  const std = PICKEM_STANDARD_PRICE[bookId] ?? -118
  const nums = [...byPts.values()].map(cs => ({
    cs,
    std: numberIsStandard(bookId, cs),
    dist: Math.min(...cs.map(c => (c.price == null || !Number.isFinite(c.price) ? 9 : Math.abs(impliedAm(c.price) - impliedAm(std))))),
  }))
  nums.sort((a, b) => Number(b.std) - Number(a.std) || a.dist - b.dist)
  const tiers: FeedTier[] = nums.slice(1).map(n => {
    const o = n.cs.find(c => c.side === 0), u = n.cs.find(c => c.side === 1)
    return [n.cs[0].pts, o?.price ?? null, u?.price ?? null, Math.min(...n.cs.map(c => c.ageMin)), o?.ref ?? null, u?.ref ?? null]
  })
  return toBook(bookId, nums[0].cs, tiers)
}
/** A juiced price on a number nobody else has: an alt ladder rung sitting in a book's main slot (Fanatics 10.5 at +120/-165 when
 *  every other book is on 7.5 near -110, or an Underdog boosted 3.5 at +761). */
const ALT_DOG = 115, ALT_FAV = -155
/** Pick'em apps price tiers flat (Pick6 -125 / -161, PrizePicks -118), so only a far off price marks an alt there */
const DFS_DOG = 150, DFS_FAV = -200
const juiced = (b: FeedBook) => {
  const [dog, fav] = BOOKS[b[0]]?.kind === 'dfs' ? [DFS_DOG, DFS_FAV] : [ALT_DOG, ALT_FAV]
  return [b[2], b[3]].some(p => p !== null && (p >= dog || p <= fav))
}
/** A sportsbook two or more points off the consensus with a clear lean (-140 / +105 or worse): an alt rung, not a main line
 *  (Fanatics posts 10.5 at -150 / +110 on receivers every other book has at 8.5) */
const farAndLeaning = (b: FeedBook, cons: number) => (BOOKS[b[0]]?.kind === 'sb' || BOOKS[b[0]]?.kind === 'ex') && Math.abs(b[1] - cons) >= 1.5 && [b[2], b[3]].some(p => p !== null && (p >= 105 || p <= -140))
/** Drops off-market alt numbers: a book whose number differs from the consensus of at least two other books and is juiced */
export function mainOnly(books: FeedBook[], drop: (k: string, n?: number) => void): FeedBook[] {
  // Repeat until stable: dropping one alt can move the consensus the next one is judged against
  for (let pass = 0; pass < 4; pass++) {
    const keep = books.filter(b => {
      const others = books.filter(x => x !== b)
      if (others.length < 2) return true
      const c = consensus(others)
      // Pick'em juiced numbers are payout tiers (goblins, higher/lower), not sportsbook alts. Keep them.
      if (BOOKS[b[0]]?.kind === 'dfs') return true
      return c === b[1] || !(juiced(b) || farAndLeaning(b, c))
    })
    if (keep.length === books.length) break
    drop('altLine', books.length - keep.length)
    books = keep
  }
  return books
}

export interface SlimInput {
  league: League
  board: UaBoard
  teams: Map<number, string>
  people: Map<number, UaPerson>
  games: EspnGame[]
  roster: RosterPlayer[]
  now: number
}

export function slimBoard(o: SlimInput): Feed {
  const stats: FeedStats = { events: 0, eventsMatched: 0, unmatchedEvents: [], players: 0, playersMatched: 0, unmatchedPlayers: 0, rows: 0, lines: 0, dropped: {} }
  const drop = (k: string, n = 1) => { stats.dropped[k] = (stats.dropped[k] ?? 0) + n }
  const statOf = STAT_MAP[o.league]
  const evCache = new Map<number, EspnGame | null>()
  const byTeam = new Map<string, Map<string, string[]>>()
  for (const p of o.roster) {
    let m = byTeam.get(p.team); if (!m) byTeam.set(p.team, (m = new Map()))
    const k = normName(p.name); const a = m.get(k) ?? []; if (!a.includes(p.id)) a.push(p.id); m.set(k, a)
  }
  const playerCache = new Map<string, string | null>()
  const seenPlayers = new Set<number>()
  const rows = new Map<string, { g: string; p: string; s: string; cands: Map<number, Cand[]> }>()

  for (const lg of Object.values(o.board.data?.odds ?? {})) {
    for (const per of Object.values(lg.periodTypes ?? {})) {
      if (per.periodTypeId !== 1) continue
      // Full-game pregame-bucket markets only. After kickoff Unabated marks the
      // group isLive / statusId 2 and each quote statusId 2, but keeps the last
      // pregame points. Those are closing lines; the live bucket is in-play and
      // is not used (numbers move mid-game). Disabled or statusId 3 quotes stay dropped.
      for (const grp of Object.values(per.pregame ?? {})) {
        const stat = statOf[grp.betTypeId]
        if (!stat) { drop('market'); continue }
        if (grp.betSubType) continue // alt ladders, not the main line
        if (!evCache.has(grp.eventId)) {
          stats.events++
          const teamsBySide: Record<number, number> = {}
          for (const t of Object.values(grp.eventTeams ?? {})) teamsBySide[t.sideIndex] = t.teamId
          const g = matchEvent({ eventId: grp.eventId, eventName: grp.eventName, eventStart: grp.eventStart, awayTeamId: teamsBySide[0], homeTeamId: teamsBySide[1] }, o.games, o.teams)
          evCache.set(grp.eventId, g)
          if (g) stats.eventsMatched++; else stats.unmatchedEvents.push(`${grp.eventName} ${grp.eventStart}`)
        }
        const g = evCache.get(grp.eventId)
        if (!g) { drop('event'); continue }
        for (const side of Object.values(grp.sides ?? {})) {
          if (side.personId === undefined) { drop('noPerson'); continue }
          const ck = `${g.id}|${side.personId}`
          if (!playerCache.has(ck)) {
            if (!seenPlayers.has(side.personId)) { seenPlayers.add(side.personId); stats.players++ }
            const per2 = o.people.get(side.personId)
            let id: string | null = null
            if (per2 && (per2.firstName || per2.lastName)) {
              const k = normName(`${per2.firstName ?? ''} ${per2.lastName ?? ''}`)
              const hits = [...(byTeam.get(g.home.abbr)?.get(k) ?? []), ...(byTeam.get(g.away.abbr)?.get(k) ?? [])]
              id = hits.length === 1 ? hits[0] : null
            }
            playerCache.set(ck, id)
          }
          const pid = playerCache.get(ck)
          if (!pid) { drop('player'); continue }
          if (side.sideIndex !== 0 && side.sideIndex !== 1) { drop('side'); continue }
          const rk = `${g.id}|${pid}|${stat}`
          let row = rows.get(rk); if (!row) rows.set(rk, (row = { g: g.id, p: pid, s: stat, cands: new Map() }))
          for (const l of Object.values(side.marketSourceLines ?? {})) {
            if (!BOOKS[l.marketSourceId]) { drop('book'); continue }
            // 1 = still open. 2 = taken off the board after kickoff, last pregame quote kept.
            if (l.disabled || (l.statusId !== 1 && l.statusId !== 2)) { drop('unavailable'); continue }
            const pts = l.points ?? (stat === 'tds' ? 0.5 : null)
            if (pts === null || pts === undefined || !Number.isFinite(pts)) { drop('noPoints'); continue }
            const mod = l.modifiedOn ? Date.parse(l.modifiedOn) : NaN
            const age = Number.isFinite(mod) ? Math.max(0, o.now - mod) : Infinity
            if (age > MAX_LINE_AGE_MS) { drop('stale'); continue }
            const price = americanPrice(l.price, l.sourcePrice, l.sourceFormat)
            const ageMin = Math.round(age / 60_000)
            const c = row.cands.get(l.marketSourceId) ?? []
            c.push({ side: side.sideIndex as 0 | 1, pts, price, ageMin, ref: linkRef(l, pts) })
            if (BOOKS[l.marketSourceId]?.kind === 'dfs') {
              // Keep short official-style payout tiers in alternateLines (a Demon/Goblin or a higher/lower stop).
              // Skip long ladders (5+ rungs is a sportsbook-style alt board, not an app modifier).
              const liveAlts = (l.alternateLines ?? []).filter(a => a.statusId === 1 && !a.disabled && typeof a.points === 'number' && Number.isFinite(a.points) && a.points !== pts && typeof a.price === 'number' && Number.isFinite(a.price) && Math.abs(a.price) < 400)
              const altPts = new Set(liveAlts.map(a => a.points as number))
              if (altPts.size && altPts.size <= 6) {
                for (const a of liveAlts) {
                  const apts = a.points as number
                  const amod = a.modifiedOn ? Date.parse(a.modifiedOn) : NaN
                  const aage = Number.isFinite(amod) ? Math.max(0, o.now - amod) : age
                  if (aage > MAX_LINE_AGE_MS) { drop('stale'); continue }
                  c.push({ side: side.sideIndex as 0 | 1, pts: apts, price: a.price as number, ageMin: Math.round(aage / 60_000), ref: linkRef(a, apts) })
                }
              } else if (altPts.size > 6) drop('dfsLadder', altPts.size)
            }
            row.cands.set(l.marketSourceId, c)
          }
        }
      }
    }
  }
  const matchedPlayers = new Set<string>()
  const props: FeedProp[] = []
  for (const r of rows.values()) {
    const books = mainOnly([...r.cands.entries()].map(([id, c]) => packBook(id, c, drop)), drop).sort((a, b) => Number(a[0]) - Number(b[0]))
    if (!books.length) continue
    matchedPlayers.add(r.p)
    stats.lines += books.length
    props.push([r.g, r.p, r.s, consensus(books), books])
  }
  stats.rows = props.length
  stats.playersMatched = new Set([...playerCache.entries()].filter(([, v]) => v).map(([k]) => k.split('|')[1])).size
  stats.unmatchedPlayers = Math.max(0, stats.players - stats.playersMatched)
  stats.unmatchedEvents = stats.unmatchedEvents.slice(0, 40)
  const games: Record<string, number> = {}
  for (const [ev, g] of evCache) if (g) games[g.id] = ev
  const books: Record<string, string> = {}
  for (const [id, b] of Object.entries(BOOKS)) books[id] = b.short
  return { v: 1, league: o.league, fetchedAt: o.now, sourceUpdated: o.board.data?.lastUpdated ?? null, books, games, props, stats }
}

/**
 * Keep the last available full-game lines when a later board no longer has that
 * player-stat (the game went live or Unabated took the event down). Ages are
 * advanced by the time since the previous feed; lines older than MAX_LINE_AGE_MS
 * are not carried. Fresh quotes from `next` always win. Does not invent lines.
 */
export function mergeClosing(prev: Feed | null | undefined, next: Feed, now = next.fetchedAt): Feed {
  if (!prev || prev.v !== 1 || prev.league !== next.league || !Array.isArray(prev.props)) return next
  const have = new Set(next.props.map(p => `${p[0]}|${p[1]}|${p[2]}`))
  const maxAgeMin = MAX_LINE_AGE_MS / 60_000
  const elapsedMin = Math.max(0, Math.round((now - prev.fetchedAt) / 60_000))
  const carried: FeedProp[] = []
  const games = { ...next.games }
  for (const p of prev.props) {
    if (have.has(`${p[0]}|${p[1]}|${p[2]}`)) continue
    const books: FeedBook[] = []
    for (const b of p[4] ?? []) {
      const age = (b[4] ?? 0) + elapsedMin
      if (age > maxAgeMin) continue
      const copy: FeedBook = [b[0], b[1], b[2], b[3], age, b[5], b[6]]
      if (b[7]?.length) copy[7] = b[7].map(t => [t[0], t[1], t[2], (t[3] ?? 0) + elapsedMin, t[4], t[5]] as FeedTier).filter(t => t[3] <= maxAgeMin)
      books.push(copy)
    }
    if (!books.length) continue
    carried.push([p[0], p[1], p[2], p[3], books])
    if (games[p[0]] === undefined) games[p[0]] = prev.games[p[0]] ?? 0
    have.add(`${p[0]}|${p[1]}|${p[2]}`)
  }
  if (!carried.length) return next
  const props = [...next.props, ...carried]
  const lines = next.stats.lines + carried.reduce((n, p) => n + p[4].length, 0)
  return { ...next, games, props, stats: { ...next.stats, rows: props.length, lines, carried: carried.length } }
}

/** Shape check for the Worker before it stores a feed */
export function validFeed(x: unknown, league: League): x is Feed {
  const f = x as Feed
  return !!f && f.v === 1 && f.league === league && typeof f.fetchedAt === 'number' && Array.isArray(f.props) && f.props.every(p => Array.isArray(p) && p.length === 5 && Array.isArray(p[4]))
}

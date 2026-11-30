/**
 * Prop edge math for the Edges board, per audits/edgeboard-2026-11-27/research.md section 7. Pure: no React, no fetches.
 *
 * Target driven: the user picks one target (PrizePicks, Underdog, Pick6 or a sportsbook). Every row is one player and stat with
 * that target's line.
 *
 * Market line: mode of the reference sportsbooks' lines (DK, FD, MGM, CZR, FAN, SCR), the target left out when it is one of them;
 *   a tie takes the median of the tied numbers. Pick'em apps and prediction markets never count toward it.
 * Market hit %: prefer reference books (not the target) with a two-way price at the target's exact number. Each is
 *   devigged multiplicatively, pOver = q(over) / (q(over) + q(under)), q = implied probability; the median is the hit %.
 *   It needs at least `minPoints` such books (default 2). This is the same for every target: PrizePicks, Underdog,
 *   Pick6, and each sportsbook (DK, FD, MGM, CZR, FAN, SCR). The target book is always left out of the fair value,
 *   including when the target is a sportsbook: the hit % is the other books' no-vig chance at that book's number.
 *   When no exact books reach minPoints, a nearby two-way book can be shifted onto the target number with the
 *   market's distribution (Poisson for low-count stats, a normal for yards and points; see hitShift.ts). That
 *   estimate is labeled (~) and still needs `minPoints` books. A single exact or nearby book is used only when
 *   minPoints is 1, and is labeled as lower confidence. Gaps beyond the market cap, or one-sided quotes, never
 *   get a made-up chance. Sportsbook edge is graded against that book's own price (decimal odds x hit % - 1).
 * Mkt edge: pick'em target, hit % minus the entry's break-even (percentage points). Sportsbook target, expected value of its own
 *   price: decimal odds x hit % - 1. Pick6 has no official payout table on file, so it gets a hit % but no edge.
 * OTB edge: the calibrated Off the Bench sim chance at the target's number, measured the same way. Never mixed into the market.
 * Modified payouts: each pick'em app's standard even-payout (1x) quote is PP -118, UD -122, Pick6 -125. A side is standard
 *   when its implied chance is within 3 percentage points of that price. Other live numbers for the same book (Unabated
 *   alternateLines, or a main slot far off even) are adjusted tiers: PrizePicks Demon/Goblin, Underdog or Pick6 higher/lower.
 *   The board hides them until Show adjusted payouts is on. Unabated has no multiplier field, and official help does not
 *   publish a fixed Demon/Goblin or complete UD 0.7x/1.5x table (PP Help, 19 Oct 2026; UD Help, 25 Sep 2026; Pick6 is
 *   peer-to-peer). When the feed quotes an American price off the standard band, the pick is graded against that price's
 *   implied chance (data, not an invented multiplier) so a good higher-payout pick can read green. When the payout is
 *   unknown (a PrizePicks alt still priced at -118, or Pick6 standard with no official table), Edge is a dot and there is no colour.
 * Break-evens on standard rows: solved from the official standard payout tables (PrizePicks help, 19 Oct 2026; Underdog help,
 *   25 Sep 2026), independent legs. Pick6 standard has no official table on file.
 */
import type { RealBook, RealFeed } from './realOdds'
import { hitPctText, maxGap, shiftOver, type HitSrc } from './hitShift'
export { hitPctText, type HitSrc } from './hitShift'

export type Side = 'over' | 'under'
export const REF_BOOKS = ['DK', 'FD', 'MGM', 'CZR', 'FAN', 'SCR']
/** Sportsbook targets hide favorites juicier than this by default (existing shortest-price filter). -200 itself is still shown. */
export const SPORTSBOOK_MIN_ODDS = -200
export type BoardPref = { sort: 'mkt' | 'otb' | 'diff' | 'start' | 'hit' | 'line' | 'player' | 'stat' | 'age'; dir: 'desc' | 'asc'; bookSort: string | null; minOdds: number | null; maxOdds: number | null }
export const PICKEM = new Set(['PP', 'UD', 'P6'])
/** First-visit defaults for a target: Edge descending. Sportsbooks also start at shortest price -200; pick'em apps do not filter on odds. */
export function defaultBoardPref(target: string): BoardPref {
  // Sportsbooks and exchanges (not pick'em apps): start at the short-price floor. Exchanges stay out of REF_BOOKS so they
  // do not set the market line or the no-vig hit %, but EV at an exchange target still uses that book's own price.
  const sports = !PICKEM.has(target)
  return { sort: 'mkt', dir: 'desc', bookSort: null, minOdds: sports ? SPORTSBOOK_MIN_ODDS : null, maxOdds: null }
}
/** Lines whose own last change is older than this are hidden unless the user shows old lines */
export const STALE_MIN = 180
/** Standard even-payout (1x) American prices, from the Unabated feed's dominant quote and each app's usual flat pick */
export const PICKEM_STANDARD: Record<string, number> = { PP: -118, UD: -122, P6: -125 }
/** A side is standard when its implied chance is within this many probability points of the app's standard price */
export const PICKEM_BAND = 0.03

export const implied = (am: number) => (am < 0 ? -am / (-am + 100) : 100 / (am + 100))
export const isStandardPrice = (book: string, price: number | null | undefined) =>
  price != null && Number.isFinite(price) && Math.abs(implied(price) - implied(PICKEM_STANDARD[book] ?? -118)) <= PICKEM_BAND
export type PayoutTag = 'demon' | 'goblin' | 'higher' | 'lower'
/** PrizePicks: Demon = harder than the standard number, Goblin = easier. Other apps: Higher / Lower payout vs the even line. */
export function payoutTag(book: string, side: Side, line: number, price: number | null, standardLine: number | null): PayoutTag {
  if (book === 'PP' && standardLine != null && line !== standardLine) {
    const harder = side === 'over' ? line > standardLine : line < standardLine
    return harder ? 'demon' : 'goblin'
  }
  const std = PICKEM_STANDARD[book] ?? -118
  if (price != null && Number.isFinite(price) && implied(price) < implied(std) - 1e-9) return 'higher'
  return 'lower'
}
export const decimal = (am: number) => (am < 0 ? 1 + 100 / -am : 1 + am / 100)
/** Multiplicative devig of a two-way price: the over's fair chance */
export function noVig(over: number, under: number): number { const a = implied(over), b = implied(under); return a / (a + b) }
export function median(v: number[]): number { const s = [...v].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2 }

// ---- Pick'em entries, official standard payouts (multipliers include the stake). Index = number of misses.
export type App = 'PP' | 'UD'
export type EntryKind = 'power' | 'flex'
export interface Entry { app: App; kind: EntryKind; n: number }
export const PAYOUTS: Record<App, Record<EntryKind, Record<number, number[]>>> = {
  PP: {
    power: { 2: [3], 3: [6], 4: [10], 5: [20], 6: [37.5] },
    flex: { 2: [2, 0.5], 3: [3, 1], 4: [6, 1.5], 5: [10, 2, 0.4], 6: [25, 2, 0.4] },
  },
  UD: {
    power: { 2: [3.5], 3: [6.5], 4: [12], 5: [20], 6: [35], 7: [65], 8: [120] },
    flex: { 3: [3.25, 1.09], 4: [6, 1.4], 5: [10, 2.5], 6: [25, 2.6, 0.25], 7: [40, 2.75, 0.5], 8: [80, 3, 1] },
  },
}
export const KIND_LABEL: Record<App, Record<EntryKind, string>> = { PP: { power: 'Power', flex: 'Flex' }, UD: { power: 'Standard', flex: 'Flex' } }
export const DEFAULT_ENTRY: Record<App, Entry> = { PP: { app: 'PP', kind: 'flex', n: 6 }, UD: { app: 'UD', kind: 'power', n: 3 } }
export const entryLabel = (e: Entry) => `${e.n}-pick ${KIND_LABEL[e.app][e.kind]}`

/** Chance of each number of misses for legs with these hit chances (independent) */
export function missDist(ps: number[]): number[] {
  let d = [1]
  for (const p of ps) { const n = new Array(d.length + 1).fill(0); d.forEach((x, k) => { n[k] += x * p; n[k + 1] += x * (1 - p) }); d = n }
  return d
}
/** Expected return per 1 staked, minus the stake */
export function entryEV(e: Entry, ps: number[]): number | null {
  const pay = PAYOUTS[e.app][e.kind][ps.length]
  if (!pay) return null
  const d = missDist(ps)
  return pay.reduce((s, m, k) => s + m * (d[k] ?? 0), 0) - 1
}
/** Per pick break-even of an entry with every leg at the same chance */
export function entryBreakEven(e: Entry): number | null {
  if (!PAYOUTS[e.app][e.kind][e.n]) return null
  let lo = 0.3, hi = 0.95
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if ((entryEV(e, new Array(e.n).fill(m)) ?? -1) < 0) lo = m; else hi = m }
  return (lo + hi) / 2
}
export const legalCounts = (app: App, kind: EntryKind) => Object.keys(PAYOUTS[app][kind]).map(Number)

// ---- Board rows
export interface EdgeBook extends RealBook { stale: boolean; age: number; inMarket: boolean; exact: boolean }
export interface TargetRow {
  key: string; gameId: string; playerId: string; stat: string
  target: EdgeBook
  side: Side
  marketLine: number | null
  /** Reference books behind the market line */
  mktBooks: number
  /** Target minus market, signed so a positive number favours the recommended side */
  diff: number | null
  /** Reference books behind the hit % (exact two-way books, or nearby books when the hit is estimated) */
  points: number
  hit: number | null
  /** How the hit % was formed: exact 2+ books, a single book, or a nearby-number estimate. Null when there is no hit %. */
  hitSrc: HitSrc | null
  be: number | null
  /** Pick'em: hit - break-even (probability points). Sportsbook: EV of the target's price. */
  mktEdge: number | null
  otbProj: number | null; otbP: number | null; otbEdge: number | null
  /** The app quotes a payout-modified tier on this side (demon, goblin, higher, lower), not the standard even line */
  modified: boolean
  /** Set when modified: Demon / Goblin (PrizePicks) or Higher / Lower payout (other apps) */
  tag?: PayoutTag
  /** True when the break-even came from the feed's own American price, not an official entry table */
  priceBe?: boolean
  /** Minutes since the newest line on the row changed */
  updated: number
  books: EdgeBook[]
}
export interface BoardOpts {
  target: string; now: number; showStale?: boolean; minPoints?: number
  /** Hide a book's line when it last changed more than this many minutes ago (default STALE_MIN); showStale overrides */
  staleMin?: number
  /** Sportsbooks that set the market line and the hit % (default REF_BOOKS) */
  refs?: string[]
  /** How the devigged chances of the reference books combine at the target's number: the median (default) or the average */
  agg?: 'median' | 'mean'
  /** Let the other pick'em apps (PrizePicks, Underdog, Pick6) count toward the market line and its book count. Never the hit %. */
  appsInLine?: boolean
  /** Break-even per pick for a pick'em target (from the chosen entry); null for Pick6 */
  be?: number | null
  games?: Set<string>
  simSide?(gameId: string, playerId: string, stat: string, L: number, side: Side): number | undefined
  simMean?(gameId: string, playerId: string, stat: string): number | undefined
}

export function marketLine(books: RealBook[], exclude?: string, refs: string[] = REF_BOOKS): { line: number | null; n: number } {
  const ls = books.filter(b => refs.includes(b.book) && b.book !== exclude).map(b => b.line)
  if (!ls.length) return { line: null, n: 0 }
  const c = new Map<number, number>()
  for (const l of ls) c.set(l, (c.get(l) ?? 0) + 1)
  const top = Math.max(...c.values())
  return { line: median([...c.entries()].filter(([, k]) => k === top).map(([v]) => v)), n: ls.length }
}
/** Market hit % of the over at an exact number, from reference books other than the target */
export function hitAt(books: RealBook[], line: number, exclude: string | undefined, minPoints: number, refs: string[] = REF_BOOKS, agg: 'median' | 'mean' = 'median'): { over: number | null; points: number } {
  const ps = books.filter(b => refs.includes(b.book) && b.book !== exclude && b.line === line && b.over !== null && b.under !== null).map(b => noVig(b.over!, b.under!))
  return { over: ps.length && ps.length >= minPoints ? (agg === 'mean' ? ps.reduce((a, b) => a + b, 0) / ps.length : median(ps)) : null, points: ps.length }
}

const aggOf = (ps: number[], agg: 'median' | 'mean') => agg === 'mean' ? ps.reduce((a, b) => a + b, 0) / ps.length : median(ps)

/** Market hit % at `line`. Exact-number books first; if none, nearby two-way books shifted onto `line`. */
export function hitChance(books: RealBook[], line: number, exclude: string | undefined, minPoints: number, refs: string[] = REF_BOOKS, agg: 'median' | 'mean' = 'median', stat = ''): { over: number | null; points: number; src: HitSrc | null } {
  const exact = books.filter(b => refs.includes(b.book) && b.book !== exclude && b.line === line && b.over !== null && b.under !== null)
  const exactP = exact.map(b => noVig(b.over!, b.under!))
  if (exactP.length >= minPoints) return { over: aggOf(exactP, agg), points: exactP.length, src: exactP.length === 1 ? 'single' : 'exact' }
  // Prefer exact books when any are present: do not mix in a shifted nearby number.
  if (exactP.length) return { over: minPoints <= exactP.length ? aggOf(exactP, agg) : null, points: exactP.length, src: exactP.length === 1 ? 'single' : 'exact' }
  const cap = maxGap(stat)
  const shifted: number[] = []
  for (const b of books) {
    if (!refs.includes(b.book) || b.book === exclude || b.over === null || b.under === null) continue
    const gap = Math.abs(b.line - line)
    if (gap === 0 || gap > cap) continue
    const p = shiftOver(noVig(b.over, b.under), b.line, line, stat)
    if (p != null) shifted.push(p)
  }
  if (shifted.length >= minPoints) return { over: aggOf(shifted, agg), points: shifted.length, src: 'est' }
  return { over: null, points: shifted.length, src: null }
}

/** Over (or under) chance at a displayed Research line, minPoints 1 so a single book still shows with a label. */
export function marketHitLabel(books: RealBook[] | undefined, line: number, stat: string, side: 'over' | 'under' = 'over'): string | null {
  if (!books?.length) return null
  const h = hitChance(books, line, undefined, 1, REF_BOOKS, 'median', stat)
  if (h.over == null) return null
  return hitPctText(side === 'over' ? h.over : 1 - h.over, h.src)
}

/** Edge of a chance against the target: pick'em hit - break-even, sportsbook EV of its price */
export function edgeOf(target: RealBook, side: Side, p: number, be: number | null | undefined): number | null {
  if (PICKEM.has(target.book)) return be == null ? null : p - be
  const price = side === 'over' ? target.over : target.under
  return price === null ? null : p * decimal(price) - 1
}

/**
 * How good a book's number is for a column sort. Higher is better. Null if that book has no line
 * — those rows sink to the bottom in both directions.
 *
 * Sportsbook target, or no pick'em target on the row: line advantage vs the market consensus on
 * the row's recommended side, then that book's price. Over: a lower line than market is better
 * (marketLine - book.line). Under: a higher line than market is better. Price is decimal odds,
 * scaled so a tenth of a point of line outranks any price gap.
 *
 * Pick'em target (Underdog, PrizePicks, Pick6) sorted by a sportsbook column (DGF-style):
 * compare that book to the *target's* line, not the market. Same-number rows come first, ranked
 * by how juiced the book is vs the pick'em even price (devig the book's two-way when both sides
 * are posted). The juiced side is the one the book leans toward. Different-number rows are
 * secondary: a higher book line favors the Over, a lower one the Under, ranked by the size of
 * that gap, then price. Gaps of BOOK_SORT_FAR points or more (likely an alt or a mismatched
 * market) are demoted so they cannot outrank a normal line difference.
 */
export type BookQuote = { book: string; line: number; over: number | null; under: number | null }
export type BookSortRow = { side: Side; marketLine: number | null; books: BookQuote[]; target?: BookQuote }
export type BookSortLean = { side: Side; juice: number; same: boolean }
/** Same-number pick'em-vs-book rows sit above this floor so juice is never buried under a line gap. */
export const BOOK_SORT_SAME = 1000
/** Different-number rows with a normal line gap. */
export const BOOK_SORT_MID = 100
/** Line gaps this large are treated as likely alts / mismatched markets and sit below normal gaps. */
export const BOOK_SORT_FAR = 6

function pickemVsBook(r: BookSortRow, book: string) {
  return !!(r.target && PICKEM.has(r.target.book) && REF_BOOKS.includes(book))
}

/** The side a sportsbook leans toward vs a pick'em line, and how strong that lean is (probability points). */
export function bookSortLean(r: BookSortRow, book: string): BookSortLean | null {
  const b = r.books.find(x => x.book === book)
  const t = r.target
  if (!b || !t || !pickemVsBook(r, book)) return null
  if (b.line === t.line) {
    const juice = juiceVsPickem(t, b)
    return juice ?? { side: r.side, juice: 0, same: true }
  }
  return { side: b.line > t.line ? 'over' : 'under', juice: 0, same: false }
}

/** True when the pick'em quote is a standard even-payout price, the DGF even line. */
export function isEvenPickemLine(t: BookQuote): boolean {
  return isStandardPrice(t.book, t.over) || isStandardPrice(t.book, t.under)
}

/**
 * Book no-vig (or raw implied if only one side is posted) lean off a coin flip at the same number.
 * The juiced side is the book's favorite. Juice is probability points above 50 percent versus a
 * pick'em even line, not versus a missing side filled in at 50 percent.
 */
export function juiceVsPickem(target: BookQuote, book: BookQuote): BookSortLean | null {
  let pOver: number | null = null
  if (book.over != null && book.under != null) pOver = noVig(book.over, book.under)
  else if (book.over != null) pOver = implied(book.over)
  else if (book.under != null) pOver = 1 - implied(book.under)
  if (pOver == null) return null
  const overJuice = pOver - 0.5
  const underJuice = 1 - pOver - 0.5
  return overJuice >= underJuice
    ? { side: 'over', juice: overJuice, same: true }
    : { side: 'under', juice: underJuice, same: true }
}

export function bookSortValue(r: BookSortRow, book: string): number | null {
  const b = r.books.find(x => x.book === book)
  if (!b) return null
  if (pickemVsBook(r, book) && r.target) {
    const t = r.target
    const gap = Math.abs(b.line - t.line)
    if (gap === 0) {
      const lean = juiceVsPickem(t, b)
      // Standard even pick'em lines sit in the top same-number band.
      // Lopsided quotes stay above line-gap rows but cannot outrank an even line with juice.
      const band = isEvenPickemLine(t) ? BOOK_SORT_SAME : BOOK_SORT_SAME - 100
      return band + (lean?.juice ?? 0)
    }
    const side: Side = b.line > t.line ? 'over' : 'under'
    const am = side === 'over' ? b.over : b.under
    const px = am == null ? 0 : decimal(am) / 100
    if (gap >= BOOK_SORT_FAR) return Math.min(gap, 50) / 100 + px
    return BOOK_SORT_MID + gap + px
  }
  const lineAdv = r.marketLine == null ? 0 : (r.side === 'over' ? r.marketLine - b.line : b.line - r.marketLine)
  const am = r.side === 'over' ? b.over : b.under
  const px = am == null ? 0 : decimal(am)
  return lineAdv * 100 + px
}

export function buildBoard(feed: RealFeed, o: BoardOpts): TargetRow[] {
  const minPoints = o.minPoints ?? 2
  const refs = o.refs ?? REF_BOOKS
  const lineRefs = o.appsInLine ? [...refs, ...PICKEM] : refs
  const staleMin = o.staleMin ?? STALE_MIN
  const lag = Math.max(0, (o.now - feed.fetchedAt) / 60_000)
  const out: TargetRow[] = []
  for (const [key, rl] of feed.byKey) {
    const [gameId, playerId, stat] = key.split('.')
    if (o.games && !o.games.has(gameId)) continue
    const all = rl.books.map(b => ({ ...b, age: b.ageMin + lag, stale: b.ageMin + lag > staleMin, inMarket: false, exact: false }))
    const books = all.filter(b => o.showStale || !b.stale)
    const primary = books.find(b => b.book === o.target)
    if (!primary) continue
    const targets: EdgeBook[] = [primary, ...(primary.alts ?? []).map(a => ({ ...primary, ...a, alts: undefined }))]
    const ex = REF_BOOKS.includes(o.target) || PICKEM.has(o.target) ? o.target : undefined
    const m = marketLine(books, ex, lineRefs)
    for (const t of targets) {
    const h = hitChance(books, t.line, ex, minPoints, refs, o.agg, stat)
    for (const b of books) { b.inMarket = refs.includes(b.book) && b.book !== ex; b.exact = b.inMarket && b.line === t.line && b.over !== null && b.under !== null }
    const sideHit = (s: Side) => (h.over === null ? null : s === 'over' ? h.over : 1 - h.over)
    const offered = (s: Side) => (s === 'over' ? t.over : t.under) !== null
    let side: Side
    if (h.over !== null) {
      const eo = offered('over') ? edgeOf(t, 'over', sideHit('over')!, o.be) : null, eu = offered('under') ? edgeOf(t, 'under', sideHit('under')!, o.be) : null
      side = eo === null && eu === null ? (h.over >= 0.5 ? 'over' : 'under') : (eo ?? -9) >= (eu ?? -9) ? 'over' : 'under'
    } else if (m.line !== null && m.line !== t.line) side = t.line < m.line ? 'over' : 'under'
    else {
      const so = o.simSide?.(gameId, playerId, stat, t.line, 'over')
      side = so !== undefined && so < 0.5 ? 'under' : 'over'
    }
    if (!offered(side) && offered(side === 'over' ? 'under' : 'over')) side = side === 'over' ? 'under' : 'over'
    const hit = sideHit(side)
    const sp = side === 'over' ? t.over : t.under
    const isPickem = PICKEM.has(t.book)
    const modified = isPickem && (t !== primary || (sp !== null && !isStandardPrice(t.book, sp)))
    const tag = modified ? payoutTag(t.book, side, t.line, sp, primary.line) : undefined
    const priceBe = modified && sp !== null && !isStandardPrice(t.book, sp)
    const be = !isPickem ? null : priceBe ? implied(sp!) : (o.be ?? null)
    const otbP = o.simSide?.(gameId, playerId, stat, t.line, side) ?? null
    out.push({
      key: targets.length > 1 ? `${key}|${t.line}` : key, gameId, playerId, stat, target: t, side,
      marketLine: m.line, mktBooks: m.n, diff: m.line === null ? null : (side === 'over' ? m.line - t.line : t.line - m.line),
      points: h.points, hit, hitSrc: hit === null ? null : h.src, be, priceBe: priceBe || undefined, tag,
      mktEdge: hit === null || !offered(side) || (modified && !priceBe) ? null : edgeOf(t, side, hit, be), modified,
      otbProj: o.simMean?.(gameId, playerId, stat) ?? null, otbP, otbEdge: otbP === null || !offered(side) || (modified && !priceBe) ? null : edgeOf(t, side, otbP, be),
      updated: Math.min(...books.map(b => b.age)), books,
    })
    }
  }
  return out
}

export type Tone = 'green' | 'yellow' | 'red' | null
/** Reference break-even for pick'em rows with no verified payout: Pick6 (no official table on file) and payout modified sides.
 *  It is the PrizePicks 6-pick Flex break-even (our default entry, about 54.21%), solved from the official table, not a Pick6 payout. */
export const REF_BE = entryBreakEven(DEFAULT_ENTRY.PP)!
/** True when a row's colour is graded against REF_BE instead of its own app's break-even */
export const refGraded = (r: Pick<TargetRow, 'hit' | 'be' | 'target'> & { modified?: boolean; priceBe?: boolean }) =>
  PICKEM.has(r.target.book) && r.hit !== null && r.be === null && !r.modified && !r.priceBe
/** Research 7.2 colours: pick'em targets with an entry chosen; green 1.5 points or more above break-even with enough data points.
 *  Rows with no verified payout (Pick6 standard, PrizePicks alts still priced at -118) get no edge and no colour.
 *  Adjusted sides with a feed price off the standard band are graded against that price's implied chance. */
export function toneOf(r: Pick<TargetRow, 'hit' | 'be' | 'points' | 'target' | 'mktEdge'> & { modified?: boolean; priceBe?: boolean }, minPoints = 2): Tone {
  if (PICKEM.has(r.target.book)) {
    if (r.hit === null) return null
    if (r.modified && !r.priceBe) return null
    const be = refGraded(r) ? REF_BE : r.be
    if (be === null) return null
    if (r.points < minPoints) return 'red'
    const d = r.hit - be
    return d >= 0.015 ? 'green' : d > -0.015 ? 'yellow' : 'red'
  }
  // Sportsbook: colour follows edge, not raw hit %. Green only when the market EV is positive.
  return r.mktEdge === null ? null : r.mktEdge > 0 ? 'green' : 'red'
}

// ---- Entry builder warnings
export interface Leg { key: string; gameId: string; playerId: string; team: string; pos: string; stat: string; side: Side; line: number; hit: number | null; hitSrc?: HitSrc | null; points: number; name: string; book?: string; price?: number | null; market?: string; modified?: boolean; tag?: PayoutTag; logo?: string }
const PASS = new Set(['pyds', 'ptd']), CATCH = new Set(['rec', 'ryd'])
export function legWarnings(legs: Leg[], minPoints = 2): string[] {
  const w: string[] = []
  const byGame = new Map<string, number>()
  for (const l of legs) byGame.set(l.gameId, (byGame.get(l.gameId) ?? 0) + 1)
  if ([...byGame.values()].some(n => n > 1)) w.push('Two or more legs in the same game. Apps can cut the payout, check it there.')
  for (const a of legs) for (const b of legs) if (a !== b && a.team === b.team && PASS.has(a.stat) && a.pos === 'QB' && CATCH.has(b.stat) && b.pos !== 'QB') { w.push(`${a.name} passing with his own pass catcher ${b.name}. These move together.`); break }
  const ids = legs.map(l => l.playerId)
  if (new Set(ids).size < ids.length) w.push('The same player twice.')
  const thin = legs.filter(l => l.hit !== null && l.points < minPoints).length
  if (thin) w.push(`${thin} leg${thin === 1 ? '' : 's'} with fewer than ${minPoints} books behind the hit %.`)
  const none = legs.filter(l => l.hit === null).length
  if (none) w.push(`${none} leg${none === 1 ? ' has' : 's have'} only a line difference and no hit %, so it counts at break-even in the totals.`)
  return w
}

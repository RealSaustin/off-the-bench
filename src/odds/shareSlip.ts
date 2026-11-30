/**
 * Slip share math. Pure: no React, no canvas.
 *
 * Pick'em payouts use only the official tables already in this folder. Unknown multipliers
 * (PrizePicks Demon/Goblin, Underdog or Pick6 higher/lower, Pick6 standard) are marked
 * unavailable, never invented. Sportsbook parlays multiply the real American prices' decimal
 * odds. A $10 stake return includes the stake.
 */
import { BOOK_NAME } from './BookMark'
import { decimal, entryBreakEven, implied, PAYOUTS, PICKEM, REF_BOOKS, type App, type Entry, type EntryKind, type HitSrc, type PayoutTag, type Side } from './edges'
import { priceText } from './realOdds'

export const SLIP_STAKE = 10

export interface SlipLeg {
  name: string
  market: string
  side: Side
  line: number
  book: string
  /** Real American price for this side at the target book. Null when the book has no price. */
  price: number | null
  hit: number | null
  /** Set when the hit % was estimated from a nearby number or came from a single book. */
  hitSrc?: HitSrc | null
  modified?: boolean
  tag?: PayoutTag
  /** Player's team logo, already sport-resolved. */
  logo?: string
}

export type SlipKind = 'pickem' | 'sportsbook'

export interface SlipInput {
  book: string
  kind: SlipKind
  entry?: Entry
  legs: SlipLeg[]
  sport?: string
}

export interface SlipTotals {
  combinedHit: number | null
  /** Dollars returned on a $10 stake, including the stake, when the official or parlay price is known. */
  payout: number | null
  /** All-hit multiplier including stake, when known. */
  multiplier: number | null
  /** Combined American odds for a sportsbook parlay. */
  american: number | null
  /** Why payout is missing, or a short label when it is present. */
  payoutNote: string
  /** Combined break-even chance, when it can be computed from official or priced data. */
  slipBe: number | null
  /** 'est' when any leg's hit % was shifted from a nearby number. */
  hitSrc?: HitSrc | null
}

export function fmtLine(v: number) {
  return Number.isInteger(v) ? String(v) : v.toFixed(1)
}

export function fmtHit(p: number, src?: HitSrc | null) {
  const n = `${(p * 100).toFixed(2)}%`
  return src === 'est' ? `~${n}` : n
}

export function fmtMoney(n: number) {
  const rounded = Math.round(n * 100) / 100
  return Number.isInteger(rounded) ? `$${rounded}` : `$${rounded.toFixed(2)}`
}

export function fmtAmerican(am: number) {
  return priceText(am)
}

export function americanFromDecimal(d: number): number | null {
  if (!Number.isFinite(d) || d <= 1) return null
  return d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1))
}

export function combinedHit(hits: (number | null | undefined)[]): number | null {
  if (!hits.length) return null
  let p = 1
  for (const h of hits) {
    if (h == null || !Number.isFinite(h)) return null
    p *= h
  }
  return p
}

export function isPickemBook(book: string) {
  return PICKEM.has(book)
}

export function isSportsbook(book: string) {
  return REF_BOOKS.includes(book)
}

export function slipKindOf(book: string): SlipKind {
  return isSportsbook(book) ? 'sportsbook' : 'pickem'
}

export function bookLabel(book: string) {
  return BOOK_NAME[book] ?? book
}

/** Per-leg break-even used to colour % to hit: entry BE for a standard pick'em, implied price otherwise. */
export function legBreakEven(leg: SlipLeg, input: SlipInput): number | null {
  if (input.kind === 'pickem' && input.entry && !leg.modified) {
    const be = entryBreakEven(input.entry)
    if (be != null) return be
  }
  if (leg.price != null && Number.isFinite(leg.price)) return implied(leg.price)
  return null
}

export function hitTone(hit: number | null, be: number | null): 'green' | 'red' | null {
  if (hit == null || be == null) return null
  return hit > be ? 'green' : 'red'
}

function pickemPayout(input: SlipInput): Pick<SlipTotals, 'payout' | 'multiplier' | 'payoutNote' | 'slipBe'> {
  const app = input.book
  if (app === 'P6' || !(app === 'PP' || app === 'UD')) {
    return { payout: null, multiplier: null, payoutNote: 'Payout unavailable', slipBe: null }
  }
  if (input.legs.some(l => l.modified)) {
    return { payout: null, multiplier: null, payoutNote: 'Payout unavailable', slipBe: null }
  }
  const kind: EntryKind = input.entry?.kind ?? 'flex'
  const n = input.legs.length
  const table = PAYOUTS[app as App]?.[kind]?.[n]
  if (!table || !table.length) {
    return { payout: null, multiplier: null, payoutNote: 'Payout unavailable', slipBe: null }
  }
  const multiplier = table[0]
  const be = entryBreakEven({ app: app as App, kind, n })
  const slipBe = be != null ? be ** n : null
  return {
    payout: SLIP_STAKE * multiplier,
    multiplier,
    payoutNote: `All ${n} hit`,
    slipBe,
  }
}

function parlayPayout(input: SlipInput): Pick<SlipTotals, 'payout' | 'multiplier' | 'american' | 'payoutNote' | 'slipBe'> {
  const prices = input.legs.map(l => l.price)
  if (!prices.length || prices.some(p => p == null || !Number.isFinite(p))) {
    return { payout: null, multiplier: null, american: null, payoutNote: 'Payout unavailable', slipBe: null }
  }
  const priced = prices as number[]
  const multiplier = priced.reduce((s, p) => s * decimal(p), 1)
  const american = americanFromDecimal(multiplier)
  return {
    payout: SLIP_STAKE * multiplier,
    multiplier,
    american,
    payoutNote: american == null ? 'Parlay' : `Parlay ${fmtAmerican(american)}`,
    slipBe: multiplier > 0 ? 1 / multiplier : null,
  }
}

export function slipTotals(input: SlipInput): SlipTotals {
  const hit = combinedHit(input.legs.map(l => l.hit))
  const hitSrc: HitSrc | null = input.legs.some(l => l.hitSrc === 'est') ? 'est' : input.legs.some(l => l.hitSrc === 'single') ? 'single' : (hit == null ? null : 'exact')
  if (input.kind === 'sportsbook') {
    const p = parlayPayout(input)
    return { combinedHit: hit, hitSrc, ...p }
  }
  const p = pickemPayout(input)
  return { combinedHit: hit, american: null, hitSrc, ...p }
}

export function slipKicker(input: SlipInput): string {
  const sport = input.sport ? `${input.sport} · ` : ''
  const book = bookLabel(input.book)
  if (input.kind === 'sportsbook') {
    const n = input.legs.length
    return `${sport}${book} · ${n}-leg parlay`.trim()
  }
  if (input.entry) {
    const kind = input.entry.kind === 'power' ? (input.book === 'UD' ? 'Standard' : 'Power') : 'Flex'
    return `${sport}${book} · ${input.legs.length}-pick ${kind}`.trim()
  }
  return `${sport}${book}`.trim()
}

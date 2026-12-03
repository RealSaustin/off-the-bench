import type { RealBook } from './realOdds'

/** Offers split by whether they are the same line as the one shown (home-games-first-2026-12-03).
 *  Only the same player, stat and line are compared; every other number is listed apart and labeled. */
export interface Offer { b: RealBook; book: string; alt: boolean }
export interface OfferSplit { line: number; same: Offer[]; other: Offer[] }

const eq = (a: number, b: number) => Math.abs(a - b) < 1e-9

export function splitOffers(books: RealBook[], line: number): OfferSplit {
  const same: Offer[] = [], other: Offer[] = []
  for (const b of books) {
    if (Number.isFinite(b.line)) (eq(b.line, line) ? same : other).push({ b, book: b.book, alt: false })
    for (const a of b.alts ?? []) if (Number.isFinite(a.line)) (eq(a.line, line) ? same : other).push({ b: a, book: a.book || b.book, alt: true })
  }
  // main lines before alts, then by line
  other.sort((x, y) => Number(x.alt) - Number(y.alt) || x.b.line - y.b.line)
  same.sort((x, y) => Number(x.alt) - Number(y.alt))
  return { line, same, other }
}

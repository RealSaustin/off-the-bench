import { describe, expect, it } from 'vitest'
import { isStandardPrice, mainOnly, packBook, pickMain } from '../../lines-worker/src/slim'

const noop = () => {}
describe('main lines only (main-lines-2026-11-27)', () => {
  it('drops a juiced off-market number in a book main slot', () => {
    const books: [number, number, number | null, number | null, number, null, null][] = [
      [1, 7.5, -119, -105, 1, null, null], [2, 7.5, -114, -114, 1, null, null], [20, 7.5, -110, -118, 1, null, null], [86, 10.5, 130, -180, 1, null, null], [72, 7.5, -118, -118, 1, null, null],
    ]
    expect(mainOnly(books, noop).map(b => b[0])).toEqual([1, 2, 20, 72])
  })
  it('drops a sportsbook two points off with a clear lean', () => {
    const books: [number, number, number | null, number | null, number, null, null][] = [[1, 8.5, -106, -118, 1, null, null], [2, 8.5, -114, -114, 1, null, null], [20, 8.5, -115, -113, 1, null, null], [86, 10.5, 110, -150, 1, null, null]]
    expect(mainOnly(books, noop).map(b => b[0])).toEqual([1, 2, 20])
  })
  it('keeps a different number priced near even', () => {
    const books: [number, number, number | null, number | null, number, null, null][] = [[1, 24.5, -110, -110, 1, null, null], [2, 24.5, -112, -108, 1, null, null], [4, 25.5, -105, -125, 1, null, null]]
    expect(mainOnly(books, noop)).toHaveLength(3)
  })
  it('keeps Pick6 flat price tiers', () => {
    const books: [number, number, number | null, number | null, number, null, null][] = [[1, 17.5, -110, -110, 1, null, null], [2, 17.5, -110, -110, 1, null, null], [84, 18.5, -125, -161, 1, null, null]]
    expect(mainOnly(books, noop)).toHaveLength(3)
  })
  it('picks the number quoted on both sides, then the one closest to even', () => {
    const two = pickMain(1, [{ side: 0, pts: 10.5, price: 150, ageMin: 1, ref: null }, { side: 0, pts: 7.5, price: -110, ageMin: 2, ref: null }, { side: 1, pts: 7.5, price: -110, ageMin: 3, ref: null }], noop)
    expect(two.slice(0, 5)).toEqual([1, 7.5, -110, -110, 2])
    const even = pickMain(2, [{ side: 0, pts: 10.5, price: 150, ageMin: 1, ref: null }, { side: 1, pts: 7.5, price: -112, ageMin: 2, ref: null }], noop)
    expect(even[1]).toBe(7.5)
  })
})

describe('pick em standard vs adjusted tiers (researchlines-2026-11-27)', () => {
  const noop = () => {}
  it('isStandardPrice uses each app band', () => {
    expect(isStandardPrice(72, -118)).toBe(true)
    expect(isStandardPrice(73, -122)).toBe(true)
    expect(isStandardPrice(73, -112)).toBe(true)
    expect(isStandardPrice(84, -125)).toBe(true)
    expect(isStandardPrice(73, -257)).toBe(false)
    expect(isStandardPrice(84, -161)).toBe(false)
    expect(isStandardPrice(72, -10000)).toBe(false)
  })
  it('packBook prefers the standard even-payout number and keeps the juiced number as a tier', () => {
    const b = packBook(73, [
      { side: 0, pts: 0.5, price: -257, ageMin: 1, ref: null },
      { side: 1, pts: 0.5, price: -257, ageMin: 1, ref: null },
      { side: 0, pts: 1.5, price: -122, ageMin: 2, ref: null },
      { side: 1, pts: 1.5, price: -122, ageMin: 2, ref: null },
    ], noop)
    expect(b[1]).toBe(1.5)
    expect(b[2]).toBe(-122)
    expect(b[7]?.map(t => t[0])).toEqual([0.5])
    expect(b[7]?.[0][1]).toBe(-257)
  })
  it('mainOnly does not drop a pick em juiced-only book', () => {
    const books: [number, number, number | null, number | null, number, null, null][] = [
      [1, 1.5, -110, -110, 1, null, null], [2, 1.5, -110, -110, 1, null, null], [73, 0.5, -257, -257, 1, null, null],
    ]
    expect(mainOnly(books, noop).map(b => b[0])).toEqual([1, 2, 73])
  })
})

import { describe, expect, it } from 'vitest'
import { splitOffers } from './offerMatch'
import type { RealBook } from './realOdds'

const bk = (book: string, line: number, alts: RealBook[] = []): RealBook => ({ book, bookId: book.length, line, over: -110, under: -110, ageMin: 1, dfs: false, overRef: null, underRef: null, alts })

describe('matching versus alternate prop lines', () => {
  it('compares only offers at the shown line and lists the rest apart', () => {
    // The Proctor case: the card shows 4.5 assists, books post 2.5 with a 4.5 alt at one app
    const s = splitOffers([bk('DK', 2.5), bk('FD', 2.5), bk('PP', 2.5, [bk('PP', 4.5)])], 4.5)
    expect(s.same.map(o => [o.book, o.b.line, o.alt])).toEqual([['PP', 4.5, true]])
    expect(s.other.map(o => [o.book, o.b.line, o.alt])).toEqual([['DK', 2.5, false], ['FD', 2.5, false], ['PP', 2.5, false]])
  })
  it('has no matching offer when nobody posts that line', () => {
    const s = splitOffers([bk('DK', 2.5)], 4.5)
    expect(s.same).toEqual([])
    expect(s.other).toHaveLength(1)
  })
  it('puts main lines at the shown number first', () => {
    const s = splitOffers([bk('DK', 4.5, [bk('DK', 5.5)]), bk('FD', 4.5)], 4.5)
    expect(s.same.map(o => o.book)).toEqual(['DK', 'FD'])
    expect(s.other.map(o => [o.b.line, o.alt])).toEqual([[5.5, true]])
  })
})

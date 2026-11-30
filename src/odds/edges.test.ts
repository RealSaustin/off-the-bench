import { describe, expect, it } from 'vitest'
import { bookSortLean, bookSortValue, buildBoard, decimal, defaultBoardPref, DEFAULT_ENTRY, edgeOf, entryBreakEven, entryEV, hitAt, hitChance, implied, isEvenPickemLine, juiceVsPickem, legWarnings, marketLine, median, noVig, REF_BE, refGraded, SPORTSBOOK_MIN_ODDS, toneOf, type Leg } from './edges'
import { parseFeed } from './realOdds'

const near = (a: number, b: number, d = 1e-3) => expect(Math.abs(a - b)).toBeLessThan(d)
const bk = (bookId: number, book: string, line: number, over: number | null, under: number | null) => ({ book, bookId, line, over, under, ageMin: 1, dfs: false, overRef: null, underRef: null })

describe('prices', () => {
  it('implied, decimal and multiplicative no-vig', () => {
    near(implied(-110), 0.5238)
    near(implied(150), 0.4)
    near(decimal(-110), 1.9091)
    near(decimal(150), 2.5)
    near(noVig(-110, -110), 0.5)
    near(noVig(-150, 130), 0.6 / (0.6 + 100 / 230))
    expect(median([3, 1, 2])).toBe(2)
    expect(median([1, 2, 3, 4])).toBe(2.5)
  })
})

describe('official entry break-evens (research tables)', () => {
  const cases: [Parameters<typeof entryBreakEven>[0], number][] = [
    [{ app: 'PP', kind: 'power', n: 2 }, 0.5774], [{ app: 'PP', kind: 'power', n: 6 }, 0.5466], [{ app: 'PP', kind: 'flex', n: 2 }, 0.618],
    [{ app: 'PP', kind: 'flex', n: 5 }, 0.5425], [{ app: 'PP', kind: 'flex', n: 6 }, 0.5421],
    [{ app: 'UD', kind: 'power', n: 2 }, 0.5345], [{ app: 'UD', kind: 'power', n: 3 }, 0.5358], [{ app: 'UD', kind: 'flex', n: 6 }, 0.5382], [{ app: 'UD', kind: 'flex', n: 3 }, 0.5539],
  ]
  for (const [e, be] of cases) it(`${e.app} ${e.n} ${e.kind}`, () => near(entryBreakEven(e)!, be, 6e-4))
  it('defaults are PrizePicks 6-pick Flex and Underdog 3-pick Standard', () => {
    expect(DEFAULT_ENTRY.PP).toEqual({ app: 'PP', kind: 'flex', n: 6 })
    expect(DEFAULT_ENTRY.UD).toEqual({ app: 'UD', kind: 'power', n: 3 })
  })
  it('entry EV is zero at break-even and none for an illegal pick count', () => {
    const e = { app: 'PP' as const, kind: 'power' as const, n: 2 }
    near(entryEV(e, [0.5774, 0.5774])!, 0, 2e-3)
    near(entryEV(e, [0.6, 0.6])!, 0.08)
    expect(entryEV({ app: 'UD', kind: 'flex', n: 2 }, [0.6, 0.6])).toBeNull()
  })
})

describe('market line and hit %', () => {
  const books = [bk(1, 'DK', 24.5, -110, -110), bk(2, 'FD', 24.5, -120, 100), bk(4, 'MGM', 25.5, -110, -110), bk(72, 'PP', 23.5, -118, -118)]
  it('mode of reference books, pick em left out, target left out', () => {
    expect(marketLine(books)).toEqual({ line: 24.5, n: 3 })
    expect(marketLine(books, 'DK')).toEqual({ line: 25, n: 2 })
  })
  it('hit % only at the exact number with enough books', () => {
    const h = hitAt(books, 24.5, undefined, 2)
    expect(h.points).toBe(2)
    near(h.over!, median([0.5, noVig(-120, 100)]))
    expect(hitAt(books, 23.5, undefined, 2).over).toBeNull()
    expect(hitAt(books, 24.5, 'DK', 2).over).toBeNull()
  })
  it('edge: pick em hit minus break-even, sportsbook EV of its price', () => {
    near(edgeOf(bk(72, 'PP', 24.5, -118, -118), 'over', 0.58, 0.5421)!, 0.0379)
    near(edgeOf(bk(1, 'DK', 24.5, 120, -140), 'over', 0.5, null)!, 0.1)
    expect(edgeOf(bk(84, 'P6', 24.5, null, null), 'over', 0.6, null)).toBeNull()
  })
})

describe('board', () => {
  const raw = {
    v: 1, league: 'nba', fetchedAt: 0, books: { '1': 'DK', '2': 'FD', '4': 'MGM', '72': 'PP', '73': 'UD' }, games: {},
    props: [
      ['g', 'a', 'pts', 26.5, [[1, 26.5, -110, -110, 5, null, null], [2, 26.5, -115, -105, 5, null, null], [4, 26.5, -110, -110, 5, null, null], [72, 24.5, -118, -118, 5, null, null]]],
      ['g', 'b', 'reb', 7.5, [[1, 7.5, -150, 120, 5, null, null], [2, 7.5, -140, 110, 5, null, null], [72, 7.5, -118, -118, 5, null, null], [73, 7.5, -118, -118, 400, null, null]]],
    ],
  }
  const f = parseFeed('nba', raw)!
  it('a nearby line gap gets an estimated hit %, labeled est, and is graded', () => {
    const r = buildBoard(f, { target: 'PP', now: 0, be: 0.5421 }).find(x => x.playerId === 'a')!
    expect(r.side).toBe('over')
    expect(r.diff).toBe(2)
    expect(r.hitSrc).toBe('est')
    expect(r.hit).not.toBeNull()
    expect(r.hit!).toBeGreaterThan(0.55)
    expect(r.mktEdge).not.toBeNull()
    expect(toneOf(r)).not.toBeNull()
  })
  it('an exact match gets hit %, edge and a colour', () => {
    const r = buildBoard(f, { target: 'PP', now: 0, be: 0.5421 }).find(x => x.playerId === 'b')!
    expect(r.side).toBe('over')
    expect(r.points).toBe(2)
    near(r.hit!, median([noVig(-150, 120), noVig(-140, 110)]))
    expect(r.mktEdge!).toBeGreaterThan(0.015)
    expect(toneOf(r)).toBe('green')
    expect(toneOf({ ...r, points: 1 })).toBe('red')
    expect(toneOf({ ...r, hit: 0.55 })).toBe('yellow')
  })
  it('an Underdog lower-payout side is graded against the feed price, not the standard table', () => {
    const raw2 = { ...raw, props: [['g', 'c', 'rec', 3.5, [[1, 3.5, 150, -190, 5, null, null], [2, 3.5, 140, -180, 5, null, null], [73, 3.5, 150, -205, 5, null, null]]]] }
    const r = buildBoard(parseFeed('nba', raw2)!, { target: 'UD', now: 0, be: 0.5358 })[0]
    expect(r.side).toBe('under')
    expect(r.modified).toBe(true)
    expect(r.tag).toBe('lower')
    expect(r.priceBe).toBe(true)
    expect(r.hit).not.toBeNull()
    near(r.be!, implied(-205))
    near(r.mktEdge!, r.hit! - implied(-205))
    expect(refGraded(r)).toBe(false)
    expect(toneOf(r)).toBe(r.mktEdge! >= 0.015 ? 'green' : r.mktEdge! > -0.015 ? 'yellow' : 'red')
  })
  it('a PrizePicks alt still priced at -118 is tagged but has no edge, because the payout is not in the data', () => {
    const raw2 = { ...raw, props: [['g', 'd', 'pts', 24.5, [
      [1, 24.5, -110, -110, 5, null, null], [2, 24.5, -110, -110, 5, null, null],
      [72, 24.5, -118, -118, 5, null, null, [[28.5, -118, -118, 5, null, null]]],
    ]]] }
    const rows = buildBoard(parseFeed('nba', raw2)!, { target: 'PP', now: 0, be: 0.5421 })
    expect(rows).toHaveLength(2)
    const std = rows.find(x => x.target.line === 24.5)!
    const demon = rows.find(x => x.target.line === 28.5)!
    expect(std.modified).toBe(false)
    expect(demon.modified).toBe(true)
    expect(demon.tag).toBe(demon.side === 'over' ? 'demon' : 'goblin')
    expect(demon.priceBe).toBeFalsy()
    expect(demon.mktEdge).toBeNull()
    expect(refGraded(demon)).toBe(false)
    expect(toneOf(demon)).toBeNull()
  })
  it('the reference break-even is the PrizePicks 6-pick Flex one', () => {
    near(REF_BE, 0.5421, 0.0005)
  })
  it('old target lines are hidden unless asked', () => {
    expect(buildBoard(f, { target: 'UD', now: 0, be: 0.5358 })).toHaveLength(0)
    expect(buildBoard(f, { target: 'UD', now: 0, be: 0.5358, showStale: true })).toHaveLength(1)
  })
  it('the sim is a separate edge', () => {
    const r = buildBoard(f, { target: 'PP', now: 0, be: 0.5421, simSide: (_g, _p, _s, _l, sd) => (sd === 'over' ? 0.6 : 0.4), simMean: () => 27 }).find(x => x.playerId === 'a')!
    near(r.otbEdge!, 0.6 - 0.5421)
    expect(r.otbProj).toBe(27)
    expect(r.hitSrc).toBe('est')
    expect(r.hit).not.toBeNull()
  })
})

describe('book selection and fair-chance options', () => {
  const raw = {
    v: 1, league: 'nba', fetchedAt: 0, books: { '1': 'DK', '2': 'FD', '4': 'MGM', '72': 'PP', '73': 'UD' }, games: {},
    props: [['g', 'b', 'reb', 7.5, [[1, 7.5, -150, 120, 5, null, null], [2, 7.5, -140, 110, 5, null, null], [4, 7.5, -120, 100, 5, null, null], [72, 7.5, -118, -118, 5, null, null], [73, 8.5, -118, -118, 5, null, null]]]],
  }
  const f = parseFeed('nba', raw)!
  const row = (o: object) => buildBoard(f, { target: 'PP', now: 0, be: 0.5421, ...o })[0]
  it('compare-against books decide the hit % and its data points', () => {
    expect(row({}).points).toBe(3)
    expect(row({ refs: ['DK', 'FD'] }).points).toBe(2)
    expect(row({ refs: ['DK'] }).hit).toBeNull()
    expect(row({ refs: ['DK'], minPoints: 1 }).hit).not.toBeNull()
  })
  it('average and median can differ', () => {
    const ps = [noVig(-150, 120), noVig(-140, 110), noVig(-120, 100)]
    near(row({}).hit!, median(ps))
    near(row({ agg: 'mean' }).hit!, ps.reduce((a, b) => a + b) / 3)
  })
  it('other pick em apps count toward the market line only when asked, never the hit %', () => {
    expect(row({}).mktBooks).toBe(3)
    expect(row({ appsInLine: true }).mktBooks).toBe(4)
    expect(row({ appsInLine: true }).points).toBe(3)
    expect(buildBoard(f, { target: 'UD', now: 0, be: 0.5358, appsInLine: true })[0].mktBooks).toBe(4)
  })
  it('the line-age limit is adjustable', () => {
    expect(buildBoard(f, { target: 'PP', now: 0, be: 0.5, staleMin: 3 })).toHaveLength(0)
    expect(buildBoard(f, { target: 'PP', now: 0, be: 0.5, staleMin: 10 })).toHaveLength(1)
  })
})

describe('entry warnings', () => {
  const L = (o: Partial<Leg>): Leg => ({ key: Math.random().toString(), gameId: 'g1', playerId: 'p', team: 'KC', pos: 'WR', stat: 'rec', side: 'over', line: 4.5, hit: 0.56, points: 3, name: 'X', ...o })
  it('flags same game, QB with his pass catcher, thin data and line-gap-only legs', () => {
    const w = legWarnings([L({ playerId: 'q', pos: 'QB', stat: 'pyds', name: 'QB1' }), L({ playerId: 'w', name: 'WR1' }), L({ playerId: 'z', gameId: 'g2', points: 1 }), L({ playerId: 'y', gameId: 'g3', hit: null })])
    expect(w.some(x => x.includes('same game'))).toBe(true)
    expect(w.some(x => x.includes('QB1 passing'))).toBe(true)
    expect(w.some(x => x.includes('fewer than 2 books'))).toBe(true)
    expect(w.some(x => x.includes('only a line difference'))).toBe(true)
    expect(legWarnings([L({ gameId: 'a', playerId: '1' }), L({ gameId: 'b', playerId: '2' })])).toHaveLength(0)
  })
})

describe('book column sort (booksort-2026-11-27)', () => {
  const books = [
    bk(1, 'DK', 24.5, -110, -110),
    bk(2, 'FD', 23.5, -115, -105),
    bk(4, 'MGM', 25.5, -110, -110),
    bk(86, 'FAN', 24.5, 120, -150),
  ]
  const over = { side: 'over' as const, marketLine: 24.5, books }
  const under = { side: 'under' as const, marketLine: 24.5, books }
  it('ranks a lower over line, or a higher under line, ahead of the market', () => {
    expect(bookSortValue(over, 'FD')!).toBeGreaterThan(bookSortValue(over, 'DK')!)
    expect(bookSortValue(over, 'DK')!).toBeGreaterThan(bookSortValue(over, 'MGM')!)
    expect(bookSortValue(under, 'MGM')!).toBeGreaterThan(bookSortValue(under, 'DK')!)
    expect(bookSortValue(under, 'DK')!).toBeGreaterThan(bookSortValue(under, 'FD')!)
  })
  it('breaks a line tie on the better price for that side', () => {
    // FAN and DK are both 24.5; FAN +120 over is better than DK -110
    expect(bookSortValue(over, 'FAN')!).toBeGreaterThan(bookSortValue(over, 'DK')!)
    expect(bookSortValue(under, 'DK')!).toBeGreaterThan(bookSortValue(under, 'FAN')!)
  })
  it('returns null when that book has no line, so the row can sink to the bottom', () => {
    expect(bookSortValue(over, 'SCR')).toBeNull()
    expect(bookSortValue(over, 'PP')).toBeNull()
  })
  it('falls back to price only when there is no market line', () => {
    const noMkt = { side: 'over' as const, marketLine: null, books }
    expect(bookSortValue(noMkt, 'FAN')!).toBeGreaterThan(bookSortValue(noMkt, 'DK')!)
    expect(bookSortValue(noMkt, 'SCR')).toBeNull()
  })
})


describe('pick\'em vs sportsbook column sort (booksort2, DGF-style)', () => {
  const ud = { book: 'UD', line: 39.5, over: -112, under: -112 }
  const row = (books: { book: string; line: number; over: number | null; under: number | null }[]) => ({
    side: 'under' as const, marketLine: 41.5, target: ud, books: [ud, ...books],
  })
  it('ranks a same-number juiced book ahead of a 4-point line gap', () => {
    const juice = row([{ book: 'DK', line: 39.5, over: -160, under: 130 }])
    const gap = row([{ book: 'DK', line: 43.5, over: -110, under: -110 }])
    expect(bookSortValue(juice, 'DK')!).toBeGreaterThan(bookSortValue(gap, 'DK')!)
    expect(bookSortLean(juice, 'DK')).toMatchObject({ side: 'over', same: true })
    expect(bookSortLean(gap, 'DK')).toMatchObject({ side: 'over', same: false })
  })
  it('at the same number, a more juiced book (-160) ranks ahead of a milder one (-130)', () => {
    const heavy = row([{ book: 'DK', line: 39.5, over: -160, under: 130 }])
    const mild = row([{ book: 'DK', line: 39.5, over: -130, under: 100 }])
    expect(bookSortValue(heavy, 'DK')!).toBeGreaterThan(bookSortValue(mild, 'DK')!)
    expect(bookSortLean(heavy, 'DK')!.side).toBe('over')
    expect(bookSortLean(mild, 'DK')!.side).toBe('over')
    expect(bookSortLean(heavy, 'DK')!.juice).toBeGreaterThan(bookSortLean(mild, 'DK')!.juice)
  })
  it('leans under when the book is juiced that way at the pick\'em number', () => {
    const r = row([{ book: 'DK', line: 39.5, over: 130, under: -160 }])
    expect(bookSortLean(r, 'DK')).toMatchObject({ side: 'under', same: true })
    expect(juiceVsPickem(ud, { book: 'DK', line: 39.5, over: 130, under: -160 })!.side).toBe('under')
  })
  it('a higher book line favors the over, a lower one the under, and mid gaps rank by size', () => {
    const high = row([{ book: 'DK', line: 43.5, over: -110, under: -110 }])
    const mid = row([{ book: 'DK', line: 41.5, over: -110, under: -110 }])
    const low = row([{ book: 'DK', line: 36.5, over: -110, under: -110 }])
    expect(bookSortLean(high, 'DK')).toMatchObject({ side: 'over', same: false })
    expect(bookSortLean(low, 'DK')).toMatchObject({ side: 'under', same: false })
    expect(bookSortValue(high, 'DK')!).toBeGreaterThan(bookSortValue(mid, 'DK')!)
  })
  it('does not let a huge likely-alt line gap outrank a normal few-point difference', () => {
    const honest = row([{ book: 'DK', line: 43.5, over: -110, under: -110 }])
    const alt = row([{ book: 'DK', line: 59.5, over: -110, under: -110 }])
    expect(bookSortValue(honest, 'DK')!).toBeGreaterThan(bookSortValue(alt, 'DK')!)
  })
  it('ranks a juiced book at an even pickem number ahead of a one-sided 0.5 TD with no comparable price', () => {
    const juiced = row([{ book: 'DK', line: 39.5, over: 124, under: -159 }])
    const td = {
      side: 'under' as const,
      marketLine: 0.5,
      target: { book: 'UD', line: 0.5, over: null, under: -130 },
      books: [
        { book: 'UD', line: 0.5, over: null, under: -130 },
        { book: 'DK', line: 0.5, over: -111, under: null },
      ],
    }
    expect(bookSortLean(juiced, 'DK')).toMatchObject({ side: 'under', same: true })
    expect(bookSortValue(juiced, 'DK')!).toBeGreaterThan(bookSortValue(td, 'DK')!)
  })
  it('keeps a lopsided plus-money same-number quote below a standard even line with juice', () => {
    const even = row([{ book: 'DK', line: 39.5, over: -160, under: 130 }])
    const longshot = {
      side: 'over' as const,
      marketLine: 0.5,
      target: { book: 'UD', line: 0.5, over: 654, under: null },
      books: [
        { book: 'UD', line: 0.5, over: 654, under: null },
        { book: 'DK', line: 0.5, over: 800, under: null },
      ],
    }
    expect(isEvenPickemLine(even.target)).toBe(true)
    expect(isEvenPickemLine(longshot.target)).toBe(false)
    expect(bookSortValue(even, 'DK')!).toBeGreaterThan(bookSortValue(longshot, 'DK')!)
  })

  it('still sinks a missing sportsbook line, and ignores the market line when the target is pick\'em', () => {
    const r = row([{ book: 'DK', line: 39.5, over: -160, under: 130 }])
    expect(bookSortValue(r, 'FD')).toBeNull()
    // Market is 41.5, so a market-based under sort would prefer DK 43.5. Pick'em sort prefers same-number juice.
    const gap = row([{ book: 'DK', line: 43.5, over: -110, under: -110 }])
    expect(bookSortValue(r, 'DK')!).toBeGreaterThan(bookSortValue(gap, 'DK')!)
  })
  it('leaves sportsbook-target market ranking unchanged when there is no pick\'em target', () => {
    const books = [
      { book: 'DK', line: 24.5, over: -110, under: -110 },
      { book: 'FD', line: 23.5, over: -115, under: -105 },
    ]
    const over = { side: 'over' as const, marketLine: 24.5, books }
    expect(bookSortValue(over, 'FD')!).toBeGreaterThan(bookSortValue(over, 'DK')!)
  })
})

describe('sportsbook board defaults (booksort DK follow-up)', () => {
  it('sportsbook % to hit colour follows edge, not raw hit rate', () => {
    const dk = { target: { book: 'DK' } as Parameters<typeof toneOf>[0]['target'], hit: 0.6737, be: null, points: 3, mktEdge: -0.049 }
    expect(toneOf(dk)).toBe('red')
    expect(toneOf({ ...dk, mktEdge: 0.02 })).toBe('green')
    expect(toneOf({ ...dk, mktEdge: null })).toBeNull()
  })
  it('DraftKings and other sportsbooks default to Edge, with shortest price -200', () => {
    expect(defaultBoardPref('DK')).toEqual({ sort: 'mkt', dir: 'desc', bookSort: null, minOdds: SPORTSBOOK_MIN_ODDS, maxOdds: null })
    expect(defaultBoardPref('FD').minOdds).toBe(-200)
    expect(defaultBoardPref('PP')).toEqual({ sort: 'mkt', dir: 'desc', bookSort: null, minOdds: null, maxOdds: null })
    expect(defaultBoardPref('UD').minOdds).toBeNull()
    expect(defaultBoardPref('KAL').minOdds).toBe(SPORTSBOOK_MIN_ODDS)
    expect(defaultBoardPref('NOV').minOdds).toBe(-200)
  })
})

describe('estimated hit % from a nearby number', () => {
  const raw = {
    v: 1, league: 'nfl', fetchedAt: 0, books: { '1': 'DK', '2': 'FD', '4': 'MGM', '73': 'UD' }, games: {},
    props: [[
      'g', 'fant', 'rec', 8.5,
      [[1, 8.5, -110, -110, 5, null, null], [2, 8.5, -110, -110, 5, null, null], [4, 8.5, -105, -115, 5, null, null], [73, 7.5, -122, -122, 5, null, null]],
    ]],
  }
  const f = parseFeed('nfl', raw)!
  it('UD 7.5 vs three books at 8.5: Over is above 50% and labeled est', () => {
    const r = buildBoard(f, { target: 'UD', now: 0, be: 0.5358 })[0]
    expect(r.side).toBe('over')
    expect(r.hitSrc).toBe('est')
    expect(r.points).toBe(3)
    expect(r.hit!).toBeGreaterThan(0.55)
    expect(r.mktEdge).not.toBeNull()
    expect(r.mktEdge!).toBeGreaterThan(0)
    expect(toneOf(r)).toBe('green')
  })
  it('prefers exact-number books when they are present', () => {
    const raw2 = {
      ...raw,
      props: [[
        'g', 'fant', 'rec', 7.5,
        [[1, 7.5, -150, 120, 5, null, null], [2, 7.5, -140, 110, 5, null, null], [4, 8.5, -110, -110, 5, null, null], [73, 7.5, -122, -122, 5, null, null]],
      ]],
    }
    const r = buildBoard(parseFeed('nfl', raw2)!, { target: 'UD', now: 0, be: 0.5358 })[0]
    expect(r.hitSrc).toBe('exact')
    near(r.hit!, median([noVig(-150, 120), noVig(-140, 110)]))
  })
  it('does not estimate across an alt-sized gap', () => {
    const h = hitChance(
      [bk(1, 'DK', 14.5, -110, -110), bk(2, 'FD', 14.5, -110, -110)],
      7.5, 'UD', 2, undefined, 'median', 'rec',
    )
    expect(h.over).toBeNull()
    expect(h.src).toBeNull()
  })
  it('a single exact book stays unlabeled as a full hit until minPoints is 1', () => {
    const books = [bk(1, 'DK', 7.5, -110, -110), bk(73, 'UD', 7.5, -122, -122)]
    expect(hitChance(books, 7.5, 'UD', 2).over).toBeNull()
    expect(hitChance(books, 7.5, 'UD', 2).src).toBe('single')
    expect(hitChance(books, 7.5, 'UD', 1).over).toBeCloseTo(0.5)
    expect(hitChance(books, 7.5, 'UD', 1).src).toBe('single')
  })
})

describe('sportsbook targets use the same nearby estimate', () => {
  // FanDuel is at 7.5, the other books are even at 8.5. Over on FanDuel must be well above 50%,
  // FanDuel itself is left out of the fair value, and edge is graded against FanDuel\'s own price.
  const raw = {
    v: 1, league: 'nfl', fetchedAt: 0, books: { '1': 'DK', '2': 'FD', '4': 'MGM', '20': 'CZR', '73': 'UD' }, games: {},
    props: [[
      'g', 'wr', 'rec', 8.5,
      [[1, 8.5, -110, -110, 5, null, null], [2, 7.5, -115, -105, 5, null, null], [4, 8.5, -110, -110, 5, null, null], [20, 8.5, -105, -115, 5, null, null], [73, 7.5, -122, -122, 5, null, null]],
    ]],
  }
  const f = parseFeed('nfl', raw)!
  it('FanDuel 7.5 vs three books at 8.5: Over is estimated, above 50%, and +EV vs FanDuel\'s price', () => {
    const r = buildBoard(f, { target: 'FD', now: 0 })[0]
    expect(r.target.book).toBe('FD')
    expect(r.target.line).toBe(7.5)
    expect(r.side).toBe('over')
    expect(r.hitSrc).toBe('est')
    expect(r.points).toBe(3)
    expect(r.hit!).toBeGreaterThan(0.55)
    expect(r.mktEdge).not.toBeNull()
    near(r.mktEdge!, r.hit! * decimal(-115) - 1)
    expect(r.mktEdge!).toBeGreaterThan(0)
    expect(toneOf(r)).toBe('green')
  })
  it('leaves the target sportsbook out of the fair value', () => {
    const row = [...f.byKey.values()][0]!
    const h = hitChance(row.books, 7.5, 'FD', 2, undefined, 'median', 'rec')
    const hWithout = hitChance(
      [bk(1, 'DK', 8.5, -110, -110), bk(4, 'MGM', 8.5, -110, -110), bk(20, 'CZR', 8.5, -105, -115)],
      7.5, undefined, 2, undefined, 'median', 'rec',
    )
    expect(h.src).toBe('est')
    expect(h.points).toBe(3)
    near(h.over!, hWithout.over!)
  })
  it('works the same way for every pick em target when all sportsbooks sit nearby', () => {
    const raw2 = {
      v: 1, league: 'nba', fetchedAt: 0,
      books: { '1': 'DK', '2': 'FD', '4': 'MGM', '20': 'CZR', '86': 'FAN', '36': 'SCR', '72': 'PP', '73': 'UD', '84': 'P6' },
      games: {},
      props: [[
        'g', 'p', 'pts', 26.5,
        [
          [1, 26.5, -110, -110, 5, null, null], [2, 26.5, -110, -110, 5, null, null], [4, 26.5, -110, -110, 5, null, null],
          [20, 26.5, -110, -110, 5, null, null], [86, 26.5, -110, -110, 5, null, null], [36, 26.5, -110, -110, 5, null, null],
          [72, 24.5, -118, -118, 5, null, null], [73, 24.5, -122, -122, 5, null, null], [84, 24.5, -125, -125, 5, null, null],
        ],
      ]],
    }
    const f2 = parseFeed('nba', raw2)!
    for (const target of ['PP', 'UD', 'P6'] as const) {
      const r = buildBoard(f2, { target, now: 0, be: 0.5421 })[0]
      expect(r.hitSrc).toBe('est')
      expect(r.hit!).toBeGreaterThan(0.55)
      expect(r.points).toBe(6)
    }
    // DraftKings is on the consensus 26.5: exact books, not an estimate, and DK is excluded.
    const dk = buildBoard(f2, { target: 'DK', now: 0 })[0]
    expect(dk.hitSrc).toBe('exact')
    expect(dk.points).toBe(5) // FD, MGM, CZR, FAN, SCR — not DK itself
    near(dk.hit!, 0.5)
  })
  it('shifts onto a sportsbook that is the outlier, excluding that book', () => {
    const raw3 = {
      v: 1, league: 'nba', fetchedAt: 0,
      books: { '1': 'DK', '2': 'FD', '4': 'MGM', '20': 'CZR', '86': 'FAN', '36': 'SCR' },
      games: {},
      props: [[
        'g', 'p', 'pts', 26.5,
        [
          [1, 26.5, -110, -110, 5, null, null], [2, 26.5, -110, -110, 5, null, null], [4, 26.5, -110, -110, 5, null, null],
          [20, 24.5, -110, -110, 5, null, null], [86, 26.5, -110, -110, 5, null, null], [36, 26.5, -110, -110, 5, null, null],
        ],
      ]],
    }
    const r = buildBoard(parseFeed('nba', raw3)!, { target: 'CZR', now: 0 })[0]
    expect(r.target.line).toBe(24.5)
    expect(r.hitSrc).toBe('est')
    expect(r.points).toBe(5)
    expect(r.hit!).toBeGreaterThan(0.55)
    expect(r.side).toBe('over')
    near(r.mktEdge!, r.hit! * decimal(-110) - 1)
  })
})

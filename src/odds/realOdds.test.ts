import { describe, expect, it } from 'vitest'
import { agoLabel, EX_BOOKS, isFreshFeed, linkFor, lineSrcLabel, marketLineLabel, modalMainLine, parseFeed, priceText, realFor, STALE_MS, type RealBook } from './realOdds'
import { BOOK_LOGO, BOOK_NAME } from './BookMark'

const raw = {
  v: 1, league: 'nba', fetchedAt: 1_000_000, books: { '1': 'DK', '2': 'FD', '72': 'PP' }, games: { '401': 9 },
  props: [['401', '77', 'pts', 22.5, [[72, 22.5, -118, -118, 3, 5, 6], [2, 23.5, -105, -125, 1, 3, 4], [1, 22.5, -110, -110, 2, 1, 'https://www.gambly.com/deeplink/odds/1/x/22.500']]]],
}

describe('realOdds', () => {
  it('parses the slim feed, books in sportsbook order first', () => {
    const f = parseFeed('nba', raw)!
    const r = realFor(f, '401', '77', 'pts')!
    expect(r.line).toBe(22.5)
    expect(r.books.map(b => b.book)).toEqual(['DK', 'FD', 'PP'])
    expect(r.books[2].dfs).toBe(true)
    expect(realFor(f, '401', '77', 'reb')).toBeUndefined()
  })
  it('rejects another league or a bad shape', () => {
    expect(parseFeed('nfl', raw)).toBeNull()
    expect(parseFeed('nba', { v: 2 })).toBeNull()
  })
  it('appends utm_campaign=austinperkins to Gambly deeplinks', () => {
    const f = parseFeed('nba', raw)!
    const books = realFor(f, '401', '77', 'pts')!.books
    const dk = books.find(b => b.book === 'DK')!
    const fd = books.find(b => b.book === 'FD')!
    expect(linkFor(dk, 'over')).toBe('https://www.gambly.com/deeplink/odds/1/1/22.500?utm_campaign=austinperkins')
    expect(linkFor(dk, 'under')).toBe('https://www.gambly.com/deeplink/odds/1/x/22.500?utm_campaign=austinperkins')
    expect(linkFor(fd, 'over')).toBe('https://www.gambly.com/deeplink/odds/2/3/23.500?utm_campaign=austinperkins')
    expect(linkFor({ ...dk, underRef: 'https://evil.example/x' }, 'under')).toBeNull()
    expect(linkFor({ ...dk, overRef: null }, 'over')).toBeNull()
    expect(linkFor({ ...dk, underRef: 'https://www.gambly.com/deeplink/odds/1/x/22.500?foo=1' }, 'under')).toBe('https://www.gambly.com/deeplink/odds/1/x/22.500?foo=1&utm_campaign=austinperkins')
  })
  it('labels', () => {
    expect(priceText(120)).toBe('+120')
    expect(priceText(-110)).toBe('-110')
    expect(agoLabel(0, 30_000)).toBe('updated just now')
    expect(agoLabel(0, 7 * 60_000)).toBe('updated 7 min ago')
  })
  it('names the footer Market line, a single book, or OTB line', () => {
    const f = parseFeed('nba', raw)!
    const r = realFor(f, '401', '77', 'pts')!
    expect(marketLineLabel(r)).toBe('Market line')
    expect(lineSrcLabel('real', r)).toBe('Market line')
    expect(lineSrcLabel('avg')).toBe('OTB line')
    expect(lineSrcLabel('sim')).toBe('OTB line')
    expect(lineSrcLabel('user', r)).toBe('Your line')
    const one = { ...r, books: r.books.filter(b => b.book === 'DK') }
    expect(marketLineLabel(one)).toBe('DraftKings line')
    expect(lineSrcLabel('book', one)).toBe('DraftKings line')
  })
})

describe('feed freshness', () => {
  const feedAt = (at: number) => parseFeed('nba', { ...raw, fetchedAt: at })!
  it('is 5 minutes', () => {
    expect(STALE_MS).toBe(10 * 60_000)
  })
  it('treats a feed as fresh at or under 5 minutes', () => {
    const f = feedAt(1_000_000)
    expect(isFreshFeed(f, 1_000_000)).toBe(true)
    expect(isFreshFeed(f, 1_000_000 + 10 * 60_000)).toBe(true)
  })
  it('treats a feed as missing once it is older than 5 minutes', () => {
    const f = feedAt(1_000_000)
    expect(isFreshFeed(f, 1_000_000 + 10 * 60_000 + 1)).toBe(false)
    expect(isFreshFeed(null, 1_000_000)).toBe(false)
    expect(isFreshFeed(undefined, 1_000_000)).toBe(false)
  })
})

describe('modalMainLine', () => {

  const b = (book: string, line: number): RealBook => ({ book, bookId: 1, line, over: -110, under: -110, ageMin: 1, dfs: false, overRef: null, underRef: null })
  it('is the most common main line at the reference books', () => {
    expect(modalMainLine([b('DK', 3.5), b('FD', 3.5), b('MGM', 4.5), b('CZR', 3.5)])).toBe(3.5)
  })
  it('breaks a sportsbook-only tie toward the median, not the lower outlier', () => {
    expect(modalMainLine([b('DK', 3.5), b('FD', 4.5), b('MGM', 3.5), b('CZR', 4.5)])).toBe(4.5)
  })
  it('ignores pick em apps when the sportsbooks already have a unique mode', () => {
    expect(modalMainLine([b('DK', 7.5), b('FD', 7.5), { ...b('PP', 9.5), dfs: true }, { ...b('UD', 9.5), dfs: true }, { ...b('P6', 9.5), dfs: true }])).toBe(7.5)
  })
  it('uses every book to break a sportsbook tie, so most at matches the rows (Demond Williams Jr. rushing)', () => {
    // CZR 24.5, SCR 19.5, PP 24.5, UD 24.5 — old rule voted only CZR vs SCR and picked the lower 19.5
    expect(modalMainLine([
      b('CZR', 24.5),
      { ...b('SCR', 19.5), over: -130, under: 100 },
      { ...b('PP', 24.5), dfs: true, over: -118, under: -118 },
      { ...b('UD', 24.5), dfs: true, over: -112, under: null },
    ])).toBe(24.5)
  })
  it('overrides a feed headline that is not the mode', () => {
    const raw = {
      v: 1, league: 'nba', fetchedAt: 1_000_000, books: { '1': 'DK', '2': 'FD', '3': 'MGM', '20': 'CZR' }, games: { '401': 9 },
      props: [['401', '77', 'pts', 10.5, [
        [1, 7.5, -110, -110, 1, null, null],
        [2, 7.5, -110, -110, 1, null, null],
        [3, 7.5, -108, -112, 1, null, null],
        [20, 10.5, 120, -150, 1, null, null],
      ]]],
    }
    expect(parseFeed('nba', raw)!.byKey.get('401.77.pts')!.line).toBe(7.5)
  })
})

describe('exchange and prediction-market books', () => {
  const b = (book: string, line: number, extra: Partial<RealBook> = {}): RealBook => ({
    book, bookId: 1, line, over: -110, under: -110, ageMin: 1, dfs: false, overRef: null, underRef: null, ...extra,
  })
  it('names and logos: four have marks, UDP is a text chip', () => {
    expect(BOOK_NAME.KAL).toBe('Kalshi')
    expect(BOOK_NAME.PLY).toBe('Polymarket')
    expect(BOOK_NAME.NOV).toBe('Novig')
    expect(BOOK_NAME.PRX).toBe('Prophet Exchange')
    expect(BOOK_NAME.UDP).toBe('Underdog Prediction Market')
    expect(BOOK_LOGO.KAL).toBe('/books/kal.png')
    expect(BOOK_LOGO.PLY).toBe('/books/ply.png')
    expect(BOOK_LOGO.NOV).toBe('/books/nov.png')
    expect(BOOK_LOGO.PRX).toBe('/books/prx.png')
    expect(BOOK_LOGO.UDP).toBeUndefined()
    expect(EX_BOOKS).toEqual(['KAL', 'PLY', 'NOV', 'PRX', 'UDP'])
  })
  it('keeps the sportsbook-first headline when exchanges outnumber it', () => {
    expect(modalMainLine([
      b('DK', 7.5), b('FD', 7.5),
      b('KAL', 9.5), b('NOV', 9.5), b('PLY', 9.5),
    ])).toBe(7.5)
  })
  it('lets exchanges vote in the fallback when sportsbooks tie', () => {
    expect(modalMainLine([
      b('CZR', 24.5), b('SCR', 19.5),
      b('KAL', 24.5), b('NOV', 24.5),
    ])).toBe(24.5)
  })
  it('parses the new book ids, sorts them after sportsbooks, and does not mark them dfs', () => {
    const raw = {
      v: 1, league: 'nfl', fetchedAt: 1_000_000,
      books: { '1': 'DK', '105': 'KAL', '89': 'NOV', '66': 'PRX', '111': 'PLY', '121': 'UDP', '72': 'PP' },
      games: { '401': 9 },
      props: [['401', '77', 'ryds', 24.5, [
        [72, 24.5, -118, -118, 3, null, null],
        [105, 24.5, -126, 105, 1, 'https://www.gambly.com/deeplink/odds/105/9/24.500', null],
        [89, 24.5, -102, -118, 1, 88, 89],
        [1, 24.5, -110, -110, 2, 1, 2],
        [121, 24.5, -132, 110, 1, null, null],
      ]]],
    }
    const r = parseFeed('nfl', raw)!.byKey.get('401.77.ryds')!
    expect(r.books.map(x => x.book)).toEqual(['DK', 'KAL', 'NOV', 'UDP', 'PP'])
    expect(r.books.filter(x => x.book !== 'PP').every(x => x.dfs === false)).toBe(true)
    const kal = r.books.find(x => x.book === 'KAL')!
    expect(linkFor(kal, 'over')).toBe('https://www.gambly.com/deeplink/odds/105/9/24.500?utm_campaign=austinperkins')
    expect(linkFor(kal, 'under')).toBeNull()
    expect(linkFor(r.books.find(x => x.book === 'UDP')!, 'over')).toBeNull()
    expect(r.line).toBe(24.5)
  })
  it('ignores an unknown book id that is missing from the feed books map', () => {
    const raw = {
      v: 1, league: 'nba', fetchedAt: 1_000_000, books: { '1': 'DK' }, games: { '401': 9 },
      props: [['401', '77', 'pts', 22.5, [
        [1, 22.5, -110, -110, 1, null, null],
        [999, 30.5, -110, -110, 1, null, null],
      ]]],
    }
    const r = parseFeed('nba', raw)!.byKey.get('401.77.pts')!
    expect(r.books.map(x => x.book)).toEqual(['DK'])
  })
})


import { describe, expect, it } from 'vitest'
import { slimBoard, mergeClosing, pickModalLine, americanPrice, BOOKS, MAX_LINE_AGE_MS, type EspnGame, type RosterPlayer, type UaPerson, type UaBoard, type Feed, type FeedBook, type FeedProp } from './slim.ts'

const NOW = Date.parse('2026-11-28T20:15:00Z')
const KICK = '2026-11-28T17:00:00Z'
const CLOSE_AT = '2026-11-28T17:08:00Z'
const games: EspnGame[] = [{
  id: '401858314',
  start: KICK,
  home: { abbr: 'SYR', names: ['Syracuse Orange', 'Syracuse'] },
  away: { abbr: 'ND', names: ['Notre Dame Fighting Irish', 'Notre Dame'] },
}]
const roster: RosterPlayer[] = [
  { id: '5261613', name: 'Tylik Hill', team: 'SYR' },
  { id: '4691315', name: 'Umari Hatcher', team: 'SYR' },
]
const teams = new Map<number, string>([[10, 'Notre Dame Fighting Irish'], [20, 'Syracuse Orange']])
const people = new Map<number, UaPerson>([
  [467954, { id: 467954, firstName: 'Tylik', lastName: 'Hill' }],
  [86303, { id: 86303, firstName: 'Umari', lastName: 'Hatcher' }],
])

function line(book: number, points: number, statusId: number, extra?: { disabled?: boolean; modifiedOn?: string; price?: number }) {
  return { marketSourceId: book, points, price: extra?.price ?? -110, statusId, disabled: extra?.disabled ?? false, modifiedOn: extra?.modifiedOn ?? CLOSE_AT, marketLineId: book * 1000 }
}
function group(opts: { betTypeId: number; isLive?: boolean; statusId?: number; personId: number; lines: ReturnType<typeof line>[]; bucket?: 'pregame' | 'live'; period?: number; sub?: string | null }) {
  const sides: Record<string, { sideIndex: number; personId: number; marketSourceLines: Record<string, ReturnType<typeof line>> }> = {
    o: { sideIndex: 0, personId: opts.personId, marketSourceLines: Object.fromEntries(opts.lines.map((l, i) => [`o${i}`, l])) },
    u: { sideIndex: 1, personId: opts.personId, marketSourceLines: Object.fromEntries(opts.lines.map((l, i) => [`u${i}`, { ...l, price: -110 }])) },
  }
  return {
    eventId: 124932,
    eventName: 'Notre Dame Fighting Irish - ND @ Syracuse Orange - SYR',
    eventStart: KICK,
    isLive: opts.isLive ?? false,
    statusId: opts.statusId ?? 1,
    betTypeId: opts.betTypeId,
    betSubType: opts.sub ?? null,
    eventTeams: { a: { teamId: 10, sideIndex: 0 }, h: { teamId: 20, sideIndex: 1 } },
    sides,
  }
}
function board(pregame: object[], live: object[] = [], periodTypeId = 1): UaBoard {
  return {
    success: true,
    data: {
      lastUpdated: NOW,
      odds: {
        ncaaf: {
          periodTypes: {
            fg: { periodTypeId, pregame: Object.fromEntries(pregame.map((g, i) => [`p${i}`, g])), live: Object.fromEntries(live.map((g, i) => [`l${i}`, g])) },
          },
        },
      },
    },
  } as UaBoard
}
function slim(b: UaBoard) {
  return slimBoard({ league: 'cfb', board: b, teams, people, games, roster, now: NOW })
}

describe('slimBoard closing pregame lines', () => {
  it('still keeps an open pregame line', () => {
    const f = slim(board([group({ betTypeId: 12, personId: 467954, lines: [line(36, 34.5, 1)] })]))
    const row = f.props.find(p => p[1] === '5261613' && p[2] === 'ryds')
    expect(row?.[3]).toBe(34.5)
    expect(f.games['401858314']).toBe(124932)
  })

  it('keeps the last pregame quote after kickoff (group isLive, status 2, line status 2)', () => {
    const f = slim(board([group({
      betTypeId: 12, personId: 467954, isLive: true, statusId: 2,
      lines: [line(36, 34.5, 2), line(73, 33.5, 2)],
    })]))
    const row = f.props.find(p => p[1] === '5261613' && p[2] === 'ryds')
    expect(row?.[3]).toBe(34.5)
    expect(row?.[4].map(b => b[1]).sort()).toEqual([33.5, 34.5])
  })

  it('does not use a live-bucket in-play number in place of the pregame close', () => {
    const pre = group({
      betTypeId: 16, personId: 86303, isLive: true, statusId: 2,
      lines: [line(2, 61.5, 2), line(4, 61.5, 2), line(20, 62.5, 2)],
    })
    const live = group({
      betTypeId: 16, personId: 86303, isLive: true, statusId: 2,
      lines: [line(2, 20.5, 2, { modifiedOn: '2026-11-28T19:02:14Z' })],
    })
    const f = slim(board([pre], [live]))
    const row = f.props.find(p => p[1] === '4691315' && p[2] === 'ryd')
    expect(row?.[3]).toBe(61.5)
  })

  it('drops disabled or settled (status 3) quotes', () => {
    const f = slim(board([group({
      betTypeId: 12, personId: 467954, isLive: true, statusId: 2,
      lines: [line(36, 34.5, 3), line(2, 33.5, 2, { disabled: true })],
    })]))
    expect(f.props.find(p => p[1] === '5261613')).toBeUndefined()
  })
})

describe('pickModalLine / consensus', () => {
  it('lets every book break a sportsbook tie (24.5 vs a lone 19.5)', () => {
    expect(pickModalLine([24.5, 19.5], [24.5, 19.5, 24.5, 24.5])).toBe(24.5)
  })
  it('keeps a unique sportsbook mode when pick em apps disagree', () => {
    expect(pickModalLine([7.5, 7.5], [7.5, 7.5, 9.5, 9.5, 9.5])).toBe(7.5)
  })
  it('does not break a 2-2 sportsbook tie by picking the lower number', () => {
    expect(pickModalLine([3.5, 4.5, 3.5, 4.5], [3.5, 4.5, 3.5, 4.5])).toBe(4.5)
  })
})

describe('mergeClosing', () => {
  const book = (age: number): FeedBook => [36, 34.5, -110, -110, age, null, null]
  const prop = (age: number): FeedProp => ['401858314', '5261613', 'ryds', 34.5, [book(age)]]
  const empty = (fetchedAt: number): Feed => ({
    v: 1, league: 'cfb', fetchedAt, sourceUpdated: fetchedAt, books: { '36': 'SCR' }, games: {}, props: [],
    stats: { events: 0, eventsMatched: 0, unmatchedEvents: [], players: 0, playersMatched: 0, unmatchedPlayers: 0, rows: 0, lines: 0, dropped: {} },
  })
  const prev: Feed = { ...empty(NOW - 10 * 60_000), games: { '401858314': 124932 }, props: [prop(5)], stats: { ...empty(0).stats, rows: 1, lines: 1 } }

  it('carries a closing line that left the new board and advances its age', () => {
    const out = mergeClosing(prev, empty(NOW), NOW)
    expect(out.stats.carried).toBe(1)
    expect(out.props[0][3]).toBe(34.5)
    expect(out.props[0][4][0][4]).toBe(15)
    expect(out.games['401858314']).toBe(124932)
  })
  it('does not carry a line older than MAX_LINE_AGE_MS', () => {
    const stale: Feed = { ...prev, props: [prop((MAX_LINE_AGE_MS / 60_000) - 1)] }
    const out = mergeClosing(stale, empty(NOW + 5 * 60_000), NOW + 5 * 60_000)
    expect(out.props).toEqual([])
    expect(out.stats.carried).toBeUndefined()
  })
  it('lets a fresh quote win over a carried one', () => {
    const next: Feed = { ...empty(NOW), games: { '401858314': 124932 }, props: [prop(1)], stats: { ...empty(0).stats, rows: 1, lines: 1 } }
    const out = mergeClosing(prev, next, NOW)
    expect(out.stats.carried ?? 0).toBe(0)
    expect(out.props).toHaveLength(1)
    expect(out.props[0][4][0][4]).toBe(1)
  })
})

describe('exchange / prediction-market books', () => {
  it('maps the five new Unabated sources as kind ex', () => {
    expect(BOOKS[66]).toMatchObject({ short: 'PRX', kind: 'ex' })
    expect(BOOKS[89]).toMatchObject({ short: 'NOV', kind: 'ex' })
    expect(BOOKS[105]).toMatchObject({ short: 'KAL', kind: 'ex' })
    expect(BOOKS[111]).toMatchObject({ short: 'PLY', kind: 'ex' })
    expect(BOOKS[121]).toMatchObject({ short: 'UDP', kind: 'ex' })
    // Left out: 107 Polymarket offshore, 118 theScore Fast, 80 BetMGM Direct
    expect(BOOKS[107]).toBeUndefined()
    expect(BOOKS[118]).toBeUndefined()
    expect(BOOKS[80]).toBeUndefined()
  })
  it('keeps a unique sportsbook mode when exchanges outnumber it', () => {
    expect(pickModalLine([24.5, 24.5], [24.5, 24.5, 19.5, 19.5, 19.5])).toBe(24.5)
  })
  it('lets exchanges vote in the all-lines fallback when sportsbooks tie', () => {
    expect(pickModalLine([24.5, 19.5], [24.5, 19.5, 24.5, 24.5])).toBe(24.5)
  })
  it('uses every posted line when there are no sportsbooks', () => {
    expect(pickModalLine([], [9.5, 9.5, 8.5])).toBe(9.5)
  })
  it('slims a Kalshi and Novig quote onto the prop alongside sportsbooks', () => {
    const f = slim(board([group({
      betTypeId: 12, personId: 467954,
      lines: [line(2, 34.5, 1), line(105, 34.5, 1, { price: -126 }), line(89, 34.5, 1, { price: -102 })],
    })]))
    const row = f.props.find(p => p[1] === '5261613' && p[2] === 'ryds')
    expect(row?.[3]).toBe(34.5)
    const ids = row![4].map(b => b[0]).sort((a, b) => a - b)
    expect(ids).toEqual([2, 89, 105])
    expect(f.books['105']).toBe('KAL')
    expect(f.books['89']).toBe('NOV')
  })
})

describe('americanPrice', () => {
  it('keeps a format-1 American price and does not invent one', () => {
    expect(americanPrice(-114, -114, 1)).toBe(-114)
    expect(americanPrice(120, 120, 1)).toBe(120)
    expect(americanPrice(null, null, 1)).toBeNull()
    expect(americanPrice(undefined, undefined, undefined)).toBeNull()
    expect(americanPrice(0.557388, 0.557388, 1)).toBeNull()
    expect(americanPrice(-10645, -10645, 1)).toBeNull()
  })
  it('prefers Kalshi\'s provided American price over converting the probability', () => {
    // Live feed: sourceFormat 4, sourcePrice 0.437052, price +128 (conversion would round to +129)
    expect(americanPrice(128, 0.437052, 4)).toBe(128)
    expect(americanPrice(-126, 0.557388, 4)).toBe(-126)
  })
  it('converts a format-4 probability only when no American price is present', () => {
    expect(americanPrice(null, 0.557388, 4)).toBe(-126)
    expect(americanPrice(undefined, 0.5, 4)).toBe(-100)
    expect(americanPrice(null, 0, 4)).toBeNull()
    expect(americanPrice(null, 1, 4)).toBeNull()
    expect(americanPrice(null, 0.557388, 1)).toBeNull()
  })
})


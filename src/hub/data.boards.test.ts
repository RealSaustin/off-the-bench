import { afterEach, describe, expect, it, vi } from 'vitest'
import { BOARD_COLLEGE_MS, boardKickoffDue, hubClient, loadBoards, resetCollegeSkip, withFreshBoards, type Boards } from './data'
import { scoreboardUrl, type HubGame } from './espn'
import { freshGames, noteFresh } from './liveFeed'

afterEach(() => {
  resetCollegeSkip()
  freshGames.clear()
  hubClient.clear()
  vi.restoreAllMocks()
})

const UT = '401856880'
const TEX = '401856756'
const tip = (minsFromNow: number) => new Date(Date.now() + minsFromNow * 60_000).toISOString()

function ev(opts: { id: string; state: 'pre' | 'in' | 'post'; start: string; home: string; away: string; hs?: string; as?: string; line?: string }) {
  const typ = opts.state === 'in'
    ? { state: 'in', name: 'STATUS_IN_PROGRESS', detail: '3:31 - 2nd', shortDetail: '3:31 - 2nd' }
    : opts.state === 'post'
      ? { state: 'post', name: 'STATUS_FINAL', detail: 'Final', shortDetail: 'Final' }
      : { state: 'pre', name: 'STATUS_SCHEDULED', detail: 'Fri, 6:00 PM', shortDetail: '6:00 PM' }
  const side = (homeAway: 'home' | 'away', abbr: string, score: string | undefined, record: string) => ({
    homeAway, score: score ?? '0', records: [{ type: 'total', summary: record }],
    team: { id: abbr, abbreviation: abbr, displayName: abbr, shortDisplayName: abbr },
  })
  return {
    id: opts.id, date: opts.start, week: { number: 13 }, season: { year: 2026, type: 2 },
    status: { displayClock: opts.state === 'in' ? '3:31' : '0:00', period: opts.state === 'in' ? 2 : 0, type: typ },
    competitions: [{
      date: opts.start,
      competitors: [
        side('home', opts.home, opts.state === 'pre' ? undefined : opts.hs ?? '31', '11-0'),
        side('away', opts.away, opts.state === 'pre' ? undefined : opts.as ?? '0', '5-6'),
      ],
      odds: opts.line ? [{ details: opts.line }] : [],
    }],
  }
}

const preBoard = (start: string) => ({ events: [
  ev({ id: TEX, state: 'in', start: tip(-90), home: 'TA&M', away: 'TEX', hs: '6', as: '13' }),
  ev({ id: UT, state: 'pre', start, home: 'UTAH', away: 'WVU', line: 'UTAH -25.5' }),
] })
const liveBoard = (start: string) => ({ events: [
  ev({ id: TEX, state: 'in', start: tip(-90), home: 'TA&M', away: 'TEX', hs: '6', as: '13' }),
  ev({ id: UT, state: 'in', start, home: 'UTAH', away: 'WVU', hs: '31', as: '0' }),
] })

const cfbOf = (b: Boards) => b.bySport.cfb
const utah = (b: Boards) => cfbOf(b).find(g => g.id === UT)

describe('boardKickoffDue', () => {
  const pre = (start: string): HubGame => ({
    id: '1', sport: 'cfb', state: 'pre', start, period: 0, clock: '', detail: '', shortDetail: '',
    home: { id: 'h', abbr: 'UTAH', name: 'Utah', short: 'Utah', score: null },
    away: { id: 'a', abbr: 'WVU', name: 'West Virginia', short: 'West Virginia', score: null },
  })
  it('is due when a pregame tip is close or already past, and not when it is still hours away or long gone', () => {
    const now = Date.parse('2026-11-27T19:27:00-08:00')
    expect(boardKickoffDue([pre('2026-11-28T08:00:00Z')], now)).toBe(false)
    expect(boardKickoffDue([pre('2026-11-28T03:30:00Z')], now)).toBe(true)
    expect(boardKickoffDue([pre('2026-11-28T02:00:00Z')], now)).toBe(true)
    expect(boardKickoffDue([pre('2026-11-27T15:00:00Z')], now)).toBe(false)
    expect(boardKickoffDue([{ ...pre('2026-11-28T02:00:00Z'), state: 'in', home: { ...pre('').home, score: 31 } }], now)).toBe(false)
  })
})

describe('loadBoards college skip', () => {
  it('reuses the latest same-URL CFB rows so a stale Scores snapshot cannot hide a live kickoff', async () => {
    const start = tip(-90)
    const fetched: string[] = []
    vi.spyOn(hubClient, 'getJson').mockImplementation(async (url: string) => {
      fetched.push(url)
      return fetched.length === 1 ? preBoard(start) : liveBoard(start)
    })
    const t0 = Date.now()
    const scoresKey = await loadBoards(['cfb'], '20261127', undefined, { cfb: { filter: 'top25' } }, true, t0)
    expect(utah(scoresKey)?.state).toBe('pre')
    expect(fetched).toHaveLength(1)

    const home = await loadBoards(['nba', 'cbb', 'nfl', 'cfb'], '20261127', undefined, {}, true, t0 + 2_000)
    expect(utah(home)?.state).toBe('in')
    expect(utah(home)?.home.score).toBe(31)
    expect(fetched.filter(u => u === scoreboardUrl('cfb')).length).toBe(2)

    const scoresAgain = await loadBoards(['cfb'], '20261127', scoresKey, { cfb: { filter: 'top25' } }, true, t0 + 5_000)
    expect(utah(scoresAgain)?.state).toBe('in')
    expect(utah(scoresAgain)?.home.score).toBe(31)
    expect(utah(scoresAgain)?.away.score).toBe(0)
    // Same URL was just fetched by Home: do not keep the caller's pregame row, and do not hit ESPN again
    expect(fetched.filter(u => u === scoreboardUrl('cfb')).length).toBe(2)
  })

  it('refetches when a pregame kickoff is already due, even if a stale pre snapshot is cached', async () => {
    const start = tip(-90)
    const fetched: string[] = []
    vi.spyOn(hubClient, 'getJson').mockImplementation(async () => {
      fetched.push('cfb')
      return fetched.length === 1 ? preBoard(start) : liveBoard(start)
    })
    const t0 = Date.now()
    const first = await loadBoards(['cfb'], '20261127', undefined, { cfb: { filter: 'top25' } }, true, t0)
    expect(utah(first)?.state).toBe('pre')
    const second = await loadBoards(['cfb'], '20261127', first, { cfb: { filter: 'top25' } }, true, t0 + 5_000)
    expect(utah(second)?.state).toBe('in')
    expect(fetched).toHaveLength(2)
  })

  it('refetches after the college skip window when no kickoff is due', async () => {
    const start = tip(120)
    let n = 0
    vi.spyOn(hubClient, 'getJson').mockImplementation(async () => {
      n += 1
      return n === 1 ? preBoard(start) : liveBoard(start)
    })
    const t0 = Date.now()
    const first = await loadBoards(['cfb'], '20261127', undefined, { cfb: { filter: 'top25' } }, true, t0)
    expect(utah(first)?.state).toBe('pre')
    const skipped = await loadBoards(['cfb'], '20261127', first, { cfb: { filter: 'top25' } }, true, t0 + 5_000)
    expect(utah(skipped)?.state).toBe('pre')
    expect(n).toBe(1)
    const later = await loadBoards(['cfb'], '20261127', first, { cfb: { filter: 'top25' } }, true, t0 + BOARD_COLLEGE_MS + 1)
    expect(utah(later)?.state).toBe('in')
    expect(n).toBe(2)
  })

  it('applies the same URL-cache upgrade on the CBB board', async () => {
    const start = tip(-20)
    const id = '401'
    const evOf = (state: 'pre' | 'in') => ({ events: [ev({ id, state, start, home: 'DUKE', away: 'UNC', hs: state === 'in' ? '44' : undefined, as: state === 'in' ? '40' : undefined })] })
    let n = 0
    vi.spyOn(hubClient, 'getJson').mockImplementation(async () => { n += 1; return n === 1 ? evOf('pre') : evOf('in') })
    const t0 = Date.now()
    // First response is already past tip, so kickoff-due forces the second caller to refetch instead of skipping
    const a = await loadBoards(['cbb'], '20261127', undefined, {}, true, t0)
    expect(a.bySport.cbb[0]?.state).toBe('pre')
    const b = await loadBoards(['cbb'], '20261127', a, {}, true, t0 + 3_000)
    expect(b.bySport.cbb[0]?.state).toBe('in')
    expect(b.bySport.cbb[0]?.home.score).toBe(44)
    expect(n).toBe(2)
  })
})

describe('withFreshBoards', () => {
  it('lifts a stale pregame row when another board already saw the game live', () => {
    const start = tip(-90)
    const live: HubGame = {
      id: UT, sport: 'cfb', state: 'in', start, period: 2, clock: '3:31', detail: '3:31 - 2nd', shortDetail: '3:31 - 2nd',
      home: { id: 'UTAH', abbr: 'UTAH', name: 'UTAH', short: 'UTAH', score: 31 },
      away: { id: 'WVU', abbr: 'WVU', name: 'WVU', short: 'WVU', score: 0 },
    }
    const stale: HubGame = { ...live, state: 'pre', period: 0, clock: '', detail: '', shortDetail: '6:00 PM', home: { ...live.home, score: null }, away: { ...live.away, score: null } }
    const now = Date.now()
    noteFresh(live, undefined, now)
    const boards: Boards = { games: [stale], bySport: { nba: [], cbb: [], nfl: [], cfb: [stale] }, failed: [] }
    const next = withFreshBoards(boards, now)
    expect(next.bySport.cfb[0].state).toBe('in')
    expect(next.bySport.cfb[0].home.score).toBe(31)
  })
})

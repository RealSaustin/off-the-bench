import { describe, expect, it } from 'vitest'
import { parseScoreboard, parseSummary, type HubGame } from './espn'
import { periodBreak, stopOfPlay, stoppageOf, timeoutCap, timeoutPips } from './stoppage'
import { breakOf } from '../../push-worker/src/alerts'
import nbaTo from './__fixtures__/stop-nba-sum-okc-mia-timeout-401910030.json'
import nbaHalf from './__fixtures__/stop-nba-sum-den-chi-halftime-401910032.json'
import nbaSb from './__fixtures__/stop-nba-sb-20261122-1706.json'
import cbbSum from './__fixtures__/stop-cbb-sum-usm-val-401928999.json'
import cbbSb from './__fixtures__/stop-cbb-sb-20261122-1706.json'
import nflSb from './__fixtures__/stop-nfl-sb-min-sf-official-173033.json'
import nflSum from './__fixtures__/stop-nfl-sum-min-sf-official-401873077.json'
import { noteSeedForTest, withBoardTimeouts } from './data'

// Real ESPN answers captured live on 2026-11-22 around 5:06 PM PST (trimmed to the header and the newest plays)
describe('NBA (real summary, OKC at MIA, 6:52 in the 4th, Heat full timeout)', () => {
  const d = parseSummary(nbaTo, 'nba')
  const g = d.game!
  it('timeouts left come from the summary header (timeoutsAvailable): MIA 3, OKC 2', () => {
    expect(g.status).toBe('STATUS_IN_PROGRESS')
    expect(g.situation?.homeTimeouts).toBe(3)
    expect(g.situation?.awayTimeouts).toBe(2)
    // 4th quarter, 6:52 left: at most 4 can be used in the quarter
    expect(timeoutPips(g)).toEqual({ home: { left: 3, cap: 4 }, away: { left: 2, cap: 4 } })
  })
  it('the newest play is the Heat timeout at the current clock: Timeout · MIA', () => {
    expect(d.plays[0].type).toBe('Full Timeout')
    expect(stoppageOf(g, d.plays)).toEqual({ kind: 'timeout', label: 'Timeout · MIA', side: 'home' })
  })
  it('clears when the next play arrives or the clock runs', () => {
    const next = { ...d.plays[0], type: 'Substitution', text: 'Pelle Larsson enters the game' }
    expect(stoppageOf(g, [next, ...d.plays])).toBeNull()
    expect(stoppageOf({ ...g, clock: '6:40' }, d.plays)).toBeNull()
  })
  it('the scoreboard alone (no plays) says the same from its lastPlay type, and has no timeout counts', () => {
    const sb = parseScoreboard(nbaSb, 'nba').find(x => x.id === '401910030')!
    expect(sb.situation?.lastPlayType).toBe('Full Timeout')
    expect(stoppageOf(sb)).toEqual({ kind: 'timeout', label: 'Timeout · MIA', side: 'home' })
    expect(timeoutPips(sb)).toBeNull()
    // a newer lastPlay from a game summary never inherits the scoreboard's timeout type
    expect(stoppageOf({ ...sb, situation: { ...sb.situation, lastPlay: 'Shai Gilgeous-Alexander makes 2-foot layup' } })).toBeNull()
  })
})

describe('NBA halftime (real DEN at CHI)', () => {
  const d = parseSummary(nbaHalf, 'nba')
  const g = d.game!
  it('ESPN status STATUS_HALFTIME is a Halftime pill, the same rule as the push worker', () => {
    expect(g.status).toBe('STATUS_HALFTIME')
    expect(stoppageOf(g, d.plays)).toEqual({ kind: 'half', label: 'Halftime' })
    expect(breakOf({ sport: 'nba', state: g.state, period: g.period, detail: g.detail, status: g.status! })).toEqual({ period: 2, label: 'Halftime' })
    expect(timeoutPips(g)).toEqual({ home: { left: 5, cap: 7 }, away: { left: 5, cap: 7 } })
  })
  it('scoreboard halftime too', () => {
    const sb = parseScoreboard(nbaSb, 'nba').find(x => x.id === '401910032')!
    expect(stoppageOf(sb)?.label).toBe('Halftime')
  })
})

describe('College basketball (real USM vs VAL): no timeout counts, TV timeouts and team timeouts from plays', () => {
  const d = parseSummary(cbbSum, 'cbb')
  it('ESPN marks timeoutsAvailable false (all zeros), so no pips', () => {
    expect((cbbSum as any).header.competitions[0].timeoutsAvailable).toBe(false)
    expect(d.game!.situation?.homeTimeouts).toBeUndefined()
    expect(timeoutPips(d.game!)).toBeNull()
  })
  it('ESPN play types: OfficialTVTimeOut is a TV timeout, ShortTimeOut is a team timeout', () => {
    expect(stopOfPlay('OfficialTVTimeOut', 'Official TV Timeout')).toBe('tv')
    expect(stopOfPlay('ShortTimeOut', 'Valparaiso Timeout')).toBe('timeout')
    const to = d.plays.find(p => p.type === 'ShortTimeOut')!
    const g: HubGame = { ...d.game!, period: to.period, clock: to.clock }
    expect(stoppageOf(g, [to])?.label).toMatch(/^Timeout · (VAL|USM)$/)
    const tv = d.plays.find(p => p.type === 'OfficialTVTimeOut')!
    expect(stoppageOf({ ...d.game!, period: tv.period, clock: tv.clock }, [tv])).toEqual({ kind: 'tv', label: 'TV timeout' })
  })
  it('halftime on the scoreboard (DEL at UCLA)', () => {
    const sb = parseScoreboard(cbbSb, 'cbb').find(x => x.id === '401920905')!
    expect(stoppageOf(sb)?.label).toBe('Halftime')
  })
})

describe('period breaks match the push worker', () => {
  const base = { state: 'in' as const, detail: '', shortDetail: '' }
  const cases: [HubGame['sport'], number, string, string | null][] = [
    ['nfl', 1, 'STATUS_END_PERIOD', 'End of Q1'], ['nfl', 2, 'STATUS_HALFTIME', 'Halftime'], ['nfl', 3, 'STATUS_END_PERIOD', 'End of Q3'], ['nfl', 4, 'STATUS_END_PERIOD', 'End of regulation'],
    ['nba', 1, 'STATUS_END_PERIOD', 'End of Q1'], ['nba', 2, 'STATUS_END_PERIOD', 'Halftime'], ['cfb', 3, 'STATUS_END_PERIOD', 'End of Q3'],
    ['cbb', 1, 'STATUS_END_PERIOD', 'Halftime'], ['cbb', 1, 'STATUS_HALFTIME', 'Halftime'], ['nfl', 2, 'STATUS_IN_PROGRESS', null],
  ]
  for (const [sport, period, status, label] of cases) it(`${sport} ${period} ${status}`, () => {
    expect(periodBreak({ ...base, sport, period, status })?.label ?? null).toBe(label)
    const push = breakOf({ ...base, sport, period, status })
    if (push) expect(push.label).toBe(label)
  })
})

describe('rules for the pips', () => {
  it('caps', () => {
    expect(timeoutCap('nfl', 2, '5:00')).toBe(3); expect(timeoutCap('nfl', 5, '8:00')).toBe(2)
    expect(timeoutCap('cfb', 4, '1:00')).toBe(3); expect(timeoutCap('cfb', 5, '')).toBe(1)
    expect(timeoutCap('nba', 3, '1:00')).toBe(7); expect(timeoutCap('nba', 4, '6:52')).toBe(4); expect(timeoutCap('nba', 4, '2:59')).toBe(2); expect(timeoutCap('nba', 5, '4:00')).toBe(2)
    expect(timeoutCap('cbb', 2, '5:00')).toBe(0)
  })
  it('football plays', () => {
    expect(stopOfPlay('Timeout', 'Timeout #2 by DET at 00:05.')).toBe('timeout')
    expect(stopOfPlay('Official Timeout', 'Official Timeout at 02:18.')).toBe('official')
    expect(stopOfPlay('Two-minute warning', 'Two-Minute Warning')).toBe('twomin')
    expect(stopOfPlay('Pass Reception', 'J.Goff pass short right to A.St. Brown for 9 yards')).toBeNull()
  })
})

// Real ESPN answers for MIN vs SF (SNF), captured 2026-11-22 5:30:33 PM PST: 11:16 1st quarter, after the SF touchdown
describe('NFL (real scoreboard + summary, MIN vs SF, Official Timeout at 11:16 Q1)', () => {
  const sb = parseScoreboard(nflSb, 'nfl').find(x => x.id === '401873077')!
  const d = parseSummary(nflSum, 'nfl')
  const g = d.game!
  it('the scoreboard situation has the timeouts: 3 and 3 of 3', () => {
    expect(sb.situation?.homeTimeouts).toBe(3)
    expect(sb.situation?.awayTimeouts).toBe(3)
    expect(timeoutPips(sb)).toEqual({ home: { left: 3, cap: 3 }, away: { left: 3, cap: 3 } })
    expect(sb.situation?.lastPlayType).toBe('Official Timeout')
    expect(stoppageOf(sb)).toEqual({ kind: 'official', label: 'Official timeout' })
  })
  it('the summary has no counts; the game page borrows them from a fresh scoreboard row in the same period only', () => {
    expect(timeoutPips(g)).toBeNull()
    const t = Date.parse('2026-11-22T17:30:40-08:00')
    noteSeedForTest(sb, t - 7_000)
    expect(timeoutPips(withBoardTimeouts(g, t))).toEqual({ home: { left: 3, cap: 3 }, away: { left: 3, cap: 3 } })
    expect(timeoutPips(withBoardTimeouts(g, t + 60_000))).toBeNull() // row too old
    expect(timeoutPips(withBoardTimeouts({ ...g, period: 2 }, t))).toBeNull() // other period
  })
  it('the newest play is ESPN\'s Official Timeout at the current clock', () => {
    expect(d.plays[0].type).toBe('Official Timeout')
    expect(stoppageOf(g, d.plays)).toEqual({ kind: 'official', label: 'Official timeout' })
    expect(stoppageOf({ ...g, clock: '11:10' }, d.plays)).toBeNull()
  })
})

describe('tile labels (shortLabel): fewer letters for score tiles, the game header keeps the full label', () => {
  it('shortens only the long ones', async () => {
    const { shortLabel } = await import('./stoppage')
    expect(shortLabel({ kind: 'end', label: 'End of regulation' })).toBe('End of reg')
    expect(shortLabel({ kind: 'official', label: 'Official timeout' })).toBe('Official TO')
    expect(shortLabel({ kind: 'twomin', label: 'Two-minute warning' })).toBe('2-min warning')
    expect(shortLabel({ kind: 'injury', label: 'Injury timeout' })).toBe('Injury TO')
    for (const label of ['Halftime', 'End of Q1', 'End of OT', 'TV timeout', 'Timeout · LAL', 'Timeout']) expect(shortLabel({ kind: 'timeout', label })).toBe(label)
  })
})

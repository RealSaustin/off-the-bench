import { describe, expect, it } from 'vitest'
import { AHEAD_HOLD_MS, freshGames, isAhead, mergeFast, noteFresh, withFresh } from './liveFeed'
import type { GameDetail, Play } from './espn'
import type { HubGame } from './espn'

const g = (o: Partial<HubGame> & { hs: number; as: number }): HubGame => ({ sport: 'nba', id: '9', state: 'in', detail: '', shortDetail: '', period: 3, clock: '5:00', start: '2026-11-04T00:00Z', home: { id: 'h', abbr: 'H', score: o.hs } as HubGame['home'], away: { id: 'a', abbr: 'A', score: o.as } as HubGame['away'], ...o })

describe('freshest source', () => {
  it('orders by period, then clock, then points', () => {
    expect(isAhead(g({ hs: 50, as: 50, period: 4, clock: '11:00' }), g({ hs: 60, as: 60, period: 3, clock: '0:10' }))).toBe(true)
    expect(isAhead(g({ hs: 50, as: 50, clock: '4:30' }), g({ hs: 50, as: 50, clock: '5:00' }))).toBe(true)
    expect(isAhead(g({ hs: 52, as: 50 }), g({ hs: 50, as: 50 }))).toBe(true)
    expect(isAhead(g({ hs: 50, as: 50 }), g({ hs: 50, as: 50 }))).toBe(false)
  })
  it('a scoreboard tile takes a newer summary score and last play, and keeps its own when it is newer', () => {
    freshGames.clear()
    noteFresh(g({ hs: 70, as: 66, clock: '2:10' }), 'Smith makes 3-pt jumper')
    const t = withFresh(g({ hs: 67, as: 66, clock: '2:40' }))
    expect([t.home.score, t.clock, t.situation?.lastPlay]).toEqual([70, '2:10', 'Smith makes 3-pt jumper'])
    const newer = g({ hs: 72, as: 66, clock: '1:50' })
    noteFresh(newer)
    expect(withFresh(newer)).toBe(newer)
    freshGames.clear()
  })
  it('a correction from ESPN (clock put back up) takes over once the further-along copy goes unconfirmed', () => {
    freshGames.clear()
    const t0 = 1_000_000
    // the board said 9:20 in the 4th, then ESPN corrected it to 9:55 (seen live on TTU @ BAY, Nov 21 2026)
    const wrong = g({ sport: 'cfb', hs: 7, as: 17, period: 4, clock: '9:20' })
    const fixed = g({ sport: 'cfb', hs: 7, as: 17, period: 4, clock: '9:55' })
    noteFresh(wrong, undefined, t0)
    noteFresh(fixed, undefined, t0 + 5_000)
    expect(withFresh(fixed, t0 + 5_000).clock).toBe('9:20') // inside the hold: could be a lagged copy, keep the newer one
    noteFresh(fixed, undefined, t0 + AHEAD_HOLD_MS + 1_000)
    expect(withFresh(fixed, t0 + AHEAD_HOLD_MS + 1_000)).toBe(fixed) // nothing confirmed 9:20 since: ESPN's latest wins
    expect(freshGames.get('cfb:9')?.g.clock).toBe('9:55')
    freshGames.clear()
  })
  it('a further-along copy that keeps being confirmed keeps winning over a lagged scoreboard', () => {
    freshGames.clear()
    const t0 = 2_000_000
    const ahead = g({ hs: 80, as: 78, period: 4, clock: '1:10' }), lagged = g({ hs: 78, as: 78, period: 4, clock: '1:40' })
    for (let t = 0; t <= 60_000; t += 3_000) { noteFresh(ahead, undefined, t0 + t); noteFresh(lagged, undefined, t0 + t + 1) }
    expect(withFresh(lagged, t0 + 60_001).clock).toBe('1:10')
    freshGames.clear()
  })
  it('a play from the next period clears the summary status text (no stuck Halftime or End of 3rd)', () => {
    const play = (o: Partial<Play>) => ({ id: 'p9', seq: 9, period: 3, clock: '14:52', homeScore: 10, awayScore: 7, text: 'kickoff', type: 'Kickoff', ...o }) as Play
    const base = (sport: HubGame['sport'], period: number, shortDetail: string) => ({ game: g({ sport, hs: 10, as: 7, period, clock: '0:00', shortDetail }), plays: [play({ id: 'p1', seq: 1, period, clock: '0:00' })] }) as unknown as GameDetail
    const nfl = mergeFast(base('nfl', 2, 'Halftime'), [play({})])
    expect([nfl.game!.period, nfl.game!.clock, nfl.game!.shortDetail]).toEqual([3, '14:52', '14:52 - 3rd'])
    const cbb = mergeFast(base('cbb', 1, 'Halftime'), [play({ period: 2, clock: '19:40' })])
    expect(cbb.game!.shortDetail).toBe('19:40 - 2nd Half')
    const ot = mergeFast(base('nba', 4, 'End of 4th Quarter'), [play({ period: 5, clock: '4:48' })])
    expect(ot.game!.shortDetail).toBe('4:48 - OT')
  })
})

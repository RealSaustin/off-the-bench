import { afterEach, describe, expect, it } from 'vitest'
import { SUMMARY_MS, SUMMARY_STOPPED_MS, summaryWait } from './data'
import type { HubGame, Play } from './espn'
import { getInjuryReport, resetInjuryShare, watcherSportsFor } from '../live/watch'

afterEach(() => { resetInjuryShare() })

const game = (over: Partial<HubGame> = {}): HubGame => ({
  id: '1', sport: 'nba', state: 'in', start: new Date().toISOString(), period: 2, clock: '5:00',
  home: { id: 'h', abbr: 'HOME', name: 'Home', short: 'Home', score: 50 },
  away: { id: 'a', abbr: 'AWAY', name: 'Away', short: 'Away', score: 48 },
  status: 'STATUS_IN_PROGRESS', shortDetail: '2nd 5:00', detail: '2nd 5:00',
  ...over,
} as HubGame)

describe('summaryWait', () => {
  it('keeps the normal cadence while the clock is running', () => {
    expect(summaryWait(game(), [])).toBe(SUMMARY_MS)
  })
  it('slows the full summary during a timeout or period break', () => {
    const timeout = game({ situation: { lastPlay: 'Timeout', lastPlayType: 'tv-timeout', lastPlayTypeOf: 'Timeout' } })
    // stoppageOf may need plays; also try end of period via status
    const half = game({ status: 'STATUS_HALFTIME', shortDetail: 'Halftime', clock: '0:00', period: 2 })
    expect(summaryWait(half, [])).toBe(SUMMARY_STOPPED_MS)
    const end = game({ status: 'STATUS_END_PERIOD', shortDetail: 'End of 2nd', clock: '0:00' })
    expect(summaryWait(end, [])).toBe(SUMMARY_STOPPED_MS)
    const toPlays: Pick<Play, 'type' | 'text' | 'team' | 'period' | 'clock'>[] = [
      { type: 'timeout', text: 'Timeout: Official', team: 'home', period: 2, clock: '5:00' },
    ]
    expect(summaryWait(game({ clock: '5:00', period: 2 }), toPlays as Play[])).toBe(SUMMARY_STOPPED_MS)
  })
  it('uses the normal cadence when the game is not live', () => {
    expect(summaryWait(game({ state: 'post' }))).toBe(SUMMARY_MS)
    expect(summaryWait(undefined)).toBe(SUMMARY_MS)
  })
})

describe('watcherSportsFor', () => {
  it('starts both injury watchers on Home, Scores, More and Props', () => {
    expect(watcherSportsFor('#/')).toEqual(['nba', 'nfl'])
    expect(watcherSportsFor('#/scores')).toEqual(['nba', 'nfl'])
    expect(watcherSportsFor('#/more')).toEqual(['nba', 'nfl'])
    expect(watcherSportsFor('#/props')).toEqual(['nba', 'nfl'])
  })
  it('skips injury watchers on college game and scores pages', () => {
    expect(watcherSportsFor('#/scores/cbb/401123')).toEqual([])
    expect(watcherSportsFor('#/scores/cfb/401123')).toEqual([])
    expect(watcherSportsFor('#/cbb')).toEqual([])
    expect(watcherSportsFor('#/cfb')).toEqual([])
  })
  it('runs only the matching report on NBA or NFL screens', () => {
    expect(watcherSportsFor('#/scores/nba/401123')).toEqual(['nba'])
    expect(watcherSportsFor('#/nba/research')).toEqual(['nba'])
    expect(watcherSportsFor('#/scores/nfl/401123')).toEqual(['nfl'])
    expect(watcherSportsFor('#/nfl')).toEqual(['nfl'])
  })
})

describe('getInjuryReport', () => {
  it('shares one in-flight fetch per sport', async () => {
    let n = 0
    const get = async () => { n += 1; return { ok: n } }
    const [a, b] = await Promise.all([getInjuryReport('nfl', get), getInjuryReport('nfl', get)])
    expect(n).toBe(1)
    expect(a).toEqual({ ok: 1 })
    expect(b).toEqual({ ok: 1 })
  })
  it('fetches again after the first request has settled', async () => {
    let n = 0
    const get = async () => { n += 1; return { ok: n } }
    await getInjuryReport('nba', get)
    await getInjuryReport('nba', get)
    expect(n).toBe(2)
  })
})

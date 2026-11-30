import { describe, expect, it } from 'vitest'
import { parseScoreboard, pollRank, teamConfId } from './espnParse'

describe('college rank and conference from a scoreboard competitor', () => {
  it('keeps poll ranks 1-25 and drops ESPN unranked 99', () => {
    expect(pollRank({ curatedRank: { current: 4 } })).toBe(4)
    expect(pollRank({ curatedRank: { current: 25 } })).toBe(25)
    expect(pollRank({ curatedRank: { current: 99 } })).toBeUndefined()
    expect(pollRank({})).toBeUndefined()
  })
  it('reads conferenceId', () => {
    expect(teamConfId({ team: { conferenceId: 23 } })).toBe('23')
    expect(teamConfId({ team: { conferenceId: '7' } })).toBe('7')
    expect(teamConfId({ team: {} })).toBeUndefined()
  })
  it('attaches rank and conference onto parsed games', () => {
    const [g] = parseScoreboard({
      events: [{
        id: '1', date: '2026-11-11T00:00Z', status: { type: { state: 'pre' } },
        competitions: [{
          competitors: [
            { homeAway: 'home', curatedRank: { current: 5 }, team: { id: '10', abbreviation: 'HOM', conferenceId: '23' } },
            { homeAway: 'away', curatedRank: { current: 99 }, team: { id: '20', abbreviation: 'AWY', conferenceId: '2' } },
          ],
        }],
      }],
    })
    expect(g.homeRank).toBe(5)
    expect(g.awayRank).toBeUndefined()
    expect(g.homeConf).toBe('23')
    expect(g.awayConf).toBe('2')
  })
})

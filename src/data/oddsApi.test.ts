import { describe, expect, it } from 'vitest'
import fixture from './__fixtures__/knicks_pts.json'
import { eventToGame, parseEventOdds, toPropMarkets, type ApiEventOdds } from './oddsApi'
import type { TeamProfile, PlayerProfile } from '../types'

const ev = fixture as unknown as ApiEventOdds
const pl = (id: string, name: string): PlayerProfile => ({ id, name, pos: 'G', number: 1, starter: true, minutes: 30, usage: 20, tov: 0.08, threeRate: 0.4, fg2: 0.5, fg3: 0.36, ft: 0.8, foulDraw: 0.1, assistedPct: 0.6, astPM: 0.1, orebPM: 0.02, drebPM: 0.1, stlPM: 0.03, blkPM: 0.01, foulPM: 0.07 })
const team = (abbr: string, players: PlayerProfile[], unavailable: TeamProfile['unavailable'] = []): TeamProfile => ({ id: abbr, league: 'NBA', city: abbr, name: abbr, abbr, color: '#fff', pace: 100, defense: 1, players, unavailable })

describe('odds api parser', () => {
  const { props, stats } = parseEventOdds(ev)
  it('reads PrizePicks, Underdog and Pick6 lines and keeps no DFS prices', () => {
    const brunson = props.find(p => p.name === 'Jalen Brunson')!
    expect(brunson.prizePicks?.line).toBe(26.5)
    const pick6 = brunson.books.find(b => b.book === 'Pick6')!
    expect(pick6.line).toBe(25.5)
    expect(pick6.kind).toBe('dfs')
    expect(pick6.overOdds).toBeUndefined() // the flat -137 is a placeholder and is dropped
    expect(stats.withPrizePicks).toBeGreaterThan(8)
    expect(stats.duplicateLines).toBe(0)
  })
  it('matches names to profiles, flags out players and keeps unmatched ones visible', () => {
    const game = eventToGame(ev)!
    expect([game.homeId, game.awayId]).toContain('NY')
    const home = team('NY', [pl('3', 'Jalen Brunson'), pl('4', 'Karl-Anthony Towns')], [{ id: '9', name: 'Mikal Bridges', status: 'Out' }])
    const away = team(game.homeId === 'NY' ? game.awayId : game.homeId, [])
    const markets = toPropMarkets(props, game, home, away)
    const b = markets.find(m => m.playerName === 'Jalen Brunson')!
    expect(b.playerId).toBe('3'); expect(b.matched).toBe(true)
    const out = markets.find(m => m.playerName === 'Mikal Bridges')
    if (out) { expect(out.outStatus).toBe('Out'); expect(out.matched).toBe(false) }
    const stranger = markets.find(m => !m.matched && !m.outStatus)
    expect(stranger?.playerId.startsWith('x-')).toBe(true)
  })
})

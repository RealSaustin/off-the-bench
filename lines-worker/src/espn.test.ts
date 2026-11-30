import { describe, expect, it } from 'vitest'
import { espnGames, parseScoreboard } from './espn.ts'

describe('espnGames timeout', () => {
  it('skips a date that never answers and returns the dates that did', async () => {
    let n = 0
    const fetcher: typeof fetch = async () => {
      n++
      if (n === 1) return await new Promise(() => { /* hang */ })
      return new Response(JSON.stringify({ events: [{ id: String(n), date: '2026-11-28T00:00:00Z', competitions: [{ competitors: [
        { homeAway: 'home', team: { abbreviation: 'AAA', displayName: 'A', location: 'A', name: 'A', shortDisplayName: 'A' } },
        { homeAway: 'away', team: { abbreviation: 'BBB', displayName: 'B', location: 'B', name: 'B', shortDisplayName: 'B' } },
      ] }] }] }), { status: 200 })
    }
    const t0 = Date.now()
    const games = await espnGames('nba', Date.now(), fetcher, 50)
    expect(Date.now() - t0).toBeLessThan(4000)
    expect(games.length).toBeGreaterThan(0)
    expect(games.some(g => g.home.abbr === 'AAA')).toBe(true)
  })
  it('parseScoreboard keeps only events with both sides', () => {
    expect(parseScoreboard({ events: [{ id: '1', date: 'x' }] })).toEqual([])
  })
})

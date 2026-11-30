import { describe, expect, it } from 'vitest'
import { teamRowStats } from './types'
import { teamMatches, teamsFor } from '../../hub/teamSearch'

describe('bye team lookup', () => {
  it('finds every NFL team by city, nickname or alias, including bye teams', () => {
    const nfl = teamsFor('nfl')
    expect(nfl.length).toBe(32)
    for (const q of ['Tampa', 'bucs', 'Buccaneers', 'tb']) expect(nfl.filter(t => teamMatches(q, t, 'nfl')).map(t => t.abbr)).toContain('TB')
    expect(nfl.filter(t => teamMatches('Bears', t, 'nfl')).map(t => t.abbr)).toEqual(['CHI'])
  })
  it('recent form uses the L10 median as a labeled starting line, never a book line', () => {
    const vals = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]
    const s = teamRowStats(vals, vals.slice(-4))
    expect(s.recent).toEqual(vals.slice(-10))
    expect(s.line).toBe(75.5)
    expect(s.l10).toEqual({ over: 5, n: 10 })
    expect(s.l5avg).toBe(100)
    expect(s.l10avg).toBe(75)
    expect(s.seasonAvg).toBe(105)
    expect(teamRowStats([], []).seasonAvg).toBeNull()
  })
})

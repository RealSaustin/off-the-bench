import { describe, expect, it } from 'vitest'
import { redistributeMinutes, posGroup, blendTeam } from './espnProfiles'
import { injuryLevel, parseByTeam } from './espnParse'

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)

describe('minutes redistribution', () => {
  const base = [34, 32, 30, 28, 26, 22, 18, 14, 12, 10]
  const g = base.map((_, i) => (i % 3 === 0 ? 'G' : i % 3 === 1 ? 'F' : 'C')) as ('G' | 'F' | 'C')[]
  it('totals 240 with nobody out', () => {
    const m = redistributeMinutes(base, base.map(() => false), g)
    expect(sum(m)).toBeCloseTo(240, 0)
    expect(m[0]).toBeGreaterThan(32) // stars are not squeezed when only the bench is trimmed
  })
  it('gives an absent starter minutes to teammates, with a cap', () => {
    const out = base.map((_, i) => i === 0)
    const m = redistributeMinutes(base, out, g)
    expect(m[0]).toBe(0)
    expect(sum(m)).toBeCloseTo(240, 0)
    expect(Math.max(...m)).toBeLessThanOrEqual(40.01)
    for (let i = 1; i < base.length; i++) expect(m[i]).toBeGreaterThanOrEqual(base[i] - 1.5)
  })
})

describe('classification', () => {
  it('groups positions', () => {
    expect(posGroup('PG')).toBe('G'); expect(posGroup('SF')).toBe('F'); expect(posGroup('C')).toBe('C')
  })
  it('only the Out status removes a player', () => {
    expect(injuryLevel('Out', '')).toBe('out')
    expect(injuryLevel('Day-To-Day', 'Alvarado (ankle) is out for Tuesday\'s game')).toBe('questionable')
    expect(injuryLevel('Day-To-Day', 'Johnson (ankle) is doubtful to face the Pelicans')).toBe('doubtful')
    expect(injuryLevel('Day-To-Day', 'Wiggins (knee) is probable for Wednesday')).toBe('probable')
  })
})

describe('team blend', () => {
  const row = (id: string, gp: number, fga: number, fta: number, oreb: number, tov: number, oppEfg: number) => ({
    id, abbr: id, gp,
    own: { fieldGoalsAttempted: fga * gp, freeThrowsAttempted: fta * gp, offensiveRebounds: oreb * gp, turnovers: tov * gp, fieldGoalsMade: 0.46 * fga * gp, threePointFieldGoalsMade: 0 },
    opp: { fieldGoalsAttempted: 90 * gp, fieldGoalsMade: oppEfg * 90 * gp, threePointFieldGoalsMade: 0, freeThrowsAttempted: 0 },
  })
  it('pace follows FGA + 0.44 FTA - OREB + TOV', () => {
    const prev = [row('1', 82, 90, 22, 10, 13, 0.5), row('2', 82, 88, 20, 9, 12, 0.5)]
    const a = blendTeam('1', prev, [])
    expect(a.ownPacePrev).toBeCloseTo(90 + 0.44 * 22 - 10 + 13, 5)
  })
  it('defense is neutral for an average team and below one for a good one', () => {
    const prev = [row('1', 82, 90, 20, 10, 13, 0.46), row('2', 82, 90, 20, 10, 13, 0.50), row('3', 82, 90, 20, 10, 13, 0.54)]
    expect(blendTeam('2', prev, []).defense).toBeCloseTo(1, 2)
    expect(blendTeam('1', prev, []).defense).toBeLessThan(1)
    expect(blendTeam('3', prev, []).defense).toBeGreaterThan(1)
  })
  it('parses ESPN team categories into own and opponent', () => {
    const json = {
      categories: [{ name: 'general', names: ['gamesPlayed'] }],
      teams: [{ team: { id: '1', abbreviation: 'ATL' }, categories: [
        { name: 'general', displayName: 'Own General', splitId: '0', values: [4] },
        { name: 'general', displayName: 'Opponent General', splitId: '900', values: [5] },
      ] }],
    }
    const t = parseByTeam(json)[0]
    expect(t.own.gamesPlayed).toBe(4); expect(t.opp.gamesPlayed).toBe(5)
  })
})

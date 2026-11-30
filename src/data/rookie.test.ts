import { describe, expect, it } from 'vitest'
import { buildTeamProfiles } from './espnProfiles'
import type { AthleteRow, Counts } from './espnParse'

// Per game box line times games played
const row = (id: string, pos: string, gp: number, mpg: number, pts: number, fga: number, reb: number, ast: number): AthleteRow => {
  const c: Counts = { pts: pts * gp, fgm: fga * 0.47 * gp, fga: fga * gp, tpm: fga * 0.12 * gp, tpa: fga * 0.35 * gp, ftm: 2 * gp, fta: 2.6 * gp, ast: ast * gp, tov: 1.5 * gp, reb: reb * gp, stl: 0.8 * gp, blk: 0.5 * gp, pf: 2 * gp }
  return { id, name: 'P' + id, teamId: '27', pos, gp, min: mpg * gp, c }
}

describe('rookie with current season stats only', () => {
  const vets = Array.from({ length: 9 }, (_, i) => String(100 + i))
  const pos = ['G', 'G', 'F', 'F', 'C', 'G', 'F', 'C', 'G']
  const mpg = [34, 32, 30, 28, 26, 22, 18, 14, 12]
  const prev = vets.map((id, i) => row(id, pos[i], 70, mpg[i], 12, 10, 5, 3))
  // League filler so the league priors have enough minutes
  for (let i = 0; i < 40; i++) prev.push(row('L' + i, ['G', 'F', 'C'][i % 3], 70, 25, 11, 9, 5, 3))
  // One game into the season: the rookie played 27 minutes once (under the old 40 minute floor), a deep bench vet played 4
  const cur = [...vets.map((id, i) => row(id, pos[i], 1, mpg[i], 12, 10, 5, 3)), row('ROOK', 'F', 1, 27, 19, 12, 2, 2), row('SCRUB', 'G', 1, 4, 0, 1, 0, 0)]
  const roster = [...vets, 'ROOK', 'SCRUB'].map((id, i) => ({ id, name: 'P' + id, pos: id === 'ROOK' ? 'F' : pos[i] ?? 'G', jersey: i, status: 'active' }))
  const team = (gp: number) => ({ id: '27', abbr: 'WSH', gp, own: { fieldGoalsAttempted: 88 * gp, freeThrowsAttempted: 22 * gp, offensiveRebounds: 10 * gp, turnovers: 14 * gp, fieldGoalsMade: 40 * gp, assists: 25 * gp, rebounds: 44 * gp }, opp: { fieldGoalsAttempted: 88 * gp, fieldGoalsMade: 40 * gp, threePointFieldGoalsMade: 12 * gp } })
  const built = buildTeamProfiles({ prev, cur, teamPrev: [team(82)], teamCur: [team(1)], rosters: { '27': roster }, injuries: {}, recent: {} }, ['27'])

  it('keeps the rookie in the rotation with sensible minutes and shrunk rates', () => {
    const t = built.teams[0]
    const r = t.players.find(p => p.id === 'ROOK')
    expect(r).toBeDefined()
    expect(r!.minutes).toBeGreaterThan(15)
    expect(r!.note).toMatch(/Rookie/)
    // 27 minutes against hundreds of prior minutes: usage sits near a normal forward, not the raw one game rate
    expect(r!.usage).toBeGreaterThan(6)
    expect(r!.usage).toBeLessThan(20)
    expect(t.players.reduce((s, p) => s + p.minutes, 0)).toBeCloseTo(240, 0)
  })
  it('still drops a deep bench player with a tiny sample', () => {
    expect(built.blends['SCRUB']).toBeUndefined()
  })
})

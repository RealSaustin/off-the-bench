import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { flagOf, playerAvail, reconcileTrends, sittingIds, type ReportLine } from './avail'
import { buildDemoTeams } from '../data/demoTeams'
import { applyAvailability } from '../data/espnProfiles'
import { simulateMany } from '../sim/engine'
import { pmfMean } from '../sim/pmf'
import type { Game, InjuryReport, TeamProfile } from '../types'

const inj = (id: string, level: InjuryReport['level']): InjuryReport => ({ id, name: id, level, espnStatus: level === 'Out' ? 'Out' : 'Day-To-Day', comment: '' })
const team: Pick<TeamProfile, 'injuries' | 'unavailable'> = {
  injuries: [inj('out', 'Out'), inj('dbt', 'Doubtful'), inj('q', 'Questionable'), inj('prob', 'Probable')],
  unavailable: [{ id: 'susp', name: 'Susp', status: 'Suspended' }, { id: 'ngs', name: 'No games', status: 'No games this season' }],
}

describe('one availability rule for every screen', () => {
  it('Out, Doubtful and the unavailable list sit; Questionable and Probable play', () => {
    expect(playerAvail(team, 'out')).toMatchObject({ level: 'out', sits: true, source: 'espn' })
    expect(playerAvail(team, 'dbt')).toMatchObject({ level: 'doubtful', sits: true })
    expect(playerAvail(team, 'susp')).toMatchObject({ level: 'out', label: 'Suspended', sits: true, source: 'build' })
    expect(playerAvail(team, 'ngs').sits).toBe(true)
    expect(playerAvail(team, 'q')).toMatchObject({ level: 'questionable', sits: false })
    expect(playerAvail(team, 'prob')).toMatchObject({ level: 'probable', sits: false })
    expect(playerAvail(team, 'healthy')).toMatchObject({ level: 'active', sits: false })
    expect(playerAvail(undefined, 'x').sits).toBe(false)
  })
  it("the user's switches win: Out sits anyone, In plays an ESPN Out player but keeps his label", () => {
    expect(playerAvail(team, 'healthy', { mode: 'out' })).toMatchObject({ sits: true, source: 'override' })
    expect(playerAvail(team, 'out', { mode: 'in' })).toMatchObject({ sits: false, label: 'Out', source: 'override' })
    expect(playerAvail(team, 'q', { mode: 'cap', cap: 20 }).sits).toBe(false)
    expect(playerAvail({ unavailable: [{ id: 'm', name: 'm', status: 'Out', source: 'override' }] }, 'm').source).toBe('override')
  })
  it('Questionable is visible as a flag; Probable and Active are not', () => {
    expect(flagOf(playerAvail(team, 'q'))).toBe('Questionable')
    expect(flagOf(playerAvail(team, 'prob'))).toBeUndefined()
    expect(flagOf(playerAvail(team, 'healthy'))).toBeUndefined()
  })
  it('sittingIds lists exactly the players who sit', () => {
    expect([...sittingIds(team, { healthy: { mode: 'out' }, out: { mode: 'in' } })].sort()).toEqual(['dbt', 'healthy', 'ngs', 'susp'])
  })
})

describe('home page trends follow the live report', () => {
  const trends = [
    { playerId: '4997536', name: 'Gui Santos', injury: 'Questionable' },
    { playerId: 'b', name: 'B' },
    { playerId: 'c', name: 'C', injury: 'Questionable' },
  ]
  it('a player ruled Out or Doubtful after the bake is dropped, a Questionable one is flagged, one off the report is clean', () => {
    const report = new Map<string, ReportLine>([['4997536', { level: 'out', status: 'Out' }], ['b', { level: 'questionable', status: 'Day-To-Day' }]])
    const r = reconcileTrends(trends, report)
    expect(r.map(t => t.name)).toEqual(['B', 'C'])
    expect(r[0].injury).toBe('Questionable')
    expect(r[1].injury).toBeUndefined()
    expect(reconcileTrends(trends, new Map([['b', { level: 'doubtful', status: 'Doubtful' }]])).map(t => t.name)).toEqual(['Gui Santos', 'C'])
  })
  it('without a live report the baked flags stand and baked Out or Doubtful never shows', () => {
    expect(reconcileTrends([...trends, { playerId: 'd', name: 'D', injury: 'Out' }], null).map(t => t.name)).toEqual(['Gui Santos', 'B', 'C'])
  })
})

// The shipped data: no home page trend may be for a player the slate's own lineup rule sits
const slateF = new URL('../../public/data/slate.json', import.meta.url).pathname
const hubF = new URL('../../public/data/hub.json', import.meta.url).pathname
describe('baked data consistency', () => {
  it.skipIf(!existsSync(slateF) || !existsSync(hubF))('hub.json trends exclude every player the slate sits, and carry Questionable flags', () => {
    const slate = JSON.parse(readFileSync(slateF, 'utf8')) as { teams: TeamProfile[] }
    const hub = JSON.parse(readFileSync(hubF, 'utf8')) as { sports: { nba?: { trends: { playerId: string; team: string; injury?: string }[] } } }
    const byTeam = new Map(slate.teams.map(t => [t.id, t]))
    for (const t of hub.sports.nba?.trends ?? []) {
      const a = playerAvail(byTeam.get(t.team), t.playerId)
      expect(a.sits, `${t.playerId} ${t.team} ${a.label}`).toBe(false)
      if (a.level === 'questionable') expect(t.injury).toBe('Questionable')
    }
  })
})

describe('injuries move minutes and usage in the sim', () => {
  const teams = buildDemoTeams()
  const home = teams.find(t => t.id === 'CAP')!, away = teams.find(t => t.id === 'LKF')!
  const game: Game = { id: 'g', league: 'NBA', homeId: home.id, awayId: away.id, tipoff: '', spreadHome: -3, total: 224, mlHome: -150, mlAway: 130, status: 'prematch' }
  const star = [...home.players].sort((a, b) => b.minutes - a.minutes)[0]
  const base = simulateMany(game, home, away, 1500, 7).summary
  const outTeam = applyAvailability(home, { [star.id]: { mode: 'out' } })
  const hurt = simulateMany(game, outTeam, away, 1500, 7).summary
  const mean = (s: typeof base, id: string, k: 'MIN' | 'PTS') => { const p = s.players.find(x => x.id === id); return p ? pmfMean(p.stats[k]) : 0 }
  it('the out player is gone from the sim, so no prop can be offered for him', () => {
    expect(hurt.players.some(p => p.id === star.id)).toBe(false)
  })
  it('his minutes and shots go to teammates, and the team scores less but not zero', () => {
    const mates = outTeam.players.map(p => p.id)
    const minGain = mates.reduce((t, id) => t + mean(hurt, id, 'MIN') - mean(base, id, 'MIN'), 0)
    expect(minGain).toBeGreaterThan(mean(base, star.id, 'MIN') * 0.8)
    const ptsGain = mates.reduce((t, id) => t + mean(hurt, id, 'PTS') - mean(base, id, 'PTS'), 0)
    expect(ptsGain).toBeGreaterThan(mean(base, star.id, 'PTS') * 0.4) // usage is shared among the players left on the floor
    const homePts = (s: typeof base) => pmfMean(s.home.G)
    expect(homePts(hurt)).toBeLessThan(homePts(base))
    expect(homePts(hurt)).toBeGreaterThan(homePts(base) - mean(base, star.id, 'PTS'))
  })
})

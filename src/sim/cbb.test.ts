import { describe, it, expect } from 'vitest'
import { buildDemoTeams } from '../data/demoTeams'
import { simulateMany, simulateLogged } from './engine'
import { mean } from './series'
import { pmfMean } from './pmf'
import type { Game, TeamProfile } from '../types'

// The demo teams with college rules: league CBB, college pace, minutes scaled from 240 to 200
const college = (t: TeamProfile): TeamProfile => ({ ...t, league: 'CBB', pace: 68, players: t.players.map(p => ({ ...p, minutes: p.minutes * 200 / 240 })) })
const demo = buildDemoTeams()
const home = college(demo.find(t => t.id === 'CAP')!)
const away = college(demo.find(t => t.id === 'LKF')!)
const game: Game = { id: 'c', league: 'CBB', homeId: home.id, awayId: away.id, tipoff: '', spreadHome: -3, total: 140, mlHome: -150, mlAway: 130, status: 'prematch' }

describe('college rules', () => {
  it('plays 40 minutes: 200 player minutes a team, halves add up, nobody passes 5 fouls', () => {
    const r = simulateMany(game, home, away, 600, 11)
    for (const t of [home, away]) {
      const reg = t.players.reduce((a, p) => a + mean(r.players[p.id].min), 0)
      // Overtime adds 25 player minutes, so allow a little above 200
      expect(reg).toBeGreaterThan(199)
      expect(reg).toBeLessThan(204)
      for (const p of t.players) expect(Math.max(...r.players[p.id].pf)).toBeLessThanOrEqual(5)
    }
    const s = r.summary
    expect(pmfMean(s.total.H1) + pmfMean(s.total.H2)).toBeLessThanOrEqual(pmfMean(s.total.G) + 0.01)
    const tot = mean(Array.from(r.home, (v, i) => v + r.away[i]))
    expect(tot).toBeGreaterThan(110)
    expect(tot).toBeLessThan(190)
  })
  it('log has a 30 second clock, a 2400 second game and bonus free throws', () => {
    const lg = simulateLogged(home, away, 5)
    const poss = lg.events.filter(e => e.k === 'poss') as { dur: number; t: number }[]
    expect(Math.max(...poss.map(p => p.dur))).toBeLessThanOrEqual(30)
    const regEnd = Math.max(...poss.filter(p => p.t < 2400).map(p => p.t))
    expect(regEnd).toBeGreaterThan(2300)
    expect(lg.events.some(e => e.k === 'ft')).toBe(true)
  })
})

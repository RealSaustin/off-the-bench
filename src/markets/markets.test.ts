import { describe, it, expect } from 'vitest'
import { buildDemoTeams } from '../data/demoTeams'
import { simulateMany } from '../sim/engine'
import { pmfFrom, pOver, pAtLeast, pEq, pmfMean, pmfQuantile } from '../sim/pmf'
import { americanToProb, probToAmerican, devig, americanToDecimal } from '../lib/odds'
import { firstTables, type Who, parlay, ladder, ouAt, periodWinner, marginBuckets, type Leg } from './index'
import type { Game } from '../types'

const teams = buildDemoTeams()
const home = teams.find(t => t.id === 'CAP')!
const away = teams.find(t => t.id === 'LKF')!
const game: Game = { id: 'g', league: 'NBA', homeId: home.id, awayId: away.id, tipoff: '', spreadHome: -3, total: 224, mlHome: -150, mlAway: 130, status: 'prematch' }
const res = simulateMany(game, home, away, 2000, 11)
const s = res.summary
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

describe('pmf', () => {
  const p = pmfFrom([1, 2, 2, 3, 3, 3, 4, 4, 4, 4])
  it('computes probabilities', () => {
    expect(pEq(p, 3)).toBeCloseTo(0.3, 6)
    expect(pAtLeast(p, 3)).toBeCloseTo(0.7, 6)
    expect(pOver(p, 2.5)).toBeCloseTo(0.7, 6)
    expect(pmfMean(p)).toBeCloseTo(3.0, 6)
    expect(pmfQuantile(p, 0.5)).toBeGreaterThanOrEqual(3)
  })
  it('ouAt keeps the push out of both sides on whole number lines (a push returns the stake)', () => {
    const o = ouAt(p, 3)
    expect(o.over + o.under + o.push).toBeCloseTo(1, 6)
    expect(o.over).toBeCloseTo(0.4, 6) // only the 4s go over
    expect(o.under).toBeCloseTo(0.3, 6) // the 1 and the 2s
    expect(o.push).toBeCloseTo(0.3, 6)
    expect(ouAt(p, 3.5).push).toBe(0)
  })
  it('ladder is monotone: higher line, lower chance of going over', () => {
    const l = ladder(p, 3, 1, 5)
    for (let i = 1; i < l.length; i++) expect(l[i].over).toBeLessThanOrEqual(l[i - 1].over)
  })
})

describe('odds helpers', () => {
  it('round trips American prices', () => {
    expect(americanToProb(-200)).toBeCloseTo(2 / 3, 6)
    expect(americanToProb(150)).toBeCloseTo(0.4, 6)
    expect(probToAmerican(0.5)).toBe(-100)
    expect(americanToDecimal(150)).toBeCloseTo(2.5, 6)
    expect(americanToDecimal(-200)).toBeCloseTo(1.5, 6)
  })
  it('devig sums to one', () => { const [a, b] = devig(-110, -110); expect(a + b).toBeCloseTo(1, 6); expect(a).toBeCloseTo(0.5, 6) })
})

describe('game summary', () => {
  it('keeps the quarters consistent with the game', () => {
    const q = (['Q1', 'Q2', 'Q3', 'Q4'] as const).reduce((a, k) => a + pmfMean(s.home[k]), 0)
    // overtime points sit outside the four quarters, so the quarters can only fall short of the game
    expect(pmfMean(s.home.G) - q).toBeGreaterThanOrEqual(-0.01)
    expect(pmfMean(s.home.G) - q).toBeLessThan(2)
  })
  it('period winners and margin buckets are probabilities', () => {
    const w = periodWinner(s, 'Q1')
    expect(w.home + w.away + w.tie).toBeCloseTo(1, 6)
    const mb = marginBuckets(s)
    expect(sum(mb.map(b => b.home + b.away))).toBeLessThanOrEqual(1.0001)
    expect(s.homeWin).toBeGreaterThan(0); expect(s.homeWin).toBeLessThan(1)
  })
  it('first team and tip winner scoring first are consistent', () => {
    expect(s.firstTeam[0] + s.firstTeam[1]).toBe(s.n)
    expect(s.tipWinnerFirst).toBeGreaterThan(0.5)
    expect(s.tipWinnerFirst).toBeLessThan(0.85)
  })
})

describe('first event tables', () => {
  const who = new Map<string, Who>([...home.players.map(p => [p.id, { name: p.name, abbr: home.id, team: 0 }] as [string, Who]), ...away.players.map(p => [p.id, { name: p.name, abbr: away.id, team: 1 }] as [string, Who])])
  const tables = firstTables(s, who, [home.id, away.id])
  it('player first scorer probabilities add to at most one and are sorted', () => {
    const t = tables.find(x => x.key === 'scorer')!
    expect(sum(t.rows.map(r => r.p))).toBeLessThanOrEqual(1.0001)
    for (let i = 1; i < t.rows.length; i++) expect(t.rows[i].p).toBeLessThanOrEqual(t.rows[i - 1].p)
  })
  it('free throw opener is rarer than a field goal opener', () => {
    const m = tables.find(x => x.key === 'scorerMethod')
    if (m) { const ft = m.rows.find(r => /free/i.test(r.label)); const two = m.rows.find(r => /two/i.test(r.label)); if (ft && two) expect(ft.p).toBeLessThan(two.p) }
  })
})

describe('parlay checker', () => {
  const star = home.players[0].id
  it('a single leg matches its own probability', () => {
    const r = parlay(res, [{ kind: 'ml', team: 0 }])
    expect(r.joint).toBeCloseTo(s.homeWin, 1)
    expect(r.lift).toBeCloseTo(1, 6)
  })
  it('the same leg twice does not shrink the joint probability', () => {
    const leg: Leg = { kind: 'ml', team: 0 }
    const r = parlay(res, [leg, leg])
    expect(r.joint).toBeCloseTo(r.legs[0].p, 6)
    expect(r.joint).toBeGreaterThan(r.independent - 1e-9)
  })
  it('a home star scoring a lot helps a home team total over (positive correlation)', () => {
    const r = parlay(res, [{ kind: 'player', playerId: star, stat: 'PTS', side: 'Over', line: 20.5 }, { kind: 'teamTotal', team: 0, side: 'Over', line: 112.5 }])
    expect(r.lift).toBeGreaterThan(1)
  })
  it('over and under of the same total cannot both win', () => {
    const r = parlay(res, [{ kind: 'total', side: 'Over', line: 224.5 }, { kind: 'total', side: 'Under', line: 224.5 }])
    expect(r.joint).toBe(0)
  })
  it('a whole number total can push: that ticket is neither a hit nor a loss, and the three add to one', () => {
    const line = Math.round(pmfMean(s.total.G))
    const r = parlay(res, [{ kind: 'total', side: 'Over', line }, { kind: 'ml', team: 0 }])
    expect(r.pushed).toBeGreaterThan(0)
    expect(r.joint + r.pushed + r.loss).toBeCloseTo(1, 9)
    expect(r.legs[0].push).toBeCloseTo(pEq(s.total.G, line), 2)
  })
  it('flags legs for players with no sim', () => {
    const r = parlay(res, [{ kind: 'player', playerId: 'nobody', stat: 'PTS', side: 'Over', line: 10.5 }])
    expect(r.legs[0].ok).toBe(false)
  })
})

describe('calibration layer', () => {
  it('first scorer blend sums to one with the held back mass and favors minutes when the sim is flat', async () => {
    const { blendFirst, calibrateOver } = await import('../sim/calibration')
    const b = blendFirst([0.2, 0.1, 0, 0], [36, 30, 24, 8])
    expect(b.p.reduce((a, v) => a + v, 0) + b.other).toBeCloseTo(1, 6)
    expect(b.p[2]).toBeGreaterThan(0) // a player the sim never picked still gets a share
    expect(b.p[3]).toBeLessThan(b.p[2])
    expect(calibrateOver('PTS', 0.5)).toBeGreaterThan(0.45)
    expect(calibrateOver('PTS', 0.5)).toBeLessThan(0.55)
    expect(calibrateOver('STL', 0.37)).toBe(0.37) // no validated map, passes through
    expect(calibrateOver('3PM', 0.8)).toBeLessThan(0.8)
  })
  it('prop recalibration shrinks toward 50 without flipping sides, per league', async () => {
    const { calibrateOver, calibrateOU, calibrateSide } = await import('../sim/calibration')
    expect(calibrateOver('PTS', 0.5)).toBeCloseTo(0.5, 9)
    const nba = calibrateOver('PTS', 0.85, 'NBA'), cbb = calibrateOver('PTS', 0.85, 'CBB')
    expect(nba).toBeGreaterThan(0.5); expect(nba).toBeLessThan(0.75) // a stated 85% at the L10 median hit far less in the backtest
    expect(cbb).toBeGreaterThan(nba) // college slope is milder
    expect(calibrateOver('PRA', 0.2, 'NBA')).toBeGreaterThan(0.2)
    expect(calibrateOver('ryds', 0.85, 'NFL')).toBeLessThan(0.7)
    expect(calibrateOver('dtk', 0.85, 'NFL')).toBe(0.85) // no validated slope
    const o = calibrateOU('NBA', 'REB', 0.7, 0.1)
    expect(o.over + o.under + o.push).toBeCloseTo(1, 9)
    expect(o.push).toBe(0.1)
    expect(o.over).toBeLessThan(0.7)
    expect(calibrateSide('NBA', 'REB', 'under', 0.2, 0.1)).toBeCloseTo(o.under, 9)
  })
})

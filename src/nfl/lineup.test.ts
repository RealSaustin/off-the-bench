import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applyTeamLineup, decodeLineups, defaultIn, encodeLineups, fillShares, rescale, switchableIds, type TeamBench } from './lineup'
import type { NflRosterRow, NflSlateGame } from './bundle'
import type { DefPlayer, NflPlayer, NflPos, TeamSim } from './types'

const P = (id: string, pos: NflPos, tgt: number, rush: number, extra: Partial<NflPlayer> = {}): NflPlayer => ({
  id, name: `P${id}`, pos, tgt, rush, rzTgt: tgt, glRush: rush, catchMult: 1, ycMult: 1, ypcMult: 1, compMult: 1, intMult: 1, sackMult: 1, scramMult: 1, fgMult: 1, gp: 17, nDb: 0, nTgt: 50, nCar: 20, ...extra,
})
const D = (id: string, g: DefPlayer['g'], sn: number): DefPlayer => ({ id, name: `D${id}`, pos: g, g, sn, n: 400, r: [0.01, 0.05, 0.03, 0.04, 0.02, 0.01, 0.002, 0.01, 0.002] })
const row = (id: string, pos: string, status = 'Active'): NflRosterRow => ({ id, name: `P${id}`, pos, status, slot: '' })
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)

// A team as the build leaves it: QB1, RB1-2, WR1-4, TE1-2, K, and a depth chart with backups and one player ruled out
const QB2 = P('qb2', 'QB', 0, 0, { compMult: 0.9, intMult: 1.2, sackMult: 1.1, nDb: 180 })
const WR5 = P('wr5', 'WR', 0.05, 0)
const RB3 = P('rb3', 'RB', 0.03, 0.12)
const WRX = P('wrx', 'WR', 0.24, 0)
const sim: TeamSim = {
  abbr: 'TST', pace: 1, passLogit: 0, games: 17,
  off: { comp: 1, yc: 1, int: 1, sack: 1, scram: 1, rush: 1, press: 1 }, def: { comp: 1, yc: 1, int: 1, sack: 1, scram: 1, rush: 1, press: 1 },
  tend: {} as TeamSim['tend'],
  qb: P('qb1', 'QB', 0, 0.06, { compMult: 1.08 }),
  rbs: [P('rb1', 'RB', 0.1, 0.62), P('rb2', 'RB', 0.04, 0.25)],
  rec: [P('wr1', 'WR', 0.27, 0), P('wr2', 'WR', 0.19, 0), P('wr3', 'WR', 0.12, 0), P('wr4', 'WR', 0.06, 0), P('te1', 'TE', 0.16, 0), P('te2', 'TE', 0.04, 0)],
  k: P('k1', 'K', 0, 0),
  dp: [D('dl1', 'DL', 0.8), D('dl2', 'DL', 0.7), D('dl3', 'DL', 0.5), D('dl4', 'DL', 0.4), D('lb1', 'LB', 0.95), D('lb2', 'LB', 0.6), D('lb3', 'LB', 0.2), D('cb1', 'CB', 0.97), D('cb2', 'CB', 0.9), D('cb3', 'CB', 0.5), D('s1', 'S', 0.95), D('s2', 'S', 0.85)],
}
const rows: NflRosterRow[] = [
  row('qb1', 'QB'), row('qb2', 'QB'), row('rb1', 'RB'), row('rb2', 'RB'), row('rb3', 'RB'),
  row('wrx', 'WR', 'Out'), row('wr1', 'WR'), row('wr2', 'WR'), row('wr3', 'WR'), row('wr4', 'WR'), row('wr5', 'WR'), row('te1', 'TE'), row('te2', 'TE'), row('k1', 'K'),
]
const bench: TeamBench = { off: [QB2, WR5, RB3, WRX], def: [D('lbx', 'LB', 0.88)] }
const tgtSum = (t: TeamSim) => sum([...t.rec].map(p => p.tgt))

describe('NFL In/Out switches', () => {
  it('returns the very same team when no switch touches it', () => {
    expect(applyTeamLineup(sim, rows, bench, {})).toBe(sim)
    expect(applyTeamLineup(sim, rows, bench, { someoneElse: 'out' })).toBe(sim)
  })

  it('WR1 out: the next receiver on the depth chart steps in and receiver target share still adds up', () => {
    const t = applyTeamLineup(sim, rows, bench, { wr1: 'out' })
    expect(t.rec.map(p => p.id)).toEqual(['wr2', 'wr3', 'wr4', 'wr5', 'te1', 'te2'])
    expect(tgtSum(t)).toBeCloseTo(tgtSum(sim), 3)
    expect(sum(t.rec.map(p => p.rzTgt))).toBeCloseTo(sum(sim.rec.map(p => p.rzTgt)), 3)
    // WR2 picks up targets, in proportion to his own share
    const wr2 = t.rec.find(p => p.id === 'wr2')!
    expect(wr2.tgt).toBeGreaterThan(0.19)
    expect(wr2.tgt / t.rec.find(p => p.id === 'wr3')!.tgt).toBeCloseTo(0.19 / 0.12, 2)
    // RB shares and the QB do not move
    expect(t.rbs).toEqual(sim.rbs)
    expect(t.qb).toEqual(sim.qb)
  })

  it('QB1 out: the backup QB plays with his own profile, not a copy of the starter', () => {
    const t = applyTeamLineup(sim, rows, bench, { qb1: 'out' })
    expect(t.qb.id).toBe('qb2')
    expect(t.qb.compMult).toBe(0.9)
    expect(t.qb.intMult).toBe(1.2)
    expect(t.qb.generic).toBeFalsy()
  })

  it('QB with no charted history falls back to a replacement level QB, not a league average one', () => {
    const t = applyTeamLineup(sim, rows, { off: [], def: [] }, { qb1: 'out' })
    expect(t.qb.id).toBe('qb2')
    expect(t.qb.generic).toBe(true)
    expect(t.qb.compMult).toBeLessThan(0.95)
    expect(t.qb.intMult).toBeGreaterThan(1.4)
    expect(t.qb.sackMult).toBeGreaterThan(1.2)
  })

  it('RB1 out: carries, goal line carries and RB targets go to the backups and still add up', () => {
    const t = applyTeamLineup(sim, rows, bench, { rb1: 'out' })
    expect(t.rbs.map(p => p.id)).toEqual(['rb2', 'rb3'])
    for (const k of ['rush', 'glRush', 'tgt', 'rzTgt'] as const) expect(sum(t.rbs.map(p => p[k]))).toBeCloseTo(sum(sim.rbs.map(p => p[k])), 3)
    expect(t.rbs[0].rush).toBeGreaterThan(sim.rbs[1].rush)
  })

  it('an Out player switched In takes his depth spot back with his own profile', () => {
    expect(defaultIn('wrx', sim, rows)).toBe(false)
    const t = applyTeamLineup(sim, rows, bench, { wrx: 'in' })
    expect(t.rec.map(p => p.id)).toEqual(['wrx', 'wr1', 'wr2', 'wr3', 'te1', 'te2'])
    expect(tgtSum(t)).toBeCloseTo(tgtSum(sim), 3)
    expect(t.rec[0].tgt).toBeGreaterThan(t.rec[3].tgt)
  })

  it('defenders: a switched out defender leaves and his group keeps its snap total; a switched in one plays his usual snaps', () => {
    const lb = (t: TeamSim) => sum(t.dp!.filter(d => d.g === 'LB').map(d => d.sn))
    const out = applyTeamLineup(sim, rows, bench, { lb1: 'out' })
    expect(out.dp!.some(d => d.id === 'lb1')).toBe(false)
    expect(lb(out)).toBeCloseTo(lb(sim), 3)
    expect(out.dp!.every(d => d.sn <= 0.98)).toBe(true)
    const inn = applyTeamLineup(sim, rows, bench, { lbx: 'in' })
    expect(inn.dp!.find(d => d.id === 'lbx')!.sn).toBe(0.88)
    expect(lb(inn)).toBeCloseTo(lb(sim), 3)
    // The other groups are untouched
    expect(sum(inn.dp!.filter(d => d.g === 'CB').map(d => d.sn))).toBeCloseTo(sum(sim.dp!.filter(d => d.g === 'CB').map(d => d.sn)), 6)
    expect(switchableIds(sim, rows, bench)).toContain('lbx')
  })

  it('share helpers keep totals', () => {
    const r = rescale([1, 2, 3], x => x, (_x, v) => v, 12)
    expect(sum(r)).toBeCloseTo(12, 6)
    expect(sum(rescale([1, 1], x => x, (_x, v) => v, 100))).toBe(6)
    const f = fillShares([0.9, 0.5, 0.3], 1.7 + 0.9, [false, false, false])
    expect(Math.max(...f)).toBeLessThanOrEqual(0.98)
    expect(sum(f)).toBeCloseTo(2.6, 3)
  })

  it('URL encoding round trips', () => {
    const l = { '401873023': { '123': 'out' as const, '4567': 'in' as const }, '401873024': { '89': 'out' as const } }
    expect(decodeLineups(encodeLineups(l))).toEqual(l)
    expect(decodeLineups('garbage~_x')).toEqual({})
    expect(encodeLineups({ '1': {} })).toBe('')
  })
})

// The same checks on this week's baked slate, when it is present
const SLATE = 'public/data/nfl/slate.json'
describe.skipIf(!existsSync(SLATE))('NFL In/Out on the baked slate', () => {
  const games = (JSON.parse(readFileSync(SLATE, 'utf8')) as { games: NflSlateGame[] }).games
  it('every game carries bench profiles, and WR1 out keeps target share for every team', () => {
    for (const g of games) {
      expect(g.bench).toBeDefined()
      for (const side of ['home', 'away'] as const) {
        const t = side === 'home' ? g.homeSim : g.awaySim
        const wr1 = t.rec.filter(p => p.pos === 'WR').sort((a, b) => b.tgt - a.tgt)[0]
        const n = applyTeamLineup(t, g.depth[side], g.bench![side], { [wr1.id]: 'out' })
        expect(n.rec.some(p => p.id === wr1.id)).toBe(false)
        expect(n.rec).toHaveLength(6)
        expect(tgtSum(n)).toBeCloseTo(tgtSum(t), 2)
      }
    }
  })
  it('QB1 out puts the next healthy depth chart QB in, with his own charted profile when he has one', () => {
    let charted = 0
    for (const g of games) for (const side of ['home', 'away'] as const) {
      const t = side === 'home' ? g.homeSim : g.awaySim
      const next = g.depth[side].filter(r => r.pos === 'QB' && r.id !== t.qb.id && !/^(out|injured|doubtful|susp)/i.test(r.status))[0]
      if (!next) continue
      const n = applyTeamLineup(t, g.depth[side], g.bench![side], { [t.qb.id]: 'out' })
      expect(n.qb.id).toBe(next.id)
      const prof = g.bench![side].off.find(p => p.id === next.id)
      if (prof && prof.pos === 'QB') { charted++; expect(n.qb.compMult).toBe(prof.compMult) }
    }
    expect(charted).toBeGreaterThan(10)
  })
})

describe('NFL market check', () => {
  it('flags a big gap from the DK line instead of calling it an edge, and blends the price', async () => {
    const { marketCheck } = await import('./marketCheck')
    const far = marketCheck(0.62, -3.8, { provider: 'DraftKings', spreadHome: 10, total: 40.5, mlHome: 390, mlAway: -520 })!
    expect(far.far).toBe(true)
    expect(far.shown).toBeLessThan(0.62)
    expect(far.shown).toBeGreaterThan(far.mkt)
    const near = marketCheck(0.64, -4.2, { provider: 'DraftKings', spreadHome: -3, total: 46.5, mlHome: -166, mlAway: 140 })!
    expect(near.far).toBe(false)
    expect(near.shown).toBe(0.64)
    const spreadOnly = marketCheck(0.5, -0.5, { provider: 'DraftKings', spreadHome: 5, total: 44, mlHome: 105, mlAway: -125 })!
    expect(spreadOnly.far).toBe(true)
  })
})

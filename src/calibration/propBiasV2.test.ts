import { describe, expect, it } from 'vitest'
import { applyV2Hoops, applyV2Nfl, distMean, distOver, mapCdf, scaleDist, shiftDist, toDist, toPmf, hoopsPhase, hoopsTier, scriptOf, type Dist } from './propBiasV2'
import { V2_TABLES } from './propBiasV2.data'
import type { Pmf } from '../sim/pmf'

const pois = (mu: number, n = 2000): Pmf => { const c: number[] = []; let p = Math.exp(-mu); for (let k = 0; k < 60; k++) { c.push(Math.round(p * n)); p *= mu / (k + 1) } return { n: c.reduce((a, b) => a + b, 0), scale: 1, min: 0, c: Uint16Array.from(c) } }
const mass = (d: Dist) => d.p.reduce((a, b) => a + b, 0)

describe('prop v2 transforms', () => {
  it('scaling keeps the mass, scales the mean and keeps zero at zero', () => {
    const d = toDist(pois(3)), s = scaleDist(d, 1.1)
    expect(mass(s)).toBeCloseTo(1, 9)
    expect(distMean(s)).toBeCloseTo(distMean(d) * 1.1, 6)
    expect(s.min).toBe(0)
  })
  it('shifting piles mass below zero onto zero', () => {
    const s = shiftDist(toDist(pois(2)), -1.5)
    expect(s.min).toBe(0)
    expect(mass(s)).toBeCloseTo(1, 9)
  })
  it('the identity CDF map changes nothing, and a map moves the over chance the way it says', () => {
    const d = toDist(pois(12)), id = Array.from({ length: 51 }, (_, g) => g / 50)
    const same = mapCdf(d, id)
    for (const L of [8.5, 11.5, 15.5]) expect(distOver(same, L)).toBeCloseTo(distOver(d, L), 9)
    // H(c) = c^1.2 lowers every cumulative, so every over chance rises
    const up = mapCdf(d, id.map(c => c ** 1.2))
    for (const L of [8.5, 11.5, 15.5]) expect(distOver(up, L)).toBeGreaterThan(distOver(d, L))
    expect(mass(up)).toBeCloseTo(1, 9)
  })
  it('counts round back to the same total', () => {
    const p = pois(7, 1500), q = toPmf(scaleDist(toDist(p), 1.07), p.n)
    expect(q.c.reduce((a, b) => a + b, 0)).toBe(p.n)
  })
  it('group keys', () => {
    expect(hoopsPhase(undefined)).toBe('l'); expect(hoopsPhase(2)).toBe('e'); expect(hoopsPhase(12)).toBe('m')
    expect(hoopsTier('NBA', 22)).toBe('hi'); expect(hoopsTier('CBB', 9)).toBe('mid')
    expect(scriptOf(-12, 10)).toBe('fav'); expect(scriptOf(4, 3.5)).toBe('dog'); expect(scriptOf(undefined, 3)).toBe('even')
  })
})

describe('prop v2 wiring', () => {
  const mk = (id: string, pts: number) => ({ id, team: 0 as const, stats: { PTS: pois(pts), REB: pois(6), AST: pois(4), '3PM': pois(2), PRA: pois(pts + 10) } as any })
  it('corrects hoops points and moves PRA by the same amount', () => {
    const s: any = { players: [mk('a', 24)] }
    const before = { pts: distMean(toDist(s.players[0].stats.PTS)), reb: distMean(toDist(s.players[0].stats.REB)), ast: distMean(toDist(s.players[0].stats.AST)), pra: distMean(toDist(s.players[0].stats.PRA)) }
    applyV2Hoops(s, 'NBA', { players: [{ id: 'a', pos: 'G', starter: true, gpCur: 2 }] }, { players: [] }, -4)
    const st = s.players[0].stats
    const dPts = distMean(toDist(st.PTS)) - before.pts, dReb = distMean(toDist(st.REB)) - before.reb, dAst = distMean(toDist(st.AST)) - before.ast
    expect(Math.abs(dPts) + Math.abs(dReb) + Math.abs(dAst)).toBeGreaterThan(0.01)
    expect(distMean(toDist(st.PRA)) - before.pra).toBeCloseTo(dPts + dReb + dAst, 1)
    for (const k of ['PTS', 'REB', 'AST', '3PM', 'PRA']) expect(st[k].c.reduce((a: number, b: number) => a + b, 0)).toBe(st[k].n)
  })
  it('leaves players without a profile alone, and the NFL table covers the yardage props', () => {
    const s: any = { players: [mk('x', 20)] }, c = Array.from(s.players[0].stats.PTS.c)
    applyV2Hoops(s, 'CBB', { players: [] }, { players: [] })
    expect(Array.from(s.players[0].stats.PTS.c)).toEqual(c)
    expect(Object.keys(V2_TABLES.nfl.pool).length + Object.keys(V2_TABLES.nfl.cdf).length).toBeGreaterThan(0)
    const n: any = { players: [{ id: 'w', team: 1, pos: 'WR', stats: { ryd: pois(50, 3000) } }] }
    const m0 = distMean(toDist(n.players[0].stats.ryd))
    applyV2Nfl(n, -3)
    expect(distMean(toDist(n.players[0].stats.ryd))).not.toBeCloseTo(m0, 3)
  })
})

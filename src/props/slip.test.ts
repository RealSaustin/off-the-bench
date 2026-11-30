import { describe, expect, it } from 'vitest'
import { legHist, slipMath, type SlipLeg } from './slip'

const leg = (o: Partial<SlipLeg>): SlipLeg => ({  k: Math.random().toString(), sport: 'nba', gameId: 'g1', pid: 'p', name: 'A', team: 'X', opp: 'Y', home: true, m: 'pts', ml: 'PTS', line: 10.5, side: 'over', p: 0.6, src: 'props', hist: [], addedAt: 0, ...o })
describe('slip math', () => {
  it('multiplies legs from different games', () => {
    const m = slipMath([leg({ gameId: 'a', p: 0.6 }), leg({ gameId: 'b', p: 0.5 })])
    expect(m.chance).toBeCloseTo(0.3)
    expect(m.sameGame).toBe(false)
  })
  it('flags a same game pair with too few shared games and keeps independence', () => {
    const h: SlipLeg['hist'] = [['1', 1], ['2', 0], ['3', 1]]
    const m = slipMath([leg({ p: 0.6, hist: h }), leg({ p: 0.5, hist: h })])
    expect(m.sameGame).toBe(true)
    expect(m.groups[0].used).toBe(false)
    expect(m.groups[0].pairs[0].n).toBe(3)
    expect(m.chance).toBeCloseTo(0.3)
  })
  it('lifts a pair that hits together, shrunk, capped at the weaker leg', () => {
    const ev = Array.from({ length: 40 }, (_, i) => String(i))
    const a: SlipLeg['hist'] = ev.map((e, i) => [e, i % 2 ? 1 : 0])
    const m = slipMath([leg({ p: 0.5, hist: a }), leg({ p: 0.5, hist: a })])
    const g = m.groups[0].pairs[0]
    expect(g.n).toBe(40)
    expect(g.together).toBe(20)
    expect(g.expect).toBeCloseTo(10)
    expect(g.lift).toBeCloseTo(1 + 1 * (40 / 60))
    expect(m.chance).toBeCloseTo(0.5 * 0.5 * (1 + 40 / 60))
    const one = slipMath([leg({ p: 0.3, hist: a }), leg({ p: 0.9, hist: a })])
    expect(one.chance).toBeLessThanOrEqual(0.3)
  })
  it('three legs: only the pair with shared games adjusts', () => {
    const ev = Array.from({ length: 30 }, (_, i) => String(i))
    const a: SlipLeg['hist'] = ev.map((e, i) => [e, i % 2 ? 1 : 0])
    const m = slipMath([leg({ p: 0.5, hist: a }), leg({ p: 0.5, hist: a }), leg({ p: 0.5, hist: [['x', 1]] })])
    expect(m.groups[0].pairs.filter(p => p.used)).toHaveLength(1)
    expect(m.chance).toBeCloseTo(0.125 * (1 + 30 / 50))
  })
  it('teammates and football pairs are shown but not adjusted', () => {
    const ev = Array.from({ length: 40 }, (_, i) => String(i))
    const a: SlipLeg['hist'] = ev.map((e, i) => [e, i % 2 ? 1 : 0])
    const t = slipMath([leg({ pid: 'x', p: 0.5, hist: a }), leg({ pid: 'y', p: 0.5, hist: a })])
    expect(t.groups[0].pairs[0].n).toBe(40)
    expect(t.groups[0].pairs[0].used).toBe(false)
    expect(t.chance).toBeCloseTo(0.25)
    const f = slipMath([leg({ sport: 'nfl', p: 0.5, hist: a }), leg({ sport: 'nfl', p: 0.5, hist: a })])
    expect(f.chance).toBeCloseTo(0.25)
  })
  it('history drops pushes', () => {
    expect(legHist([{ key: 'a', v: 10 }, { key: 'b', v: 12 }, { key: 'c', v: 9 }], 10, 'over')).toEqual([['b', 1], ['c', 0]])
  })
})

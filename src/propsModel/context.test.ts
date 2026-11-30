import { describe, expect, it } from 'vitest'
import fx from './ctxFixtures.json'
import { ctxWeightsFor, paramsFor, predictFromIngredients, type Ingredients, type PropLeague } from './model'
import { mateSplitRows, matesOut, oppEffects, type CtxPlayer } from './context'

describe('context adjustments match the Python validation', () => {
  for (const [i, f] of (fx as { sport: string; ing: Record<string, number>; ctx: Record<string, number>; p: number }[]).entries()) {
    it(`${f.sport} sample ${i}`, () => {
      const lg = f.sport as PropLeague
      const p = predictFromIngredients({ ...(f.ing as unknown as Ingredients), ctx: f.ctx }, paramsFor(lg), ctxWeightsFor(lg))
      // CBB ships the plain Gaussian, which the app caps at the display floors and ceilings
      const P = paramsFor(lg)
      expect(p).toBeCloseTo(Math.min(P.cap_hi, Math.max(P.cap_lo, f.p)), 5)
    })
  }
})

const row = (eid: string, date: number, team: string, opp: string, v: number) => ({ eid, date, team, opp, v })
describe('opponent effects', () => {
  it('reads how far an opponent pushes teams from their own norm', () => {
    // AAA scores 100 against everyone; against SOFT it scored 120 twice
    const rows = [row('1', 1, 'AAA', 'X', 100), row('2', 2, 'AAA', 'X', 100), row('3', 3, 'AAA', 'X', 100), row('4', 4, 'AAA', 'SOFT', 120), row('5', 5, 'AAA', 'SOFT', 120)]
    const e = oppEffects([{ id: 'a', name: 'A', team: 'AAA', rows }], 0)
    expect(e.get('SOFT')!.dev).toBeGreaterThan(0.1)
    expect(e.get('SOFT')!.n).toBe(2)
  })
})

describe('teammates', () => {
  const me = [1, 2, 3, 4, 5, 6, 7, 8].map(i => row(String(i), i, 'T', 'O', i <= 4 ? 20 : 30))
  const star: CtxPlayer = { id: 's', name: 'Star', team: 'T', rows: [1, 2, 3, 4, 7, 8].map(i => row(String(i), i, 'T', 'O', 25)) }
  it('splits his games with and without a teammate', () => {
    const r = mateSplitRows(me, 'T', [{ ...star, out: true }], 24.5, 'over')
    expect(r[0].without.n).toBe(2)
    expect(r[0].with.n).toBe(6)
    expect(r[0].without.hit).toBe(2)
  })
  it('only counts a teammate who sits tonight', () => {
    expect(matesOut(me, 'T', [star], new Set()).emp).toBe(0)
    const o = matesOut(me, 'T', [star], new Set(['s']))
    expect(o.list).toHaveLength(1)
    expect(o.emp).toBeGreaterThan(0)
  })
})

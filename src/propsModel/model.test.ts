import { describe, expect, it } from 'vitest'
import fixtures from './fixtures.json'
import { confidenceOf, gaussPOver, paramsFor, predictFromIngredients, propsPredict, restBefore, oppDefenseZ, oppDefenseZAll, ymdET, type Ingredients, type ModelParams } from './model'

const toIng = (raw: Record<string, number>): Ingredients => ({
  line: raw.line, mu5: raw.mu5, n5: raw.n5, mu10: raw.mu10, n10: raw.n10, s10: raw.s10,
  mu20: raw.mu20, n20: raw.n20, muS: raw.muS, nS: raw.nS,
  hr10_lap: raw.hr10_lap, hr10_raw: raw.hr10_raw, hr5_lap: raw.hr5_lap,
  venue_mu: raw.venue_mu, venue_n: raw.venue_n, h2h_mu: raw.h2h_mu, h2h_n: raw.h2h_n,
  opp_z: raw.opp_z, rest: raw.rest, b2b: raw.b2b, min_trend: raw.min_trend, home: raw.home,
})

describe('props model matches Python fixtures', () => {
  for (const fx of fixtures) {
    it(fx.id, () => {
      const params: ModelParams = { ...paramsFor(fx.params as 'NBA' | 'CBB' | 'NFL' | 'CFB') }
      if ((fx as { mode?: string }).mode === 'gauss') params.mode = 'gauss'
      const p = predictFromIngredients(toIng(fx.ing), params)
      expect(p).toBeCloseTo(fx.p, 5)
    })
  }
})

describe('propsPredict wrappers', () => {
  it('needs 5 prior games', () => {
    const r = propsPredict({
      league: 'NBA', market: 'pts', line: 19.5, home: true, opp: 'NYK', curSeason: 2027,
      prior: [18, 20, 21, 17].map((value, i) => ({ value, home: true, opp: 'BOS', date: 20261001 + i, min: 32, season: 2027 })),
    })
    expect(r.ok).toBe(false)
    expect(r.pOver).toBe(0.5)
  })
  it('returns complementary sides and a confidence label', () => {
    const prior = [18, 22, 25, 19, 24, 21, 23, 20, 26, 22, 19, 24].map((value, i) => ({
      value, home: i % 2 === 0, opp: i % 3 === 0 ? 'NYK' : 'BOS', date: 20261001 + i, min: 33, season: 2027,
    }))
    const r = propsPredict({ league: 'NBA', market: 'pts', line: 19.5, home: true, opp: 'NYK', curSeason: 2027, prior, oppZ: 0.4 })
    expect(r.ok).toBe(true)
    expect(r.pOver + r.pUnder).toBeCloseTo(1, 9)
    expect(r.pOver).toBeGreaterThan(0.05)
    expect(r.pOver).toBeLessThan(0.95)
    expect(r.confidence).toBe(confidenceOf(r.confP))
    expect(r.drivers.length).toBeGreaterThan(0)
  })
  it('P(over) falls as the line rises', () => {
    const prior = [18, 22, 25, 19, 24, 21, 23, 20, 26, 22].map((value, i) => ({
      value, home: true, opp: 'BOS', date: 20261001 + i, min: 32, season: 2027,
    }))
    const low = propsPredict({ league: 'NBA', market: 'pts', line: 16.5, home: true, opp: 'BOS', curSeason: 2027, prior })
    const high = propsPredict({ league: 'NBA', market: 'pts', line: 26.5, home: true, opp: 'BOS', curSeason: 2027, prior })
    expect(low.pOver).toBeGreaterThan(high.pOver + 0.15)
  })
})

describe('helpers', () => {
  it('gaussPOver is 0.5 at the mean on a half point line', () => {
    // Integer lines use a continuity correction, so P(X > mu) is a bit under 0.5.
    expect(gaussPOver(20, 5, 20.0)).toBeLessThan(0.5)
    expect(gaussPOver(20, 5, 19.5)).toBeGreaterThan(0.5)
    expect(gaussPOver(20, 5, 20.5)).toBeLessThan(gaussPOver(20, 5, 19.5))
  })
  it('restBefore: 0 is a back to back, season gaps are null', () => {
    expect(restBefore(20261111, [20261110, 20261108])).toBe(0)
    expect(restBefore(20261111, [20261109])).toBe(1)
    expect(restBefore(20261111, [20261001])).toBe(null)
    expect(restBefore(20261111, [])).toBe(null)
  })
  it('oppDefenseZ is positive when the opponent allows more than the league', () => {
    const allowed = []
    for (let i = 0; i < 30; i++) allowed.push({ opp: 'A', value: 20 })
    for (let i = 0; i < 10; i++) allowed.push({ opp: 'SOFT', value: 28 })
    expect(oppDefenseZ(allowed, 'SOFT')).toBeGreaterThan(0.5)
    expect(oppDefenseZ(allowed, 'A')).toBeLessThan(0)
    expect(oppDefenseZ(allowed, 'MISSING')).toBe(0)
  })
  it('oppDefenseZAll matches oppDefenseZ for every opponent', () => {
    const allowed: { opp: string; value: number }[] = []
    let seed = 7
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const teams = ['A', 'B', 'C', 'D', 'E', 'F', 'G']
    for (let i = 0; i < 400; i++) allowed.push({ opp: teams[Math.floor(rnd() * teams.length)] + (i % 97 === 0 ? 'x' : ''), value: Math.round(rnd() * 400) / 10 })
    const all = oppDefenseZAll(allowed)
    for (const o of new Set(allowed.map(a => a.opp))) expect(all.get(o)).toBe(oppDefenseZ(allowed, o))
    expect(oppDefenseZAll([]).size).toBe(0)
  })
  it('ymdET (cached) gives the Eastern calendar date, the same on repeat calls', () => {
    const fresh = (ms: number) => Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)).replace(/-/g, ''))
    for (const iso of ['2026-11-21T03:30:00Z', '2026-11-21T05:30:00Z', '2026-03-08T06:59:00Z', '2026-12-31T23:59:59-05:00', '2025-07-04T12:00:00Z']) {
      const ms = Date.parse(iso)
      expect(ymdET(ms)).toBe(fresh(ms))
      expect(ymdET(ms)).toBe(fresh(ms))
    }
    expect(ymdET(Date.parse('2026-11-21T03:30:00Z'))).toBe(20261120)
  })
  it('confidence buckets match the UI labels', () => {
    expect(confidenceOf(0.54)).toBe('slight')
    expect(confidenceOf(0.55)).toBe('modest')
    expect(confidenceOf(0.60)).toBe('clear')
    expect(confidenceOf(0.65)).toBe('strong')
  })
})

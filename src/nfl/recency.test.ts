import { describe, expect, it } from 'vitest'
import { recencyWeight, type RecencyCfg } from '../../pipeline/nfl/profiles'

const asOf = { season: 2026, week: 9 }
const cur = { halfLife: 17, gap: 26, seasonK: 0 } satisfies RecencyCfg
const fade = { halfLife: 17, gap: 26, seasonK: 6 } satisfies RecencyCfg

describe('NFL recency weights', () => {
  it('the legacy settings still give last season about half the weight after 8 current games', () => {
    const w18 = recencyWeight(asOf, { season: 2025, week: 18 }, cur)
    const w1 = recencyWeight(asOf, { season: 2026, week: 1 }, cur)
    expect(w18).toBeCloseTo(0.5, 3)
    expect(w1).toBeCloseTo(2 ** (-8 / 17), 5)
  })
  it('a season fade leaves week 1 of a new year unchanged and then downweights the prior year as games pile up', () => {
    expect(recencyWeight({ season: 2026, week: 1 }, { season: 2025, week: 18 }, fade))
      .toBeCloseTo(recencyWeight({ season: 2026, week: 1 }, { season: 2025, week: 18 }, cur), 8)
    const faded = recencyWeight(asOf, { season: 2025, week: 18 }, fade)
    const base = recencyWeight(asOf, { season: 2025, week: 18 }, cur)
    expect(faded).toBeCloseTo(base * (6 / (6 + 8)), 8)
    expect(faded).toBeLessThan(base * 0.5)
  })
})

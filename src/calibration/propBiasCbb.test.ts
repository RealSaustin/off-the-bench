import { describe, expect, it } from 'vitest'
import { CBB_MKT_BLEND, biasHoopsSummary, pHomeFromMargin, pmfMeanOf } from './propBias'
import { PROP_V2_ON } from './propBiasV2'
import { pmfFrom, type Pmf } from '../sim/pmf'
import type { GameSummary } from '../sim/summary'

function around(mu: number, n = 500): Pmf {
  const xs = Array.from({ length: n }, (_, i) => mu + ((i % 21) - 10) * 0.8)
  return pmfFrom(xs)
}

function summary(homeMu: number, awayMu: number): GameSummary {
  const home = around(homeMu), away = around(awayMu)
  const total = around(homeMu + awayMu)
  const margin = around(homeMu - awayMu)
  return {
    n: home.n, homeWin: pHomeFromMargin(margin), ot: around(0.05),
    home: { G: home } as GameSummary['home'],
    away: { G: away } as GameSummary['away'],
    total: { G: total } as GameSummary['total'],
    margin: { G: margin } as GameSummary['margin'],
    leadChanges: around(8), maxLeadH: around(12), maxLeadA: around(10), maxLeadAny: around(14),
    highQuarter: [], highQuarterTie: 0, race: [], firstTeam: [0.5, 0.5], tipHome: 0.5,
    first: { scorer: {}, scorerTeam: {}, scorerMethod: {}, scorerMethodPlayer: {}, scorerMethodTeam: {}, fg: {}, fgTeam: {}, fgMethod: {}, three: {}, threeTeam: {}, reb: {}, ast: {}, ft: {} },
    tipWinnerFirst: 0.5, top: { pts: {}, reb: {}, ast: {} }, players: [],
  }
}
const emptySide = { players: [] as { id: string; pos: string; starter: boolean }[] }

describe('CBB market blend', () => {
  it('moves a timid favorite toward the book and updates homeWin, without touching games that have no line', () => {
    const prevV2 = PROP_V2_ON.v
    const prev = { ...CBB_MKT_BLEND }
    PROP_V2_ON.v = false
    CBB_MKT_BLEND.margin = 0.5
    CBB_MKT_BLEND.total = 0.4
    try {
      const raw = summary(78, 75) // sim home by 3
      const s = biasHoopsSummary(structuredClone(raw), 'CBB', emptySide, emptySide, -20.5, { total: 155.5, lineSource: 'espn' })
      // market home margin is +20.5; blend 0.5 of (20.5 - 3) = +8.75
      expect(pmfMeanOf(s.margin.G)).toBeCloseTo(pmfMeanOf(raw.margin.G) + 8.75, 1)
      expect(pmfMeanOf(s.home.G)).toBeGreaterThan(pmfMeanOf(raw.home.G) + 2)
      expect(pmfMeanOf(s.away.G)).toBeLessThan(pmfMeanOf(raw.away.G) - 2)
      expect(s.homeWin).toBeGreaterThan(raw.homeWin)
      // total 153 -> 155.5 by 0.4 * 2.5 = 1.0
      expect(pmfMeanOf(s.total.G)).toBeCloseTo(pmfMeanOf(raw.total.G) + 0.4 * (155.5 - pmfMeanOf(raw.total.G)), 1)

      const leftover = biasHoopsSummary(structuredClone(raw), 'CBB', emptySide, emptySide, -20.5, { total: 155.5, lineSource: 'sim' })
      expect(pmfMeanOf(leftover.margin.G)).toBeCloseTo(pmfMeanOf(raw.margin.G), 6)
      expect(pmfMeanOf(leftover.total.G)).toBeCloseTo(pmfMeanOf(raw.total.G), 6)
    } finally {
      PROP_V2_ON.v = prevV2
      CBB_MKT_BLEND.margin = prev.margin
      CBB_MKT_BLEND.total = prev.total
    }
  })

  it('does not apply the college blend to NBA games', () => {
    const prevV2 = PROP_V2_ON.v
    PROP_V2_ON.v = false
    try {
      const raw = summary(114, 110)
      const s = biasHoopsSummary(structuredClone(raw), 'NBA', emptySide, emptySide, -8.5, { total: 224.5, lineSource: 'espn' })
      // NBA has TOTAL_SHIFT of -2.92 on the total, not a market blend on the margin
      expect(pmfMeanOf(s.margin.G)).toBeCloseTo(pmfMeanOf(raw.margin.G), 6)
    } finally {
      PROP_V2_ON.v = prevV2
    }
  })
})

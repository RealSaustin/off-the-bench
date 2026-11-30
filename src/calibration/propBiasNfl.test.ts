import { describe, expect, it } from 'vitest'
import { MARGIN_SHIFT, TOTAL_SHIFT, biasNflSummary, pHomeFromMargin, pmfMeanOf } from './propBias'
import { pmfFrom, type Pmf } from '../sim/pmf'
import type { NflSummary } from '../nfl/summary'

function around(mu: number, n = 400): Pmf {
  const xs = Array.from({ length: n }, (_, i) => mu + ((i % 11) - 5))
  return pmfFrom(xs)
}

describe('NFL total shift', () => {
  it('moves the game total and each side, and leaves the margin alone', () => {
    const prev = TOTAL_SHIFT.NFL
    const prevM = MARGIN_SHIFT.NFL
    TOTAL_SHIFT.NFL = 2
    delete MARGIN_SHIFT.NFL
    try {
      const home = around(22), away = around(20), total = around(42), margin = around(2)
      const s = biasNflSummary({
        n: home.n, homeWin: 0.55, tie: 0, ot: 0,
        home: { G: home } as NflSummary['home'],
        away: { G: away } as NflSummary['away'],
        total: { G: total } as NflSummary['total'],
        margin: { G: margin } as NflSummary['margin'],
        firstTeam: [0, 0, 0], firstType: [0, 0, 0], firstTypeBy: [], firstTd: {}, lastTd: {}, firstTdTeam: [0, 0, 0],
        tdTotal: total, highQuarter: [], players: [], g: {}, team: { sacks: [total, total], ints: [total, total], takeaways: [total, total] },
      }, -3)
      expect(pmfMeanOf(s.total.G)).toBeCloseTo(pmfMeanOf(total) + 2, 1)
      expect(pmfMeanOf(s.home.G) + pmfMeanOf(s.away.G)).toBeCloseTo(pmfMeanOf(home) + pmfMeanOf(away) + 2, 1)
      expect(pmfMeanOf(s.margin.G)).toBeCloseTo(pmfMeanOf(margin), 6)
    } finally {
      if (prev == null) delete TOTAL_SHIFT.NFL
      else TOTAL_SHIFT.NFL = prev
      if (prevM == null) delete MARGIN_SHIFT.NFL
      else MARGIN_SHIFT.NFL = prevM
    }
  })
})

describe('NFL margin shift', () => {
  it('moves the home margin and side scores, and leaves the total alone', () => {
    const prev = TOTAL_SHIFT.NFL
    const prevM = MARGIN_SHIFT.NFL
    delete TOTAL_SHIFT.NFL
    MARGIN_SHIFT.NFL = -2
    try {
      const home = around(22), away = around(20), total = around(42), margin = around(2)
      const s = biasNflSummary({
        n: home.n, homeWin: 0.55, tie: 0, ot: 0,
        home: { G: home } as NflSummary['home'],
        away: { G: away } as NflSummary['away'],
        total: { G: total } as NflSummary['total'],
        margin: { G: margin } as NflSummary['margin'],
        firstTeam: [0, 0, 0], firstType: [0, 0, 0], firstTypeBy: [], firstTd: {}, lastTd: {}, firstTdTeam: [0, 0, 0],
        tdTotal: total, highQuarter: [], players: [], g: {}, team: { sacks: [total, total], ints: [total, total], takeaways: [total, total] },
      }, -3)
      expect(pmfMeanOf(s.margin.G)).toBeCloseTo(pmfMeanOf(margin) - 2, 1)
      expect(pmfMeanOf(s.total.G)).toBeCloseTo(pmfMeanOf(total), 6)
      expect(pmfMeanOf(s.home.G)).toBeCloseTo(pmfMeanOf(home) - 1, 1)
      expect(pmfMeanOf(s.away.G)).toBeCloseTo(pmfMeanOf(away) + 1, 1)
      expect(s.homeWin).toBeCloseTo(pHomeFromMargin(s.margin.G), 6)
    } finally {
      if (prev == null) delete TOTAL_SHIFT.NFL
      else TOTAL_SHIFT.NFL = prev
      if (prevM == null) delete MARGIN_SHIFT.NFL
      else MARGIN_SHIFT.NFL = prevM
    }
  })
})

import { describe, expect, it } from 'vitest'
import { pickRates, sortPicks, type AzPick, type RateRow } from './types'

const row = (v: number, opp = 'BOS', home = true, season = 2026): RateRow => ({ v, opp, home, season })

describe('pickRates', () => {
  it('counts an under as a hit when the value is below the line', () => {
    const rows = [3, 1, 0, 2, 1].map(v => row(v))
    const { rates } = pickRates(rows, 2.5, 'under', 'BOS', true, 2026)
    expect(rates.l5).toEqual({ hit: 4, n: 5 })
    expect(rates.h2h).toEqual({ hit: 4, n: 5 })
  })
  it('only badges real streaks and keeps at most three', () => {
    const rows = Array.from({ length: 10 }, (_, i) => row(30, i < 3 ? 'NYK' : 'MIA', true))
    const { badges } = pickRates(rows, 20.5, 'over', 'NYK', true, 2026)
    expect(badges[0]).toBe('Hit 10 of last 10')
    expect(badges.length).toBeLessThanOrEqual(3)
    expect(pickRates(rows, 40.5, 'over', 'NYK', true, 2026).badges).toEqual([])
  })
  it('no opponent means no head to head sample', () => {
    expect(pickRates([row(5)], 2.5, 'over', '', null, 2026).rates.h2h).toEqual({ hit: 0, n: 0 })
  })
})

describe('sortPicks', () => {
  const p = (name: string, l10: [number, number], simP: number, flag?: string) => ({ name, simP, flag, rates: { l5: { hit: 0, n: 0 }, l10: { hit: l10[0], n: l10[1] }, l20: { hit: 0, n: 0 }, h2h: { hit: 0, n: 0 }, season: { hit: 0, n: 0 } } }) as unknown as AzPick
  it('sorts by rate, empty samples and flagged picks last, sim keeps order', () => {
    const list = [p('a', [5, 10], 0.6), p('b', [9, 10], 0.55), p('c', [0, 0], 0.9), p('d', [10, 10], 0.7, 'Out')]
    expect(sortPicks(list, 'l10').map(x => x.name)).toEqual(['b', 'a', 'c', 'd'])
    expect(sortPicks(list, 'sim')).toBe(list)
  })
})

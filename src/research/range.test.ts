import { describe, expect, it } from 'vitest'
import { overSentence, rangeOptions, rangeRows, rangeShort, RANGE_IDS } from './range'

const rows = Array.from({ length: 30 }, (_, i) => ({ season: i < 12 ? 2025 : 2026, opp: i % 7 === 0 ? 'DEN' : 'LAL', v: i }))

describe('research ranges', () => {
  it('offers 5, 10, 20, Season, All and H2H in that order on both sports', () => {
    expect(rangeOptions('DEN').map(o => o.label)).toEqual(['5', '10', '20', 'Season', 'All', 'H2H DEN'])
    expect(RANGE_IDS).toEqual(['l5', 'l10', 'l20', 'season', 'all', 'h2h'])
  })
  it('slices rows for each range, oldest first', () => {
    const ctx = { cur: 2026, opp: 'DEN' }
    expect(rangeRows(rows, 'l5', ctx).map(r => r.v)).toEqual([25, 26, 27, 28, 29])
    expect(rangeRows(rows, 'l10', ctx)).toHaveLength(10)
    expect(rangeRows(rows, 'season', ctx)).toHaveLength(18)
    expect(rangeRows(rows, 'all', { ...ctx, allCap: 25 })).toHaveLength(25)
    expect(rangeRows(rows, 'h2h', ctx).map(r => r.v)).toEqual([0, 7, 14, 21, 28])
    expect(rangeRows(rows, 'h2h', { cur: 2026 })).toEqual([])
  })
  it('labels and footer text follow the selected range', () => {
    expect(rangeShort('h2h', 'DEN')).toBe('H2H vs DEN')
    expect(rangeShort('l5')).toBe('L5')
    expect(overSentence([21, 19, 30], 20.5, 'h2h', 'DEN')).toBe('2 of 3 games went over 20.5 against DEN.')
    expect(overSentence([21, 19, 30, 1, 2], 20.5, 'l5')).toBe('2 of 5 games went over 20.5 in the last 5 games.')
    expect(overSentence([], 20.5, 'l5')).toBe('')
  })
})

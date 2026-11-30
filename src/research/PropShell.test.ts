import { describe, expect, it } from 'vitest'
import { avgOrMedian, C_OVER, C_UNDER, chanceColor, nearbyLines, parseOpenIds, seasonWindowLabel, toggleOpenId } from './PropShell'

describe('extra-section open state', () => {
  it('reads a list of open ids and ignores junk', () => {
    expect(parseOpenIds(null)).toEqual([])
    expect(parseOpenIds('')).toEqual([])
    expect(parseOpenIds('{"x":1}')).toEqual([])
    expect(parseOpenIds('["hits","splits",2]')).toEqual(['hits', 'splits'])
  })
  it('toggles an id on and off without disturbing the others', () => {
    expect(toggleOpenId([], 'hits')).toEqual(['hits'])
    expect(toggleOpenId(['hits'], 'splits')).toEqual(['hits', 'splits'])
    expect(toggleOpenId(['hits', 'splits'], 'hits')).toEqual(['splits'])
  })
})

describe('nearbyLines', () => {
  it('walks half points on both sides and keeps the current line', () => {
    expect(nearbyLines(21.5, 0.5, 2)).toEqual([20.5, 21, 21.5, 22, 22.5])
  })
  it('does not go below zero', () => {
    expect(nearbyLines(0.5, 0.5, 3)[0]).toBe(0)
    expect(nearbyLines(0.5, 0.5, 3).every(v => v >= 0)).toBe(true)
  })
  it('uses a 5 yard step for football yard markets', () => {
    expect(nearbyLines(236.5, 5, 2)).toEqual([226.5, 231.5, 236.5, 241.5, 246.5])
  })
})

describe('seasonWindowLabel', () => {
  it('names a basketball season by the year it ends', () => {
    expect(seasonWindowLabel(2027, 'hoops')).toBe('2026-27')
    expect(seasonWindowLabel(2026, 'hoops')).toBe('2025-26')
  })
  it('names a football season by a single year', () => {
    expect(seasonWindowLabel(2026, 'football')).toBe('2026')
    expect(seasonWindowLabel(2025, 'football')).toBe('2025')
  })
})

describe('avgOrMedian', () => {
  it('returns the mean or the median and null for an empty list', () => {
    expect(avgOrMedian([10, 20, 30], 'avg')).toBe(20)
    expect(avgOrMedian([10, 20, 30, 40], 'med')).toBe(25)
    expect(avgOrMedian([10, 20, 30], 'med')).toBe(20)
    expect(avgOrMedian([], 'avg')).toBeNull()
  })
})

describe('chanceColor', () => {
  it('is green at 50% or higher and pink below, same as the Statistics row', () => {
    expect(chanceColor(0.17)).toBe(C_UNDER)
    expect(chanceColor(0.35)).toBe(C_UNDER)
    expect(chanceColor(0.49)).toBe(C_UNDER)
    expect(chanceColor(0.5)).toBe(C_OVER)
    expect(chanceColor(0.88)).toBe(C_OVER)
  })
})

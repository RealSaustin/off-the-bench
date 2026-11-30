import { describe, expect, it } from 'vitest'
import { familyOf, hitPctText, maxGap, shiftOver } from './hitShift'

describe('shiftOver', () => {
  it('Over 7.5 is well above 50% when books are even at 8.5 (receptions, Poisson)', () => {
    const p = shiftOver(0.5, 8.5, 7.5, 'rec')
    expect(p).not.toBeNull()
    expect(p!).toBeGreaterThan(0.55)
    expect(p!).toBeCloseTo(0.6359, 3)
  })
  it('Under 7.5 is the complement of that over', () => {
    const over = shiftOver(0.5, 8.5, 7.5, 'rec')!
    expect(1 - over).toBeLessThan(0.45)
  })
  it('Over 24.5 is above 50% when books are even at 26.5 (points, normal)', () => {
    const p = shiftOver(0.5, 26.5, 24.5, 'pts')
    expect(p).not.toBeNull()
    expect(p!).toBeGreaterThan(0.55)
    expect(p!).toBeCloseTo(0.5932, 3)
  })
  it('a 1-yard receiving gap is a small, same-direction shift', () => {
    const p = shiftOver(0.5, 65.5, 64.5, 'ryd')
    expect(p!).toBeGreaterThan(0.5)
    expect(p!).toBeLessThan(0.55)
  })
  it('skips alt-like gaps', () => {
    expect(shiftOver(0.5, 8.5, 14.5, 'rec')).toBeNull()
    expect(shiftOver(0.5, 24.5, 32.5, 'pts')).toBeNull()
    expect(maxGap('rec')).toBe(3)
    expect(maxGap('pts')).toBe(6)
    expect(maxGap('pyds')).toBe(15)
    expect(familyOf('rec')).toBe('poisson')
    expect(familyOf('pts')).toBe('normal')
  })
  it('returns the same chance when the number does not move', () => {
    expect(shiftOver(0.62, 7.5, 7.5, 'rec')).toBe(0.62)
  })
  it('rejects junk probabilities', () => {
    expect(shiftOver(0, 8.5, 7.5, 'rec')).toBeNull()
    expect(shiftOver(1, 8.5, 7.5, 'rec')).toBeNull()
  })
})

describe('hitPctText', () => {
  it('marks estimated and single-book chances', () => {
    expect(hitPctText(0.6123, 'est')).toBe('~61.2% to hit')
    expect(hitPctText(0.6123, 'single')).toBe('61.2% to hit (1 book)')
    expect(hitPctText(0.6123, 'exact')).toBe('61.2% to hit')
    expect(hitPctText(null, 'est')).toBeNull()
  })
})

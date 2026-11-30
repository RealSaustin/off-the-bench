import { describe, expect, it } from 'vitest'
import { DISPLAY_CAP, DISPLAY_FLOOR, blendWithHistory, calibrateOver, medianHalf, walkForwardMedianHit } from './calibration'

describe('blendWithHistory', () => {
  it('leaves 50% alone and blends a 90% sim toward a 60% hit rate', () => {
    expect(blendWithHistory(0.5, 5, 10)).toBeCloseTo(0.5, 9)
    // n=10, k=10: 50/50 of 60% and 90% = 75%
    expect(blendWithHistory(0.9, 6, 10)).toBeCloseTo(0.75, 9)
  })
  it('does not show 95%+ on a routine prop when history is mixed', () => {
    // raw 99% with 6/8 hits must sit under the display cap
    const p = blendWithHistory(0.99, 6, 8)
    expect(p).toBeLessThanOrEqual(DISPLAY_CAP)
    expect(p).toBeGreaterThan(0.7)
    expect(blendWithHistory(0.01, 2, 8)).toBeGreaterThanOrEqual(DISPLAY_FLOOR)
  })
  it('allows a higher number only when history also agrees strongly', () => {
    const p = blendWithHistory(0.99, 10, 10)
    expect(p).toBeGreaterThan(DISPLAY_CAP)
    expect(p).toBeLessThanOrEqual(0.97)
    expect(blendWithHistory(0.01, 0, 10)).toBeLessThan(DISPLAY_FLOOR)
    expect(blendWithHistory(0.01, 0, 10)).toBeGreaterThanOrEqual(0.03)
  })
  it('with no games, just caps the sim chance', () => {
    expect(blendWithHistory(0.99, 0, 0)).toBe(DISPLAY_CAP)
    expect(blendWithHistory(0.01, 0, 0)).toBe(DISPLAY_FLOOR)
    expect(blendWithHistory(0.6, 0, 0)).toBeCloseTo(0.6, 9)
  })
})

describe('walk-forward at the L10 median', () => {
  it('hits near 50% on a stationary series, so that default line is not a real edge', () => {
    // A player hovering around 18 to 22 points, 400 games. The next game against the previous 10-game median
    // should be a coin flip; if a model claimed 90% at that line it would be badly overconfident.
    const vals: number[] = []
    let s = 1
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0x100000000 }
    for (let i = 0; i < 400; i++) vals.push(Math.round(8 + rnd() * 16))
    const w = walkForwardMedianHit(vals, 10)
    expect(w.n).toBeGreaterThan(300)
    expect(w.rate).toBeGreaterThan(0.4)
    expect(w.rate).toBeLessThan(0.6)
  })
  it('medianHalf matches the analyzer: half points at or above 0.5', () => {
    expect(medianHalf([10, 12, 14])).toBe(12.5)
    expect(medianHalf([1, 2])).toBe(1.5)
    expect(medianHalf([])).toBe(0.5)
  })
})

describe('existing slope still shrinks NBA points', () => {
  it('an 85% NBA PTS chance is pulled down, 50% stays put', () => {
    expect(calibrateOver('PTS', 0.5, 'NBA')).toBeCloseTo(0.5, 9)
    expect(calibrateOver('PTS', 0.85, 'NBA')).toBeLessThan(0.7)
  })
})

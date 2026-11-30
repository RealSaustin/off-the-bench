import { describe, expect, it } from 'vitest'
import { americanToDecimal, americanToProb, devig } from './odds'
import { breakEven, decidedChance, decimalToAmerican, expectedValue, fairAmericanText, fairDecimal, marketGap, outcome, overOutcomeOf } from './ev'

describe('betting math', () => {
  it('implied probability and decimal payout from American odds', () => {
    expect(americanToProb(-110)).toBeCloseTo(110 / 210, 12)
    expect(americanToProb(+150)).toBeCloseTo(100 / 250, 12)
    expect(americanToDecimal(-114)).toBeCloseTo(1 + 100 / 114, 12)
    expect(americanToDecimal(+450)).toBeCloseTo(5.5, 12)
  })
  it('break even at the offered price keeps the vig: -114 needs 53.27%', () => {
    expect(breakEven(-114)).toBeCloseTo(0.5327, 4)
    expect(breakEven(-110)).toBeCloseTo(0.5238, 4)
    expect(breakEven(+100)).toBe(0.5)
  })
  it('the Phoenix example: 57.5% at -114 is +6.4 pp against the no vig market but +7.94% model EV at the actual price', () => {
    // DK -114 / -106 style two way market: no vig chance well below the break even
    const o = outcome(0.575)
    const ev = expectedValue(o, -114)
    expect(ev).toBeCloseTo(0.575 * (100 / 114) - 0.425, 12)
    expect(ev * 100).toBeCloseTo(7.94, 2)
    const { market, gap } = marketGap(o, -114, -106)
    expect(market).toBeCloseTo(devig(-114, -106)[0], 12)
    // disagreement is measured against the no vig chance, EV against the price you can actually bet: different numbers
    expect(gap).not.toBeCloseTo(ev, 2)
  })
  it('EV is zero at the fair price and at the break even, and a coin flip at -110 loses the vig', () => {
    const o = outcome(0.6)
    expect(expectedValue(o, decimalToAmerican(fairDecimal(o)))).toBeCloseTo(0, 2)
    // at exactly the break even win rate EV is zero
    expect(expectedValue(outcome(breakEven(-110)), -110)).toBeCloseTo(0, 12)
    // a coin flip at -110 loses the vig
    expect(expectedValue(outcome(0.5), -110)).toBeCloseTo(-0.04545, 4)
  })
  it('a push returns the stake: it neither wins nor loses', () => {
    // 45% win, 10% push, 45% loss at +100 is exactly break even
    const o = outcome(0.45, 0.1)
    expect(o.loss).toBeCloseTo(0.45, 12)
    expect(expectedValue(o, +100)).toBeCloseTo(0, 12)
    // the old half a win convention would have called this 50% and still zero here, but at -110 they differ
    expect(expectedValue(o, -110)).toBeCloseTo(0.45 * (100 / 110) - 0.45, 12)
    expect(decidedChance(o)).toBeCloseTo(0.5, 12)
  })
  it('fair price with pushes refunded is the price among decided bets', () => {
    expect(fairAmericanText(outcome(0.5))).toBe('+100')
    expect(fairAmericanText(outcome(0.45, 0.1))).toBe('+100')
    expect(fairAmericanText(outcome(0.6))).toBe('-150')
    expect(fairAmericanText(outcome(0))).toBe('n/a')
  })
  it('settles simulated values against a whole and a half point line', () => {
    const v = [1, 2, 2, 3, 3, 3, 4, 4, 4, 4]
    expect(overOutcomeOf(v, 3)).toEqual(outcome(0.4, 0.3))
    const h = overOutcomeOf(v, 2.5)
    expect(h.win).toBeCloseTo(0.7, 12); expect(h.push).toBe(0); expect(h.loss).toBeCloseTo(0.3, 12)
  })
})

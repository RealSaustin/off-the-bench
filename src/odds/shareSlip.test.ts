import { describe, expect, it } from 'vitest'
import { decimal } from './edges'
import { americanFromDecimal, combinedHit, fmtHit, fmtMoney, hitTone, legBreakEven, slipKicker, slipTotals, SLIP_STAKE, type SlipInput, type SlipLeg } from './shareSlip'

const leg = (p: Partial<SlipLeg> & Pick<SlipLeg, 'name'>): SlipLeg => ({
  market: 'Rec', side: 'over', line: 2.5, book: 'PP', price: -118, hit: 0.56, ...p,
})

describe('slip payout math', () => {
  it('PrizePicks 6-pick Flex pays $250 on $10 when all hit, from the official table', () => {
    const input: SlipInput = {
      book: 'PP', kind: 'pickem', entry: { app: 'PP', kind: 'flex', n: 6 },
      legs: Array.from({ length: 6 }, (_, i) => leg({ name: `P${i}`, hit: 0.55 })),
    }
    const t = slipTotals(input)
    expect(t.multiplier).toBe(25)
    expect(t.payout).toBe(250)
    expect(fmtMoney(t.payout!)).toBe('$250')
    expect(t.payoutNote).toBe('All 6 hit')
    expect(t.combinedHit).toBeCloseTo(0.55 ** 6, 8)
    expect(t.american).toBeNull()
  })

  it('PrizePicks 2-pick Power uses the official 3x, $10 pays $30', () => {
    const t = slipTotals({
      book: 'PP', kind: 'pickem', entry: { app: 'PP', kind: 'power', n: 2 },
      legs: [leg({ name: 'A', hit: 0.6 }), leg({ name: 'B', hit: 0.6 })],
    })
    expect(t.multiplier).toBe(3)
    expect(t.payout).toBe(30)
  })

  it('Underdog 3-pick Standard uses the official 6.5x, $10 pays $65', () => {
    const t = slipTotals({
      book: 'UD', kind: 'pickem', entry: { app: 'UD', kind: 'power', n: 3 },
      legs: [leg({ name: 'A', book: 'UD', price: -122 }), leg({ name: 'B', book: 'UD', price: -122 }), leg({ name: 'C', book: 'UD', price: -122 })],
    })
    expect(t.multiplier).toBe(6.5)
    expect(t.payout).toBe(65)
  })

  it('does not invent a payout when the official table has no row for that size', () => {
    const t = slipTotals({
      book: 'PP', kind: 'pickem', entry: { app: 'PP', kind: 'flex', n: 2 },
      legs: [leg({ name: 'A' })],
    })
    expect(t.payout).toBeNull()
    expect(t.payoutNote).toBe('Payout unavailable')
  })

  it('does not invent a Demon or Goblin multiplier', () => {
    const t = slipTotals({
      book: 'PP', kind: 'pickem', entry: { app: 'PP', kind: 'flex', n: 2 },
      legs: [leg({ name: 'A' }), leg({ name: 'B', modified: true, tag: 'demon', line: 4.5 })],
    })
    expect(t.payout).toBeNull()
    expect(t.multiplier).toBeNull()
    expect(t.payoutNote).toBe('Payout unavailable')
    expect(t.combinedHit).not.toBeNull()
  })

  it('Pick6 has no official table, so payout is unavailable', () => {
    const t = slipTotals({
      book: 'P6', kind: 'pickem',
      legs: [leg({ name: 'A', book: 'P6', price: -125 }), leg({ name: 'B', book: 'P6', price: -125 })],
    })
    expect(t.payout).toBeNull()
    expect(t.payoutNote).toBe('Payout unavailable')
  })

  it('sportsbook parlay multiplies real decimal odds and returns $10 including stake', () => {
    const t = slipTotals({
      book: 'DK', kind: 'sportsbook',
      legs: [
        leg({ name: 'A', book: 'DK', price: 100, hit: 0.5 }),
        leg({ name: 'B', book: 'DK', price: 100, hit: 0.5 }),
      ],
    })
    expect(t.multiplier).toBeCloseTo(4, 8)
    expect(t.american).toBe(300)
    expect(t.payout).toBeCloseTo(40, 8)
    expect(t.combinedHit).toBeCloseTo(0.25, 8)
    expect(t.slipBe).toBeCloseTo(0.25, 8)
    expect(t.payoutNote).toBe('Parlay +300')
  })

  it('sportsbook parlay of -110 and -110 uses both real prices', () => {
    const dec = decimal(-110) * decimal(-110)
    const t = slipTotals({
      book: 'FD', kind: 'sportsbook',
      legs: [
        leg({ name: 'A', book: 'FD', price: -110, hit: 0.52 }),
        leg({ name: 'B', book: 'FD', price: -110, hit: 0.52 }),
      ],
    })
    expect(t.multiplier).toBeCloseTo(dec, 8)
    expect(t.american).toBe(americanFromDecimal(dec))
    expect(t.payout).toBeCloseTo(SLIP_STAKE * dec, 8)
  })

  it('will not invent a sportsbook payout when a leg has no real price', () => {
    const t = slipTotals({
      book: 'DK', kind: 'sportsbook',
      legs: [leg({ name: 'A', book: 'DK', price: -110, hit: 0.52 }), leg({ name: 'B', book: 'DK', price: null, hit: 0.55 })],
    })
    expect(t.payout).toBeNull()
    expect(t.american).toBeNull()
    expect(t.payoutNote).toBe('Payout unavailable')
    expect(t.combinedHit).toBeCloseTo(0.52 * 0.55, 8)
  })

  it('combined hit % is blank when any leg is missing a hit %', () => {
    expect(combinedHit([0.5, null])).toBeNull()
    expect(combinedHit([])).toBeNull()
    const t = slipTotals({
      book: 'PP', kind: 'pickem', entry: { app: 'PP', kind: 'power', n: 2 },
      legs: [leg({ name: 'A', hit: 0.6 }), leg({ name: 'B', hit: null })],
    })
    expect(t.combinedHit).toBeNull()
    expect(t.payout).toBe(30)
  })

  it('colours a sportsbook hit % against the implied break-even of its real price', () => {
    const input: SlipInput = { book: 'DK', kind: 'sportsbook', legs: [leg({ name: 'A', book: 'DK', price: -110, hit: 0.55 })] }
    const be = legBreakEven(input.legs[0], input)
    expect(be).toBeCloseTo(110 / 210, 8)
    expect(hitTone(0.55, be)).toBe('green')
    expect(hitTone(0.50, be)).toBe('red')
    expect(hitTone(null, be)).toBeNull()
  })

  it('colours a standard pick’em hit % against the official entry break-even', () => {
    const input: SlipInput = {
      book: 'PP', kind: 'pickem', entry: { app: 'PP', kind: 'flex', n: 6 },
      legs: [leg({ name: 'A', hit: 0.56, price: -118 })],
    }
    const be = legBreakEven(input.legs[0], input)
    expect(be).toBeGreaterThan(0.53)
    expect(be).toBeLessThan(0.55)
    expect(hitTone(0.56, be)).toBe('green')
    expect(hitTone(0.50, be)).toBe('red')
  })

  it('names the card from the book and entry, not a guessed payout', () => {
    expect(slipKicker({ book: 'DK', kind: 'sportsbook', legs: [leg({ name: 'A' }), leg({ name: 'B' })], sport: 'NFL' })).toBe('NFL · DraftKings · 2-leg parlay')
    expect(slipKicker({ book: 'PP', kind: 'pickem', entry: { app: 'PP', kind: 'flex', n: 6 }, legs: Array.from({ length: 6 }, (_, i) => leg({ name: `P${i}` })), sport: 'NFL' })).toBe('NFL · PrizePicks · 6-pick Flex')
  })
})

describe('fmtHit labels', () => {
  it('prefixes a tilde on an estimated hit %', () => {
    expect(fmtHit(0.6359)).toBe('63.59%')
    expect(fmtHit(0.6359, 'est')).toBe('~63.59%')
    expect(fmtHit(0.6359, 'single')).toBe('63.59%')
  })
  it('marks the combined total when any leg is estimated', () => {
    const t = slipTotals({
      book: 'UD', kind: 'pickem', entry: { app: 'UD', kind: 'power', n: 2 },
      legs: [leg({ name: 'A', book: 'UD', price: -122, hit: 0.62, hitSrc: 'est' }), leg({ name: 'B', book: 'UD', price: -122, hit: 0.55, hitSrc: 'exact' })],
    })
    expect(t.hitSrc).toBe('est')
    expect(t.combinedHit).toBeCloseTo(0.62 * 0.55, 8)
  })
})

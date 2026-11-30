import { describe, expect, it } from 'vitest'
import { LOSS, PUSH, WIN, legStats, parlayEv, parlayFairDecimal, priceParlay, settleMargin, settleSide, ticketStats } from './settle'

const legs = (...rows: number[][]) => rows.map(r => Int8Array.from(r))
const id = (_i: number, w: number) => w

describe('leg settlement', () => {
  it('over, under and push on a whole line; no push on a half line', () => {
    expect(settleSide(25, 24.5, 'Over')).toBe(WIN)
    expect(settleSide(24, 24.5, 'Over')).toBe(LOSS)
    expect(settleSide(24, 24, 'Over')).toBe(PUSH)
    expect(settleSide(24, 24, 'Under')).toBe(PUSH)
    expect(settleSide(23, 24, 'Under')).toBe(WIN)
    expect(settleMargin(0)).toBe(PUSH)
    expect(settleMargin(-3 + 3.5)).toBe(WIN)
  })
  it('leg stats count wins, pushes and losses separately', () => {
    expect(legStats(Int8Array.from([1, 0, -1, 1]))).toEqual({ win: 0.5, push: 0.25, loss: 0.25 })
  })
})

describe('ticket settlement: a pushed leg drops out, it is never half a win', () => {
  it('all legs win is a full win; any loss loses the ticket', () => {
    const t = ticketStats(legs([1, 1, -1, 1], [1, -1, 1, 1]), 4)
    expect(t).toEqual({ full: 0.5, reduced: 0, void: 0, loss: 0.5 })
  })
  it('win plus push is a reduced ticket, all pushes void it, push plus loss still loses', () => {
    const t = ticketStats(legs([1, 0, 0, 0], [0, 1, 0, -1]), 4)
    // game 0: win + push = reduced; game 1: push + win = reduced; game 2: push + push = void; game 3: push + loss = loss
    expect(t).toEqual({ full: 0, reduced: 0.5, void: 0.25, loss: 0.25 })
  })
  it('the joint chance counts only games where every leg won', () => {
    // the old half weight would have scored game 1 (win, push) as 0.5 of a hit
    const r = priceParlay(legs([1, 1, -1, 1], [1, 0, 1, -1]), 4, id)
    expect(r.joint).toBeCloseTo(0.25, 12)
    expect(r.pushed).toBeCloseTo(0.25, 12)
    expect(r.loss).toBeCloseTo(0.5, 12)
    expect(r.legs[1]).toEqual({ p: 0.5, push: 0.25, ok: true })
  })
  it('keeps the sim correlation: perfectly linked legs have lift above 1, opposite legs never both win', () => {
    const a = [1, 1, -1, -1]
    const same = priceParlay(legs(a, a), 4, id)
    expect(same.joint).toBeCloseTo(0.5, 12)
    expect(same.lift).toBeCloseTo(2, 12)
    const opp = priceParlay(legs(a, a.map(x => -x)), 4, id)
    expect(opp.joint).toBe(0)
  })
  it('recalibrated legs carry the raw lift and are capped by the weakest leg', () => {
    const a = [1, 1, -1, -1]
    const r = priceParlay(legs(a, a), 4, (_i, w) => w * 0.9)
    expect(r.independent).toBeCloseTo(0.45 * 0.45, 12)
    expect(r.joint).toBeCloseTo(Math.min(0.45, 0.45 * 0.45 * 2), 12)
  })
  it('a missing leg is flagged and left out', () => {
    const r = priceParlay([Int8Array.from([1, -1]), null], 2, id)
    expect(r.legs[1].ok).toBe(false)
    expect(r.joint).toBeCloseTo(0.5, 12)
  })
  it('EV at an offered parlay price uses the actual payout, and a pushed ticket counts as a refund (a floor)', () => {
    const r = { joint: 0.2, loss: 0.75 } // 5% pushed
    expect(parlayEv(r, 5.5)).toBeCloseTo(0.2 * 4.5 - 0.75, 12)
    expect(parlayEv(r, parlayFairDecimal(r))).toBeCloseTo(0, 12)
    expect(parlayFairDecimal({ joint: 0.25, loss: 0.75 })).toBeCloseTo(4, 12) // no pushes: 1 / joint
  })
})

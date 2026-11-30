import { describe, expect, it } from 'vitest'
import { feedHealth, STALE_AFTER_MS } from './health.ts'

const now = 1_000_000_000_000
const row = (league: string, ageMin: number, rows = 10) => ({ league, fetched_at: now - ageMin * 60_000, rows })

describe('feedHealth', () => {
  it('is ok when all four sports were fetched within 5 minutes', () => {
    const h = feedHealth([row('nba', 4), row('cbb', 4), row('nfl', 4.9), row('cfb', 1)], now)
    expect(h.ok).toBe(true)
    expect(h.sports.nba).toEqual({ fetchedAt: now - 4 * 60_000, ageMin: 4, stale: false, rows: 10 })
    expect(h.sports.cfb.stale).toBe(false)
    expect(h.checkedAt).toBe(now)
  })
  it('is not ok when any sport is older than 5 minutes', () => {
    const h = feedHealth([row('nba', 4), row('cbb', 4), row('nfl', 5.1), row('cfb', 1)], now)
    expect(h.ok).toBe(false)
    expect(h.sports.nfl.stale).toBe(true)
    expect(h.sports.nfl.ageMin).toBe(5.1)
    expect(h.sports.nba.stale).toBe(false)
  })
  it('treats a missing sport as stale', () => {
    const h = feedHealth([row('nba', 1), row('cbb', 1), row('nfl', 1)], now)
    expect(h.ok).toBe(false)
    expect(h.sports.cfb).toEqual({ fetchedAt: null, ageMin: null, stale: true, rows: 0 })
  })
  it('is stale just after the 5 minute cutoff, not at it', () => {
    const fresh = feedHealth([row('nba', 5), row('cbb', 5), row('nfl', 5), row('cfb', 5)], now)
    // 5 * 60_000 equals STALE_AFTER_MS; stale is now - fetchedAt > STALE_AFTER_MS, so equal is still ok
    expect(STALE_AFTER_MS).toBe(5 * 60_000)
    expect(fresh.ok).toBe(true)
    const stale = feedHealth([row('nba', 5), row('cbb', 5), row('nfl', 5), row('cfb', 5.1)], now)
    expect(stale.ok).toBe(false)
    expect(stale.sports.cfb.stale).toBe(true)
  })
})

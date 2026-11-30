import { afterEach, describe, expect, it } from 'vitest'
import {
  agoLabel, clearLastStore, getBoards, getDetail, LAST_CAPS, setBoards, setDetail, setResearch, getResearch,
} from './lastStore'

afterEach(() => { clearLastStore() })

describe('lastStore', () => {
  it('round-trips boards with a written-at timestamp', () => {
    const at = 1_700_000_000_000
    expect(setBoards('nba,nfl', { ok: true }, at)).toBe(true)
    const env = getBoards<{ ok: boolean }>('nba,nfl', at + 1000)
    expect(env).toEqual({ at, data: { ok: true } })
  })

  it('expires boards past the TTL', () => {
    const at = 1_000
    setBoards('nba', { n: 1 }, at)
    expect(getBoards('nba', at + LAST_CAPS.BOARDS_TTL_MS + 1)).toBeUndefined()
  })

  it('keeps only the most recent details when over the cap', () => {
    const t0 = 5_000
    for (let i = 0; i < LAST_CAPS.MAX_DETAILS + 3; i++) {
      setDetail('cbb', String(i), { id: String(i), plays: [] }, t0 + i)
    }
    const kept = []
    for (let i = 0; i < LAST_CAPS.MAX_DETAILS + 3; i++) {
      if (getDetail('cbb', String(i), t0 + 100)) kept.push(i)
    }
    expect(kept.length).toBe(LAST_CAPS.MAX_DETAILS)
    expect(kept).toEqual([...Array(LAST_CAPS.MAX_DETAILS)].map((_, j) => j + 3))
  })

  it('trims a long play list on write', () => {
    const plays = Array.from({ length: 400 }, (_, i) => ({ id: String(i) }))
    setDetail('cbb', '1', { id: '1', plays }, 9_000)
    const env = getDetail<{ id: string; plays: { id: string }[] }>('cbb', '1', 9_100)
    expect(env?.data.plays.length).toBeLessThanOrEqual(80)
    expect(env?.data.plays[0].id).toBe('0')
  })

  it('refuses an oversized research blob', () => {
    const huge = 'x'.repeat(LAST_CAPS.MAX_DETAILS && 1_000_000)
    // 1MB string plus JSON quotes is over MAX_RESEARCH_BYTES (900k)
    expect(setResearch('nba', huge, 1)).toBe(false)
    expect(getResearch('nba', 2)).toBeUndefined()
  })

  it('formats last-updated labels', () => {
    expect(agoLabel(1_000, 1_000)).toBe('1s ago')
    expect(agoLabel(1_000, 1_000 + 12_000)).toBe('12s ago')
    expect(agoLabel(1_000, 1_000 + 5 * 60_000)).toBe('5m ago')
    expect(agoLabel(1_000, 1_000 + 2 * 60 * 60_000)).toBe('2h ago')
  })
})

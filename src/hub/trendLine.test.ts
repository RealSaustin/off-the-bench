import { describe, expect, it } from 'vitest'
import type { HubTrend } from './data'
import { applyRealLines, regradeHubTrend } from './trendLine'
import type { RealFeed } from '../odds/realOdds'

const base = (): HubTrend => ({
  headline: 'Over 24.5 pts in 8 of last 10',
  name: 'J. Doe',
  team: 'BOS',
  opp: 'NYK',
  playerId: 'p1',
  stat: 'pts',
  line: 24.5,
  side: 'over',
  hits: 8,
  n: 10,
  gameId: 'g1',
  tip: '2026-11-28T00:00:00Z',
  recent: [20, 22, 30, 28, 19, 31, 27, 26, 29, 18, 33, 21],
  season: [20, 22, 30, 28, 19, 31, 27, 26, 29, 18, 33, 21],
  h2h: [30, 28, 31],
  statLabel: 'pts',
})

describe('regradeHubTrend', () => {
  it('recomputes hits and headline at a posted line', () => {
    const out = regradeHubTrend(base(), 25.5)
    expect(out.line).toBe(25.5)
    expect(out.lineSrc).toBe('real')
    expect(out.headline).toMatch(/25\.5 pts/)
    expect(out.n).toBeGreaterThanOrEqual(3)
    expect(out.hits).toBeGreaterThan(0)
    expect(out.hits).toBeLessThanOrEqual(out.n)
  })

  it('leaves a trend with no recent values unchanged except that it still returns the same object identity', () => {
    const t = { ...base(), recent: undefined }
    expect(regradeHubTrend(t, 30.5)).toBe(t)
  })
})

describe('applyRealLines', () => {
  it('regrades only when the feed has that player-stat', () => {
    const t = base()
    const line = { line: 27.5, books: [{ book: 'DK', bookId: 1, line: 27.5, over: -110, under: -110, ageMin: 1, dfs: false, overRef: null, underRef: null }], fetchedAt: 1 }
    const feed: RealFeed = { league: 'nba', fetchedAt: 1, byKey: new Map([['g1.p1.pts', line]]), games: new Set(['g1']) }
    const [a] = applyRealLines([t], feed)
    expect(a.line).toBe(27.5)
    expect(a.lineSrc).toBe('real')
    const empty: RealFeed = { league: 'nba', fetchedAt: 1, byKey: new Map(), games: new Set() }
    const [b] = applyRealLines([t], empty)
    expect(b).toBe(t)
    expect(applyRealLines([t], null)[0]).toBe(t)
  })
})

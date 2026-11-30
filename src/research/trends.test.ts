import { describe, expect, it } from 'vitest'
import { badgesFor, buildTrends, trivialLine, filterTrends, headline, minutesRun, MIN_SAMPLE, type TrendFilter, type TrendTarget } from './trends'
import { statById } from './stats'
import type { GameRow, ResearchPlayer } from './types'

let eid = 1
const row = (o: Partial<GameRow> = {}): GameRow => ({ eventId: eid++, date: 20261001 + eid, season: 2027, team: 'DEN', opp: 'LAL', home: true, win: true, min: 34, pts: 20, reb: 8, ast: 5, tpm: 2, stl: 1, blk: 1, tov: 2, fga: 15, fta: 4, ...o })
const pts = (xs: number[], o: Partial<GameRow> = {}) => xs.map(p => row({ pts: p, ...o }))
const player = (rows: GameRow[]): ResearchPlayer => ({ id: 'p1', name: 'Test Player', team: 'DEN', pos: 'G', rows })
const target = (rows: GameRow[], extra: Partial<TrendTarget> = {}): TrendTarget => ({ player: player(rows), opp: 'LAL', home: true, gameId: 'g1', tipoff: '2026-10-29T01:00:00Z', ...extra })
const base: TrendFilter = { stat: 'all', team: 'all', game: 'all', window: 'any', minRate: 0.8, sort: 'rate' }
const o = { curSeason: 2027, minRate: 0.6 }

describe('badgesFor', () => {
  it('finds a full last 5 over and a streak at the line', () => {
    const rows = pts([12, 14, 30, 31, 32, 33, 34])
    const b = badgesFor(rows, statById('pts'), 24.5, 'over', undefined, { curSeason: 2027 })
    expect(b.find(x => x.kind === 'l5')).toMatchObject({ hits: 5, n: 5, text: '5 of last 5' })
    expect(b.find(x => x.kind === 'streak')).toMatchObject({ hits: 5 })
  })
  it('requires a full window, so 4 games is no last 5', () => {
    const rows = pts([30, 31, 32, 33])
    expect(badgesFor(rows, statById('pts'), 24.5, 'over', undefined, { curSeason: 2027 })).toEqual([])
  })
  it('finds under trends on the other side', () => {
    const rows = pts([30, 8, 9, 10, 7, 6])
    const b = badgesFor(rows, statById('pts'), 24.5, 'under', undefined, { curSeason: 2027 })
    expect(b.find(x => x.kind === 'l5')).toMatchObject({ hits: 5, n: 5 })
    expect(b.find(x => x.kind === 'streak')).toMatchObject({ hits: 5 })
    expect(badgesFor(rows, statById('pts'), 24.5, 'over', undefined, { curSeason: 2027 })).toEqual([])
  })
  it('keeps opponent trends under 5 games behind the small sample switch', () => {
    const rows = [...pts([10, 11, 12, 10, 11, 12]), ...pts([30, 31, 32], { opp: 'BOS' })]
    const off = badgesFor(rows, statById('pts'), 24.5, 'over', 'BOS', { curSeason: 2027 })
    expect(off.find(x => x.kind === 'opp')).toBeUndefined()
    const on = badgesFor(rows, statById('pts'), 24.5, 'over', 'BOS', { curSeason: 2027, smallSamples: true })
    expect(on.find(x => x.kind === 'opp')).toMatchObject({ text: '3 of 3 vs BOS', small: true })
  })
  it('does not count a season window under the minimum sample', () => {
    const rows = [...pts([5, 5, 5], { season: 2026 }), ...pts([30, 31, 32, 33], { season: 2027 })]
    expect(badgesFor(rows, statById('pts'), 24.5, 'over', undefined, { curSeason: 2027 }).find(x => x.kind === 'season')).toBeUndefined()
  })
})

describe('trivialLine', () => {
  it('drops under 0.5 and 1.5 and lines far from his normal output', () => {
    expect(trivialLine([0, 0, 0, 0, 0, 0], 0.5, 'under')).toBe(true)
    expect(trivialLine([1, 0, 1, 1, 2, 1], 1.5, 'under')).toBe(true)
    expect(trivialLine([2, 3, 2, 4, 3, 2], 10.5, 'under')).toBe(true)
    expect(trivialLine([20, 22, 25, 18, 30, 21], 24.5, 'under')).toBe(false)
    expect(trivialLine([0, 1, 0, 2, 1, 1], 0.5, 'over')).toBe(false)
    expect(trivialLine([30, 31, 32, 33, 34, 35], 5.5, 'over')).toBe(true)
  })
  it('keeps a never shooter out of the feed', () => {
    const rows = [0, 0, 0, 0, 0, 0, 0].map(t => row({ tpm: t }))
    expect(buildTrends([target(rows)], o).some(c => c.stat?.id === '3pm')).toBe(false)
  })
})

describe('minutesRun', () => {
  it('counts minutes up from the latest game', () => {
    expect(minutesRun([30, 28, 29, 31, 33, 36].map(m => row({ min: m })))).toMatchObject({ dir: 'up', len: 4, values: [28, 29, 31, 33, 36] })
  })
  it('counts minutes down and ignores short or flat runs', () => {
    expect(minutesRun([36, 34, 33, 30, 28].map(m => row({ min: m })))).toMatchObject({ dir: 'down', len: 4 })
    expect(minutesRun([30, 31, 32, 33].map(m => row({ min: m })))).toBeNull()
    expect(minutesRun([30, 30, 31, 31, 32, 32].map(m => row({ min: m })))).toBeNull()
  })
})

describe('buildTrends and filterTrends', () => {
  const hot = pts([10, 12, 30, 31, 32, 33, 34, 35, 36, 37])
  it('skips players with fewer than the minimum number of games', () => {
    expect(buildTrends([target(pts([30, 31, 32, 33]))], o)).toEqual([])
    expect(MIN_SAMPLE).toBe(5)
  })
  it('builds cards at the sim line when there is one and flags the source', () => {
    const cards = buildTrends([target(hot, { simLine: s => (s.id === 'pts' ? 24.5 : undefined) })], o)
    const c = cards.find(x => x.stat?.id === 'pts' && x.side === 'over')!
    expect(c.lineFrom).toBe('sim')
    expect(c.line).toBe(24.5)
    expect(headline(c)).toMatch(/^Over 24\.5 PTS in/)
    expect(cards.find(x => x.stat?.id === 'reb' && x.side === 'over')?.lineFrom ?? 'last10').toBe('last10')
  })
  it('prefers a posted market line over the sim line', () => {
    const cards = buildTrends([target(hot, { simLine: s => (s.id === 'pts' ? 24.5 : undefined), marketLine: s => (s.id === 'pts' ? 28.5 : undefined) })], o)
    const c = cards.find(x => x.stat?.id === 'pts' && x.side === 'over')!
    expect(c.lineFrom).toBe('real')
    expect(c.line).toBe(28.5)
  })

  it('filters by stat, team, window and hit rate and sorts by rate', () => {
    const cards = buildTrends([target(hot, { simLine: s => (s.id === 'pts' ? 24.5 : undefined) })], o)
    const l5 = filterTrends(cards, { ...base, stat: 'pts', window: 'l5' })
    expect(l5.length).toBe(1)
    expect(l5[0].top.pct).toBeGreaterThanOrEqual(0.8)
    expect(filterTrends(cards, { ...base, stat: 'pts', team: 'BOS' })).toEqual([])
    expect(filterTrends(cards, { ...base, stat: 'pts', window: 'l10', minRate: 1 })).toEqual([])
    expect(filterTrends(cards, { ...base, stat: 'pts', window: 'l10', minRate: 0.8 }).length).toBe(1)
  })
  it('makes minutes cards that only show for the minutes filter or any trend', () => {
    const rows = [30, 28, 29, 31, 33, 36].map(m => row({ min: m }))
    const cards = buildTrends([target(rows)], o)
    expect(filterTrends(cards, { ...base, window: 'minutes' }).every(c => c.type === 'minutes')).toBe(true)
    expect(filterTrends(cards, { ...base, window: 'l5' }).some(c => c.type === 'minutes')).toBe(false)
  })
  it('keeps at most two cards per player when all stats are shown', () => {
    const cards = buildTrends([target(hot)], o)
    expect(filterTrends(cards, { ...base, minRate: 0.6 }).filter(c => c.playerId === 'p1').length).toBeLessThanOrEqual(2)
  })
})

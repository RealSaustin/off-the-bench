import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseSummary } from './espn'
import { detailedSheet, playerPerf, pregameFor, simVsActual, topPerformers, winnerOf, wpSeries, type PregameEntry, type PregameFile } from './recap'

const fx = (f: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/${f}`, import.meta.url), 'utf8'))
const nba = parseSummary(fx('nba-summary.json'), 'nba')
const nfl = parseSummary(fx('nfl-summary.json'), 'nfl')

const entry = (o: Partial<PregameEntry> = {}): PregameEntry => ({
  id: 'g1', tip: '2026-11-25T00:00Z', bakedAt: Date.parse('2026-11-24T14:00Z'), slateBuiltAt: 1, sims: 10000, engine: 'NBA',
  home: { abbr: 'H', median: 112, mean: 111.6 }, away: { abbr: 'A', median: 108, mean: 108.2 }, homeWin: 0.61, margin: 3.4, total: 219.8, ...o,
})
const game = (hs: number, as: number, start = '2026-11-25T00:00Z') => ({ id: 'g1', start, state: 'post' as const, home: { score: hs, winner: hs > as }, away: { score: as, winner: as > hs } }) as any

describe('pregame sim archive', () => {
  it('uses an entry only when it was saved before the game started', () => {
    const f: PregameFile = { v: 1, sport: 'nba', updatedAt: 0, games: { g1: entry() } }
    expect(pregameFor(f, { id: 'g1', start: '2026-11-25T00:00Z' })).not.toBeNull()
    // saved after the start (a post-hoc run) is never shown as pregame
    expect(pregameFor({ ...f, games: { g1: entry({ bakedAt: Date.parse('2026-11-25T01:00Z') }) } }, { id: 'g1', start: '2026-11-25T00:00Z' })).toBeNull()
    expect(pregameFor(f, { id: 'nope', start: '2026-11-25T00:00Z' })).toBeNull()
    expect(pregameFor(null, { id: 'g1', start: '2026-11-25T00:00Z' })).toBeNull()
  })
  it('measures the miss against the real final', () => {
    const r = simVsActual(entry(), game(118, 101))!
    expect(r.sim).toEqual({ home: 112, away: 108 })
    expect(r.miss).toEqual({ home: 6, away: 7 })
    expect(r.simMargin).toBe(4); expect(r.realMargin).toBe(17); expect(r.marginMiss).toBe(13)
    expect(r.totalMiss).toBe(1)
    expect(r.pick).toBe('home'); expect(r.correct).toBe(true)
    expect(simVsActual(entry(), game(99, 104))!.correct).toBe(false)
    expect(simVsActual(entry(), { ...game(1, 2), state: 'in' })).toBeNull()
  })
})

describe('win probability from ESPN', () => {
  it('builds the series from the plays ESPN tied a value to, oldest first', () => {
    const s = wpSeries(nba)
    expect(nba.winProb.length).toBeGreaterThan(10)
    expect(s.length).toBeGreaterThanOrEqual(Math.floor(nba.winProb.length * 0.6))
    expect(s.every(x => x.p >= 0 && x.p <= 1)).toBe(true)
    const tied = s.filter(x => x.period !== undefined)
    if (tied.length) expect(tied[0].period!).toBeLessThanOrEqual(tied[tied.length - 1].period!)
  })
  it('is empty when ESPN sends none (never invented)', () => {
    expect(wpSeries({ plays: [], winProb: [] })).toEqual([])
  })
})

describe('top performers from the box score', () => {
  it('hoops: points, rebounds and assists straight from ESPN', () => {
    const top = topPerformers(nba, 'nba', 2)
    expect(top.length).toBe(4)
    for (const p of top) {
      const t = nba.box.find(b => b.side === p.side)!
      const gr = t.groups[0], a = gr.athletes.find(x => x.id === p.id)!
      const i = gr.labels.map(l => l.toUpperCase()).indexOf('PTS')
      expect(p.big[0]).toEqual({ v: a.stats[i], l: 'PTS' })
      expect(p.line.startsWith(`${a.stats[i]} PTS`)).toBe(true)
    }
    expect(top.slice(0, 2).every(p => p.side === 'away')).toBe(true)
  })
  it('football: passing, rushing and receiving lines across groups', () => {
    const top = topPerformers(nfl, 'nfl', 2)
    expect(top.length).toBe(4)
    const qb = nfl.box[0].groups.find(g => g.key === 'passing')!.athletes[0]
    const p = playerPerf(nfl, 'nfl', qb.id, 'passing')!
    expect(p.big[0].l).toBe('PASS YDS')
    const yi = nfl.box[0].groups.find(g => g.key === 'passing')!.labels.indexOf('YDS')
    expect(p.big[0].v).toBe(qb.stats[yi])
  })
  it('null for a player with no line', () => {
    expect(playerPerf(nba, 'nba', 'no-such-id')).toBeNull()
  })
  it('winner from ESPN flags, else the score', () => {
    expect(winnerOf({ home: { score: 3, winner: false }, away: { score: 1, winner: true } } as any)).toBe('away')
    expect(winnerOf({ home: { score: 3 }, away: { score: 1 } } as any)).toBe('home')
  })
})

describe('detailed share sheet from the box score', () => {
  const ath = (id: string, stats: string[], extra: Record<string, unknown> = {}) => ({ id, name: id, short: id, starter: true, active: true, dnp: false, stats, ...extra })
  const group = (key: string, labels: string[], athletes: ReturnType<typeof ath>[]) => ({ name: key, key, labels, athletes })
  const box = (groups: ReturnType<typeof group>[]) => ({ box: [{ side: 'away' as const, abbr: 'DEN', groups, totals: [] }] })

  it('shows every passing cell ESPN sent, including 0 TD and QBR, and omits kicking', () => {
    const d = box([
      group('passing', ['C/ATT', 'YDS', 'AVG', 'TD', 'INT', 'SACKS', 'QBR', 'RTG'], [ath('nix', ['22/40', '169', '4.2', '0', '2', '3-37', '24.7', '44.7'])]),
      group('rushing', ['CAR', 'YDS', 'AVG', 'TD', 'LONG'], [ath('nix', ['1', '7', '7.0', '0', '7'])]),
      group('fumbles', ['FUM', 'LOST', 'REC'], [ath('nix', ['1', '1', '0'])]),
      group('kicking', ['FG', 'XP', 'PTS', 'LONG'], [ath('kicker', ['1-1', '2-2', '5', '41'])]),
    ])
    const sheet = detailedSheet(d, 'nfl', 'nix')
    expect(sheet.map(g => g.label)).toEqual(['PASSING', 'RUSHING', 'FUMBLES'])
    expect(sheet[0].stats).toEqual([
      { v: '22/40', l: 'C/ATT' }, { v: '169', l: 'YDS' }, { v: '4.2', l: 'AVG' }, { v: '0', l: 'TD' },
      { v: '2', l: 'INT' }, { v: '3-37', l: 'SACKS' }, { v: '24.7', l: 'QBR' }, { v: '44.7', l: 'RTG' },
    ])
    expect(sheet[2].stats).toContainEqual({ v: '0', l: 'FR' })
  })

  it('keeps 0-0 shooting and 0 blocks on a basketball sheet, in a reading order', () => {
    const d = { box: [{ side: 'home' as const, abbr: 'NY', groups: [group('', ['MIN', 'PTS', 'FG', '3PT', 'FT', 'REB', 'AST', 'TO', 'STL', 'BLK', 'OREB', 'DREB', 'PF', '+/-'], [ath('jose', ['19', '21', '8-10', '5-7', '0-0', '1', '3', '1', '2', '0', '0', '1', '2', '+15'])])], totals: [] }] }
    const sheet = detailedSheet(d, 'nba', 'jose')
    expect(sheet).toHaveLength(1)
    expect(sheet[0].stats.map(s => s.l)).toEqual(['MIN', 'PTS', 'FG', '3PT', 'FT', 'REB', 'OREB', 'DREB', 'AST', 'STL', 'BLK', 'TO', 'PF', '+/-'])
    expect(sheet[0].stats).toContainEqual({ v: '0-0', l: 'FT' })
    expect(sheet[0].stats).toContainEqual({ v: '0', l: 'BLK' })
    expect(sheet[0].stats).toContainEqual({ v: '2', l: 'PF' })
  })

  it('relabels defender TOT and QB HTS and does not invent an INT', () => {
    const d = box([
      group('defensive', ['TOT', 'SOLO', 'SACKS', 'TFL', 'PD', 'QB HTS', 'TD'], [ath('lb', ['7', '5', '1', '1', '0', '2', '0'])]),
      group('fumbles', ['FUM', 'LOST', 'REC'], [ath('lb', ['0', '0', '1'])]),
    ])
    const sheet = detailedSheet(d, 'nfl', 'lb')
    expect(sheet[0].stats[0]).toEqual({ v: '7', l: 'TKL' })
    expect(sheet[0].stats.map(s => s.l)).toEqual(['TKL', 'SOLO', 'SACKS', 'TFL', 'PD', 'QB HITS', 'TD'])
    expect(sheet[0].stats.some(s => s.l === 'INT')).toBe(false)
    expect(sheet[1].stats).toEqual([{ v: '0', l: 'FUM' }, { v: '0', l: 'LOST' }, { v: '1', l: 'FR' }])
  })
})

import { describe, expect, it } from 'vitest'
import { hitRate, mean, opponentDefense, restBefore, buildSchedule, rolling, splitsTable, streakAt, teammateSplit, windowsFor } from './hit'
import { etDate, parseGamelogRows } from './parse'
import { RESEARCH_STATS, statById, suggestLine } from './stats'
import { packRow, unpackRow, type GameRow, type ResearchPlayer } from './types'
import { mergeRows } from './data'

const stat = (id: string) => statById(id)
let eid = 1000
const row = (o: Partial<GameRow> = {}): GameRow => ({ eventId: eid++, date: 20261022, season: 2027, team: 'DEN', opp: 'LAL', home: true, win: true, min: 34, pts: 20, reb: 8, ast: 5, tpm: 2, stl: 1, blk: 1, tov: 2, fga: 15, fta: 4, ...o })
const player = (id: string, team: string, rows: GameRow[]): ResearchPlayer => ({ id, name: `P${id}`, team, pos: 'G', rows })

describe('hitRate', () => {
  it('counts over, under and push on a whole line', () => {
    const h = hitRate([20, 25, 24, 30, 24], 24)
    expect(h).toMatchObject({ n: 5, over: 2, under: 1, push: 2 })
    expect(h.overPct).toBeCloseTo(0.4)
    expect(h.underPct).toBeCloseTo(0.2)
    expect(h.avg).toBeCloseTo(24.6)
  })
  it('has no pushes on a half line and the sides add up to 1', () => {
    const h = hitRate([20, 25, 24, 30, 24], 24.5)
    expect(h.push).toBe(0)
    expect(h.over + h.under).toBe(5)
    expect(h.overPct + h.underPct).toBeCloseTo(1)
  })
  it('handles an empty sample without NaN', () => {
    expect(hitRate([], 10)).toMatchObject({ n: 0, overPct: 0, underPct: 0, avg: 0 })
  })
})

describe('streaks and rolling average', () => {
  it('reads the current streak from the latest game', () => {
    expect(streakAt([30, 10, 30, 31, 32], 24.5)).toMatchObject({ kind: 'over', len: 3, longestOver: 3, longestUnder: 1 })
    expect(streakAt([30, 30, 10, 11], 24.5)).toMatchObject({ kind: 'under', len: 2, longestOver: 2, longestUnder: 2 })
  })
  it('breaks a streak on a push and reports it', () => {
    expect(streakAt([30, 24, 30], 24)).toMatchObject({ kind: 'over', len: 1 })
    expect(streakAt([30, 30, 24], 24)).toMatchObject({ kind: 'push', len: 1, longestOver: 2 })
    expect(streakAt([], 24).kind).toBe('none')
  })
  it('rolls a trailing mean and uses what is available at the start', () => {
    expect(rolling([10, 20, 30, 40], 2)).toEqual([10, 15, 25, 35])
    expect(rolling([10, 20, 30], 5)).toEqual([10, 15, 20])
  })
})

describe('stats', () => {
  const r = row({ pts: 30, reb: 10, ast: 8, stl: 2, blk: 1, tov: 4 })
  it('combines stats', () => {
    expect(stat('pra').value(r)).toBe(48)
    expect(stat('pr').value(r)).toBe(40)
    expect(stat('pa').value(r)).toBe(38)
    expect(stat('ra').value(r)).toBe(18)
    expect(stat('3pm').value(r)).toBe(2)
  })
  it('every stat maps to a sim stat and unknown ids fall back to points', () => {
    expect(new Set(RESEARCH_STATS.map(s => s.id)).size).toBe(RESEARCH_STATS.length)
    expect(RESEARCH_STATS.every(s => typeof s.sim === 'string')).toBe(true)
    expect(statById('nope').id).toBe('pts')
  })
  it('suggests a half point line near the recent mean', () => {
    const l = suggestLine([20, 22, 24, 26, 28])
    expect(l % 1).toBe(0.5)
    expect(Math.abs(l - 24)).toBeLessThanOrEqual(1)
  })
})

describe('windows', () => {
  const rows: GameRow[] = Array.from({ length: 30 }, (_, i) => row({ date: 20261001 + i, season: i < 10 ? 2026 : 2027, opp: i % 3 === 0 ? 'LAL' : 'BOS', home: i % 2 === 0, pts: 10 + i }))
  const w = Object.fromEntries(windowsFor(rows, { curSeason: 2027, opp: 'LAL' }).map(x => [x.id, x.rows]))
  it('takes the latest games for last N', () => {
    expect(w.l5.map(r => r.pts)).toEqual([39, 38, 37, 36, 35])
    expect(w.l10).toHaveLength(10)
    expect(w.l20).toHaveLength(20)
  })
  it('separates seasons, opponent, and venue', () => {
    expect(w.season).toHaveLength(20)
    expect(w.last).toHaveLength(10)
    expect(w.opp.every(r => r.opp === 'LAL')).toBe(true)
    expect(w.home.length + w.away.length).toBe(30)
  })
  it('adds with and without only when a teammate is chosen', () => {
    expect(w.with).toBeUndefined()
    const ids = windowsFor(rows, { curSeason: 2027, mate: { name: 'Murray', split: { with: rows.slice(0, 3), without: rows.slice(3, 4), mateGames: 3 } } }).map(x => x.id)
    expect(ids).toContain('with'); expect(ids).toContain('without')
  })
})

describe('rest and splits', () => {
  const a = row({ date: 20261022, win: true, pts: 30 }), b = row({ date: 20261023, win: false, pts: 10, home: false }), c = row({ date: 20261026, win: true, pts: 24 })
  const p = player('1', 'DEN', [a, b, c])
  const sched = buildSchedule([p])
  it('counts full days off from the team schedule', () => {
    expect(restBefore(a, sched, p.rows)).toBeNull()
    expect(restBefore(b, sched, p.rows)).toBe(0)
    expect(restBefore(c, sched, p.rows)).toBe(2)
  })
  it('uses games the player missed when another teammate played them', () => {
    const mate = player('2', 'DEN', [row({ date: 20261024 })])
    const s2 = buildSchedule([p, mate])
    expect(restBefore(c, s2, p.rows)).toBe(1)
  })
  it('ignores a long offseason gap', () => {
    const old = row({ date: 20260601 }), nw = row({ date: 20261022 })
    expect(restBefore(nw, buildSchedule([player('1', 'DEN', [old, nw])]), [old, nw])).toBeNull()
  })
  it('builds venue, rest and result splits that add up', () => {
    const g = splitsTable(p.rows, stat('pts'), 20.5, sched)
    const by = Object.fromEntries(g.map(x => [x.group, x.rows]))
    expect(by.Venue.map(r => r.games)).toEqual([2, 1])
    expect(by.Result.map(r => r.games)).toEqual([2, 1])
    expect(by.Rest.find(r => r.id === 'b2b')!.games).toBe(1)
    const home = by.Venue[0]
    expect(home.avg).toBeCloseTo(27)
    expect(home.hit).toMatchObject({ over: 2, under: 0 })
  })
})

describe('teammate with and without', () => {
  const games = [20261020, 20261022, 20261024, 20261026].map((date, i) => ({ eventId: 500 + i, date }))
  const star = player('1', 'DEN', games.map(g => row({ ...g, pts: 20 + g.date % 10 })))
  const mate = player('2', 'DEN', [row(games[0]), row(games[1])])
  const sched = buildSchedule([star, mate])
  it('puts games the teammate sat in the without group', () => {
    const s = teammateSplit(star, mate, sched)
    expect(s.with.map(r => r.eventId)).toEqual([500, 501])
    expect(s.without.map(r => r.eventId)).toEqual([502, 503])
    expect(s.mateGames).toBe(2)
  })
  it('does not count games before the teammate joined the team', () => {
    const late = player('3', 'DEN', [row(games[2]), row(games[3])])
    const s = teammateSplit(star, late, sched)
    expect(s.with).toHaveLength(2)
    expect(s.without).toHaveLength(0)
  })
})

describe('opponent defense', () => {
  const mk = (opp: string, pts: number, n: number) => Array.from({ length: n }, () => row({ opp, pts, min: 36 }))
  const players = [player('1', 'DEN', [...mk('AAA', 30, 25), ...mk('BBB', 20, 25), ...mk('CCC', 25, 5)])]
  it('ranks the team that allows the most first, scales to 36 minutes and needs a real sample', () => {
    const d = opponentDefense(players, stat('pts'))
    expect(d.rows.map(r => r.team)).toEqual(['AAA', 'BBB'])
    expect(d.rows[0]).toMatchObject({ rank: 1, per36: 30, games: 25 })
    expect(d.rows[0].vsLeague).toBeGreaterThan(0)
    expect(d.rows[1].vsLeague).toBeLessThan(0)
  })
})

describe('gamelog parse', () => {
  const json = {
    names: ['minutes', 'fieldGoalsMade-fieldGoalsAttempted', 'threePointFieldGoalsMade-threePointFieldGoalsAttempted', 'freeThrowsMade-freeThrowsAttempted', 'totalRebounds', 'assists', 'blocks', 'steals', 'fouls', 'turnovers', 'points'],
    events: {
      '1': { gameDate: '2026-10-23T01:30:00Z', atVs: 'vs', gameResult: 'W', team: { abbreviation: 'DEN' }, opponent: { abbreviation: 'OKC' } },
      '2': { gameDate: '2026-10-25T00:00:00Z', atVs: '@', gameResult: 'L', team: { abbreviation: 'DEN' }, opponent: { abbreviation: 'GS' } },
      '3': { gameDate: '2026-10-27T00:00:00Z', atVs: 'vs', gameResult: 'W', team: { abbreviation: 'DEN' }, opponent: { abbreviation: 'NO' } },
    },
    seasonTypes: [
      { displayName: '2026-27 Regular Season', categories: [{ events: [
        { eventId: '2', stats: ['30', '8-15', '2-5', '4-5', '7', '9', '1', '2', '3', '4', '22'] },
        { eventId: '1', stats: ['35', '10-20', '3-8', '2-2', '12', '6', '0', '1', '2', '3', '25'] },
        { eventId: '3', stats: ['0', '0-0', '0-0', '0-0', '0', '0', '0', '0', '0', '0', '0'] },
      ] }] },
      { displayName: '2026-27 Preseason', categories: [{ events: [{ eventId: '1', stats: ['10', '1-1', '0-0', '0-0', '1', '1', '0', '0', '0', '0', '2'] }] }] },
    ],
  }
  const rows = parseGamelogRows(json)
  it('keeps played regular season games, oldest first, without duplicates', () => {
    expect(rows.map(r => r.eventId)).toEqual([1, 2])
    expect(rows[0]).toMatchObject({ season: 2027, team: 'DEN', opp: 'OKC', home: true, win: true, min: 35, pts: 25, reb: 12, ast: 6, tpm: 3, fga: 20, fta: 2, tov: 3 })
    expect(rows[1]).toMatchObject({ home: false, win: false, opp: 'GS', tpm: 2, fga: 15 })
  })
  it('turns the UTC tip time into the US Eastern calendar date', () => {
    expect(rows[0].date).toBe(20261022)
    expect(etDate('2026-10-23T04:00:00Z')).toBe(20261023)
    expect(etDate('2026-10-23T03:59:00Z')).toBe(20261022)
  })
  it('returns nothing for an unknown shape', () => { expect(parseGamelogRows({})).toEqual([]) })
})

describe('storage', () => {
  it('packs and unpacks a row without loss', () => {
    for (const r of [row(), row({ win: false, home: false }), row({ win: null })]) expect(unpackRow(packRow(r))).toEqual(r)
  })
  it('lets fresh rows replace the seasons they cover and keeps older seasons', () => {
    const old = [row({ season: 2026, date: 20260401 }), row({ season: 2027, date: 20261022 })]
    const fresh = [row({ season: 2027, date: 20261022, pts: 99 }), row({ season: 2027, date: 20261024 })]
    const m = mergeRows(old, fresh)
    expect(m).toHaveLength(3)
    expect(m[0].season).toBe(2026)
    expect(m.find(r => r.pts === 99)).toBeTruthy()
    expect(m.map(r => r.date)).toEqual([...m.map(r => r.date)].sort())
  })
  it('mean of nothing is 0', () => { expect(mean([])).toBe(0) })
})

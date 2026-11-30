import { describe, expect, it } from 'vitest'
import { gradeOf, topOfDay, trackDays, type TrackFile, type TrackGame, type TrackPick } from './track'

const pk = (o: Partial<TrackPick>): TrackPick => ({ k: Math.random().toString(), pid: '1', name: 'A', team: 'X', opp: 'Y', home: true, m: 'pts', ml: 'PTS', line: 10.5, side: 'over', simP: 0.6, ...o })
const game = (id: string, tip: string, picks: TrackPick[]): TrackGame => ({ id, tip, day: '2026-11-24', slateBuiltAt: 0, loggedAt: 0, picks })
describe('track record', () => {
  it('grades over, under, push and did not play', () => {
    expect(gradeOf({ line: 10.5, side: 'over' }, 11)).toBe(1)
    expect(gradeOf({ line: 10.5, side: 'under' }, 11)).toBe(0)
    expect(gradeOf({ line: 10, side: 'over' }, 10)).toBe(2)
    expect(gradeOf({ line: 10.5, side: 'over' }, undefined)).toBe(-1)
  })
  it('top of day alternates overs and unders by sim chance', () => {
    const t = topOfDay([game('g', '2026-11-25T00:00Z', [pk({ simP: 0.7 }), pk({ simP: 0.6 }), pk({ side: 'under', simP: 0.8 }), pk({ side: 'under', simP: 0.5 })])], 3)
    expect(t.map(p => [p.side, p.simP])).toEqual([['under', 0.8], ['over', 0.7], ['over', 0.6]])
  })
  it('counts only graded hits and skips days with games not started', () => {
    const f: TrackFile = { v: 1, sport: 'nba', updatedAt: 0, games: {
      a: game('a', '2026-11-25T00:00Z', [pk({ r: 1, v: 12 }), pk({ side: 'under', r: 0, v: 12 }), pk({ r: -1 }), pk({ simP: 0.4 })]),
      b: { ...game('b', '2026-11-26T03:00Z', [pk({})]), day: '2026-11-25' },
    } }
    const d = trackDays(f, Date.parse('2026-11-25T20:00Z'))
    expect(d).toHaveLength(1)
    expect(d[0]).toMatchObject({ day: '2026-11-24', hits: 1, graded: 2, pending: 1 })
  })
})

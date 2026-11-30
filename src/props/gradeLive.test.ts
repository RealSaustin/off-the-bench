import { describe, expect, it } from 'vitest'
import { applyLiveGrade, cloneTrack, pendingGradeGames } from './gradeLive'
import type { TrackFile, TrackPick } from './track'
import type { LiveGame } from './live'

const pk = (o: Partial<TrackPick>): TrackPick => ({
  k: Math.random().toString(), pid: '7', name: 'A', team: 'MIA', opp: 'NY', home: false,
  m: 'pts', ml: 'PTS', line: 20.5, side: 'over', simP: 0.6, ...o,
})

const file = (over: Partial<TrackFile> = {}): TrackFile => ({
  v: 1, sport: 'nba', updatedAt: 0, games: {
    '401': { id: '401', tip: '2026-11-27T00:00:00Z', day: '2026-11-26', slateBuiltAt: 0, loggedAt: 0, picks: [pk({}), pk({ k: 'u', side: 'under', line: 3.5, m: '3pm', ml: '3PM', pid: '8' })] },
  }, ...over,
})

const hoops = (over: Partial<LiveGame> = {}): LiveGame => ({
  id: '401', state: 'post', status: 'Final',
  players: {
    '7': { hoops: { eventId: 401, date: 0, season: 0, team: 'MIA', opp: 'NY', home: false, win: false, min: 32, pts: 25, reb: 4, ast: 6, tpm: 3, stl: 1, blk: 0, tov: 2, fga: 18, fta: 4 } as any },
    '8': { hoops: { eventId: 401, date: 0, season: 0, team: 'MIA', opp: 'NY', home: false, win: false, min: 28, pts: 8, reb: 2, ast: 1, tpm: 1, stl: 0, blk: 0, tov: 1, fga: 6, fta: 0 } as any },
  },
  ...over,
})

describe('grade from a final box', () => {
  it('lists only finished games that still have pending picks', () => {
    const f = file()
    expect(pendingGradeGames(f, Date.parse('2026-11-27T08:00:00Z')).map(g => g.id)).toEqual(['401'])
    expect(pendingGradeGames(f, Date.parse('2026-11-27T02:00:00Z'))).toEqual([]) // inside the 4h window
    f.games['401'].picks.forEach(p => { p.r = 1; p.v = 25 })
    expect(pendingGradeGames(f, Date.parse('2026-11-27T08:00:00Z'))).toEqual([])
  })
  it('grades hits, misses and DNP from a final box, and leaves in-progress games pending', () => {
    const f = cloneTrack(file())
    expect(applyLiveGrade(f, hoops({ state: 'in', status: 'Q4 2:10' }), true)).toBe(0)
    expect(f.games['401'].picks.every(p => p.r === undefined)).toBe(true)
    expect(applyLiveGrade(f, hoops(), true)).toBe(2)
    const [over, under] = f.games['401'].picks
    expect(over).toMatchObject({ r: 1, v: 25 })
    expect(under).toMatchObject({ r: 1, v: 1 })
    const again = cloneTrack(file())
    again.games['401'].picks[0].pid = '99'
    const live = hoops()
    live.players['99'] = { dnp: true }
    expect(applyLiveGrade(again, live, true)).toBe(2)
    expect(again.games['401'].picks[0].r).toBe(-1)
  })
  it('does not overwrite a pick that is already graded', () => {
    const f = cloneTrack(file())
    f.games['401'].picks[0].r = 0
    f.games['401'].picks[0].v = 10
    expect(applyLiveGrade(f, hoops(), true)).toBe(1)
    expect(f.games['401'].picks[0]).toMatchObject({ r: 0, v: 10 })
  })
})

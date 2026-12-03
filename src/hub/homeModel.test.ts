import { describe, expect, it } from 'vitest'
import { homeLists, isLocalToday, lineupPick, localDay, startLabel } from './homeModel'
import type { HubGame } from './espn'

process.env.TZ = 'America/Denver'
const side = (abbr: string, score: number | null = null) => ({ id: abbr, abbr, name: abbr, short: abbr, score }) as unknown as HubGame['home']
const game = (id: string, start: string, state: HubGame['state'] = 'pre', sport: HubGame['sport'] = 'cbb'): HubGame =>
  ({ sport, id, state, detail: '', shortDetail: '', period: 0, clock: '', start, home: side('H' + id, state === 'pre' ? null : 70), away: side('A' + id, state === 'pre' ? null : 60) }) as HubGame

// Thursday Dec 3 2026, 9:00 PM in Denver (04:00Z Friday)
const thuNight = Date.parse('2026-12-04T04:00:00Z')

describe('local dates on Home', () => {
  it('uses the device day, not the UTC day', () => {
    expect(localDay('2026-12-04T01:00:00Z')).toBe(20261203) // 6 PM Thu in Denver
    expect(isLocalToday('2026-12-04T01:00:00Z', thuNight)).toBe(true)
    expect(isLocalToday('2026-12-05T01:00:00Z', thuNight)).toBe(false) // 6 PM Friday
  })
  it('labels a game on another day with the day, across midnight', () => {
    const fri6 = '2026-12-05T01:00:00Z'
    expect(startLabel(fri6, thuNight)).toMatch(/^Tomorrow 6:00\sPM$/)
    // 11:30 PM Thursday: the same Friday game is still tomorrow
    expect(startLabel(fri6, Date.parse('2026-12-04T06:30:00Z'))).toMatch(/^Tomorrow/)
    // 12:30 AM Friday: it is today now, so just the time
    expect(startLabel(fri6, Date.parse('2026-12-04T07:30:00Z'))).toMatch(/^6:00\sPM$/)
    expect(startLabel('2026-12-06T01:00:00Z', thuNight)).toMatch(/^Sat 6:00\sPM$/)
  })
  it('keeps out-of-day games out of the Today count but lists them in Up next', () => {
    const games = [game('1', '2026-12-04T01:00:00Z', 'post'), game('2', '2026-12-04T03:00:00Z', 'in'), game('3', '2026-12-05T01:00:00Z')]
    const l = homeLists(games, ['cbb'], new Set(), thuNight)
    expect(l.todayCount).toBe(2)
    expect(l.upNext.map(g => g.id)).toEqual(['3'])
    expect(l.live.map(g => g.id)).toEqual(['2'])
    expect(l.finals.map(g => g.id)).toEqual(['1'])
  })
  it('filters by league and skips games already shown under Your teams', () => {
    const games = [game('1', '2026-12-04T05:00:00Z', 'pre', 'nba'), game('2', '2026-12-04T05:00:00Z', 'pre', 'cbb')]
    expect(homeLists(games, ['nba'], new Set(), thuNight).upNext.map(g => g.id)).toEqual(['1'])
    expect(homeLists(games, ['nba', 'cbb'], new Set(['cbb:2']), thuNight).upNext.map(g => g.id)).toEqual(['1'])
  })
})

describe('Try a lineup change pick', () => {
  const games = [game('n1', '2026-12-04T05:00:00Z', 'pre', 'nba'), game('n2', '2026-12-04T03:00:00Z', 'in', 'nba'), game('c1', '2026-12-04T05:00:00Z', 'pre', 'cbb')]
  it('picks a pregame game that is in the sim slate', () => {
    expect(lineupPick(games, { nba: ['n1', 'n2'] }, ['nba'], thuNight)?.id).toBe('n1')
  })
  it('never picks a live game or one without a sim, and hides when nothing fits', () => {
    expect(lineupPick(games, { nba: ['n2'] }, ['nba'], thuNight)).toBeUndefined()
    expect(lineupPick(games, {}, ['nba'], thuNight)).toBeUndefined()
  })
  it('prefers a starred league', () => {
    expect(lineupPick(games, { nba: ['n1'], cbb: ['c1'] }, ['cbb'], thuNight)?.id).toBe('c1')
  })
})

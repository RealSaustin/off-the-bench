import { describe, expect, it } from 'vitest'
import { mergePrefs, mergeSlip, mergeTeams, resolveTeams, validPrefs, validSlip, validTeams } from './sync'
import { DEFAULTS } from '../hub/push'

const T = (sport: any, id: string) => ({ sport, id, abbr: id, name: id })
const L = (k: string, tip?: number) => ({ k, sport: 'nba', gameId: '1', pid: '2', name: 'x', team: 'A', opp: 'B', home: true, m: 'pts', ml: 'Points', line: 20.5, side: 'over' as const, p: .55, src: 'props' as const, hist: [], addedAt: 1, tip })

describe('account merge', () => {
  it('unions teams, account order first', () => {
    expect(mergeTeams([T('nba', '13'), T('nfl', '25')], [T('nfl', '25'), T('cfb', '333')]).map(t => `${t.sport}:${t.id}`)).toEqual(['nba:13', 'nfl:25', 'cfb:333'])
  })
  it('keeps device legs first and caps the slip', () => {
    const server = Array.from({ length: 6 }, (_, i) => L(`s${i}`)), local = [L('l1'), L('s0'), L('l2')]
    const m = mergeSlip(server, local)
    expect(m.length).toBe(8)
    expect(m.slice(0, 3).map(l => l.k)).toEqual(['l1', 's0', 'l2'])
  })
  it('account alert settings win, reminders are unioned', () => {
    const local = { ...DEFAULTS, alerts: { ...DEFAULTS.alerts, news: false }, games: [{ sport: 'nba' as const, id: '1', start: 1, away: 'A', home: 'B' }] }
    const server = { ...DEFAULTS, alerts: { ...DEFAULTS.alerts, news: true }, games: [{ sport: 'nfl' as const, id: '9', start: 2, away: 'C', home: 'D' }] }
    const m = mergePrefs(server, local)
    expect(m.alerts.news).toBe(true)
    expect(m.games.map(g => g.id).sort()).toEqual(['1', '9'])
    expect(mergePrefs(null, local)).toBe(local)
  })
  it('drops junk from the server', () => {
    expect(validTeams([T('nba', '1'), { sport: 'xxx', id: '2' }, null, { sport: 'nfl', id: '' }])).toHaveLength(1)
    expect(validSlip([L('a'), { k: 1 }, L('old', Date.now() - 40 * 3600e3)]).map(l => l.k)).toEqual(['a'])
    expect(validPrefs(null)).toBeNull()
    expect(validPrefs({ alerts: { start: false }, sports: ['nba', 'zzz'] })!.sports).toEqual(['nba'])
  })
})

describe('resolveTeams never wipes local favorites with an empty server copy', () => {
  const local = [T('nba', '13'), T('nfl', '25')]
  it('keeps and uploads local teams when a later pull gets an empty account list', () => {
    const r = resolveTeams([], local, { fresh: false, dirty: false })
    expect(r.teams.map(t => `${t.sport}:${t.id}`)).toEqual(['nba:13', 'nfl:25'])
    expect(r.upload).toBe(true)
  })
  it('on first sign-in, unions local teams into an empty account and uploads', () => {
    const r = resolveTeams([], local, { fresh: true, dirty: false })
    expect(r.teams.map(t => `${t.sport}:${t.id}`)).toEqual(['nba:13', 'nfl:25'])
    expect(r.upload).toBe(true)
  })
  it('accepts the account list when the account has teams and this device is clean', () => {
    const server = [T('cbb', '333')]
    const r = resolveTeams(server, local, { fresh: false, dirty: false })
    expect(r.teams).toEqual(server)
    expect(r.upload).toBe(false)
  })
  it('keeps unsent local edits instead of applying the account', () => {
    const r = resolveTeams([T('cbb', '333')], local, { fresh: false, dirty: true })
    expect(r.teams).toEqual(local)
    expect(r.upload).toBe(true)
  })
  it('leaves an empty local list empty when the account is also empty', () => {
    const r = resolveTeams([], [], { fresh: false, dirty: false })
    expect(r.teams).toEqual([])
    expect(r.upload).toBe(false)
  })
  it('coerces numeric team ids from the server so they still match ESPN tiles', () => {
    expect(validTeams([{ sport: 'nba', id: 13, abbr: 'LAL', name: 'Lakers' }])).toEqual([{ sport: 'nba', id: '13', abbr: 'LAL', name: 'Lakers' }])
  })
})

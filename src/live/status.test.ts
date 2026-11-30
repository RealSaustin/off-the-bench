import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { backoff, changeText, diffStarters, diffStatuses, inWindow, mergeStatuses, movesLineup, parseInjuryReport, parseRoster, parseSummaryInjuries, reportDelay, statusLabel, type StatusMap, type WatchGame } from './status'
import { Watcher, REPORT_URL, rosterUrl, resetInjuryShare } from './watch'
import { dismissGame, gameUpdates, getSeen, getUpdates, markSims, resetUpdates, RECENT_MS } from './updates'
import { applyLiveStatuses } from '../nfl/liveStatus'
import type { NflSlateGame } from '../nfl/bundle'

const ath = (id: string, name: string, team: string) => ({ links: [{ href: `https://www.espn.com/nba/player/_/id/${id}/x` }], displayName: name, shortName: `${name[0]}. ${name.split(' ').pop()}`, team: { abbreviation: team } })
const report = (entries: [string, string, string, string, string?][]) => ({
  injuries: ['NY', 'BOS', 'CHI'].map((t, i) => ({ id: String(i + 1), displayName: t, injuries: entries.filter(e => e[2] === t).map(([id, name, team, status, date]) => ({ status, date: date ?? '2026-11-04T15:00Z', shortComment: `${name} news`, athlete: ath(id, name, team) })) })),
})
const T0 = Date.parse('2026-11-04T16:00:00Z')
const game = (o: Partial<WatchGame> = {}): WatchGame => ({ id: '401', start: '2026-11-05T00:30:00Z', state: 'pre', home: 'NY', away: 'CHI', label: 'CHI @ NY', ...o })

afterEach(() => { resetInjuryShare() })

describe('reading ESPN statuses', () => {
  it('folds ESPN words to one per level', () => {
    expect(['Out', 'out', 'Day-To-Day', 'Injured Reserve', 'IR', 'Suspension', 'Questionable', 'Doubtful', 'Probable', 'Active', '', 'Reserve/PUP'].map(statusLabel))
      .toEqual(['Out', 'Out', 'Day-To-Day', 'Injured Reserve', 'Injured Reserve', 'Suspended', 'Questionable', 'Doubtful', 'Probable', 'Active', 'Active', 'PUP'])
  })
  it('reads the league report with ids from links and covers every team that appears', () => {
    const r = parseInjuryReport(report([['1', 'Jalen Brunson', 'NY', 'Day-To-Day'], ['2', 'Jayson Tatum', 'BOS', 'Out']]))
    expect(r.rows['1']).toMatchObject({ short: 'J. Brunson', team: 'NY', status: 'Day-To-Day', comment: 'Jalen Brunson news' })
    expect(r.teams.sort()).toEqual(['BOS', 'NY'])
  })
  it('reads a roster and a game page', () => {
    const r = parseRoster({ athletes: [{ items: [{ id: '9', displayName: 'Lamar Jackson', shortName: 'L. Jackson', injuries: [{ status: 'Questionable', date: '2026-11-03T13:03Z' }] }, { id: '8', displayName: 'X', injuries: [] }] }] }, 'BAL')
    expect(r).toEqual({ rows: { 9: { id: '9', name: 'Lamar Jackson', short: 'L. Jackson', team: 'BAL', status: 'Questionable', date: '2026-11-03T13:03Z', pos: undefined } }, teams: ['BAL'] })
    const s = parseSummaryInjuries({ header: { competitions: [{ competitors: [{ team: { abbreviation: 'NY' } }, { team: { abbreviation: 'CHI' } }] }] }, injuries: [{ team: { abbreviation: 'CHI' }, injuries: [{ status: 'Out', date: '2026-11-03T21:04Z', athlete: { id: '5', displayName: 'Nic Claxton', shortName: 'N. Claxton' } }] }] })
    expect(s.teams.sort()).toEqual(['CHI', 'NY'])
    expect(s.rows['5'].status).toBe('Out')
  })
})

describe('status diffing', () => {
  const prev: StatusMap = parseInjuryReport(report([['1', 'Jalen Brunson', 'NY', 'Day-To-Day'], ['2', 'Jayson Tatum', 'BOS', 'Out'], ['3', 'Josh Hart', 'NY', 'Questionable']])).rows
  it('finds new, changed and cleared players, worst first', () => {
    const next = parseInjuryReport(report([['1', 'Jalen Brunson', 'NY', 'Out', '2026-11-04T16:00Z'], ['2', 'Jayson Tatum', 'BOS', 'Out'], ['4', 'Coby White', 'CHI', 'Questionable']]))
    const ch = diffStatuses(prev, next)
    expect(ch.map(c => [c.short, c.from, c.to])).toEqual([['J. Brunson', 'Day-To-Day', 'Out'], ['C. White', 'Active', 'Questionable'], ['J. Hart', 'Questionable', 'Active']])
    expect(ch.map(changeText)).toEqual(['J. Brunson ruled Out', 'C. White listed Questionable', 'J. Hart off the injury report, available'])
    expect(ch.map(movesLineup)).toEqual([true, false, false])
  })
  it('the same read twice is no change', () => {
    const r = parseInjuryReport(report([['1', 'Jalen Brunson', 'NY', 'Day-To-Day'], ['2', 'Jayson Tatum', 'BOS', 'Out'], ['3', 'Josh Hart', 'NY', 'Questionable']]))
    expect(diffStatuses(prev, r)).toEqual([])
  })
  it('a partial read never clears teams it does not cover', () => {
    const roster = { rows: {}, teams: ['BOS'] }
    expect(diffStatuses(prev, roster).map(c => c.short)).toEqual(['J. Tatum'])
    const m = mergeStatuses(prev, roster)
    expect(Object.keys(m).sort()).toEqual(['1', '3'])
  })
  it('a game page short list adds but never takes anyone off', () => {
    const page = { rows: { 2: { ...prev['2'], status: 'Doubtful', date: '2026-11-04T16:00Z' } }, teams: ['BOS', 'NY'] }
    expect(diffStatuses(prev, page, { drops: false }).map(c => `${c.short} ${c.to}`)).toEqual(['J. Tatum Doubtful'])
    expect(Object.keys(mergeStatuses(prev, page, { drops: false })).sort()).toEqual(['1', '2', '3'])
  })
  it('an older copy of an entry is not a change', () => {
    const old = { rows: { 1: { ...prev['1'], status: 'Out', date: '2026-11-04T10:00Z' } }, teams: ['NY'] }
    expect(diffStatuses(prev, old, { drops: false })).toEqual([])
    expect(mergeStatuses(prev, old, { drops: false })['1'].status).toBe('Day-To-Day')
  })
  it('upgrades and downgrades read the right way', () => {
    expect(changeText({ id: '1', name: '', short: 'A. B', team: 'X', from: 'Questionable', to: 'Probable' })).toBe('A. B upgraded to Probable')
    expect(changeText({ id: '1', name: '', short: 'A. B', team: 'X', from: 'Questionable', to: 'Doubtful' })).toBe('A. B downgraded to Doubtful')
    expect(movesLineup({ from: 'Questionable', to: 'Doubtful' })).toBe(true)
  })
  it('starters: first post and a change, not the same five again', () => {
    const five = ['1', '2', '3', '4', '5']
    expect(diffStarters(undefined, { NY: five, CHI: ['9'] })).toEqual([{ team: 'NY', ids: five, first: true }])
    expect(diffStarters({ NY: five }, { NY: [...five].reverse() })).toEqual([])
    expect(diffStarters({ NY: five }, { NY: ['1', '2', '3', '4', '6'] })[0].first).toBe(false)
  })
})

describe('cadence', () => {
  const at = (min: number) => T0 + min * 60_000
  const tip = Date.parse('2026-11-05T00:30:00Z')
  it('NBA: 5 min on an off day, 60 s on a game day, 30 s in the 90 minutes before tip', () => {
    expect(reportDelay({ sport: 'nba', games: [], now: T0, failures: 0, hidden: false })).toBe(300_000)
    expect(reportDelay({ sport: 'nba', games: [game()], now: T0, failures: 0, hidden: false })).toBe(60_000)
    expect(reportDelay({ sport: 'nba', games: [game()], now: tip - 89 * 60_000, failures: 0, hidden: false })).toBe(30_000)
    expect(inWindow(game(), tip - 91 * 60_000)).toBe(false)
    expect(reportDelay({ sport: 'nba', games: [game({ state: 'in' })], now: tip + 60_000, failures: 0, hidden: false })).toBe(60_000)
  })
  it('NFL report: 3 min on a game day, 15 otherwise', () => {
    expect(reportDelay({ sport: 'nfl', games: [game()], now: at(0), failures: 0, hidden: false })).toBe(180_000)
    expect(reportDelay({ sport: 'nfl', games: [game({ start: '2026-11-09T18:00:00Z' })], now: at(0), failures: 0, hidden: false })).toBe(900_000)
  })
  it('stops while hidden and backs off on errors, up to 10 minutes', () => {
    expect(reportDelay({ sport: 'nba', games: [game()], now: T0, failures: 0, hidden: true })).toBeNull()
    expect([0, 1, 2, 3, 4, 8].map(f => backoff(30_000, f))).toEqual([30_000, 60_000, 120_000, 240_000, 480_000, 600_000])
    expect(backoff(900_000, 3)).toBe(900_000)
  })
})

describe('the watcher', () => {
  beforeEach(() => resetUpdates())
  const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } } }
  const board = { events: [{ id: '401', date: '2026-11-05T00:30Z', status: { type: { state: 'pre' } }, competitions: [{ competitors: [{ homeAway: 'home', team: { id: '18', abbreviation: 'NY' } }, { homeAway: 'away', team: { id: '4', abbreviation: 'CHI' } }] }] }] }
  function setup(storage = mem()) {
    let rep = report([['1', 'Jalen Brunson', 'NY', 'Day-To-Day']])
    let now = T0
    const calls: string[] = []
    const w = new Watcher('nba', { storage, now: () => now, hidden: () => false, get: async (u: string, o?: { fresh?: boolean }) => { calls.push(`${u}${o?.fresh ? ' fresh' : ''}`); if (u.includes('/scoreboard')) return board; if (u === REPORT_URL.nba) { if (!rep) throw new Error('ESPN answered 503'); return rep } throw new Error('ESPN answered 404') } })
    return { w, calls, storage, setRep: (r: typeof rep) => { rep = r }, tick: (ms: number) => { now += ms } }
  }
  it('the first read sets the starting point; a later change logs quietly (no pop up), tags its game and tells the sims', async () => {
    const s = setup()
    const events: string[] = []
    s.w.on(e => events.push(e.changes.map(c => `${c.short}>${c.to}`).join()))
    await s.w.check()
    expect(getUpdates()).toEqual([])
    expect(s.calls).toContain(`${REPORT_URL.nba} fresh`)
    s.tick(61_000)
    s.setRep(report([['1', 'Jalen Brunson', 'NY', 'Out', '2026-11-04T16:01Z']]))
    await s.w.check()
    const u = getUpdates()
    expect(u).toHaveLength(1)
    expect(u[0]).toMatchObject({ sport: 'nba', text: 'J. Brunson ruled Out', source: 'Injury report', espnAt: '2026-11-04T16:01Z', gameId: '401', matchup: 'CHI @ NY', moves: true })
    expect(events.at(-1)).toBe('J. Brunson>Out')
    // The game's tile tag and page note see it; other games do not; it ages out after RECENT_MS
    expect(gameUpdates(getUpdates(), getSeen(), 'nba', '401', T0 + 62_000).map(x => x.text)).toEqual(['J. Brunson ruled Out'])
    expect(gameUpdates(getUpdates(), getSeen(), 'nba', '402', T0 + 62_000)).toEqual([])
    expect(gameUpdates(getUpdates(), getSeen(), 'nfl', '401', T0 + 62_000)).toEqual([])
    expect(gameUpdates(getUpdates(), getSeen(), 'nba', '401', T0 + 61_000 + RECENT_MS + 1)).toEqual([])
    // The sims re ran: the entry says so
    markSims('nba', ['401'], T0 + 70_000)
    expect(getUpdates()[0].simsAt).toBe(T0 + 70_000)
    // Dismissed on the game page: gone from the tile and page, still in the log
    dismissGame('nba', '401')
    expect(gameUpdates(getUpdates(), getSeen(), 'nba', '401', T0 + 72_000)).toEqual([])
    expect(getUpdates()).toHaveLength(1)
    // Same report again: nothing new
    s.tick(61_000)
    await s.w.check()
    expect(getUpdates()).toHaveLength(1)
  })
  it('a change while the app was closed is caught on return against the saved map', async () => {
    const a = setup()
    await a.w.check()
    const b = setup(a.storage)
    b.setRep(report([['1', 'Jalen Brunson', 'NY', 'Questionable', '2026-11-04T18:00Z']]))
    await b.w.check()
    expect(getUpdates()[0]).toMatchObject({ text: 'J. Brunson now Questionable', whileAway: true })
  })
  it('the report is only read when due; failures count and recover', async () => {
    const s = setup()
    await s.w.check()
    s.tick(10_000)
    await s.w.check()
    expect(s.calls.filter(c => c.startsWith(REPORT_URL.nba))).toHaveLength(1)
    s.setRep(null as never)
    s.tick(60_000)
    await s.w.check()
    expect(s.w.info).toMatchObject({ failures: 1, ok: false })
    s.setRep(report([['1', 'Jalen Brunson', 'NY', 'Day-To-Day']]))
    s.tick(60_000)
    await s.w.check()
    expect(s.w.info).toMatchObject({ failures: 0, ok: true })
    expect(rosterUrl('nfl', '12')).toBe('https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/12/roster')
  })
})

describe('NFL sims take ESPN statuses as inputs only', () => {
  const g = {
    id: '1', home: { abbr: 'BAL' }, away: { abbr: 'JAX' },
    depth: { home: [{ id: 'q1', name: 'Lamar Jackson', pos: 'QB', status: 'Active', slot: 'qb' }, { id: 'q2', name: 'Backup', pos: 'QB', status: 'Out', slot: 'qb' }], away: [] },
    homeSim: { dp: [{ id: 'd1' }] }, awaySim: {}, injuries: [{ team: 'home', id: 'q2', name: 'Backup', pos: 'QB', status: 'Out' }],
  } as unknown as NflSlateGame
  const row = (id: string, team: string, status: string) => ({ id, name: id, short: id, team, status })
  it('no map or nobody listed leaves the game as built', () => {
    expect(applyLiveStatuses(g, null).game).toBe(g)
    expect(applyLiveStatuses(g, { x: row('x', 'BAL', 'Out') }).game).toBe(g)
  })
  it('ruled out moves a starter out, cleared moves a player in, a defender out', () => {
    const r = applyLiveStatuses(g, { q1: row('q1', 'BAL', 'Out'), q2: row('q2', 'BAL', 'Active'), d1: row('d1', 'BAL', 'Doubtful') })
    expect(r.lineup).toEqual({ q1: 'out', q2: 'in', d1: 'out' })
    expect(r.game.depth.home.map(x => x.status)).toEqual(['Out', 'Active'])
    expect(r.game.injuries[0].status).toBe('Active')
    expect(r.sig).toBe('d1o.q1o.q2i')
  })
  it('a status for another team with the same id is ignored, and a Questionable starter stays in', () => {
    expect(applyLiveStatuses(g, { q1: row('q1', 'JAX', 'Out') }).sig).toBe('')
    const r = applyLiveStatuses(g, { q1: row('q1', 'BAL', 'Questionable') })
    expect(r.lineup).toEqual({})
    expect(r.game.depth.home[0].status).toBe('Questionable')
  })
})

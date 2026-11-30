import { devig } from '../lib/odds'
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { LiveClient } from './client'
import { parseDk, parseLiveInjuries, parseLiveScoreboard, parseStarters } from './espn'
import { applyLive, applyLiveToTeams, dkEdges, entriesFor, fetchLive, injuryChanges, lineupSig, mergeGame, nextSnapshot, relevantGame, wantsSummary, type LiveFetch } from './merge'
import { pmfFrom } from '../sim/pmf'
import type { Game } from '../types'
import type { SlateBundle } from '../data/bundle'
import type { InjuryEntry } from '../data/espnParse'

const okJson = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } }))
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

describe('LiveClient politeness', () => {
  it('shares identical requests in flight and reuses answers for 60 seconds', async () => {
    let calls = 0, t = 1000
    const c = new LiveClient({ fetchFn: (() => { calls++; return okJson({ n: calls }) }) as typeof fetch, now: () => t })
    const url = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries'
    const [a, b] = await Promise.all([c.getJson(url), c.getJson(url)])
    expect(a).toEqual(b)
    expect(calls).toBe(1)
    t += 30_000
    await c.getJson(url)
    expect(calls).toBe(1)
    t += 31_000
    await c.getJson(url)
    expect(calls).toBe(2)
  })
  it('runs at most 3 requests at once', async () => {
    let active = 0, peak = 0
    const c = new LiveClient({ fetchFn: (async () => { active++; peak = Math.max(peak, active); await sleep(15); active--; return new Response('{}', { status: 200 }) }) as typeof fetch })
    await Promise.all(Array.from({ length: 9 }, (_, i) => c.getJson(`https://site.api.espn.com/x?i=${i}`)))
    expect(peak).toBe(3)
    expect(c.network).toBe(9)
  })
  it('sends a plain GET: no custom headers or cache mode that would force a CORS preflight', async () => {
    let init: RequestInit | undefined
    const c = new LiveClient({ fetchFn: ((_u: string, i: RequestInit) => { init = i; return okJson({}) }) as typeof fetch })
    await c.getJson('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries')
    expect(Object.keys(init ?? {})).toEqual(['signal'])
  })
  it('refuses any host that is not ESPN', async () => {
    let calls = 0
    const c = new LiveClient({ fetchFn: (() => { calls++; return okJson({}) }) as typeof fetch })
    await expect(c.getJson('https://api.the-odds-api.com/v4/sports')).rejects.toThrow(/Blocked/)
    expect(calls).toBe(0)
  })
  it('remembers a failure for 10 seconds, then tries again, and times out a hung request', async () => {
    let calls = 0, t = 0
    const c = new LiveClient({ fetchFn: (() => { calls++; return Promise.resolve(new Response('no', { status: 503 })) }) as typeof fetch, now: () => t })
    const u = 'https://site.api.espn.com/y'
    await expect(c.getJson(u)).rejects.toThrow(/503/)
    await expect(c.getJson(u)).rejects.toThrow(/503/)
    expect(calls).toBe(1)
    t += 11_000
    await expect(c.getJson(u)).rejects.toThrow(/503/)
    expect(calls).toBe(2)
    const hung = new LiveClient({ timeoutMs: 20, fetchFn: ((_u: string, o: RequestInit) => new Promise((_r, rej) => { o.signal?.addEventListener('abort', () => rej(Object.assign(new Error('x'), { name: 'AbortError' }))) })) as typeof fetch })
    await expect(hung.getJson('https://site.api.espn.com/z')).rejects.toThrow(/in time/)
  })
})

const odds = {
  provider: { name: 'Draft Kings' }, spread: -2.5, overUnder: 241.5, homeTeamOdds: { favorite: true },
  moneyline: { home: { close: { odds: '-135' } }, away: { close: { odds: '+114' } } },
  pointSpread: { home: { close: { line: '-2.5', odds: '-110' } }, away: { close: { line: '+2.5', odds: '-110' } } },
  total: { over: { close: { line: 'o241.5', odds: '-108' } }, under: { close: { line: 'u241.5', odds: '-112' } } },
}
const board = (state: string, extra: Record<string, unknown> = {}) => ({
  events: [{
    id: '401', date: '2026-10-29T01:30Z', status: { period: state === 'in' ? 2 : 0, displayClock: '4:32', type: { state, detail: 'Detail', shortDetail: state === 'in' ? '4:32 - 2nd' : state === 'post' ? 'Final' : '7:30 PM EDT' } },
    competitions: [{ competitors: [{ homeAway: 'home', team: { abbreviation: 'ATL' }, score: '54' }, { homeAway: 'away', team: { abbreviation: 'MIA' }, score: '50' }], odds: [odds], ...extra }],
  }],
})

describe('ESPN parsers', () => {
  it('reads DraftKings spread, total, moneyline and prices', () => {
    expect(parseDk(odds)).toEqual({ spreadHome: -2.5, total: 241.5, mlHome: -135, mlAway: 114, spreadHomePrice: -110, spreadAwayPrice: -110, overPrice: -108, underPrice: -112 })
  })
  it('falls back to the flat fields and orients the spread by the favorite', () => {
    expect(parseDk({ spread: -4, overUnder: 220, homeTeamOdds: { favorite: false } })).toMatchObject({ spreadHome: 4, total: 220 })
    expect(parseDk({ spread: -4 })).toBeUndefined()
    expect(parseDk(undefined)).toBeUndefined()
  })
  it('reads status, clock and scores; no scores before tip', () => {
    const live = parseLiveScoreboard(board('in'))[0]
    expect(live).toMatchObject({ id: '401', state: 'in', period: 2, clock: '4:32', homeScore: 54, awayScore: 50, homeAbbr: 'ATL', awayAbbr: 'MIA' })
    expect(parseLiveScoreboard(board('pre'))[0]).toMatchObject({ state: 'pre', homeScore: null })
    expect(parseLiveScoreboard(board('post'))[0].state).toBe('post')
    expect(parseLiveScoreboard({})).toEqual([])
  })
  it('reads starters per team and ignores a pregame summary', () => {
    const sum = { boxscore: { players: [{ team: { id: '1' }, statistics: [{ athletes: [{ starter: true, athlete: { id: 'a' } }, { starter: false, athlete: { id: 'b' } }, { starter: true, athlete: { id: 'c' } }] }] }] } }
    expect(parseStarters(sum)).toEqual({ ATL: ['a', 'c'] })
    expect(parseStarters({ boxscore: {} })).toEqual({})
    expect(parseStarters(null)).toEqual({})
  })
})

const slatePath = new URL('../../public/data/slate.json', import.meta.url)
const haveSlate = existsSync(slatePath)
const slate = haveSlate ? (JSON.parse(readFileSync(slatePath, 'utf8')) as SlateBundle) : null
const entry = (id: string, name: string, level: InjuryEntry['level']): InjuryEntry => ({ athleteId: id, name, status: level === 'out' ? 'Out' : 'Day-To-Day', comment: `${name} test`, level })
const bakedEntries = (t: SlateBundle['teams'][number]): InjuryEntry[] => (t.injuries ?? []).map(i => ({ athleteId: i.id, name: i.name, status: i.espnStatus, comment: i.comment ?? '', level: i.level.toLowerCase() as InjuryEntry['level'] }))

describe.skipIf(!slate)('rebuilding a rotation from live injuries', () => {
  const team = slate!.teams.find(t => t.rotation && t.players.length > 7)!
  const top = [...team.players].sort((a, b) => b.minutes - a.minutes)[0]

  it('is identical to the baked team when the live report matches the baked report', () => {
    const again = applyLive(team, bakedEntries(team))
    expect(lineupSig(again)).toBe(lineupSig(team))
    expect(injuryChanges(team, bakedEntries(team))).toEqual([])
  })
  it('a newly out player leaves the rotation, teammates absorb his minutes, and only that is flagged', () => {
    const live = [...bakedEntries(team), entry(top.id, top.name, 'out')]
    const t2 = applyLive(team, live)
    expect(t2.players.find(p => p.id === top.id)).toBeUndefined()
    expect(t2.unavailable?.some(u => u.id === top.id && u.status === 'Out')).toBe(true)
    const total = (t: typeof team) => t.players.reduce((a, p) => a + p.minutes, 0)
    expect(total(t2)).toBeCloseTo(total(team), 0)
    expect(lineupSig(t2)).not.toBe(lineupSig(team))
    expect(t2.injuries?.find(i => i.id === top.id)?.level).toBe('Out')
    const ch = injuryChanges(team, live)
    expect(ch).toHaveLength(1)
    expect(ch[0]).toMatchObject({ id: top.id, to: 'Out', affectsSim: true })
  })
  it('doubtful also leaves, questionable stays but is flagged on the chip', () => {
    const d = applyLive(team, [...bakedEntries(team), entry(top.id, top.name, 'doubtful')])
    expect(d.players.some(p => p.id === top.id)).toBe(false)
    const q = applyLive(team, [...bakedEntries(team), entry(top.id, top.name, 'questionable')])
    expect(q.players.some(p => p.id === top.id)).toBe(true)
    expect(q.players.find(p => p.id === top.id)?.injuryStatus).toBe('questionable')
    expect(injuryChanges(team, [...bakedEntries(team), entry(top.id, top.name, 'questionable')])[0].affectsSim).toBe(false)
  })
  it('a player who was out comes back when ESPN clears him', () => {
    const out = team.unavailable?.find(u => u.status === 'Out' && team.rotation!.some(p => p.id === u.id))
    if (!out) return
    const live = bakedEntries(team).filter(e => e.athleteId !== out.id)
    const t2 = applyLive(team, live)
    expect(t2.players.some(p => p.id === out.id)).toBe(true)
    expect(t2.unavailable?.some(u => u.id === out.id)).toBe(false)
    expect(injuryChanges(team, live).find(c => c.id === out.id)).toMatchObject({ from: 'Out', to: null, affectsSim: true })
  })
  it('a confirmed starter plays even if ESPN still says doubtful, and the five starters are set', () => {
    const five = [...team.players].sort((a, b) => b.minutes - a.minutes).slice(0, 5).map(p => p.id)
    const t2 = applyLive(team, [...bakedEntries(team), entry(top.id, top.name, 'doubtful')], five)
    expect(t2.players.some(p => p.id === top.id)).toBe(true)
    expect(t2.players.filter(p => p.starter).map(p => p.id).sort()).toEqual([...five].sort())
  })
  it('null entries (live data unavailable) keep the baked team untouched', () => {
    expect(applyLive(team, null)).toBe(team)
  })
  it('user overrides still win on top of a live rebuild', async () => {
    const { applyAvailability } = await import('../data/espnProfiles')
    const t2 = applyLive(team, [...bakedEntries(team), entry(top.id, top.name, 'questionable')])
    const second = [...t2.players].sort((a, b) => b.minutes - a.minutes)[1]
    const o = applyAvailability(t2, { [second.id]: { mode: 'out' } })
    expect(o.players.some(p => p.id === second.id)).toBe(false)
    expect(o.unavailable?.some(u => u.id === second.id && u.source === 'override')).toBe(true)
  })
})

const game = (over: Partial<Game> = {}): Game => ({ id: '401', league: 'NBA', homeId: 'ATL', awayId: 'MIA', tipoff: '2026-10-28T23:00Z', spreadHome: -1, total: 230, mlHome: -110, mlAway: -110, status: 'prematch', lineSource: 'espn', restHome: 1, restAway: 1, ...over }) as Game

describe('snapshots, freezing and merged lines', () => {
  const mk = (injuries: LiveFetch['injuries'], gamesState: 'pre' | 'in' | 'post', at = 1): LiveFetch => ({ fetchedAt: at, injuries, games: parseLiveScoreboard(board(gamesState)), starters: {}, errors: [] })
  const games = [game()]
  const e1 = entry('p1', 'One', 'out')

  it('keeps the last good injuries when a later fetch fails for that part', () => {
    const s1 = nextSnapshot(null, mk({ ATL: [e1] }, 'pre'), games)
    const s2 = nextSnapshot(s1, { ...mk(null, 'pre', 2), errors: ['injuries: down'] }, games)
    expect(s2.injuries).toEqual({ ATL: [e1] })
    expect(s2.injuriesAt).toBe(1)
    expect(s2.errors).toEqual(['injuries: down'])
  })
  it('after tip off a team keeps the injury list it had before the game started', () => {
    const s1 = nextSnapshot(null, mk({ ATL: [e1], MIA: [] }, 'pre'), games)
    const s2 = nextSnapshot(s1, mk({ ATL: [e1, entry('p2', 'Two', 'out')], MIA: [] }, 'in', 2), games)
    expect(entriesFor(s2, 'ATL')).toEqual([e1])
    const s3 = nextSnapshot(s2, mk({ ATL: [], MIA: [] }, 'post', 3), games)
    expect(entriesFor(s3, 'ATL')).toEqual([e1])
  })
  it('a team with a game tomorrow is live again once tonight is final', () => {
    const g2 = [game(), game({ id: '402', tipoff: '2026-10-29T23:00Z', awayId: 'ATL', homeId: 'BOS' })]
    const states = { '401': parseLiveScoreboard(board('post'))[0] }
    expect(relevantGame(g2, states, 'ATL')?.id).toBe('402')
    const f: LiveFetch = { fetchedAt: 5, injuries: { ATL: [e1] }, games: [states['401']], starters: {}, errors: [] }
    const s = nextSnapshot(null, f, g2)
    expect('ATL' in s.frozen).toBe(false)
    expect(entriesFor(s, 'ATL')).toEqual([e1])
  })
  it('a team ESPN does not list has no injuries, and no snapshot means baked data', () => {
    const s = nextSnapshot(null, mk({ ATL: [e1] }, 'pre'), games)
    expect(entriesFor(s, 'MIA')).toEqual([])
    expect(entriesFor(null, 'ATL')).toBeNull()
    expect(entriesFor(nextSnapshot(null, { ...mk(null, 'pre'), errors: ['x'] }, games), 'ATL')).toBeNull()
  })
  it('mergeGame swaps in the live DraftKings line and status, and labels baked ESPN lines as DK', () => {
    const live = parseLiveScoreboard(board('in'))[0]
    const m = mergeGame(game(), live)
    expect(m).toMatchObject({ spreadHome: -2.5, total: 241.5, mlHome: -135, mlAway: 114, status: 'live', lineSource: 'espn' })
    expect(m.dk?.overPrice).toBe(-108)
    const baked = mergeGame(game())
    expect(baked.dk).toMatchObject({ spreadHome: -1, total: 230 })
    expect(mergeGame(game({ lineSource: 'sim' })).dk).toBeUndefined()
    const noOdds = mergeGame(game({ lineSource: 'sim' }), { ...live, dk: undefined })
    expect(noOdds.lineSource).toBe('sim')
  })
  it('only asks for game summaries for started games and games tipping within 45 minutes', () => {
    const g = parseLiveScoreboard(board('pre'))[0]
    const tip = Date.parse(g.start)
    expect(wantsSummary(g, tip - 3 * 3600_000)).toBe(false)
    expect(wantsSummary(g, tip - 30 * 60_000)).toBe(true)
    expect(wantsSummary({ ...g, state: 'in' }, tip - 3 * 3600_000)).toBe(true)
  })
})

describe('fetchLive end to end with a fake ESPN', () => {
  it('uses one injuries call, one scoreboard per date, a summary only for near tip games, and survives a failing endpoint', async () => {
    const urls: string[] = []
    const fake = ((u: string) => {
      urls.push(u)
      if (u.includes('/injuries')) return okJson({ injuries: [{ id: '1', injuries: [{ athlete: { id: 'p1', displayName: 'One' }, status: 'Out', shortComment: 'x', longComment: 'x', type: { name: 'knee' } }] }] })
      if (u.includes('/scoreboard')) return okJson(board('in'))
      return Promise.resolve(new Response('no', { status: 500 }))
    }) as unknown as typeof fetch
    const c = new LiveClient({ fetchFn: fake })
    const f = await fetchLive([game(), game({ id: '402', tipoff: '2026-10-30T00:00Z' })], '20261028', c, () => Date.parse('2026-10-29T01:00Z'))
    expect(f.games).toHaveLength(1)
    expect(f.errors).toEqual([])
    expect(urls.filter(u => u.includes('/injuries'))).toHaveLength(1)
    expect(urls.filter(u => u.includes('/scoreboard'))).toHaveLength(2)
    expect(urls.filter(u => u.includes('/summary'))).toHaveLength(1)
    const dead = new LiveClient({ fetchFn: (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch })
    const f2 = await fetchLive([game()], '20261028', dead)
    expect(f2.games).toBeNull()
    expect(f2.injuries).toBeNull()
    expect(f2.errors.length).toBeGreaterThan(0)
  })
  it('parseLiveInjuries maps ESPN team ids to abbreviations', () => {
    const r = parseLiveInjuries({ injuries: [{ id: '1', injuries: [{ athlete: { id: 'p1', displayName: 'One' }, status: 'Out', shortComment: 'x', type: { name: 'knee' } }] }] })
    expect(Object.keys(r)).toEqual(['ATL'])
  })
})

describe('edge against DraftKings', () => {
  const margin = pmfFrom(Array.from({ length: 1000 }, (_, i) => (i < 600 ? 5 : -5)))
  const total = pmfFrom(Array.from({ length: 1000 }, (_, i) => (i < 550 ? 245 : 235)))
  const sim = { homeWin: 0.6, margin: { G: margin }, total: { G: total } }
  it('moneyline edge is the sim probability minus the devigged price', () => {
    const rows = dkEdges(sim, { spreadHome: -2.5, total: 241.5, mlHome: -150, mlAway: 130 }, ['ATL', 'MIA'])
    const ml = rows.find(r => r.label === 'ATL moneyline')!
    const imp = (150 / 250) / (150 / 250 + 100 / 230)
    expect(ml.dk).toBeCloseTo(imp, 6)
    expect(ml.edge).toBeCloseTo(0.6 - imp, 6)
    expect(rows.find(r => r.label === 'MIA moneyline')!.edge).toBeCloseTo(-(0.6 - imp), 6)
  })
  it('spread and total use the prices when ESPN gives them, and show no edge when it does not', () => {
    const priced = dkEdges(sim, { spreadHome: -2.5, total: 241.5, spreadHomePrice: -110, spreadAwayPrice: -110, overPrice: -105, underPrice: -115 }, ['ATL', 'MIA'])
    const cover = priced.find(r => r.label === 'ATL spread')!
    expect(cover.sim).toBeCloseTo(0.6, 6)
    expect(cover.edge).toBeCloseTo(0.1, 6)
    const over = priced.find(r => r.label.startsWith('Over'))!
    expect(over.sim).toBeCloseTo(0.55, 6)
    const ip = 105 / 205, iu = 115 / 215
    expect(over.edge).toBeCloseTo(0.55 - ip / (ip + iu), 6)
    const bare = dkEdges(sim, { spreadHome: -2.5, total: 241.5 }, ['ATL', 'MIA'])
    expect(bare.find(r => r.label === 'ATL spread')).toMatchObject({ dk: null, edge: null })
    expect(bare.some(r => r.label.endsWith('moneyline'))).toBe(false)
  })
})

describe('model EV at the actual DraftKings price', () => {
  it('every priced side carries the vigged break even and the EV at that price; disagreement stays separate', () => {
    const margin = pmfFrom(Array.from({ length: 1000 }, (_, i) => (i < 600 ? 5 : -5)))
    const total = pmfFrom(Array.from({ length: 1000 }, (_, i) => (i < 550 ? 245 : 235)))
    const rows = dkEdges({ homeWin: 0.575, margin: { G: margin }, total: { G: total } }, { spreadHome: -2.5, total: 241.5, mlHome: -114, mlAway: -106 }, ['PHX', 'ORL'])
    const ml = rows.find(r => r.label === 'PHX moneyline')!
    expect(ml.price).toBe(-114)
    expect(ml.breakEven).toBeCloseTo(114 / 214, 9)
    expect(ml.ev! * 100).toBeCloseTo(7.94, 2)
    expect(ml.edge).toBeCloseTo(0.575 - devig(-114, -106)[0], 9)
    // no spread price from ESPN: no EV and no edge, never a made up -110
    expect(rows.find(r => r.label === 'PHX spread')).toMatchObject({ ev: null, edge: null, breakEven: null })
  })
  it('a whole number spread pushes: the stake comes back, so the sim chance and EV leave the push out', () => {
    // margin +3 in 20%, +10 in 40%, -10 in 40%; home -3
    const margin = pmfFrom(Array.from({ length: 1000 }, (_, i) => (i < 200 ? 3 : i < 600 ? 10 : -10)))
    const total = pmfFrom(Array.from({ length: 1000 }, (_, i) => (i < 500 ? 230 : 220)))
    const rows = dkEdges({ homeWin: 0.6, margin: { G: margin }, total: { G: total } }, { spreadHome: -3, total: 225, spreadHomePrice: -110, spreadAwayPrice: -110 }, ['A', 'B'])
    const home = rows.find(r => r.label === 'A spread')!, away = rows.find(r => r.label === 'B spread')!
    expect(home.push).toBeCloseTo(0.2, 9)
    expect(home.sim).toBeCloseTo(0.5, 9) // 40% win, 40% loss among decided bets
    expect(home.ev).toBeCloseTo(0.4 * (100 / 110) - 0.4, 9)
    expect(away.ev).toBeCloseTo(home.ev!, 9)
  })
  it('an NFL tie refunds a two way moneyline instead of counting as half a win', () => {
    const margin = pmfFrom([1, -1]), total = pmfFrom([40, 41])
    const rows = dkEdges({ homeWin: 0.55, tie: 0.02, margin: { G: margin }, total: { G: total } }, { spreadHome: -1.5, total: 40.5, mlHome: +100, mlAway: +100 }, ['A', 'B'])
    const ml = rows.find(r => r.label === 'A moneyline')!
    expect(ml.push).toBeCloseTo(0.02, 9)
    expect(ml.ev).toBeCloseTo(0.54 - 0.44, 9)
  })
})

describe('applyLiveToTeams', () => {
  it.skipIf(!slate)('returns the same teams without a snapshot and leaves other teams alone', () => {
    expect(applyLiveToTeams(slate!.teams, slate!.games, null)).toBe(slate!.teams)
  })
})

/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest'
import nbaSum from './__fixtures__/nba-summary.json'
import nbaSb from './__fixtures__/nba-scoreboard.json'
import { parseScoreboard, parseSummary, pollDelay, sortGames, type HubGame } from './espn'
import { corePlaysUrl, gameSig, lastPage, mergeFast, parseCorePlays, shareBoards, shareDetail } from './liveFeed'
import { DETAIL_LIVE_MS, loadDetail, loadLiveSignal, newLane, SUMMARY_MS, type Boards } from './data'
import { bust, LiveClient } from '../live/client'
import { changed } from './usePoll'

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
// the saved fixture is trimmed of participants; give shots a shooter and assisted baskets a passer the way ESPN sends them
const ALL = ((nbaSum as any).plays as any[]).map((p, i) => (p.shootingPlay ? { ...p, participants: [{ athlete: { id: String(3000 + (i % 9)) } }, ...(/assist/i.test(p.text) ? [{ athlete: { id: String(4000 + (i % 5)) } }] : [])] } : p))
/** The saved final cut back to its first `n` plays and marked live, the way ESPN's summary looks mid game */
function liveSummary(n: number) {
  const j = clone(nbaSum) as any
  j.plays = clone(ALL.slice(0, n))
  const last = j.plays.at(-1)
  const hc = j.header.competitions[0]
  hc.status = { displayClock: last.clock.displayValue, period: last.period.number, type: { state: 'in', name: 'STATUS_IN_PROGRESS', completed: false, detail: `${last.clock.displayValue} - 4th Quarter`, shortDetail: `${last.clock.displayValue} - 4th` } }
  for (const c of hc.competitors) c.score = String(c.homeAway === 'home' ? last.homeScore : last.awayScore)
  return j
}
/** sports.core.api's play list for the first `n` plays: same ids and sequence numbers, team and athletes as $ref links */
const coreItem = (p: any) => ({ ...p, team: p.team ? { $ref: `http://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/seasons/2027/teams/${p.team.id}?lang=en` } : undefined, participants: (p.participants ?? []).map((x: any) => ({ athlete: { $ref: `http://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/seasons/2027/athletes/${x.athlete.id}?lang=en` } })) })
function corePage(n: number, url: string) {
  const u = new URL(url), limit = Number(u.searchParams.get('limit')), page = Number(u.searchParams.get('page'))
  return { count: n, pageIndex: page, pageSize: limit, pageCount: Math.ceil(n / limit), items: ALL.slice(0, n).slice((page - 1) * limit, page * limit).map(coreItem) }
}
/** A fake ESPN: the summary knows `sum` plays, the play list `core`; records every URL asked for */
function fakeEspn(state: { sum: number; core: number; coreFails?: boolean }) {
  const calls: { url: string; fresh?: boolean }[] = []
  const get = async (url: string, o?: { fresh?: boolean }) => {
    calls.push({ url, fresh: o?.fresh })
    if (url.includes('/summary')) return liveSummary(state.sum)
    if (state.coreFails) throw new Error('ESPN answered 503')
    return corePage(state.core, url)
  }
  return { calls, get }
}

describe('fast lane plays from sports.core.api', () => {
  it('reads core plays like summary plays: same ids, teams and shooters from the $ref links, newest first', () => {
    const fromSummary = parseSummary(liveSummary(300), 'nba').plays
    const fromCore = parseCorePlays({ items: ALL.slice(275, 300).map(coreItem) }, 'nba', '5')
    expect(fromCore[0].id).toBe(fromSummary[0].id)
    expect(fromCore.map(p => p.id)).toEqual(fromSummary.slice(0, fromCore.length).map(p => p.id))
    const a = fromCore.find(p => p.athleteId)!, b = fromSummary.find(p => p.id === a.id)!
    expect(fromCore.some(p => p.assistId)).toBe(true)
    expect({ team: a.team, athleteId: a.athleteId, assistId: a.assistId, scoring: a.scoring, value: a.value, home: a.homeScore, away: a.awayScore }).toEqual({ team: b.team, athleteId: b.athleteId, assistId: b.assistId, scoring: b.scoring, value: b.value, home: b.homeScore, away: b.awayScore })
  })
  it('builds the play list url and finds the newest page', () => {
    expect(corePlaysUrl('nba', '401909907', 20)).toBe('https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/401909907/competitions/401909907/plays?limit=25&page=20')
    expect(corePlaysUrl('nfl', '1', 1)).toContain('/football/leagues/nfl/events/1/')
    expect(corePlaysUrl('cbb', '1', 0)).toContain('/basketball/leagues/mens-college-basketball/events/1/competitions/1/plays?limit=25&page=1')
    expect([lastPage(0), lastPage(1), lastPage(25), lastPage(26), lastPage(497)]).toEqual([1, 1, 1, 2, 20])
  })
  it('puts newer plays on top and moves the header score, and returns the same object when nothing is newer', () => {
    const d = parseSummary(liveSummary(300), 'nba')
    const fast = parseCorePlays({ items: ALL.slice(290, 310).map(coreItem) }, 'nba', '5')
    const m = mergeFast(d, fast)
    expect(m.plays.length).toBe(d.plays.length + 10)
    expect(m.plays[0].id).toBe(String(ALL[309].id))
    expect(m.game!.home.score).toBe(ALL[309].homeScore)
    expect(m.game!.away.score).toBe(ALL[309].awayScore)
    expect(m.box).toBe(d.box)
    expect(mergeFast(d, parseCorePlays({ items: ALL.slice(280, 300).map(coreItem) }, 'nba', '5'))).toBe(d)
    expect(mergeFast(d, [])).toBe(d)
  })
})

describe('skipping unchanged polls', () => {
  it('returns the previous detail itself when a new poll shows the same thing', () => {
    const a = parseSummary(liveSummary(300), 'nba'), b = parseSummary(liveSummary(300), 'nba')
    expect(a).not.toBe(b)
    expect(shareDetail(a, b)).toBe(a)
    expect(changed(a, shareDetail(a, b))).toBe(false)
  })
  it('a new play makes a new detail but reuses the parts that did not move', () => {
    const a = parseSummary(liveSummary(300), 'nba')
    const j = liveSummary(301); j.boxscore = clone(nbaSum as any).boxscore; j.leaders = clone(nbaSum as any).leaders
    const prevJ = liveSummary(300); prevJ.boxscore = j.boxscore; prevJ.leaders = j.leaders
    const a2 = parseSummary(prevJ, 'nba'), b = parseSummary(j, 'nba')
    const s = shareDetail(a2, b)
    expect(s).not.toBe(a2)
    expect(s.plays).toBe(b.plays)
    expect(s.box).toBe(a2.box)
    expect(s.leaders).toBe(a2.leaders)
    expect(s.roster).toBe(a2.roster)
    expect(a.plays.length).toBe(a2.plays.length)
  })
  it('a score or clock change alone makes a new game object but keeps the plays', () => {
    const a = parseSummary(liveSummary(300), 'nba'), j = liveSummary(300)
    j.header.competitions[0].competitors[0].score = '150'
    const s = shareDetail(a, parseSummary(j, 'nba'))
    expect(s).not.toBe(a); expect(s.game).not.toBe(a.game); expect(s.plays).toBe(a.plays)
  })
  it('keeps the same scoreboard and the same tiles when nothing moved, and only swaps the game that did', () => {
    const board = (j: any): Boards => { const games = sortGames(parseScoreboard(j, 'nba')); return { games, bySport: { nba: games, cbb: [], nfl: [], cfb: [] }, failed: [] } }
    const a = board(clone(nbaSb)), b = board(clone(nbaSb))
    expect(shareBoards(a, b)).toBe(a)
    const j = clone(nbaSb) as any; const e = j.events[0]; e.competitions[0].competitors[0].score = '199'
    const c = shareBoards(a, board(j))
    expect(c).not.toBe(a)
    const moved = c.games.filter((g, i) => g !== a.games[i])
    expect(moved.length).toBe(1)
    expect(moved[0].id).toBe(String(e.id))
    expect(c.bySport.nba.every(g => c.games.includes(g))).toBe(true)
    expect(gameSig(moved[0])).not.toBe(gameSig(a.games.find(g => g.id === moved[0].id) as HubGame))
  })
})

describe('live game polling', () => {
  it('polls every 4 seconds live on the game page and 8 on scoreboards, backs off on errors, stops when hidden', () => {
    expect(pollDelay({ live: true, failures: 0, hidden: false, liveMs: DETAIL_LIVE_MS })).toBe(3000)
    expect(pollDelay({ live: true, failures: 0, hidden: false, liveMs: 8000 })).toBe(8000)
    expect(pollDelay({ live: true, failures: 2, hidden: false, liveMs: 4000 })).toBe(16_000)
    expect(pollDelay({ live: false, failures: 0, hidden: false, liveMs: 4000 })).toBe(90_000)
    expect(pollDelay({ live: true, failures: 0, hidden: true, liveMs: 4000 })).toBeNull()
  })
  it('reads the small play list every poll and the full summary only every 10 seconds, with cache busting', async () => {
    const st = { sum: 300, core: 300 }, espn = fakeEspn(st), lane = newLane()
    let t = 1_000_000
    const d1 = await loadDetail('nba', '401909907', undefined, lane, t, espn.get)
    expect(espn.calls.map(c => c.url.includes('/summary') ? 'sum' : 'core')).toEqual(['sum', 'core'])
    expect(d1.plays.length).toBe(parseSummary(liveSummary(300), 'nba').plays.length)
    // 4s later, nothing new: one small request, and the same object back (no re-render)
    espn.calls.length = 0; t += DETAIL_LIVE_MS
    const d2 = await loadDetail('nba', '401909907', d1, lane, t, espn.get)
    expect(espn.calls.map(c => c.url.includes('/summary') ? 'sum' : 'core')).toEqual(['core'])
    expect(espn.calls[0].fresh).toBe(true)
    expect(d2).toBe(d1)
    // three new plays reach the play list first: they show up before the summary has them
    espn.calls.length = 0; t += DETAIL_LIVE_MS; st.core = 303
    const d3 = await loadDetail('nba', '401909907', d2, lane, t, espn.get)
    expect(espn.calls.every(c => !c.url.includes('/summary'))).toBe(true)
    expect(d3).not.toBe(d2)
    expect(d3.plays[0].id).toBe(String(ALL[302].id))
    expect(d3.box).toBe(d1.box)
    // 10 seconds on: the summary catches up and nothing is doubled
    espn.calls.length = 0; t += SUMMARY_MS; st.sum = 303
    const d4 = await loadDetail('nba', '401909907', d3, lane, t, espn.get)
    expect(espn.calls[0]).toEqual({ url: expect.stringContaining('/summary'), fresh: true })
    expect(new Set(d4.plays.map(p => p.id)).size).toBe(d4.plays.length)
    expect(d4.plays[0].id).toBe(String(ALL[302].id))
  })
  it('a page boundary reads the next page too', async () => {
    const st = { sum: 300, core: 300 }, espn = fakeEspn(st), lane = newLane()
    const d1 = await loadDetail('nba', '1', undefined, lane, 0, espn.get)
    espn.calls.length = 0; st.core = 304
    const d2 = await loadDetail('nba', '1', d1, lane, DETAIL_LIVE_MS, espn.get)
    expect(espn.calls.map(c => new URL(c.url).searchParams.get('page'))).toEqual(['12', '13'])
    expect(d2.plays[0].id).toBe(String(ALL[303].id))
  })
  it('falls back to the summary every poll when the play list fails', async () => {
    const st = { sum: 300, core: 300, coreFails: true }, espn = fakeEspn(st), lane = newLane()
    const d1 = await loadDetail('nba', '1', undefined, lane, 0, espn.get)
    espn.calls.length = 0; st.sum = 302
    const d2 = await loadDetail('nba', '1', d1, lane, DETAIL_LIVE_MS, espn.get)
    expect(espn.calls[0].url).toContain('/summary')
    expect(d2.plays[0].id).toBe(String(ALL[301].id))
  })
  it('a final reads only the summary', async () => {
    const espn = fakeEspn({ sum: 0, core: 0 }), lane = newLane()
    const final = clone(nbaSum)
    const d = await loadDetail('nba', '1', undefined, lane, 0, async (u, o) => { espn.calls.push({ url: u, fresh: o?.fresh }); return final })
    expect(d.game?.state).toBe('post')
    expect(espn.calls.length).toBe(1)
  })
})

describe('cache busting', () => {
  it('a fresh read skips the memory cache and stamps the url; a normal read reuses it', async () => {
    const urls: string[] = []
    let now = 0
    const c = new LiveClient({ ttlMs: 10_000, now: () => now, fetchFn: (async (u: string) => { urls.push(u); return new Response('{"ok":1}') }) as any })
    const u = 'https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/1/competitions/1/plays?limit=25&page=1'
    await c.getJson(u); now = 4000; await c.getJson(u)
    expect(urls).toEqual([u])
    await c.getJson(u, { fresh: true })
    expect(urls[1]).toBe(`${u}&_=4`)
    expect(bust('https://site.api.espn.com/x', 12_345)).toBe('https://site.api.espn.com/x?_=12')
    await expect(c.getJson('https://example.com/x')).rejects.toThrow(/Blocked/)
  })
})

describe('nav live check', () => {
  it('reads NBA, the NFL week and CFB, and the college board only when none of those has a game on (and never the 400 game list)', async () => {
    const live = clone(nbaSb) as any
    live.events[0].status = { displayClock: '5:00', period: 2, type: { state: 'in', detail: '5:00 - 2nd', shortDetail: '5:00 - 2nd' } }
    const run = async (nba: any) => {
      const urls: string[] = []
      const n = await loadLiveSignal(async u => { urls.push(u); return u.includes('/nba/') ? nba : { events: [] } })
      return { n, urls }
    }
    const a = await run(live)
    expect(a.n).toBe(1)
    expect(a.urls.some(u => u.includes('/football/college-football'))).toBe(true)
    expect(a.urls.some(u => u.includes('mens-college'))).toBe(false)
    const b = await run(clone(nbaSb))
    expect(b.n).toBe(0)
    expect(b.urls.some(u => u.includes('/football/college-football'))).toBe(true)
    const cbb = b.urls.find(u => u.includes('mens-college'))!
    expect(cbb).toContain('limit=60'); expect(cbb).not.toContain('groups=50')
  })
})

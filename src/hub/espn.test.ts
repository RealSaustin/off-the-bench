import { describe, expect, it } from 'vitest'
import nbaSb from './__fixtures__/nba-scoreboard.json'
import nflSb from './__fixtures__/nfl-scoreboard.json'
import nbaSum from './__fixtures__/nba-summary.json'
import nflSum from './__fixtures__/nfl-summary.json'
import nbaNews from './__fixtures__/nba-news.json'
import { buildFeed, liveClock, marquee, newIds, newsUrl, parseNews, parseScoreboard, parseSummary, periodLabel, pollDelay, scoreboardUrl, sortGames, summaryUrl, ymdOf, type HubGame } from './espn'
import { espnImg, simPath, upcoming, type HubBake } from './data'

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
/** Turns the first saved final into a live NFL game the way ESPN sends one mid drive */
function liveNfl() {
  const j = clone(nflSb) as any
  const e = j.events[0], c = e.competitions[0]
  e.status = { clock: 421, displayClock: '7:01', period: 3, type: { state: 'in', detail: '7:01 - 3rd Quarter', shortDetail: '7:01 - 3rd' } }
  const home = c.competitors.find((x: any) => x.homeAway === 'home')
  c.situation = { down: 3, distance: 7, downDistanceText: '3rd & 7 at GB 18', shortDownDistanceText: '3rd & 7', possession: home.team.id, isRedZone: true, lastPlay: { text: 'J.Love pass short right to T.Kraft for 9 yards', probability: { homeWinPercentage: 0.712 } } }
  home.score = '17'
  return j
}

describe('hub ESPN urls', () => {
  it('builds scoreboard, summary and news urls for each sport', () => {
    expect(scoreboardUrl('nba', '20261103')).toBe('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=20261103')
    expect(scoreboardUrl('cbb', '20261103')).toContain('mens-college-basketball/scoreboard?dates=20261103&groups=50&limit=400')
    expect(scoreboardUrl('nfl')).toBe('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard')
    expect(summaryUrl('nfl', '401873030')).toBe('https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=401873030')
    expect(newsUrl('cbb', 5)).toContain('/basketball/mens-college-basketball/news?limit=5')
    expect(ymdOf(new Date(2026, 0, 5))).toBe('20260105')
  })
  it('asks ESPN group 81 for the FCS board and group 80 for all FBS, with a week when one is picked', () => {
    const base = 'https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard'
    expect(scoreboardUrl('cfb', undefined, undefined, 'fcs')).toBe(`${base}?groups=81&limit=300`)
    expect(scoreboardUrl('cfb', undefined, undefined, 'fbs')).toBe(`${base}?groups=80&limit=300`)
    expect(scoreboardUrl('cfb', undefined, undefined, 'top25')).toBe(base)
    expect(scoreboardUrl('cfb', undefined, { year: 2026, type: 2, week: 11 }, 'fcs')).toBe(`${base}?dates=2026&seasontype=2&week=11&groups=81&limit=300`)
    expect(scoreboardUrl('cfb', undefined, { year: 2026, type: 2, week: 11 }, '20')).toBe(`${base}?dates=2026&seasontype=2&week=11&groups=20&limit=300`)
    // Current week is ESPN's default: do not pass today's date, which would hide the rest of an FCS week
    expect(scoreboardUrl('cfb', '20261111', undefined, 'fcs')).toContain('dates=20261111')
    expect(scoreboardUrl('cfb', '20261111', undefined, 'fcs')).toContain('groups=81')
  })
})

describe('parseScoreboard', () => {
  it('reads finals with logos, records, scores and winners', () => {
    const g = parseScoreboard(nbaSb, 'nba')
    expect(g.length).toBe(4)
    const a = g[0]
    expect(a.state).toBe('post')
    expect(a.home.abbr).toBeTruthy()
    expect(a.home.logo).toMatch(/^https:\/\/a\.espncdn\.com\//)
    expect(typeof a.home.score).toBe('number')
    expect([a.home.winner, a.away.winner].filter(Boolean).length).toBe(1)
    expect(a.home.record).toMatch(/^\d+-\d+$/)
    expect(a.home.color).toMatch(/^#/)
  })
  it('reads a live NFL game: clock, possession, down and distance, red zone and win chance', () => {
    const [g] = parseScoreboard(liveNfl(), 'nfl')
    expect(g.state).toBe('in')
    expect(g.period).toBe(3)
    expect(liveClock(g)).toBe('Q3 7:01')
    expect(g.situation).toMatchObject({ downDistance: '3rd & 7 at GB 18', possession: 'home', redZone: true, homeWinPct: 0.712 })
    expect(g.home.score).toBe(17)
  })
  it('hides scores before a game starts and skips broken events', () => {
    const j = clone(nflSb) as any
    j.events[1].status = { period: 0, type: { state: 'pre', detail: 'Sun 11:00 AM', shortDetail: '11/8 - 1:00 PM EST' } }
    j.events.push({ id: 'x', competitions: [{ competitors: [] }] })
    const g = parseScoreboard(j, 'nfl')
    expect(g.length).toBe(4)
    expect(g[1].home.score).toBeNull()
    expect(g[1].situation).toBeUndefined()
    expect(parseScoreboard(null, 'nba')).toEqual([])
  })
  it('sorts live first, then upcoming by start, then finals newest first', () => {
    const mk = (id: string, state: HubGame['state'], start: string) => ({ ...parseScoreboard(nbaSb, 'nba')[0], id, state, start })
    const s = sortGames([mk('a', 'post', '2026-11-01T00:00Z'), mk('b', 'pre', '2026-11-04T02:00Z'), mk('c', 'in', '2026-11-03T00:00Z'), mk('d', 'pre', '2026-11-04T00:00Z'), mk('e', 'post', '2026-11-02T00:00Z')])
    expect(s.map(g => g.id)).toEqual(['c', 'd', 'b', 'e', 'a'])
  })
  it('scores live close games above blowouts for the headline', () => {
    const [g] = parseScoreboard(liveNfl(), 'nfl')
    const blow = { ...g, home: { ...g.home, score: 45 }, away: { ...g.away, score: 3 } }
    expect(marquee(g)).toBeGreaterThan(marquee(blow))
  })
})

describe('periods', () => {
  it('labels quarters, halves and overtimes', () => {
    expect(periodLabel('nba', 2)).toBe('Q2')
    expect(periodLabel('nba', 5)).toBe('OT')
    expect(periodLabel('nfl', 6)).toBe('2OT')
    expect(periodLabel('cbb', 2)).toBe('2nd half')
    expect(periodLabel('cbb', 3)).toBe('OT')
  })
})

describe('parseSummary', () => {
  it('reads the DraftKings line from pickcenter when the header has no odds', () => {
    const d = parseSummary({
      header: {
        id: '1',
        competitions: [{
          date: '2026-11-14T17:45Z',
          status: { displayClock: '2:00', period: 2, type: { state: 'in', detail: '2:00 - 2nd', shortDetail: '2:00 - 2nd' } },
          competitors: [
            { homeAway: 'home', score: '3', team: { id: '238', abbreviation: 'VAN', shortDisplayName: 'Vanderbilt', displayName: 'Vanderbilt', logos: [] } },
            { homeAway: 'away', score: '0', team: { id: '333', abbreviation: 'ALA', shortDisplayName: 'Alabama', displayName: 'Alabama', logos: [] } },
          ],
        }],
      },
      pickcenter: [{ details: 'ALA -15.5', overUnder: 48.5 }],
    }, 'cfb')
    expect(d.game?.line).toBe('ALA -15.5')
    expect(d.game?.overUnder).toBe(48.5)
  })

  it('reads NBA play by play newest first with scores, scoring flags and win chance', () => {
    const d = parseSummary(nbaSum, 'nba')
    expect(d.game?.id).toBe(String((nbaSum as any).header.id))
    expect(d.plays.length).toBeGreaterThan(300)
    expect(d.plays[0].seq).toBeGreaterThan(d.plays.at(-1)!.seq)
    const last = d.plays[0]
    expect(last.homeScore).toBe(d.game!.home.score)
    expect(last.awayScore).toBe(d.game!.away.score)
    expect(d.plays.some(p => p.scoring && p.value === 3)).toBe(true)
    expect(d.plays.filter(p => p.homeWinPct !== undefined).length).toBeGreaterThan(100)
    expect(d.winProb.length).toBeGreaterThan(100)
    expect(d.plays.every(p => p.team === undefined || p.team === 'home' || p.team === 'away')).toBe(true)
  })
  it('reads NFL plays from drives with down and distance, and flags touchdowns as big', () => {
    const d = parseSummary(nflSum, 'nfl')
    expect(d.plays.length).toBeGreaterThan(100)
    expect(d.plays.some(p => p.down && /&/.test(p.down))).toBe(true)
    const tds = d.plays.filter(p => p.scoring)
    expect(tds.length).toBe((nflSum as any).scoringPlays.length)
    expect(tds.every(p => p.big)).toBe(true)
    expect(new Set(d.plays.map(p => p.id)).size).toBe(d.plays.length)
  })
  it('reads both box scores, away first, and the leaders', () => {
    for (const [j, s] of [[nbaSum, 'nba'], [nflSum, 'nfl']] as const) {
      const d = parseSummary(j, s)
      expect(d.box.map(b => b.side)).toEqual(['away', 'home'])
      expect(d.box[0].groups[0].athletes.length).toBeGreaterThan(0)
      expect(d.box[0].groups[0].labels.length).toBeGreaterThan(3)
      expect(d.leaders.some(l => l.side === 'home') && d.leaders.some(l => l.side === 'away')).toBe(true)
    }
    const nba = parseSummary(nbaSum, 'nba')
    const a = nba.box[0].groups[0].athletes.find(x => !x.dnp)!
    expect(a.stats.length).toBe(nba.box[0].groups[0].labels.length)
  })
  it('survives an empty or pregame summary', () => {
    expect(parseSummary({}, 'nba')).toEqual({ game: null, plays: [], winProb: [], box: [], leaders: [], drive: undefined, roster: {}, injuries: [] })
  })
})

describe('news and feed', () => {
  it('reads headlines with an image and a link', () => {
    const n = parseNews(nbaNews, 'nba')
    expect(n.length).toBe(4)
    expect(n[0].headline).toBeTruthy()
    expect(n[0].image).toMatch(/^https:/)
    expect(n[0].sport).toBe('nba')
  })
  it('mixes big plays, finals and news newest first, with no duplicate keys', () => {
    const live = parseScoreboard(liveNfl(), 'nfl')
    const d = parseSummary(nflSum, 'nfl')
    const finals = parseScoreboard(nbaSb, 'nba')
    const now = Date.parse(finals[0].start) + 6 * 3600e3
    const news = parseNews(nbaNews, 'nba')
    const f = buildFeed({ games: [...live, ...finals], details: { [`nfl:${live[0].id}`]: d }, news, now })
    expect(f.filter(i => i.kind === 'play').length).toBe(6)
    expect(f.some(i => i.kind === 'final')).toBe(true)
    expect(f.some(i => i.kind === 'news')).toBe(true)
    for (let i = 1; i < f.length; i++) expect(f[i - 1].at).toBeGreaterThanOrEqual(f[i].at)
    expect(new Set(f.map(i => i.key)).size).toBe(f.length)
    expect(buildFeed({ games: finals, details: {}, news: [], now: now + 3 * 86400e3 })).toEqual([])
  })
  it('finds plays that arrived since the last poll', () => {
    const d = parseSummary(nbaSum, 'nba')
    expect(newIds(undefined, d.plays).size).toBe(0)
    expect([...newIds(d.plays.slice(3), d.plays)]).toEqual(d.plays.slice(0, 3).map(p => p.id))
  })
})

describe('polling and helpers', () => {
  it('polls fast when live, slow otherwise, backs off on failure and stops when hidden', () => {
    expect(pollDelay({ live: true, failures: 0, hidden: false })).toBe(15_000)
    expect(pollDelay({ live: false, failures: 0, hidden: false })).toBe(90_000)
    expect(pollDelay({ live: true, failures: 2, hidden: false })).toBe(60_000)
    expect(pollDelay({ live: true, failures: 20, hidden: false })).toBe(60_000)
    expect(pollDelay({ live: false, failures: 20, hidden: false })).toBe(300_000)
    expect(pollDelay({ live: true, failures: 0, hidden: true })).toBeNull()
  })
  it('links a live game to our sim only when we simulate it', () => {
    const bake = { builtAt: 0, sports: { nba: { ids: ['1'], games: 1, builtAt: 0, label: 'NBA', next: [], trends: [] }, cbb: null, nfl: null } } as HubBake
    expect(simPath('nba', '1', bake)).toEqual({ to: '/nba/game/1', onSlate: true })
    expect(simPath('nba', '2', bake)).toEqual({ to: '/nba', onSlate: false })
    expect(simPath('nfl', '1', bake)).toEqual({ to: '/nfl', onSlate: false })
  })
  it('drops baked games that already ended', () => {
    const s = { ids: [], games: 2, builtAt: 0, label: 'NBA', trends: [], next: [{ id: 'a', home: 'X', away: 'Y', homeName: '', awayName: '', tip: '2026-11-01T00:00Z' }, { id: 'b', home: 'X', away: 'Y', homeName: '', awayName: '', tip: '2026-11-05T00:00Z' }] }
    expect(upcoming(s, Date.parse('2026-11-03T00:00Z')).map(g => g.id)).toEqual(['b'])
  })
  it('resizes ESPN images through the combiner and leaves other urls alone', () => {
    expect(espnImg('https://a.espncdn.com/i/teamlogos/nba/500/cle.png', 64)).toBe('https://a.espncdn.com/combiner/i?img=/i/teamlogos/nba/500/cle.png&w=64&h=64')
    expect(espnImg('https://a.espncdn.com/photo/2026/1103/x.jpg', 320, 180)).toContain('w=320&h=180&scale=crop')
    expect(espnImg('https://example.com/a.png', 64)).toBe('https://example.com/a.png')
    expect(espnImg(undefined, 64)).toBeUndefined()
  })
})

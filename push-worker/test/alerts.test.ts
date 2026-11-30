import { describe, expect, it } from 'vitest'
import { breakOf, compose, DEFAULT_PREFS, diffSnap, inQuiet, isCloseLate, playEvents, rateLimit, RATE, wanted, type Ev, type Memo, type Prefs } from '../src/alerts'
import { parseEvent, parsePlays, parseSchedule, parseSummaryPlays, type Snap } from '../src/espn'
import nflSummary from './fixtures/nfl-summary-min-det.json'
import nflHalf from './fixtures/nfl-event-halftime.json'
import cfbEnd3 from './fixtures/cfb-event-end3.json'
import cbbHalf from './fixtures/cbb-event-halftime.json'
import cbbLiveHalf from './fixtures/cbb-live-401906868-p1-status_halftime.json'
import { cleanPrefs } from '../src/prefs'
import nflFinal from './fixtures/nfl-sb-event-401873066-final.json'
import nflPre from './fixtures/nfl-sb-event-401873072-pre.json'
import nbaFinal from './fixtures/nba-sb-event-401910023-final.json'
import nflSched from './fixtures/nfl-team-8-schedule.json'
import nflPlays from './fixtures/nfl-core-plays-401873066.json'
import nbaSummary from './fixtures/nba-summary.json'

const final = parseEvent(nflFinal, 'nfl')!
const at = (s: Snap, p: { away: number; home: number; period: number; clock: string }, state: Snap['state'] = 'in'): Snap =>
  ({ ...s, state, period: p.period, clock: p.clock, detail: '', away: { ...s.away, score: p.away }, home: { ...s.home, score: p.home } })

describe('ESPN parsing (real fixtures)', () => {
  it('parses a final and a pregame scoreboard event', () => {
    expect(final).toMatchObject({ sport: 'nfl', id: '401873066', state: 'post', away: { abbr: 'IND', score: 3 }, home: { abbr: 'HOU', score: 26 } })
    const pre = parseEvent(nflPre, 'nfl')!
    expect(pre).toMatchObject({ state: 'pre', away: { abbr: 'TB' }, home: { abbr: 'DET' } })
    expect(pre.start).toBe(Date.parse('2026-11-22T18:00Z'))
    expect(parseEvent(nbaFinal, 'nba')!.state).toBe('post')
  })
  it('lists only unplayed games from a team schedule', () => {
    const list = parseSchedule(nflSched)
    expect(list.length).toBeGreaterThan(0)
    expect(list.every(g => g.id && g.start && g.away && g.home)).toBe(true)
  })
})

/** Replays the real IND @ HOU play-by-play: snapshots after every play, plays fed 10 at a time like the cron. */
function replayNfl() {
  const all = parsePlays(nflPlays, 1, 1000).plays
  const memo: Memo = {}
  let prev: Snap | undefined = at(final, { away: 0, home: 0, period: 1, clock: '15:00' }, 'pre')
  diffSnap(undefined, prev, memo)
  const snapEvs: Ev[] = [], playEvs: Ev[] = []
  for (let i = 0; i < all.length; i += 10) {
    const chunk = all.slice(i, i + 10), last = chunk[chunk.length - 1]
    const snap = at(final, last, 'in')
    snapEvs.push(...diffSnap(prev, snap, memo)); playEvs.push(...playEvents(chunk, snap)); prev = snap
  }
  snapEvs.push(...diffSnap(prev, final, memo))
  return { snapEvs, playEvs, memo }
}

describe('football diff from real plays', () => {
  const { snapEvs, playEvs } = replayNfl()
  it('finds every TD with its distance and team', () => {
    const tds = playEvs.filter(e => e.kind === 'td')
    expect(tds).toHaveLength(3)
    expect(tds.every(t => t.side === 'home')).toBe(true) // all three are Houston passing TDs
    expect(tds.map(t => t.detail)).toEqual(['42-yd pass', '24-yd pass', '13-yd pass'])
  })
  it('finds both interceptions and the blocked FG, credited to the team that got the ball', () => {
    const to = playEvs.filter(e => e.kind === 'turnover')
    expect(to.map(t => `${t.label} ${t.side}`)).toEqual(['INT away', 'INT home', 'BLOCKED KICK home'])
  })
  it('does not call kickoffs or missed field goals big plays', () => {
    expect(playEvs.filter(e => e.kind === 'long')).toEqual([])
  })
  it('labels score changes from the points and fires final once', () => {
    const labels = snapEvs.filter(e => e.kind === 'score').map(e => `${e.label}`)
    expect(labels).toContain('FG'); expect(labels).toContain('TD')
    expect(snapEvs.filter(e => e.kind === 'final')).toHaveLength(1)
    expect(diffSnap(final, final, { finalSent: true })).toEqual([])
  })
  it('a first look at a game is only a baseline (no history alerts)', () => {
    const m: Memo = {}
    expect(diffSnap(undefined, final, m)).toEqual([])
    expect(m.finalSent).toBe(true)
  })
  it('notification copy is short with the score line', () => {
    const snap = at(final, { away: 3, home: 7, period: 1, clock: '2:14' })
    const n = compose([{ kind: 'score', side: 'home', label: 'TD' }, { kind: 'td', side: 'home', label: 'TD', detail: '42-yd pass' }], snap)!
    expect(n.title).toBe('TD HOU 🏈'); expect(n.body).toBe('42-yd pass · IND 3, HOU 7 · Q1 2:14')
    expect(n.url).toBe('./#/scores/nfl/401873066'); expect(n.tag).toBe('otb-nfl:401873066')
    expect(compose([{ kind: 'final' }], final)!.title).toBe('FINAL 🏈 HOU 26, IND 3')
    expect(compose([{ kind: 'turnover', side: 'away', label: 'INT' }], snap)!.title).toBe('INT IND 🏈')
  })
})

describe('basketball lead changes from the real OKC @ CLE play-by-play', () => {
  const base = parseEvent(nbaFinal, 'nba')!
  const nba: Snap = { ...base, home: { id: '5', abbr: 'CLE', score: 0 }, away: { id: '25', abbr: 'OKC', score: 0 } }
  const plays = (nbaSummary as any).plays.filter((p: any) => p.scoringPlay)
  const memo: Memo = {}
  let prev: Snap = at(nba, { away: 0, home: 0, period: 1, clock: '12:00' }, 'pre')
  diffSnap(undefined, prev, memo)
  const evs: { e: Ev; s: Snap }[] = []
  for (const p of plays) {
    const s = at(nba, { away: p.awayScore, home: p.homeScore, period: p.period.number, clock: p.clock.displayValue })
    for (const e of diffSnap(prev, s, memo)) evs.push({ e, s }); prev = s
  }
  it('emits a score update per basket but lead changes only in the 4th quarter', () => {
    expect(evs.filter(x => x.e.kind === 'update').length).toBe(plays.length)
    const leads = evs.filter(x => x.e.kind === 'lead')
    expect(leads.every(x => x.s.period >= 4)).toBe(true)
    // count real Q4+ lead flips independently
    let leader: string | undefined, flips = 0
    for (const p of (nbaSummary as any).plays) { const l = p.homeScore > p.awayScore ? 'h' : p.awayScore > p.homeScore ? 'a' : undefined; if (l && leader && l !== leader && p.period.number >= 4) flips++; if (l) leader = l }
    expect(leads.length).toBe(flips)
  })
  it('flags close-late at most once', () => {
    expect(evs.filter(x => x.e.kind === 'close').length).toBeLessThanOrEqual(1)
    expect(isCloseLate(at(nba, { away: 100, home: 98, period: 4, clock: '2:30' }))).toBe(true)
    expect(isCloseLate(at(nba, { away: 100, home: 90, period: 4, clock: '2:30' }))).toBe(false)
    expect(isCloseLate(at(nba, { away: 100, home: 98, period: 3, clock: '0:30' }))).toBe(false)
  })
  it('a go-ahead in the last minute is a clutch play', () => {
    const m: Memo = { leader: 'home' }
    const e = diffSnap(at(nba, { away: 100, home: 101, period: 4, clock: '0:40' }), at(nba, { away: 103, home: 101, period: 4, clock: '0:31' }), m)
    expect(e.map(x => x.kind)).toEqual(['update', 'lead', 'clutch', 'close'])
    expect(compose(e, at(nba, { away: 103, home: 101, period: 4, clock: '0:31' }))!.title).toBe('🔥 OKC goes ahead late')
  })
})

describe('who gets what, rate limits, quiet hours', () => {
  const p = (over: Partial<Prefs['alerts']> = {}, quiet?: Prefs['quiet']): Prefs => ({ ...DEFAULT_PREFS, alerts: { ...DEFAULT_PREFS.alerts, ...over }, quiet: quiet ?? DEFAULT_PREFS.quiet })
  const team = { team: true, reminder: false }, rem = { team: false, reminder: true }
  it('reminder-only games get start and final, nothing else', () => {
    expect(wanted({ kind: 'soon' }, p(), rem, 'nfl')).toBe(true)
    expect(wanted({ kind: 'final' }, p(), rem, 'nfl')).toBe(true)
    expect(wanted({ kind: 'td' }, p(), rem, 'nfl')).toBe(false)
  })
  it('score modes: close mode skips ordinary scores, keeps lead changes', () => {
    expect(wanted({ kind: 'score', label: 'FG' }, p(), team, 'nfl')).toBe(false)
    expect(wanted({ kind: 'lead' }, p(), team, 'nfl')).toBe(true)
    expect(wanted({ kind: 'score', label: 'FG' }, p({ score: 'all' }), team, 'nfl')).toBe(true)
    expect(wanted({ kind: 'score', label: 'XP' }, p({ score: 'all' }), team, 'nfl')).toBe(false)
    expect(wanted({ kind: 'lead' }, p({ score: 'off' }), team, 'nfl')).toBe(false)
    expect(wanted({ kind: 'turnover' }, p({ big: false }), team, 'nfl')).toBe(false)
  })
  it('drops non-critical events inside the 60s gap but lets TDs, turnovers and finals through', () => {
    const now = 1_800_000_000_000, log = { lastAt: now - 30_000, count: 3, kinds: [] }
    const evs: Ev[] = [{ kind: 'lead' }, { kind: 'td' }, { kind: 'long' }, { kind: 'turnover' }, { kind: 'final' }]
    expect(rateLimit(evs, log, now).map(e => e.kind)).toEqual(['td', 'turnover', 'final'])
    expect(rateLimit(evs, { ...log, lastAt: now - RATE.gapMs }, now)).toHaveLength(5)
  })
  it('caps alerts per game and never repeats start, close or final', () => {
    const now = 1_800_000_000_000
    expect(rateLimit([{ kind: 'td' }, { kind: 'final' }], { lastAt: 0, count: RATE.maxPerGame, kinds: [] }, now).map(e => e.kind)).toEqual(['final'])
    expect(rateLimit([{ kind: 'final' }, { kind: 'soon' }], { lastAt: 0, count: 2, kinds: ['final', 'soon'] }, now)).toEqual([])
    expect(rateLimit([{ kind: 'update' }], { lastAt: now - 120_000, count: 2, kinds: [], lastUpdate: now - 120_000 }, now)).toEqual([])
  })
  it('quiet hours follow the device time zone and wrap midnight', () => {
    const q = p({}, { on: true, from: '22:00', to: '08:00' })
    expect(inQuiet(q, Date.parse('2026-11-22T07:30:00Z'))).toBe(true)  // 11:30 PM PST
    expect(inQuiet(q, Date.parse('2026-11-22T18:00:00Z'))).toBe(false) // 10:00 AM PST
    expect(inQuiet({ ...q, tz: 'America/New_York' }, Date.parse('2026-11-22T12:30:00Z'))).toBe(true) // 7:30 AM ET
    expect(inQuiet({ ...q, quiet: { ...q.quiet, on: false } }, Date.parse('2026-11-22T07:30:00Z'))).toBe(false)
  })
  it('start reminder copy uses the device time zone', () => {
    const pre = parseEvent(nflPre, 'nfl')!
    expect(compose([{ kind: 'soon' }], pre, { tz: 'America/Los_Angeles' })).toMatchObject({ title: '⏰ TB @ DET soon', body: 'Kickoff 10:00 AM' })
    expect(compose([{ kind: 'soon' }], pre, { tz: 'America/Los_Angeles', now: pre.start - 10 * 60e3 })!.title).toBe('⏰ TB @ DET in 10 min')
  })
  it('cleans untrusted prefs', () => {
    const c = cleanPrefs({ alerts: { score: 'lots', big: false }, quiet: { on: true, from: '25:00', to: '07:00' }, tz: 'Mars/Base', teams: [{ sport: 'nfl', id: '8', abbr: 'DETROIT-LIONS' }, { sport: 'mlb', id: '1' }, { sport: 'nfl', id: 'x' }], sports: ['nba', 'nba', 'golf'] })
    expect(c.alerts).toEqual({ start: true, score: 'close', big: false, final: true, breaks: true, news: true })
    expect(c.quiet).toEqual({ on: true, from: DEFAULT_PREFS.quiet.from, to: '07:00' })
    expect(c.tz).toBe('America/Los_Angeles'); expect(c.teams).toEqual([{ sport: 'nfl', id: '8', abbr: 'DETROIT-' }]); expect(c.sports).toEqual(['nba'])
  })
})

describe('football plays from the site.api summary (the source the live worker uses)', () => {
  const all = parseSummaryPlays(nflSummary)
  const snap: Snap = { key: 'nfl:x', sport: 'nfl', id: 'x', state: 'in', period: 4, clock: '5:00', detail: '', start: 0, home: { id: '8', abbr: 'DET', score: 19 }, away: { id: '16', abbr: 'MIN', score: 15 } }
  it('flattens every drive in order', () => { expect(all.length).toBe(173); expect(new Set(all.map(p => p.id)).size).toBe(173) })
  it('finds TDs, both interceptions (team that got the ball) and the 51-yard catch, not missed FGs', () => {
    const ev = playEvents(all, snap)
    expect(ev.filter(e => e.kind === 'td')).toHaveLength(4)
    expect(ev.filter(e => e.kind === 'turnover').map(e => `${e.label} ${e.side}`)).toEqual(['INT away', 'INT home'])
    expect(ev.filter(e => e.kind === 'long').map(e => e.detail)).toEqual(['51-yd catch'])
  })
  it('only plays after the last one seen are new', () => {
    const cut = all.findIndex(p => p.turnover)
    const fresh = all.slice(cut + 1)
    expect(playEvents(fresh, snap).filter(e => e.kind === 'turnover')).toHaveLength(1)
  })
})

describe('period breaks (real ESPN scoreboard statuses)', () => {
  const nfl = parseEvent(nflHalf, 'nfl')!, cfb = parseEvent(cfbEnd3, 'cfb')!, cbb = parseEvent(cbbHalf, 'cbb')!
  const mid = (s: Snap, period: number, clock: string, d: Partial<Snap> = {}): Snap => ({ ...s, period, clock, detail: `${clock} - ${period}`, status: 'STATUS_IN_PROGRESS', ...d })
  it('reads halftime and end of quarter from the status, per sport', () => {
    expect(nfl).toMatchObject({ status: 'STATUS_HALFTIME', period: 2, away: { abbr: 'ARI', score: 3 }, home: { abbr: 'SEA', score: 14 } })
    expect(breakOf(nfl)).toEqual({ period: 2, label: 'Halftime' })
    expect(breakOf(cfb)).toEqual({ period: 3, label: 'End of Q3' })
    expect(breakOf(cbb)).toEqual({ period: 1, label: 'Halftime' }) // college basketball: two halves, halftime only
    expect(breakOf({ ...cbb, period: 2, status: 'STATUS_END_PERIOD', detail: 'End of 2nd Half' })).toBeNull()
    expect(breakOf({ ...nfl, period: 1, status: 'STATUS_END_PERIOD', detail: 'End of 1st Quarter' })).toEqual({ period: 1, label: 'End of Q1' })
    expect(breakOf({ ...nfl, period: 4, status: 'STATUS_END_PERIOD', detail: 'End of 4th Quarter' })).toEqual({ period: 4, label: 'End of regulation' })
    expect(breakOf({ ...nfl, sport: 'nba', period: 4, status: 'STATUS_END_PERIOD', detail: 'End of 4th Quarter' })).toBeNull()
    expect(breakOf({ ...nfl, sport: 'nba', period: 3, status: 'STATUS_END_PERIOD', detail: 'End of 3rd Quarter' })).toEqual({ period: 3, label: 'End of Q3' })
    expect(breakOf(mid(nfl, 2, '0:00'))).toBeNull() // clock at 0:00 alone is not a break
  })
  it('fires once per break per game', () => {
    const m: Memo = { leader: 'home' }
    const kinds = (a: Snap, b: Snap) => diffSnap(a, b, m).map(e => e.kind)
    expect(kinds(mid(nfl, 2, '0:31'), nfl)).toEqual(['break'])
    expect(kinds(nfl, nfl)).toEqual([])
    expect(kinds(nfl, { ...nfl, detail: 'Halftime' })).toEqual([])
    expect(kinds(nfl, mid(nfl, 3, '15:00'))).toEqual([])
    expect(kinds(mid(nfl, 3, '0:05'), { ...mid(nfl, 3, '0:00'), status: 'STATUS_END_PERIOD', detail: 'End of 3rd' })).toEqual(['break'])
    expect(m.breaks).toEqual([2, 3])
    const fresh: Memo = {}; diffSnap(undefined, nfl, fresh); expect(fresh.breaks).toEqual([2]) // following mid-break: no stale alert
  })
  it('a TD right before the half becomes one note led by the break', () => {
    const m: Memo = { leader: 'home' }
    const before = { ...mid(nfl, 2, '0:20'), home: { ...nfl.home, score: 7 } }
    const evs = [...diffSnap(before, nfl, m), { kind: 'td' as const, side: 'home' as const, label: 'TD', detail: '12-yd pass' }]
    expect(evs.map(e => e.kind)).toEqual(['score', 'break', 'td'])
    const n = compose(evs, nfl)!
    expect(n.title).toBe('Halftime · SEA 14, ARI 3')
    expect(n.body).toBe('TD SEA (12-yd pass) before the half · SEA leads by 11')
    expect(rateLimit(evs, { lastAt: Date.now() - 20_000, count: 4, kinds: [] }, Date.now()).map(e => e.kind)).toContain('break')
  })
  it('a score sent a moment before the break is folded in (sent silently by the worker)', () => {
    expect(compose([{ kind: 'break', label: 'End of Q3' }], cfb, { recent: 'TD PSU' })!.body).toBe('TD PSU before the break · PSU leads by 14')
    expect(compose([{ kind: 'break', label: 'Halftime' }], cbb)!).toMatchObject({ title: 'Halftime · DAY 37, UTAH 17', body: 'DAY leads by 20' })
  })
  it('matches the halftime the live worker alerted on today (USI @ TEX, captured from ESPN)', () => {
    const live = parseEvent(cbbLiveHalf, 'cbb')!
    expect(breakOf(live)).toEqual({ period: 1, label: 'Halftime' })
    expect(compose(diffSnap({ ...live, status: 'STATUS_IN_PROGRESS', detail: '0:04 - 1st Half' }, live, {}), live)).toMatchObject({ title: 'Halftime · TEX 45, USI 32', body: 'TEX leads by 13' })
  })
  it('respects the toggle and who follows', () => {
    const p = (breaks: boolean): Prefs => ({ ...DEFAULT_PREFS, alerts: { ...DEFAULT_PREFS.alerts, breaks } })
    expect(wanted({ kind: 'break' }, p(true), { team: true, reminder: false }, 'nfl')).toBe(true)
    expect(wanted({ kind: 'break' }, p(false), { team: true, reminder: false }, 'nfl')).toBe(false)
    expect(wanted({ kind: 'break' }, p(true), { team: false, reminder: true }, 'nfl')).toBe(false)
    expect(cleanPrefs({ alerts: { start: true, score: 'close', big: true, final: true } }).alerts.breaks).toBe(true) // older client
    expect(cleanPrefs({ alerts: { breaks: false } }).alerts.breaks).toBe(false)
  })
})

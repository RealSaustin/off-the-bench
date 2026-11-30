/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * The fast lane for a live game, plus the "did anything change" checks that keep polling cheap.
 *
 * Measured from ESPN (Nov 2026): the full summary is 30 to 45 KB gzipped (350 to 450 KB of JSON) and its CDN copy is up to 4 seconds old;
 * sports.core.api's play list is the same plays a few seconds sooner, and one page of 25 plays is 1 to 3 KB. So a live game page reads the
 * newest page of plays every 4 seconds and the full summary (box score, leaders, win chance, drive) every 10, and merges the two.
 * Everything here is pure so the tests can drive it.
 */
import { isBig, PATH, realDown, situationFromPlays, statusText, type BoxTeam, type GameDetail, type HubGame, type Play, type Sport, isFootball } from './espn'
import { applyFieldSituation, penaltyOf, playFieldOf, shotSpot } from './viz'
import { situationRedZone } from './redZone'
import type { Boards } from './data'

const CORE = 'https://sports.core.api.espn.com/v2/sports'
export const PAGE = 25
/** One page of plays, oldest first inside the page. ESPN numbers pages from 1. */
export const corePlaysUrl = (sport: Sport, id: string, page: number, limit = PAGE) => {
  const league = PATH[sport].replace('/', '/leagues/')
  return `${CORE}/${league}/events/${encodeURIComponent(id)}/competitions/${encodeURIComponent(id)}/plays?limit=${limit}&page=${Math.max(1, page)}`
}
/** The page that holds play number `count` (the newest one we know about) */
export const lastPage = (count: number) => Math.max(1, Math.ceil(count / PAGE))

const refId = (r: any, kind: 'teams' | 'athletes'): string | undefined => {
  const m = new RegExp(`/${kind}/(\\d+)`).exec(String(r?.$ref ?? ''))
  return m ? m[1] : r?.id ? String(r.id) : undefined
}

/** sports.core.api plays in the same shape parseSummary gives, newest first */
export function parseCorePlays(json: any, sport: Sport, homeId: string, abbr?: { home: string; away: string }): Play[] {
  const reg = sport === 'cbb' ? 2 : 4
  const out: Play[] = []
  for (const p of json?.items ?? []) {
    const text = String(p?.text ?? '').trim()
    if (!p?.id || !text) continue
    const tid = isFootball(sport) ? refId(p.start?.team, 'teams') ?? refId(p.team, 'teams') : refId(p.team, 'teams')
    const side = tid ? (tid === homeId ? 'home' as const : 'away' as const) : undefined
    const a0 = refId(p.participants?.[0]?.athlete, 'athletes'), a1 = refId(p.participants?.[1]?.athlete, 'athletes')
    const field = isFootball(sport) && abbr ? playFieldOf(p, side, abbr.home, abbr.away, { homeId }) : undefined
    const penalty = isFootball(sport) && abbr ? penaltyOf(p, abbr.home, abbr.away) : undefined
    const base = {
      id: String(p.id), seq: Number(p.sequenceNumber ?? 0) || 0, text, period: Number(p.period?.number ?? 0) || 0, clock: String(p.clock?.displayValue ?? ''),
      homeScore: Number(p.homeScore ?? 0) || 0, awayScore: Number(p.awayScore ?? 0) || 0, scoring: p.scoringPlay === true,
      value: typeof p.scoreValue === 'number' ? p.scoreValue : undefined, team: side, type: String(p.type?.text ?? ''),
      down: isFootball(sport) ? realDown(p.start?.shortDownDistanceText) : undefined, homeWinPct: undefined,
      ...(isFootball(sport) ? { ...(field ? { field } : {}), ...(penalty ? { penalty } : {}) } : { shooting: p.shootingPlay === true, athleteId: a0, spot: p.coordinate && !/free throw/i.test(`${p.type?.text ?? ''} ${text}`) ? shotSpot(p.coordinate) : null, assistId: p.scoringPlay === true && /assist/i.test(text) ? a1 : undefined }),
      ...(isFootball(sport) && typeof p.statYardage === 'number' ? { yards: p.statYardage } : {}),
    }
    out.push({ ...base, big: isBig(sport, base, reg) })
  }
  return out.sort((a, b) => b.seq - a.seq)
}

/**
 * Lays fast-lane plays over the last summary: plays newer than the summary's newest go on top (newest first), and the header score and clock
 * follow the newest play. Returns `d` itself when nothing is newer, so nothing re-renders.
 */
export function mergeFast(d: GameDetail, fast: Play[]): GameDetail {
  const top = d.plays[0]
  const had = new Set(d.plays.map(p => p.id))
  const add = fast.filter(p => !had.has(p.id) && (!top || p.seq > top.seq))
  if (!add.length) return d
  add.sort((a, b) => b.seq - a.seq)
  const n = add[0]
  let game = d.game
  if (game && game.state === 'in') {
    const period = Math.max(game.period, n.period)
    // Same period: the play's clock (the time at its start) only replaces ESPN's status clock when it is further along, so the clock never ticks back up
    const clock = !n.clock ? game.clock : period > game.period || clockSecs(n.clock) <= clockSecs(game.clock) ? n.clock : game.clock
    game = { ...game, period, clock, home: { ...game.home, score: Math.max(game.home.score ?? 0, n.homeScore) }, away: { ...game.away, score: Math.max(game.away.score ?? 0, n.awayScore) } }
    // a newer play means a break ESPN's status still names is over (an End Period play is read by stoppageOf from the plays)
    if ((game.status === 'STATUS_HALFTIME' || game.status === 'STATUS_END_PERIOD') && (period > d.game!.period || clock !== d.game!.clock)) game.status = 'STATUS_IN_PROGRESS'
    if (n.clock && clock === n.clock && period === d.game!.period) game.shortDetail = game.shortDetail.replace(/^\d+:\d+(\.\d+)?|^\d+\.\d+/, n.clock)
    // A play from a later period: the summary's "Halftime" or "End of 3rd Quarter" is over, so the status text follows the play
    else if (period > d.game!.period) game.shortDetail = statusText(game.sport, period, n.clock)
    // the newest play sets the down and distance (or clears a stale one after a score, a PAT or a break)
    if (isFootball(game.sport)) {
      const sit = situationFromPlays([...add, ...d.plays])
      const { downDistance: _d, shortDownDistance: _s, ...rest } = game.situation ?? {}
      game.situation = sit
        ? { ...rest, ...sit, redZone: situationRedZone({ downDistanceText: sit.downDistance }, { possession: sit.possession, homeAbbr: game.home.abbr, awayAbbr: game.away.abbr }) || undefined }
        : { ...rest, possession: undefined, redZone: undefined }
    }
  }
  const plays = [...add, ...d.plays]
  const topPlay = plays[0]
  const drive = applyFieldSituation(
    d.drive,
    game?.situation,
    topPlay && { type: topPlay.type, text: topPlay.text, team: topPlay.team, field: topPlay.field },
    game?.home.abbr ?? '',
    game?.away.abbr ?? '',
  ) ?? d.drive
  return { ...d, game, plays, drive }
}

// ---------- change checks ----------

const sideSig = (s: HubGame['home']) => `${s.score ?? ''}/${s.record ?? ''}/${s.winner ? 1 : 0}`
/** What a score tile shows: status, clock, score, down and distance, last play, win chance */
export function gameSig(g: HubGame | null | undefined): string {
  if (!g) return ''
  const s = g.situation
  return [g.state, g.detail, g.shortDetail, g.period, g.clock, sideSig(g.home), sideSig(g.away), g.start, g.broadcast ?? '', s ? `${s.downDistance ?? ''}|${s.possession ?? ''}|${s.redZone ? 1 : 0}|${s.lastPlay ?? ''}|${s.homeWinPct ?? ''}|${s.lastPlayType ?? ''}|${s.homeTimeouts ?? ''}|${s.awayTimeouts ?? ''}` : '', g.status ?? ''].join('~')
}
/** Play count, newest play id and its score: a new or corrected play changes it */
export const playsSig = (p: Play[]) => `${p.length}:${p[0]?.id ?? ''}:${p[0]?.homeScore ?? ''}-${p[0]?.awayScore ?? ''}:${p[0]?.text.length ?? 0}:${p[0]?.driveId ?? ''}:${p[0]?.spotText ?? ''}:${p[0]?.homeWinPct ?? ''}:${p[1]?.driveId ?? ''}`
export const boxSig = (b: BoxTeam[]) => b.map(t => `${t.side}:${t.totals.map(x => x.value).join(',')}|${t.groups.map(g => g.athletes.map(a => a.stats.join(',')).join(';')).join('/')}`).join('#')
const arrSig = (a: number[]) => `${a.length}:${a.at(-1) ?? ''}`

/**
 * The next detail, reusing every part of `prev` that did not change so React skips those parts. Returns `prev` itself when nothing that is on
 * screen changed (play count, newest play, score, clock, box score, leaders, win chance, drive): the poll then skips setState altogether.
 */
export function shareDetail(prev: GameDetail | undefined, next: GameDetail): GameDetail {
  if (!prev) return next
  const game = gameSig(prev.game) === gameSig(next.game) ? prev.game : next.game
  const plays = playsSig(prev.plays) === playsSig(next.plays) ? prev.plays : next.plays
  const box = boxSig(prev.box) === boxSig(next.box) ? prev.box : next.box
  const winProb = arrSig(prev.winProb) === arrSig(next.winProb) ? prev.winProb : next.winProb
  const leaders = JSON.stringify(prev.leaders) === JSON.stringify(next.leaders) ? prev.leaders : next.leaders
  const drive = JSON.stringify(prev.drive ?? null) === JSON.stringify(next.drive ?? null) ? prev.drive : next.drive
  const drvSig = (xs: GameDetail['drives'] = []) => xs.map(x => `${x.id}:${x.result ?? ''}:${x.description ?? ''}:${x.playIds.length}:${x.current ? 1 : 0}`).join('|')
  const drives = drvSig(prev.drives) === drvSig(next.drives) ? prev.drives : next.drives
  const roster = Object.keys(prev.roster).length === Object.keys(next.roster).length ? prev.roster : next.roster
  const injSig = (xs: GameDetail['injuries'] = []) => xs.map(i => `${i.id}:${i.text}`).join('|')
  const injuries = injSig(prev.injuries) === injSig(next.injuries) ? (prev.injuries ?? next.injuries) : next.injuries
  if (game === prev.game && plays === prev.plays && box === prev.box && winProb === prev.winProb && leaders === prev.leaders && drive === prev.drive && drives === prev.drives && roster === prev.roster && injuries === prev.injuries) return prev
  return { game, plays, box, winProb, leaders, drive, ...(drives ? { drives } : {}), roster, injuries }
}

/** The next scoreboards, reusing each unchanged game object (so memoized tiles skip), or `prev` itself when no game changed */
export function shareBoards(prev: Boards | undefined, next: Boards): Boards {
  if (!prev) return next
  const old = new Map(prev.games.map(g => [`${g.sport}:${g.id}`, g]))
  let changed = prev.games.length !== next.games.length || prev.failed.join() !== next.failed.join()
  const keep = (g: HubGame) => { const o = old.get(`${g.sport}:${g.id}`); if (o && gameSig(o) === gameSig(g)) return o; changed = true; return g }
  const games = next.games.map(keep)
  const pick = new Map(games.map(g => [`${g.sport}:${g.id}`, g]))
  const bySport = Object.fromEntries(Object.entries(next.bySport).map(([s, list]) => [s, list.map(g => pick.get(`${g.sport}:${g.id}`) ?? g)])) as Boards['bySport']
  if (!changed) for (const s of Object.keys(next.bySport) as (keyof Boards['bySport'])[]) if ((prev.bySport[s]?.length ?? 0) !== next.bySport[s].length || prev.bySport[s].some((g, i) => g !== bySport[s][i])) changed = true
  if (!changed && games.every((g, i) => g === prev.games[i])) return prev
  return { games, bySport, failed: next.failed }
}

// ---------- freshest source ----------

const clockSecs = (c: string | undefined) => { const m = /^(\d+):(\d+(?:\.\d+)?)/.exec(c ?? ''); return m ? Number(m[1]) * 60 + Number(m[2]) : Number.parseFloat(c ?? '') || 0 }
const stateRank = { pre: 0, in: 1, post: 2 } as Record<string, number>
/** How far along a game is: state, then period, then the clock (it counts down), then total points. Higher is newer. */
export function progressOf(g: HubGame): number[] {
  return [stateRank[g.state] ?? 0, g.period || 0, -clockSecs(g.clock), (g.home.score ?? 0) + (g.away.score ?? 0)]
}
/** True when `a` is strictly further along than `b` */
export function isAhead(a: HubGame, b: HubGame): boolean {
  const x = progressOf(a), y = progressOf(b)
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}
/** How long a copy that is further along may outrank a newer answer that is behind it. Long enough to ride out a CDN-lagged scoreboard
 *  or summary (they trail each other by a poll or two); short enough that a real correction from ESPN (a clock put back after a review,
 *  a score taken off the board) shows within one or two polls instead of sticking until the game catches up. */
export const AHEAD_HOLD_MS = 20_000
/** The newest copy of each live game seen from any source (scoreboard or game summary), keyed sport:id, with when it was last confirmed */
export const freshGames = new Map<string, { g: HubGame; lastPlay?: string; at: number }>()
/**
 * Remember a game from either source. A copy further along wins; a copy behind the stored one replaces it once the stored one is older
 * than AHEAD_HOLD_MS (nothing has confirmed it since), so ESPN's latest word always takes over within one or two polls.
 */
export function noteFresh(g: HubGame | null | undefined, lastPlay?: string, now = Date.now()) {
  if (!g || g.state === 'pre') return
  const k = `${g.sport}:${g.id}`, o = freshGames.get(k)
  if (!o || isAhead(g, o.g) || now - o.at > AHEAD_HOLD_MS) { freshGames.set(k, { g, lastPlay: lastPlay ?? g.situation?.lastPlay, at: now }); return }
  if (isAhead(o.g, g)) return // a lagged copy: keep the newer one (it still ages out)
  // same progress: this answer confirms the stored one
  freshGames.set(k, { g: o.g, lastPlay: lastPlay && lastPlay !== o.lastPlay ? lastPlay : o.lastPlay, at: now })
}
/** A scoreboard game with the score, clock and last play from a game summary that is further along, when there is one */
export function withFresh(g: HubGame, now = Date.now()): HubGame {
  const o = freshGames.get(`${g.sport}:${g.id}`)
  if (!o || !isAhead(o.g, g) || now - o.at > AHEAD_HOLD_MS) return g
  const d = o.g
  return {
    ...g, state: d.state, period: d.period, clock: d.clock, detail: d.detail || g.detail, shortDetail: d.shortDetail || g.shortDetail, status: d.status ?? g.status,
    home: { ...g.home, score: d.home.score, winner: d.home.winner ?? g.home.winner }, away: { ...g.away, score: d.away.score, winner: d.away.winner ?? g.away.winner },
    situation: g.situation || o.lastPlay ? { ...g.situation, lastPlay: o.lastPlay ?? g.situation?.lastPlay } : undefined,
  }
}

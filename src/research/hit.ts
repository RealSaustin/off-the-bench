import type { GameRow, ResearchPlayer } from './types'
import type { ResearchStat } from './stats'

/** Over and under counts at one line. A game that lands exactly on a whole number line is a push: it is counted on its own and in neither side. */
export interface Hit { n: number; over: number; under: number; push: number; overPct: number; underPct: number; avg: number }

export function hitRate(values: number[], line: number): Hit {
  let over = 0, under = 0, push = 0, sum = 0
  for (const v of values) {
    sum += v
    if (v > line) over++; else if (v < line) under++; else push++
  }
  const n = values.length
  return { n, over, under, push, overPct: n ? over / n : 0, underPct: n ? under / n : 0, avg: n ? sum / n : 0 }
}

export const valuesOf = (rows: GameRow[], stat: ResearchStat) => rows.map(stat.value)

export interface Streak { kind: 'over' | 'under' | 'push' | 'none'; len: number; longestOver: number; longestUnder: number }
/** Values are oldest first. The current streak is counted back from the latest game. */
export function streakAt(values: number[], line: number): Streak {
  let longestOver = 0, longestUnder = 0, ro = 0, ru = 0
  for (const v of values) {
    if (v > line) { ro++; ru = 0 } else if (v < line) { ru++; ro = 0 } else { ro = 0; ru = 0 }
    longestOver = Math.max(longestOver, ro); longestUnder = Math.max(longestUnder, ru)
  }
  if (!values.length) return { kind: 'none', len: 0, longestOver, longestUnder }
  const last = values[values.length - 1]
  const kind = last > line ? 'over' : last < line ? 'under' : 'push'
  let len = 0
  for (let i = values.length - 1; i >= 0; i--) {
    const v = values[i]
    if ((kind === 'over' && v > line) || (kind === 'under' && v < line) || (kind === 'push' && v === line)) len++; else break
  }
  return { kind, len, longestOver, longestUnder }
}

/** Trailing mean over the last k values. The first k-1 points use the games available so far. */
export function rolling(values: number[], k: number): number[] {
  const out: number[] = []
  let sum = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i]
    if (i >= k) sum -= values[i - k]
    out.push(sum / Math.min(k, i + 1))
  }
  return out
}

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

/** Team schedule built from the game logs themselves: every game any logged player of the team played in. Dates are US Eastern YYYYMMDD. */
export interface Schedule { byTeam: Map<string, Map<number, number>> }
export function buildSchedule(players: ResearchPlayer[]): Schedule {
  const byTeam = new Map<string, Map<number, number>>()
  for (const p of players) for (const r of p.rows) {
    let m = byTeam.get(r.team)
    if (!m) { m = new Map(); byTeam.set(r.team, m) }
    m.set(r.eventId, r.date)
  }
  return { byTeam }
}

const dayNum = (ymd: number) => Date.UTC(Math.floor(ymd / 10000), Math.floor((ymd % 10000) / 100) - 1, ymd % 100) / 86400000

/**
 * Full days off before a game: 0 is a back to back. Looks at the team's previous game in the schedule. Returns null when there is no earlier
 * game in the data or the gap is over 14 days (a season opener), so those games are left out of rest splits instead of guessed.
 */
export function restBefore(row: GameRow, sched: Schedule | null, own: GameRow[]): number | null {
  let prev: number | null = null
  const games = sched?.byTeam.get(row.team)
  if (games && games.size > 1) {
    for (const d of games.values()) if (d < row.date && (prev === null || d > prev)) prev = d
  } else {
    for (const r of own) if (r.date < row.date && (prev === null || r.date > prev)) prev = r.date
  }
  if (prev === null) return null
  const gap = dayNum(row.date) - dayNum(prev) - 1
  return gap > 14 ? null : gap
}

export interface MateSplit { with: GameRow[]; without: GameRow[]; mateGames: number }
/**
 * Games the player played, split by whether a teammate also played. The teammate is counted out when the team played that game, he was on
 * the team by then (his first game for the team is on or before it), and he has no game log entry for it. ESPN does not say why a player
 * missed a game, so injury, rest and a coach's decision all count as out.
 */
export function teammateSplit(player: ResearchPlayer, mate: ResearchPlayer, sched: Schedule): MateSplit {
  const played = new Set(mate.rows.map(r => r.eventId))
  const firstFor = new Map<string, number>()
  for (const r of mate.rows) if (!firstFor.has(r.team) || r.date < firstFor.get(r.team)!) firstFor.set(r.team, r.date)
  const out: MateSplit = { with: [], without: [], mateGames: mate.rows.length }
  for (const r of player.rows) {
    if (played.has(r.eventId)) { out.with.push(r); continue }
    const first = firstFor.get(r.team)
    if (first !== undefined && r.date >= first && sched.byTeam.get(r.team)?.has(r.eventId)) out.without.push(r)
  }
  return out
}

export interface WindowDef { id: string; label: string; rows: GameRow[]; note?: string }
export interface WindowCtx { curSeason: number; opp?: string; mate?: { name: string; split: MateSplit } }

/** The hit rate windows in display order. Rows are oldest first. */
export function windowsFor(rows: GameRow[], ctx: WindowCtx): WindowDef[] {
  const newest = [...rows].reverse()
  const cur = rows.filter(r => r.season === ctx.curSeason)
  const prev = rows.filter(r => r.season === ctx.curSeason - 1)
  const w: WindowDef[] = [
    { id: 'l5', label: 'Last 5', rows: newest.slice(0, 5) },
    { id: 'l10', label: 'Last 10', rows: newest.slice(0, 10) },
    { id: 'l20', label: 'Last 20', rows: newest.slice(0, 20) },
    { id: 'season', label: `This season`, rows: cur, note: `${ctx.curSeason - 1}-${String(ctx.curSeason).slice(2)}` },
    { id: 'last', label: 'Last season', rows: prev, note: `${ctx.curSeason - 2}-${String(ctx.curSeason - 1).slice(2)}` },
  ]
  if (ctx.opp) w.push({ id: 'opp', label: `H2H vs ${ctx.opp}`, rows: rows.filter(r => r.opp === ctx.opp), note: 'both seasons' })
  w.push({ id: 'home', label: 'Home', rows: rows.filter(r => r.home), note: 'both seasons' }, { id: 'away', label: 'Away', rows: rows.filter(r => !r.home), note: 'both seasons' })
  if (ctx.mate) w.push({ id: 'with', label: `With ${ctx.mate.name}`, rows: ctx.mate.split.with, note: 'both seasons' }, { id: 'without', label: `Without ${ctx.mate.name}`, rows: ctx.mate.split.without, note: 'both seasons' })
  return w
}

export interface SplitRow { id: string; label: string; games: number; avg: number; avgMin: number; hit: Hit }
/** Home and away, rest days and wins and losses, each with the average stat and the hit rate at the line. */
export function splitsTable(rows: GameRow[], stat: ResearchStat, line: number, sched: Schedule | null): { group: string; rows: SplitRow[] }[] {
  const mk = (id: string, label: string, rs: GameRow[]): SplitRow => {
    const vals = rs.map(stat.value)
    return { id, label, games: rs.length, avg: mean(vals), avgMin: mean(rs.map(r => r.min)), hit: hitRate(vals, line) }
  }
  const rest = rows.map(r => ({ r, d: restBefore(r, sched, rows) }))
  return [
    { group: 'Venue', rows: [mk('home', 'Home', rows.filter(r => r.home)), mk('away', 'Away', rows.filter(r => !r.home))] },
    { group: 'Rest', rows: [mk('b2b', 'Back to back', rest.filter(x => x.d === 0).map(x => x.r)), mk('r1', '1 day off', rest.filter(x => x.d === 1).map(x => x.r)), mk('r2', '2 or more days off', rest.filter(x => x.d !== null && x.d >= 2).map(x => x.r))] },
    { group: 'Result', rows: [mk('win', 'Team won', rows.filter(r => r.win === true)), mk('loss', 'Team lost', rows.filter(r => r.win === false))] },
  ]
}

export interface DefenseRow { team: string; per36: number; games: number; rank: number; vsLeague: number }
/**
 * What each team allows of one stat to the players in the data, per 36 minutes those players were on the floor against that team.
 * Rank 1 allows the most (the softest matchup for that stat). It only covers players in the data, which are the rotations of the teams on the
 * slate, so it is a context number and not a full team defensive rating.
 */
export function opponentDefense(players: ResearchPlayer[], stat: ResearchStat): { rows: DefenseRow[]; league: number } {
  const sum = new Map<string, { v: number; m: number; g: number }>()
  let tv = 0, tm = 0
  for (const p of players) for (const r of p.rows) {
    if (r.min < 5 || !r.opp) continue
    const e = sum.get(r.opp) ?? { v: 0, m: 0, g: 0 }
    const v = stat.value(r)
    e.v += v; e.m += r.min; e.g++
    sum.set(r.opp, e); tv += v; tm += r.min
  }
  const league = tm ? (tv / tm) * 36 : 0
  const rows = [...sum.entries()].filter(([, e]) => e.g >= 20).map(([team, e]) => ({ team, per36: (e.v / e.m) * 36, games: e.g, rank: 0, vsLeague: league ? (e.v / e.m) * 36 / league - 1 : 0 }))
  rows.sort((a, b) => b.per36 - a.per36)
  rows.forEach((r, i) => { r.rank = i + 1 })
  return { rows, league }
}

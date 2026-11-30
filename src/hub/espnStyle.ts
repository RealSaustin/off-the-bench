/**
 * Gamecast-style helpers (Nov 26 2026 study): drive groups, feed filters, game flow, win chance moves, involved players, replay steps
 * and shot chart filters. Pure functions over what ESPN sent; nothing here guesses a spot, a player or a number.
 */
import { isFootball, type BoxTeam, type DriveInfo, type GameDetail, type Play, type Sport } from './espn'
import { elapsed } from './playFeed'
import { footballPlayers } from './moments'
import { hoopsKind } from './viz'

type Side = 'home' | 'away'
const NO_SNAP = /timeout|end (of )?(period|quarter|half|game)|two-minute|end quarter|coin toss/i
export const isSnap = (p: Pick<Play, 'type' | 'text'>) => !NO_SNAP.test(`${p.type} ${p.text}`)

// ---------- feed filter ----------
export type FeedMode = 'key' | 'scoring' | 'all'
export const FEED_MODES: FeedMode[] = ['key', 'scoring', 'all']
export function feedModeLabel(m: FeedMode, sport: Sport): string {
  return m === 'key' ? 'Key' : m === 'scoring' ? (isFootball(sport) ? 'Scoring' : 'Baskets') : 'All'
}
/** Does a play card belong in this mode? Key = scoring and big plays (the old default); Scoring = ESPN scoringPlay only */
export function inMode(e: { major: boolean; play: Pick<Play, 'scoring'> }, mode: FeedMode): boolean {
  return mode === 'all' ? true : mode === 'scoring' ? e.play.scoring : e.major
}

// ---------- drive groups ----------
export interface DriveGroup {
  key: string
  drive?: DriveInfo
  /** Newest first */
  plays: Play[]
  side?: Side
  away: number
  home: number
  current: boolean
  /** Plays newer than the last summary (fast lane): not yet tied to an ESPN drive */
  pending: boolean
}
/**
 * Plays (newest first) grouped by ESPN drive, newest drive first. Plays the summary has not tied to a drive yet (the fast lane, a few seconds
 * ahead) form one "pending" group on top; they are never guessed into a drive. Score after = the newest play in the group.
 */
export function driveGroups(plays: Play[], drives: DriveInfo[] | undefined): DriveGroup[] {
  if (!drives?.length) return []
  const byDrive = new Map<string, Play[]>()
  const pending: Play[] = []
  const known = new Set(drives.map(d => d.id))
  for (const p of plays) {
    if (p.driveId && known.has(p.driveId)) { const a = byDrive.get(p.driveId) ?? []; a.push(p); byDrive.set(p.driveId, a) }
    else pending.push(p)
  }
  const out: DriveGroup[] = []
  // pending plays only make sense on top of the newest drive (seq newer than every grouped play)
  const topSeq = Math.max(-1, ...[...byDrive.values()].flatMap(a => a.map(p => p.seq)))
  const fresh = pending.filter(p => p.seq > topSeq)
  if (fresh.length) out.push({ key: 'pending', plays: fresh, side: fresh[0].team, away: fresh[0].awayScore, home: fresh[0].homeScore, current: true, pending: true })
  for (const d of [...drives].reverse()) {
    const ps = byDrive.get(d.id) ?? []
    if (!ps.length && !d.current) continue
    out.push({ key: d.id, drive: d, plays: ps, side: d.side, away: ps[0]?.awayScore ?? d.awayScore ?? 0, home: ps[0]?.homeScore ?? d.homeScore ?? 0, current: d.current && !fresh.length ? true : d.current, pending: false })
  }
  return out
}
/** "7 plays, 79 yards, 3:11": ESPN's description when it has one, else built from ESPN's own counts */
export function driveLine(d: Pick<DriveInfo, 'description' | 'offensivePlays' | 'yards' | 'elapsed'> | undefined): string {
  if (!d) return ''
  if (d.description) return d.description
  const bits = [d.offensivePlays != null ? `${d.offensivePlays} play${d.offensivePlays === 1 ? '' : 's'}` : '', d.yards != null ? `${d.yards} yard${Math.abs(d.yards) === 1 ? '' : 's'}` : '', d.elapsed ?? ''].filter(Boolean)
  return bits.join(', ')
}
/** The drive a play sits in */
export const driveOf = (drives: DriveInfo[] | undefined, playId: string | null | undefined) => (playId ? drives?.find(d => d.playIds.includes(playId)) : undefined)

// ---------- game flow ----------
export interface FlowPoint { t: number; home: number; away: number; period: number }
export interface GameFlow { pts: FlowPoint[]; leadChanges: number; ties: number; maxLead: { home: number; away: number }; total: number }
/** Cumulative score through the game from ESPN's per-play score (oldest first), with lead changes and ties counted from sign flips */
export function gameFlow(plays: Play[], sport: Sport): GameFlow | null {
  // game clock first: ESPN basketball sequence numbers can file a late correction far from its moment
  const chrono = [...plays].filter(p => p.period > 0).sort((a, b) => elapsed(sport, a.period, a.clock) - elapsed(sport, b.period, b.clock) || a.seq - b.seq)
  if (chrono.length < 2) return null
  const pts: FlowPoint[] = [{ t: 0, home: 0, away: 0, period: 1 }]
  let lead = 0, prevLeader = 0, leadChanges = 0, ties = 0
  const maxLead = { home: 0, away: 0 }
  let lastH = 0, lastA = 0
  for (const p of chrono) {
    if (p.homeScore === lastH && p.awayScore === lastA) continue
    lastH = p.homeScore; lastA = p.awayScore
    pts.push({ t: elapsed(sport, p.period, p.clock), home: lastH, away: lastA, period: p.period })
    const m = lastH - lastA, s = Math.sign(m)
    if (s === 0 && lead !== 0) ties++
    // a lead change: the side in front now is not the last side that was in front (a tie in between still counts)
    if (s !== 0 && prevLeader !== 0 && s !== prevLeader) leadChanges++
    if (s !== 0) prevLeader = s
    lead = s
    if (m > maxLead.home) maxLead.home = m
    if (-m > maxLead.away) maxLead.away = -m
  }
  const total = Math.max(pts.at(-1)!.t, elapsed(sport, chrono.at(-1)!.period, chrono.at(-1)!.clock))
  return { pts, leadChanges, ties, maxLead, total }
}

// ---------- win chance ----------
/** Home win chance just before a play (the nearest older play ESPN tied a value to), from the newest-first list */
export function wpBefore(plays: Play[], i: number): number | undefined {
  for (let k = i + 1; k < plays.length; k++) if (typeof plays[k].homeWinPct === 'number') return plays[k].homeWinPct
  return undefined
}
/** Win chance after a play for the side it favors, and the move in whole points for the play's team (or the side that gained) */
export type WpMoveT = { side: Side; pct: number; delta?: number }
export function wpMove(plays: Play[], i: number): WpMoveT | null {
  const p = plays[i]
  if (typeof p?.homeWinPct !== 'number') return null
  const after = p.homeWinPct
  const side: Side = after >= 0.5 ? 'home' : 'away'
  const pct = Math.round((side === 'home' ? after : 1 - after) * 100)
  const b = wpBefore(plays, i)
  if (b === undefined) return { side, pct }
  const delta = Math.round((side === 'home' ? after - b : b - after) * 100)
  return { side, pct, delta }
}
/** Live win chance for a side, 0 to 100 */
export function wpFor(home: number | undefined): { side: Side; pct: number } | null {
  if (typeof home !== 'number' || !Number.isFinite(home)) return null
  const side: Side = home >= 0.5 ? 'home' : 'away'
  return { side, pct: Math.round((side === 'home' ? home : 1 - home) * 100) }
}

// ---------- involved players ----------
export interface InvolvedPlayer { id: string; short: string; headshot?: string; pos?: string; side?: Side; line?: string }
const statOf = (labels: string[], stats: string[], l: string) => { const i = labels.findIndex(x => x.toUpperCase() === l); return i >= 0 ? stats[i] : undefined }
/** A short box score line for one player: ESPN's own numbers, nothing computed */
export function boxLine(box: BoxTeam[], id: string, sport: Sport, prefer?: string[]): string | undefined {
  const groups = box.flatMap(t => t.groups)
  if (!isFootball(sport)) {
    for (const g of groups) {
      const a = g.athletes.find(x => x.id === id)
      if (!a || a.dnp) continue
      const v = (l: string) => statOf(g.labels, a.stats, l)
      const parts = [v('PTS') && `${v('PTS')} PTS`, v('REB') && `${v('REB')} REB`, v('AST') && `${v('AST')} AST`].filter(Boolean)
      return parts.length ? parts.join(', ') : undefined
    }
    return undefined
  }
  const order = [...(prefer ?? []), 'passing', 'rushing', 'receiving', 'defensive', 'interceptions', 'kicking', 'punting', 'kickReturns', 'puntReturns']
  for (const key of order) {
    const g = groups.find(x => x.key === key && x.athletes.some(a => a.id === id))
    if (!g) continue
    const a = g.athletes.find(x => x.id === id)!
    const v = (l: string) => statOf(g.labels, a.stats, l)
    const td = v('TD') && v('TD') !== '0' ? `, ${v('TD')} TD` : ''
    if (key === 'passing' && v('C/ATT')) return `${v('C/ATT')}, ${v('YDS')} YDS${td}`
    if (key === 'rushing' && v('CAR')) return `${v('CAR')} CAR, ${v('YDS')} YDS${td}`
    if (key === 'receiving' && v('REC')) return `${v('REC')} REC, ${v('YDS')} YDS${td}`
    if (key === 'defensive' && v('TOT')) return `${v('TOT')} TOT${v('SACKS') && v('SACKS') !== '0' ? `, ${v('SACKS')} SACK` : ''}`
    if (key === 'interceptions' && v('INT')) return `${v('INT')} INT`
    if (key === 'kicking' && v('FG')) return `${v('FG')} FG, ${v('XP') ?? '0/0'} XP`
    if (key === 'punting' && v('NO')) return `${v('NO')} PUNTS, ${v('AVG')} AVG`
    if ((key === 'kickReturns' || key === 'puntReturns') && v('NO')) return `${v('NO')} RET, ${v('YDS')} YDS`
  }
  return undefined
}
/**
 * Who a play involves, for the chips under the last play card:
 * ESPN's athletesInvolved for the live last play (when the ids match), else ESPN participants (basketball),
 * else box score players named in ESPN's play text (football). Only players found in the box score roster.
 */
export function involvedPlayers(d: Pick<GameDetail, 'roster' | 'box' | 'game'>, p: Play, sport: Sport, max = 3): InvolvedPlayer[] {
  const sit = d.game?.situation
  let ids: string[] = []
  if (sit?.lastPlayId && sit.lastPlayId === p.id && sit.lastPlayAthletes?.length) ids = sit.lastPlayAthletes
  else if (!isFootball(sport)) ids = p.athleteIds ?? (p.athleteId ? [p.athleteId, ...(p.assistId ? [p.assistId] : [])] : [])
  else ids = footballPlayers(p.type, p.text, d.roster)
  // basketball substitutions name two players for one event: both are real, keep them
  const out: InvolvedPlayer[] = []
  const seen = new Set<string>()
  for (const id of ids) {
    if (seen.has(id)) continue
    seen.add(id)
    const r = d.roster[id]
    if (!r) continue
    out.push({ id, short: r.short, headshot: r.headshot, pos: r.pos, side: r.side, line: boxLine(d.box, id, sport) })
    if (out.length >= max) break
  }
  return out
}

// ---------- replay ----------
/** The snaps of one drive, oldest first, that carry ESPN start and end spots (the ball moves only between real yard lines) */
export function replaySteps(plays: Play[], drive: DriveInfo | undefined): Play[] {
  if (!drive) return []
  const ids = new Set(drive.playIds)
  return plays.filter(p => ids.has(p.id) && isSnap(p)).sort((a, b) => a.seq - b.seq)
}
/** Drives worth replaying (at least one snap), newest first */
export function replayDrives(plays: Play[], drives: DriveInfo[] | undefined): DriveInfo[] {
  if (!drives?.length) return []
  const snapIds = new Set(plays.filter(isSnap).map(p => p.id))
  return [...drives].reverse().filter(d => d.playIds.some(id => snapIds.has(id)))
}
/** Basketball replay: shots with a real ESPN coordinate only (free throws have none), oldest first, optionally one period */
export function hoopsReplaySteps(plays: Play[], period?: number, sport: Sport = 'nba'): Play[] {
  return plays.filter(p => p.shooting && !!p.spot && !!p.team && hoopsKind(p) === 'shot' && (period == null || p.period === period))
    .sort((a, b) => elapsed(sport, a.period, a.clock) - elapsed(sport, b.period, b.clock) || a.seq - b.seq)
}
/** How long a replay step stays on screen: the field animation plus a beat to read the text */
export function stepMs(p: Pick<Play, 'type' | 'text' | 'field'>, speed = 1): number {
  const dist = p.field ? Math.abs(p.field.to - p.field.from) : 0
  const base = 2200 + Math.min(1600, dist * 28)
  return Math.round(base / Math.max(0.5, speed))
}

// ---------- shot chart filters ----------
export interface ShotFilter { team: 'both' | Side; period: number | 'all'; result: 'all' | 'made' | 'missed'; player: string | 'all' }
export const NO_SHOT_FILTER: ShotFilter = { team: 'both', period: 'all', result: 'all', player: 'all' }
/** Field goal tries with a real ESPN spot (junk sentinel values and free throws already dropped at parse) */
export function chartShots(plays: Play[]): Play[] {
  return plays.filter(p => p.shooting && !!p.spot && !!p.team && hoopsKind(p) === 'shot')
}
export function filterShots(shots: Play[], f: ShotFilter): Play[] {
  return shots.filter(p => (f.team === 'both' || p.team === f.team) && (f.period === 'all' || p.period === f.period) && (f.result === 'all' || (f.result === 'made') === p.scoring) && (f.player === 'all' || p.athleteId === f.player))
}
/** Periods present in the plays, in order */
export const periodsOf = (plays: Pick<Play, 'period'>[]) => [...new Set(plays.map(p => p.period).filter(n => n > 0))].sort((a, b) => a - b)
/** Shooters with at least one charted shot, most shots first */
export function shooters(shots: Play[], roster: GameDetail['roster'], team: 'both' | Side): { id: string; short: string; n: number; side?: Side }[] {
  const n = new Map<string, number>()
  for (const p of shots) if (p.athleteId && (team === 'both' || p.team === team)) n.set(p.athleteId, (n.get(p.athleteId) ?? 0) + 1)
  return [...n].filter(([id]) => roster[id]).map(([id, k]) => ({ id, short: roster[id].short, n: k, side: roster[id].side })).sort((a, b) => b.n - a.n || a.short.localeCompare(b.short))
}


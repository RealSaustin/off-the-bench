import type { AzPick } from '../components/analyzer/types'
import { rankPicks } from '../components/analyzer/types'

/**
 * The daily track record. At bake time (scripts/pregame-bake.ts) each game's Top props candidates are logged before tip, exactly as the
 * Props rail ranks them (same sim, same lines, same order), and never changed after the game starts. A later bake grades them from the
 * real box score in the baked game logs. The page shows a day's top 10 with each result.
 */
export interface TrackPick {
  k: string
  pid: string
  name: string
  team: string
  opp: string
  home: boolean
  /** market id and short label */
  m: string
  ml: string
  line: number
  side: 'over' | 'under'
  /** Sim chance shown on the rail, and the props model chance */
  simP: number
  propsP?: number
  /** Box score result: value, and 1 hit, 0 miss, 2 push, -1 did not play */
  v?: number
  r?: 0 | 1 | 2 | -1
}
export interface TrackGame { id: string; tip: string; day: string; slateBuiltAt: number; loggedAt: number; gradedAt?: number; picks: TrackPick[] }
export interface TrackFile { v: 1; sport: string; updatedAt: number; games: Record<string, TrackGame> }

export const TRACK_KEEP = 6
/** Pacific calendar day of a tip, the day the app's users see the slate on */
export const trackDay = (tip: string) => new Date(tip).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })

/** What one game logs: its best overs and unders on the rail, unflagged, enough that any day's top 10 is in the log */
export function logPicks(picks: AzPick[]): TrackPick[] {
  const ok = rankPicks(picks).filter(p => !p.flag)
  const by = (a: AzPick, b: AzPick) => b.simP - a.simP
  const keep = [...ok.filter(p => p.side === 'over').sort(by).slice(0, TRACK_KEEP), ...ok.filter(p => p.side === 'under').sort(by).slice(0, TRACK_KEEP)]
  const r3 = (x: number) => Math.round(x * 1000) / 1000
  return keep.map(p => ({ k: p.key, pid: p.playerId, name: p.name, team: p.team, opp: p.opp, home: p.home, m: p.market.id, ml: p.market.label, line: p.line, side: p.side, simP: r3(p.simP), ...(p.propsP !== undefined ? { propsP: r3(p.propsP) } : {}) }))
}

/** Grade one pick from a box score value. undefined means he did not play. */
export function gradeOf(p: Pick<TrackPick, 'line' | 'side'>, v: number | undefined): TrackPick['r'] {
  if (v === undefined) return -1
  if (v === p.line) return 2
  return (p.side === 'over' ? v > p.line : v < p.line) ? 1 : 0
}

/** A day's top props in the rail's order (overs and unders in turn by sim chance), up to n */
export function topOfDay(games: TrackGame[], n = 10): (TrackPick & { gameId: string })[] {
  const all = games.flatMap(g => g.picks.map(p => ({ ...p, gameId: g.id })))
  const by = (a: TrackPick, b: TrackPick) => b.simP - a.simP
  const ov = all.filter(p => p.side === 'over').sort(by), un = all.filter(p => p.side === 'under').sort(by)
  const out: (TrackPick & { gameId: string })[] = []
  while ((ov.length || un.length) && out.length < n) {
    const a = ov[0], b = un[0]
    const first = !b || (a && a.simP >= b.simP) ? ov : un
    out.push(first.shift()!)
    const other = first === ov ? un : ov
    if (other.length && out.length < n) out.push(other.shift()!)
  }
  return out
}

export interface DayRecord { day: string; picks: (TrackPick & { gameId: string })[]; hits: number; graded: number; pending: number }
/** Days with games already played, newest first. A day only counts once every one of its games is graded. */
export function trackDays(f: TrackFile | null, now = Date.now()): DayRecord[] {
  if (!f) return []
  const byDay = new Map<string, TrackGame[]>()
  for (const g of Object.values(f.games)) { const a = byDay.get(g.day) ?? []; a.push(g); byDay.set(g.day, a) }
  const out: DayRecord[] = []
  for (const [day, games] of byDay) {
    if (games.some(g => Date.parse(g.tip) > now)) continue
    const picks = topOfDay(games)
    if (!picks.length) continue
    const graded = picks.filter(p => p.r === 0 || p.r === 1)
    out.push({ day, picks, hits: graded.filter(p => p.r === 1).length, graded: graded.length, pending: picks.filter(p => p.r === undefined).length })
  }
  return out.sort((a, b) => b.day.localeCompare(a.day))
}

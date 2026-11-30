/**
 * Breaks and timeouts on a live game, from ESPN only: the period break from ESPN's status (the same rule as the push worker's
 * breakOf in push-worker/src/alerts.ts), and a timeout from the newest play's type ("Timeout", "Full Timeout",
 * "Official TV Timeout"…), which clears as soon as a newer play arrives or the clock runs again.
 */
import { clockSec, isFootball, liveBreak, type HubGame, type Play, type Sport } from './espn'

export type StopKind = 'half' | 'end' | 'timeout' | 'tv' | 'official' | 'twomin' | 'injury' | 'review'
export interface Stoppage { kind: StopKind; label: string; side?: 'home' | 'away' }

const lastPeriod = (s: Sport) => (s === 'cbb' ? 2 : 4)
const ordQ = ['', 'Q1', 'Q2', 'Q3', 'Q4']

/** The period break a live game is in, or null. Halftime and End of Q1/Q3 match the push worker's breakOf exactly;
 *  this also names the end of regulation and of an overtime (the push worker sends no alert for those in basketball). */
export function periodBreak(g: Pick<HubGame, 'sport' | 'state' | 'period' | 'shortDetail' | 'detail' | 'status'>): Stoppage | null {
  if (g.state !== 'in') return null
  const half = g.status === 'STATUS_HALFTIME' || /halftime/i.test(g.detail) || liveBreak(g)?.kind === 'half'
  const end = g.status === 'STATUS_END_PERIOD' || /^end of /i.test(g.detail) || liveBreak(g)?.kind === 'end'
  if (!half && !end) return null
  const p = g.period
  if (g.sport === 'cbb') {
    if (p === 1 || half) return { kind: 'half', label: 'Halftime' }
    return { kind: 'end', label: p === 2 ? 'End of regulation' : 'End of OT' }
  }
  if (p === 2 || half) return { kind: 'half', label: 'Halftime' }
  if (p === 1 || p === 3) return { kind: 'end', label: `End of ${ordQ[p]}` }
  if (p === lastPeriod(g.sport)) return { kind: 'end', label: 'End of regulation' }
  return { kind: 'end', label: 'End of OT' }
}

/** The same stoppage in fewer letters, for tight spots (score tiles); the game header keeps the full label */
const SHORT: Record<string, string> = { 'End of regulation': 'End of reg', 'Official timeout': 'Official TO', 'Two-minute warning': '2-min warning', 'Injury timeout': 'Injury TO' }
export const shortLabel = (s: Stoppage) => SHORT[s.label] ?? s.label

/** What a play type or text says about a stoppage, if anything */
export function stopOfPlay(type: string, text: string): StopKind | null {
  const t = `${type} ${text}`
  if (/two[- ]minute warning/i.test(t)) return 'twomin'
  if (/(tv|media)\s*time\s*-?\s*out/i.test(t)) return 'tv'
  if (/official\s*time\s*-?\s*out/i.test(t)) return 'official'
  if (/injury\s*time\s*-?\s*out/i.test(type)) return 'injury'
  if (/time\s*-?\s*out/i.test(type) || /^\s*time\s*-?\s*out\b/i.test(text)) return 'timeout'
  return null
}

const LABEL: Record<Exclude<StopKind, 'half' | 'end' | 'timeout'>, string> = { tv: 'TV timeout', official: 'Official timeout', twomin: 'Two-minute warning', injury: 'Injury timeout', review: 'Review' }

/**
 * The status pill for a live game: a period break first, else a timeout when the newest play is one and the clock has not run since.
 * `plays` (newest first, as the game page has them) wins over the scoreboard's lastPlay; the scoreboard's type is used only while its
 * lastPlay text is still the one on the game (a newer lastPlay from a summary clears it).
 */
export function stoppageOf(g: HubGame, plays?: Pick<Play, 'type' | 'text' | 'team' | 'period' | 'clock'>[]): Stoppage | null {
  if (g.state !== 'in') return null
  const br = periodBreak(g)
  if (br) return br
  const top0 = plays?.[0]
  // the newest play ends the period before ESPN's status says so
  if (top0 && top0.period === g.period && /end (of )?period|^end of (the )?\d|end quarter|end of (1st|2nd|3rd|4th)/i.test(`${top0.type} | ${top0.text}`) && !/game/i.test(`${top0.type} ${top0.text}`))
    return periodBreak({ ...g, status: 'STATUS_END_PERIOD' })
  let kind: StopKind | null = null, side: 'home' | 'away' | undefined
  const top = plays?.[0]
  if (top) {
    kind = stopOfPlay(top.type, top.text)
    side = top.team
    // the clock ran (or a new period began) since the timeout play: the timeout is over even before the next play shows up
    if (kind && (top.period !== g.period || (top.clock && g.clock && clockSec(top.clock) !== clockSec(g.clock)))) kind = null
  } else {
    const s = g.situation
    if (s?.lastPlayType && s.lastPlayTypeOf === (s.lastPlay ?? '')) { kind = stopOfPlay(s.lastPlayType, s.lastPlay ?? ''); side = s.lastPlayTeam }
  }
  if (!kind) return null
  if (kind === 'timeout' && !side) side = sideInText(g, top?.text ?? g.situation?.lastPlay ?? '')
  if (kind === 'timeout') {
    const team = side ? g[side] : undefined
    return team?.abbr ? { kind, label: `Timeout · ${team.abbr}`, side } : { kind, label: 'Timeout' }
  }
  if (kind === 'half' || kind === 'end') return null
  return { kind, label: LABEL[kind] }
}

/** The team a timeout text names: "Timeout #2 by DET at 00:05.", "Timeout Arizona State, clock 00:36", "Heat Full timeout" */
function sideInText(g: HubGame, text: string): 'home' | 'away' | undefined {
  const by = /\bby ([A-Z][A-Z0-9&]{1,4})\b/.exec(text)?.[1]
  if (by) return by === g.home.abbr ? 'home' : by === g.away.abbr ? 'away' : undefined
  const has = (n?: string) => !!n && n.length > 2 && new RegExp(`(^|[^\\w])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w]|$)`, 'i').test(text)
  const h = has(g.home.name) || has(g.home.short), a = has(g.away.name) || has(g.away.short)
  return h && !a ? 'home' : a && !h ? 'away' : undefined
}

/** Timeouts a team can have right now under the rules, to draw the right number of pips.
 *  NFL: 3 a half, 2 in a regular-season overtime. College football: 3 a half, 1 per overtime possession.
 *  NBA: 7 a game, at most 4 in the 4th quarter and 2 after its 3:00 mark, 2 per overtime. */
export function timeoutCap(sport: Sport, period: number, clock: string): number {
  if (sport === 'nfl') return period <= 4 ? 3 : 2
  if (sport === 'cfb') return period <= 4 ? 3 : 1
  if (sport === 'nba') return period <= 3 ? 7 : period === 4 ? (clockSec(clock) <= 180 ? 2 : 4) : 2
  return 0
}

/** Pips per side (left of cap), only on a live game when ESPN sent both teams' timeouts */
export function timeoutPips(g: HubGame): { home: { left: number; cap: number }; away: { left: number; cap: number } } | null {
  const s = g.situation
  if (g.state !== 'in' || typeof s?.homeTimeouts !== 'number' || typeof s?.awayTimeouts !== 'number') return null
  if (!isFootball(g.sport) && g.sport !== 'nba') return null
  const cap = timeoutCap(g.sport, g.period, g.clock)
  if (!cap) return null
  // a count above the rule cap (ESPN not yet applying the late-4th limit) shows as the cap: that is what can be used now
  const one = (n: number) => ({ left: Math.min(n, cap), cap })
  return { home: one(s.homeTimeouts), away: one(s.awayTimeouts) }
}

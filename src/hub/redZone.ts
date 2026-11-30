/**
 * Red zone detection for NFL and CFB from ESPN's live situation only.
 * Never invents a spot: uses isRedZone, yardsToEndzone, and down/distance text.
 * Possession accepts a team id, a { id }, or a core-API { $ref } team, via teamSide.
 */
import { fieldXFromText, teamSide } from './viz'

export type RedZoneSide = 'home' | 'away'

export interface RedZoneSituation {
  isRedZone?: boolean
  redZone?: boolean
  yardsToEndzone?: number
  yardLine?: number
  downDistanceText?: string
  downDistance?: string
  possessionText?: string
  possession?: unknown
}

export interface RedZoneGame {
  sport: string
  state: string
  situation?: RedZoneSituation
  home?: { id?: string; abbr?: string }
  away?: { id?: string; abbr?: string }
}

const isFootball = (s: string) => s === 'nfl' || s === 'cfb'

/** Resolve ESPN possession (id, { id }, or { $ref }) to home/away. Undefined when it cannot be matched to either team. */
export function possessionSide(possession: unknown, homeId?: string, awayId?: string): RedZoneSide | undefined {
  if (possession === 'home' || possession === 'away') return possession
  if (homeId && teamSide(possession, homeId) === 'home') return 'home'
  if (awayId && teamSide(possession, awayId) === 'home') return 'away'
  return undefined
}

/** Yards to the opponent's goal from ESPN fields. Null when the spot cannot be read. */
export function yardsToGoal(
  sit: RedZoneSituation | undefined,
  ctx?: { possession?: RedZoneSide; homeAbbr?: string; awayAbbr?: string },
): number | null {
  if (!sit) return null
  const yte = Number(sit.yardsToEndzone)
  if (Number.isFinite(yte) && yte >= 0 && yte <= 100) return yte
  const text = sit.downDistanceText || sit.downDistance || sit.possessionText
  const poss = ctx?.possession ?? (sit.possession === 'home' || sit.possession === 'away' ? sit.possession : undefined)
  if (!text || !poss || !ctx?.homeAbbr || !ctx?.awayAbbr) return null
  const at = text.includes(' at ') ? text.slice(text.lastIndexOf(' at ') + 4) : text
  const losX = fieldXFromText(at, ctx.homeAbbr, ctx.awayAbbr)
  if (losX === null) return null
  return poss === 'home' ? 100 - losX : losX
}

/** True when ESPN's situation has the ball at or inside the opponent's 20. Does not check whether the game is live. */
export function situationRedZone(
  sit: RedZoneSituation | undefined,
  ctx?: { possession?: RedZoneSide; homeAbbr?: string; awayAbbr?: string },
): boolean {
  if (!sit) return false
  if (sit.isRedZone === true || sit.redZone === true) return true
  const toGoal = yardsToGoal(sit, ctx)
  return toGoal !== null && toGoal <= 20
}

/** Show the indicator only for a live NFL or CFB game with a real situation that is in the red zone. */
export function isLiveRedZone(g: RedZoneGame): boolean {
  if (!isFootball(g.sport) || g.state !== 'in' || !g.situation) return false
  const poss = possessionSide(g.situation.possession, g.home?.id, g.away?.id) ?? (g.situation.possession === 'home' || g.situation.possession === 'away' ? g.situation.possession : undefined)
  return situationRedZone(g.situation, { possession: poss, homeAbbr: g.home?.abbr, awayAbbr: g.away?.abbr })
}

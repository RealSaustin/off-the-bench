import type { Availability, InjuryReport, TeamProfile, UnavailablePlayer } from '../types'

/**
 * One availability answer for a player, shared by the slate, the sim lineups, Research, Trends and the home page.
 *
 * The rule is the one the sim already uses to build a lineup (src/data/espnProfiles.ts, src/live/merge.ts): ESPN Out and Doubtful sit, anyone the
 * build or the live refresh put on the team's unavailable list sits (suspensions, no games this season, an Out the user picked), and Questionable
 * and Probable play and stay flagged. A user's In switch puts a player back in. A player who sits is never an active betting opportunity, but his
 * historical research stays open.
 */
export type AvailLevel = 'out' | 'doubtful' | 'questionable' | 'probable' | 'active'
export interface PlayerAvail {
  level: AvailLevel
  /** Short word for a chip: Out, Doubtful, Questionable, Probable, Suspended, No games this season, Active */
  label: string
  /** True when the sim leaves him out, so no prop, trend or edge should be offered */
  sits: boolean
  /** Where the answer came from */
  source: 'espn' | 'override' | 'build' | 'none'
  detail?: string
}

type TeamLike = Pick<TeamProfile, 'injuries' | 'unavailable'> | undefined | null

const LEVEL: Record<InjuryReport['level'], AvailLevel> = { Out: 'out', Doubtful: 'doubtful', Questionable: 'questionable', Probable: 'probable' }

export function playerAvail(team: TeamLike, playerId: string, override?: Availability | null): PlayerAvail {
  const inj = team?.injuries?.find(i => i.id === playerId)
  const un: UnavailablePlayer | undefined = team?.unavailable?.find(u => u.id === playerId)
  if (override?.mode === 'out' || un?.source === 'override') return { level: 'out', label: 'Out', sits: true, source: 'override', detail: 'Marked out by you' }
  if (override?.mode === 'in') {
    const lv = inj ? LEVEL[inj.level] : 'active'
    return { level: lv, label: inj ? inj.level : 'Active', sits: false, source: 'override', detail: 'Switched In by you' }
  }
  if (inj && (inj.level === 'Out' || inj.level === 'Doubtful')) return { level: LEVEL[inj.level], label: inj.level, sits: true, source: 'espn', detail: inj.comment }
  if (un) return { level: 'out', label: un.status || 'Out', sits: true, source: 'build', detail: un.note }
  if (inj) return { level: LEVEL[inj.level], label: inj.level, sits: false, source: 'espn', detail: inj.comment }
  return { level: 'active', label: 'Active', sits: false, source: 'none' }
}

/** Ids of every player on a team who sits by the rule above */
export function sittingIds(team: TeamLike, overrides: Record<string, Availability | undefined> = {}): Set<string> {
  const ids = new Set<string>([...(team?.injuries ?? []).map(i => i.id), ...(team?.unavailable ?? []).map(u => u.id), ...Object.keys(overrides)])
  const out = new Set<string>()
  for (const id of ids) if (playerAvail(team, id, overrides[id]).sits) out.add(id)
  return out
}

/** A flag worth showing next to a name that plays: Questionable (and Doubtful when switched In). Probable and Active show nothing. */
export const flagOf = (a: PlayerAvail): string | undefined => (a.level === 'questionable' || a.level === 'doubtful' || a.level === 'out' ? a.label : undefined)

/** One line of a live ESPN injury report, reduced to what the home page needs */
export interface ReportLine { level: 'out' | 'doubtful' | 'questionable' | 'probable'; status: string }

/**
 * Baked home page trends checked against the live ESPN report. The trends were built when the site was baked; a player ruled Out or Doubtful
 * since then is dropped, a Questionable one carries the flag. With no live report (ESPN down, college) the baked flags stand.
 */
export function reconcileTrends<T extends { playerId: string; injury?: string }>(trends: T[], report: Map<string, ReportLine> | null | undefined): T[] {
  if (!report) return trends.filter(t => t.injury !== 'Out' && t.injury !== 'Doubtful')
  const out: T[] = []
  for (const t of trends) {
    const r = report.get(t.playerId)
    if (r && (r.level === 'out' || r.level === 'doubtful')) continue
    // A player who left the report since the bake is healthy now
    out.push({ ...t, injury: r ? (r.level === 'questionable' ? 'Questionable' : r.level === 'probable' ? 'Probable' : undefined) : undefined })
  }
  return out
}

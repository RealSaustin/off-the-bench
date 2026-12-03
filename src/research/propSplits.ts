/**
 * Supporting-stat splits for the prop sheet, computed only from real game logs.
 * Never fabricates a row: a split with zero games is omitted, and defense
 * buckets are skipped unless opponent-allowed data covers enough teams.
 */
import { restBefore } from '../propsModel/model'

export interface SplitGame {
  value: number
  home: boolean
  opp: string
  /** YYYYMMDD */
  date: number
  season: number
}

export interface DefBuckets {
  /** Stingiest defenses at this stat (lowest average allowed). */
  top10: string[]
  /** Softest defenses at this stat (highest average allowed). */
  bottom10: string[]
}

export interface PropSplitCtx {
  line: number
  side: 'over' | 'under'
  /** Upcoming opponent abbreviation, when known. */
  opp?: string
  /** Whether the upcoming game is at home. */
  home?: boolean
  /** Full days off before the upcoming game (0 = back-to-back). */
  restDays?: number | null
  curSeason: number
  /** Team game dates (YYYYMMDD), preferred for rest on past games. Falls back to the player's own dates. */
  teamDates?: number[]
  /** Present only when we have enough opponent-allowed data to rank 20+ teams. */
  defBuckets?: DefBuckets | null
  /** Football plays weekly: no rest splits (back-to-back, days off are basketball ideas) */
  football?: boolean
}

export interface PropSplit {
  id: string
  group: string
  label: string
  values: number[]
  /** Games on the selected side (pushes are in n, not in hits). */
  hits: number
  n: number
  avg: number
  /** True when this split is the situation for the upcoming game. */
  applies: boolean
}

const MIN_DEF_OBS = 8
const MIN_DEF_TEAMS = 20

/**
 * Rank opponents by what they have allowed of a stat. Top-10 = lowest allowed
 * (best defenses), bottom-10 = highest allowed. Returns null when there are
 * not at least 20 teams with enough observations — we never invent a ranking.
 */
export function defenseBuckets(
  allowed: { opp: string; value: number }[],
  opts?: { minObs?: number; minTeams?: number },
): DefBuckets | null {
  const minObs = opts?.minObs ?? MIN_DEF_OBS
  const minTeams = opts?.minTeams ?? MIN_DEF_TEAMS
  const by = new Map<string, { sum: number; n: number }>()
  for (const a of allowed) {
    if (!a.opp) continue
    const e = by.get(a.opp) ?? { sum: 0, n: 0 }
    e.sum += a.value
    e.n++
    by.set(a.opp, e)
  }
  const teams = [...by.entries()]
    .filter(([, e]) => e.n >= minObs)
    .map(([opp, e]) => ({ opp, avg: e.sum / e.n }))
  if (teams.length < minTeams) return null
  teams.sort((a, b) => a.avg - b.avg || a.opp.localeCompare(b.opp))
  return {
    top10: teams.slice(0, 10).map(t => t.opp),
    bottom10: teams.slice(-10).map(t => t.opp),
  }
}

function row(id: string, group: string, label: string, games: SplitGame[], ctx: PropSplitCtx, applies: boolean): PropSplit | null {
  if (!games.length) return null
  const values = games.map(g => g.value)
  let hits = 0, sum = 0
  for (const v of values) {
    sum += v
    if (ctx.side === 'over' ? v > ctx.line : v < ctx.line) hits++
  }
  return { id, group, label, values, hits, n: values.length, avg: sum / values.length, applies }
}

/** Build the Outlier-style split list for a selected stat and line. Input games are any order. */
export function buildPropSplits(games: SplitGame[], ctx: PropSplitCtx): PropSplit[] {
  const sorted = [...games].sort((a, b) => a.date - b.date || a.opp.localeCompare(b.opp))
  const out: PropSplit[] = []
  const add = (s: PropSplit | null) => { if (s) out.push(s) }

  if (ctx.opp) {
    add(row('opp', 'Matchup', `vs ${ctx.opp}`, sorted.filter(g => g.opp === ctx.opp), ctx, true))
  }

  const homeKnown = typeof ctx.home === 'boolean'
  add(row('home', 'Venue', 'Home', sorted.filter(g => g.home), ctx, homeKnown && ctx.home === true))
  add(row('away', 'Venue', 'Away', sorted.filter(g => !g.home), ctx, homeKnown && ctx.home === false))

  if (!ctx.football) {
    const dates = (ctx.teamDates && ctx.teamDates.length) ? ctx.teamDates : sorted.map(g => g.date)
    const withRest = sorted.map(g => ({ g, d: restBefore(g.date, dates) }))
    const rest = ctx.restDays
    add(row('b2b', 'Rest', 'Back-to-back', withRest.filter(x => x.d === 0).map(x => x.g), ctx, rest === 0))
    add(row('r1', 'Rest', '1 day rest', withRest.filter(x => x.d === 1).map(x => x.g), ctx, rest === 1))
    add(row('r2', 'Rest', '2+ days rest', withRest.filter(x => x.d !== null && x.d >= 2).map(x => x.g), ctx, rest != null && rest >= 2))
  }

  if (ctx.defBuckets) {
    const top = new Set(ctx.defBuckets.top10)
    const bot = new Set(ctx.defBuckets.bottom10)
    add(row('dtop', 'Defense', 'vs top-10 defenses', sorted.filter(g => top.has(g.opp)), ctx, !!(ctx.opp && top.has(ctx.opp))))
    add(row('dbot', 'Defense', 'vs bottom-10 defenses', sorted.filter(g => bot.has(g.opp)), ctx, !!(ctx.opp && bot.has(ctx.opp))))
  }

  const newest = [...sorted].reverse()
  add(row('l5', 'Recent', 'Last 5', newest.slice(0, 5), ctx, false))
  add(row('l10', 'Recent', 'Last 10', newest.slice(0, 10), ctx, false))
  add(row('season', 'Recent', 'Season', sorted.filter(g => g.season === ctx.curSeason), ctx, false))

  return out
}

/** Group splits in display order, keeping only groups that still have a row. */
export function groupPropSplits(splits: PropSplit[]): { group: string; rows: PropSplit[] }[] {
  const order = ['Matchup', 'Venue', 'Rest', 'Defense', 'Recent']
  const by = new Map<string, PropSplit[]>()
  for (const s of splits) {
    const list = by.get(s.group) ?? []
    list.push(s)
    by.set(s.group, list)
  }
  return order.filter(g => by.has(g)).map(g => ({ group: g, rows: by.get(g)! }))
}

import type { Pmf } from '../../sim/pmf'
import type { PropsCtx } from '../../propsModel/model'
import type { MateSplitRow } from '../../propsModel/context'
import type { RealLine } from '../../odds/realOdds'

/** Sport neutral data for the Prop Analyzer. NBA, NFL and college adapters build these from their own research files and sims. */
export interface AzMarket { id: string; label: string; name: string; step: number; /** sim only market with no game log history (first basket) */ simOnly?: boolean }
export interface AzRow { key: string; ms: number; label: string; opp: string; home: boolean; season: number; v: number; min?: number; date?: number }
export interface AzGame { id: string; label: string; when: string; ms: number }
export type LineSrc = 'book' | 'avg' | 'sim' | 'user' | 'real'
export interface AzPick {
  /** Sim mean and the recent average behind the line, for the disagreement check */
  simMean: number
  avg: number
  /** Set when the sim and the history are far apart: the pick is listed under Check first, not ranked */
  flag?: string
  key: string
  playerId: string
  name: string
  team: string
  teamColor: string
  pos: string
  status?: string
  gameId: string
  opp: string
  home: boolean
  when: string
  headshot?: string
  /** Sport-resolved team logo URL */
  logo?: string
  market: AzMarket
  line: number
  lineSrc: LineSrc
  /** Real market line and book prices for this player and market, when the feed has them */
  real?: RealLine
  side: 'over' | 'under'
  /** Sim probability of the shown side at the shown line */
  simP: number
  /** Hits for the shown side in the last 10, and games counted */
  l10: { hit: number; n: number }
  recent: number[]
  /** Props model chance of the shown side; omitted when the player has too few games */
  propsP?: number
  propsConf?: 'slight' | 'modest' | 'clear' | 'strong'
  /** Hits on the shown side at the shown line, from his own logged games */
  rates?: PickRates
  /** Up to three plain trend badges, each counted from those same games */
  badges?: string[]
}
export interface AzProfileMarket { market: AzMarket; rows: AzRow[]; pmf?: Pmf; /** sim stat id, for the prop recalibration */ calStat?: string; /** for a sim only yes or no market */ simYes?: number; line: number; lineSrc: LineSrc; real?: RealLine }
export interface AzProfile {
  /** League whose prop recalibration applies to the sim chances */
  league?: 'NBA' | 'CBB' | 'NFL' | 'CFB'
  curSeason?: number
  restDays?: number | null
  /** Opponent defense z by market id, history only */
  oppZ?: Record<string, number>
  /** Per market, stingiest (top-10) and softest (bottom-10) defenses. Omitted when we lack enough opponent-allowed data. */
  defBuckets?: Record<string, { top10: string[]; bottom10: string[] }>
  /** YYYYMMDD dates this player's team played, for rest splits. */
  teamDates?: number[]
  playerId: string
  name: string
  team: string
  teamColor: string
  pos: string
  status?: string
  headshot?: string
  opp: string
  home: boolean
  when: string
  seasons: { id: number; label: string }[]
  markets: AzProfileMarket[]
  researchHref(marketId: string, line: number): string
  /** Props model context for a market: teammates ruled out tonight and the opponent (team level) */
  ctxFor?(marketId: string): PropsCtx | undefined
  /** Linemate style with and without teammate rows at the shown line and side */
  mateRowsFor?(marketId: string, line: number, side: 'over' | 'under'): MateSplitRow[]
  /** Plain matchup sentences for Insights */
  notesFor?(marketId: string): string[]
}

export const espnHeadshot = (league: 'nba' | 'nfl' | 'mens-college-basketball' | 'college-football', id: string, w = 96, h = 70) => `https://a.espncdn.com/combiner/i?img=/i/headshots/${league}/players/full/${encodeURIComponent(id)}.png&w=${w}&h=${h}&scale=crop`

/** Line from recent games: the L10 median rounded to the half point, so history alone sits near 50/50 on either side */
export function medianLine(vals: number[]): number {
  if (!vals.length) return 0.5
  const v = [...vals].sort((a, b) => a - b), n = v.length
  const m = n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2
  return Math.max(0.5, Math.floor(m) + 0.5)
}

/** Far apart: more than 35% and more than a clear absolute gap. Usually a minutes, role, team or injury change the log has not caught up with. */
export const disagrees = (simMean: number, avg: number, gap: number) => Math.abs(simMean - avg) > Math.max(gap, 0.35 * Math.max(avg, simMean))

/** Rank by sim chance, alternating overs and unders so one side cannot flood the rail. Flagged picks go last. */
export function rankPicks(picks: AzPick[]): AzPick[] {
  picks = picks.map(p => {
    if (p.flag || p.l10.n < 5) return p
    const h = p.l10.hit / p.l10.n
    return Math.abs(p.simP - h) > 0.4 ? { ...p, flag: `Sim and history disagree: sim ${Math.round(p.simP * 100)}%, his last ${p.l10.n} went ${p.l10.hit}/${p.l10.n}. Check minutes and injuries.` } : p
  })
  const by = (a: AzPick, b: AzPick) => b.simP - a.simP
  const ok = picks.filter(p => !p.flag)
  const ov = ok.filter(p => p.side === 'over').sort(by), un = ok.filter(p => p.side === 'under').sort(by)
  const out: AzPick[] = []
  while (ov.length || un.length) {
    const a = ov[0], b = un[0]
    const first = !b || (a && a.simP >= b.simP) ? ov : un
    out.push(first.shift()!)
    const other = first === ov ? un : ov
    if (other.length) out.push(other.shift()!)
  }
  return [...out, ...picks.filter(p => p.flag).sort(by)]
}

/** A player on a team that has no game on the ranked slate (bye, off day, later day): recent form only, never a posted line */
export interface AzTeamRow {
  playerId: string
  name: string
  pos: string
  headshot?: string
  teamColor: string
  market: AzMarket
  /** His L10 median, labeled as such. Not a sportsbook line. */
  line: number
  recent: number[]
  l5avg: number
  l10avg: number
  seasonAvg: number | null
  l10: { over: number; n: number }
  /** "11/9 vs CHI" */
  last?: string
  href: string
}
export interface AzTeamCard {
  abbr: string
  name: string
  logo?: string
  /** "Bye week", "Next game Sun 11:00 AM vs DET", "No game on this schedule" */
  status: string
  bye: boolean
  players: AzTeamRow[]
  /** Team page when there are no logs */
  teamHref?: string
}

/** Shared helpers for the team lookup cards */
export function teamRowStats(vals: number[], seasonVals: number[]): Pick<AzTeamRow, 'line' | 'l5avg' | 'l10avg' | 'seasonAvg' | 'l10' | 'recent'> {
  const l10 = vals.slice(-10), l5 = vals.slice(-5)
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)
  const line = medianLine(l10)
  return { line, l5avg: avg(l5), l10avg: avg(l10), seasonAvg: seasonVals.length ? avg(seasonVals) : null, l10: { over: l10.filter(v => v > line).length, n: l10.length }, recent: l10 }
}

export interface HitN { hit: number; n: number }
export interface PickRates { l5: HitN; l10: HitN; l20: HitN; h2h: HitN; season: HitN }
export interface RateRow { v: number; opp: string; home: boolean; season: number }

/** L5, L10, L20, head to head and season hit counts on one side of a line, plus trend badges that clear a real bar.
 *  Every number is a count of logged games; nothing is estimated. Rows run oldest to newest. */
export function pickRates(rows: RateRow[], line: number, side: 'over' | 'under', opp: string, home: boolean | null, curSeason: number): { rates: PickRates; badges: string[] } {
  const hitOf = (rs: RateRow[]): HitN => ({ hit: rs.filter(r => (side === 'over' ? r.v > line : r.v < line)).length, n: rs.length })
  const rates: PickRates = {
    l5: hitOf(rows.slice(-5)), l10: hitOf(rows.slice(-10)), l20: hitOf(rows.slice(-20)),
    h2h: opp ? hitOf(rows.filter(r => r.opp === opp)) : { hit: 0, n: 0 },
    season: hitOf(rows.filter(r => r.season === curSeason)),
  }
  const c: { t: string; p: number; w: number }[] = []
  const pct = (h: HitN) => (h.n ? h.hit / h.n : 0)
  if (rates.l10.n >= 5 && pct(rates.l10) >= 0.7) c.push({ t: `Hit ${rates.l10.hit} of last ${rates.l10.n}`, p: pct(rates.l10), w: 3 })
  else if (rates.l5.n >= 5 && rates.l5.hit >= 4) c.push({ t: `Hit ${rates.l5.hit} of last 5`, p: pct(rates.l5), w: 2 })
  if (rates.h2h.n >= 2 && pct(rates.h2h) >= 0.67) c.push({ t: `${rates.h2h.hit}/${rates.h2h.n} vs ${opp}`, p: pct(rates.h2h), w: 2 })
  if (home !== null) {
    const ven = hitOf(rows.filter(r => r.home === home).slice(-10))
    if (ven.n >= 4 && pct(ven) >= 0.7) c.push({ t: `${ven.hit}/${ven.n} ${home ? 'at home' : 'on the road'}`, p: pct(ven), w: 1 })
  }
  if (rates.season.n >= 5 && pct(rates.season) >= 0.7) c.push({ t: `${rates.season.hit}/${rates.season.n} this season`, p: pct(rates.season), w: 1 })
  c.sort((a, b) => b.w - a.w || b.p - a.p)
  return { rates, badges: c.slice(0, 3).map(x => x.t) }
}

export type SortKey = 'sim' | 'l5' | 'l10' | 'h2h' | 'l20' | 'season'
export const SORTS: { id: SortKey; label: string }[] = [{ id: 'sim', label: 'Sim %' }, { id: 'l5', label: 'L5' }, { id: 'l10', label: 'L10' }, { id: 'h2h', label: 'H2H' }, { id: 'l20', label: 'L20' }, { id: 'season', label: 'Season' }]
/** Sim keeps the ranked order (flags last). A hit rate sort puts the highest rate first, games with no sample last, sim breaks ties. */
export function sortPicks(list: AzPick[], key: SortKey): AzPick[] {
  if (key === 'sim') return list
  const r = (p: AzPick) => { const h = p.rates?.[key]; return h && h.n ? h.hit / h.n : -1 }
  return [...list].sort((a, b) => Number(!!a.flag) - Number(!!b.flag) || r(b) - r(a) || (b.rates?.[key]?.n ?? 0) - (a.rates?.[key]?.n ?? 0) || b.simP - a.simP)
}

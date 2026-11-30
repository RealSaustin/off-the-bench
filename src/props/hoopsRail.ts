import { pOver, pmfMean } from '../sim/pmf'
import type { RealLine } from '../odds/realOdds'
import type { GameSummary as SimSummary } from '../sim/summary'
import { shownSideChance } from '../sim/calibration'
import { teamByAbbr } from '../data/nbaTeams'
import { RESEARCH_STATS, type ResearchStat } from '../research/stats'
import type { GameRow, ResearchPlayer } from '../research/types'
import { disagrees, medianLine, espnHeadshot, pickRates, type AzMarket, type AzPick, type LineSrc } from '../components/analyzer/types'
import { oppDefenseZAll, propsPredict, restBefore, ymdET, type PriorGame, type PropsCtx } from '../propsModel/model'

/** Markets the rail ranks, with the recent average a player needs before the market is worth listing for him */
export const HOOPS_RAIL: [string, number][] = [['pts', 8], ['reb', 3.5], ['ast', 2.5], ['3pm', 1], ['pra', 15]]
/** Projected minutes tonight a player needs before the rail ranks him */
export const MIN_MINUTES = 15
export const hoopsMk = (s: ResearchStat): AzMarket => ({ id: s.id, label: s.label, name: s.name, step: s.step })
const whenMemo = new Map<string, string>()
export const whenLabel = (iso: string) => { let v = whenMemo.get(iso); if (v === undefined) { v = new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }); whenMemo.set(iso, v) } return v }
export const hoopsPrior = (rows: GameRow[], st: ResearchStat): PriorGame[] => rows.filter(r => r.min > 0).map(r => ({ value: st.value(r), home: r.home, opp: r.opp, date: r.date, min: r.min, season: r.season }))

/** Opponent defense z per stat, from every logged game (history only) */
export function hoopsDefZ(players: ResearchPlayer[]): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>()
  for (const st of RESEARCH_STATS) {
    const allowed: { opp: string; value: number }[] = []
    for (const pl of players) for (const r of pl.rows) if (r.min > 0) allowed.push({ opp: r.opp, value: st.value(r) })
    out.set(st.id, oppDefenseZAll(allowed))
  }
  return out
}
export function hoopsTeamDates(players: ResearchPlayer[]): Map<string, number[]> {
  const m = new Map<string, number[]>()
  for (const pl of players) for (const r of pl.rows) { const a = m.get(r.team) ?? []; a.push(r.date); m.set(r.team, a) }
  return m
}

export interface HoopsRailGame { id: string; homeId: string; awayId: string; tipoff: string }
export interface HoopsRailInput {
  league: 'NBA' | 'CBB'
  espn: string
  curSeason: number
  players: ResearchPlayer[]
  games: HoopsRailGame[]
  summaryOf(gameId: string): SimSummary | undefined
  /** Projected minutes tonight from the team profile, undefined when he is not in the rotation */
  minutesOf(team: string, playerId: string): number | undefined
  /** A typed or posted line, when there is one; otherwise the L10 median is used */
  lineOf?(gameId: string, playerId: string, statId: string, simStat: string): { line: number; src: LineSrc; real?: RealLine } | null
  statusOf?(team: string, playerId: string): string | undefined
  defZ: Map<string, Map<string, number>>
  teamDates: Map<string, number[]>
  ctxOf?(playerId: string, statId: string, opp: string, team: string): PropsCtx | undefined
}

/** Every rail pick for these games, unranked. The Props page and the daily track record both build Top props with this. */
export function hoopsRailPicks(o: HoopsRailInput): AzPick[] {
  const out: AzPick[] = []
  for (const g of o.games) {
    const sum = o.summaryOf(g.id)
    if (!sum) continue
    for (const p of o.players) {
      if (p.team !== g.homeId && p.team !== g.awayId) continue
      const sp = sum.players.find(x => x.id === p.id)
      // only players in tonight's sim rotation with real minutes
      const mins = o.minutesOf(p.team, p.id)
      if (!sp || mins === undefined || mins < MIN_MINUTES) continue
      const home = p.team === g.homeId, opp = home ? g.awayId : g.homeId
      const played = p.rows.filter(x => x.min > 0)
      for (const [id, minAvg] of HOOPS_RAIL) {
        const st = RESEARCH_STATS.find(x => x.id === id)!
        const vals = played.slice(-10).map(st.value)
        if (vals.length < 3) continue
        const avg = vals.reduce((a, b) => a + b, 0) / vals.length
        if (avg < minAvg) continue
        const pmf = sp.stats[st.sim]
        const given = o.lineOf?.(g.id, p.id, id, st.sim) ?? null
        const line = given?.line ?? medianLine(vals)
        const po = pOver(pmf, line)
        const simMean = pmfMean(pmf)
        const moved = played.slice(-10).find(x => x.team !== p.team)
        const flag = disagrees(simMean, avg, minAvg / 2) ? `Sim and history disagree (sim ${simMean.toFixed(1)}, L10 ${avg.toFixed(1)}). ${moved ? `New team: most of his L10 is with ${moved.team}. ` : ''}Check minutes and injuries.` : undefined
        const push = Number.isInteger(line) ? pOver(pmf, line - 0.5) - po : 0
        const side = po >= 1 - po - push ? 'over' : 'under'
        const l10 = { hit: vals.filter(v => (side === 'over' ? v > line : v < line)).length, n: vals.length }
        const tonight = ymdET(Date.parse(g.tipoff))
        const pred = propsPredict({ league: o.league, market: id, line, home, opp, prior: hoopsPrior(played, st), restDays: restBefore(tonight, o.teamDates.get(p.team) ?? []), oppZ: o.defZ.get(id)?.get(opp) ?? 0, curSeason: o.curSeason, ctx: o.ctxOf?.(p.id, id, opp, p.team) })
        out.push({
          key: `${g.id}.${p.id}.${id}`, playerId: p.id, name: p.name, team: p.team, teamColor: teamByAbbr(p.team)?.color ?? '#3d3d3b', pos: p.pos, status: o.statusOf?.(p.team, p.id),
          gameId: g.id, opp, home, when: whenLabel(g.tipoff), headshot: espnHeadshot(o.espn as 'nba', p.id), market: hoopsMk(st), line, lineSrc: given?.src ?? 'avg', real: given?.real, side, simMean, avg, flag,
          simP: shownSideChance(o.league, st.sim, side, side === 'over' ? po : 1 - po - push, push, l10.hit, l10.n),
          l10, recent: vals,
          propsP: pred.ok ? (side === 'over' ? pred.pOver : pred.pUnder) : undefined,
          propsConf: pred.ok ? pred.confidence : undefined,
          ...pickRates(played.map(x => ({ v: st.value(x), opp: x.opp, home: x.home, season: x.season })), line, side, opp, home, o.curSeason),
        })
      }
    }
  }
  return out
}

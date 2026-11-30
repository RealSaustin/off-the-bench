import { F, FIRST_LEN, RACE_TO } from './consts'
import { pmfFrom, type Pmf } from './pmf'
import { FP_WEIGHTS } from './series'

/** Every per player stat the market grid prices. */
export const PLAYER_STATS = ['PTS', 'REB', 'AST', '3PM', 'STL', 'BLK', 'TOV', 'PRA', 'PR', 'PA', 'RA', 'STK', 'FP', 'MIN', 'PF', 'Q1PTS', 'Q1REB', 'Q1AST', 'H1PTS', 'H1REB', 'H1AST', 'DDC'] as const
export type PlayerStatId = (typeof PLAYER_STATS)[number]
export const STAT_SCALE: Partial<Record<PlayerStatId, number>> = { FP: 10, MIN: 2 }

export type Period = 'G' | 'H1' | 'H2' | 'Q1' | 'Q2' | 'Q3' | 'Q4'
export const PERIODS: Period[] = ['G', 'H1', 'H2', 'Q1', 'Q2', 'Q3', 'Q4']

/** Per simulated game values for one player. Typed arrays, one entry per sim. */
export interface PlayerSimSeries {
  pts: Uint8Array; reb: Uint8Array; ast: Uint8Array; stl: Uint8Array; blk: Uint8Array; tpm: Uint8Array; tov: Uint8Array; pf: Uint8Array
  q1p: Uint8Array; q1r: Uint8Array; q1a: Uint8Array; h1p: Uint8Array; h1r: Uint8Array; h1a: Uint8Array
  min: Float32Array
}
/** Per simulated game values for the game itself. */
export interface GameSeries {
  /** 10 values per sim: home Q1 to Q4 and OT, then away Q1 to Q4 and OT */
  q: Int16Array
  leadChanges: Uint8Array
  maxLeadH: Int16Array; maxLeadA: Int16Array
  /** 3 values per sim, first team to reach 10, 20, 30 */
  race: Int8Array
  /** FIRST_LEN values per sim, indexed by F */
  first: Int8Array
}

export interface PlayerSummary { id: string; team: 0 | 1; stats: Record<PlayerStatId, Pmf> }

/** Compact aggregate of one game's sims. Everything the market grid needs, with no per sim arrays. */
export interface GameSummary {
  n: number
  homeWin: number
  ot: Pmf
  /** home score, away score, total and home margin for the game and each period */
  home: Record<Period, Pmf>; away: Record<Period, Pmf>; total: Record<Period, Pmf>; margin: Record<Period, Pmf>
  leadChanges: Pmf
  maxLeadH: Pmf; maxLeadA: Pmf; maxLeadAny: Pmf
  /** Probability (ties split) that each quarter is the highest scoring one, and the chance of a tie at the top */
  highQuarter: number[]
  highQuarterTie: number
  /** race[k] = [P(home first), P(away first)] for RACE_TO[k] */
  race: [number, number][]
  firstTeam: [number, number]
  tipHome: number
  /** Counts keyed by outcome. Player keys are profile ids, team keys are 0 or 1, method keys are 0, 1, 2. 'none' means it did not happen. */
  first: Record<FirstKind, Record<string, number>>
  /** Share of sims in which the team that wins the opening tip also scores first */
  tipWinnerFirst: number
  /** Fractional counts (ties split) for the top scorer, rebounder and assister of the game */
  top: { pts: Record<string, number>; reb: Record<string, number>; ast: Record<string, number> }
  players: PlayerSummary[]
}
export type FirstKind = 'scorer' | 'scorerTeam' | 'scorerMethod' | 'scorerMethodPlayer' | 'scorerMethodTeam' | 'fg' | 'fgTeam' | 'fgMethod' | 'three' | 'threeTeam' | 'reb' | 'ast' | 'ft'

export function fpOf(pts: number, reb: number, ast: number, stl: number, blk: number, tov: number): number {
  return pts * FP_WEIGHTS.pts + reb * FP_WEIGHTS.reb + ast * FP_WEIGHTS.ast + stl * FP_WEIGHTS.stl + blk * FP_WEIGHTS.blk + tov * FP_WEIGHTS.tov
}

/** Value of one player stat in one sim. Used by the summary and by the same game parlay legs. */
export function playerStatAt(s: PlayerSimSeries, stat: PlayerStatId, i: number): number {
  switch (stat) {
    case 'PTS': return s.pts[i]
    case 'REB': return s.reb[i]
    case 'AST': return s.ast[i]
    case '3PM': return s.tpm[i]
    case 'STL': return s.stl[i]
    case 'BLK': return s.blk[i]
    case 'TOV': return s.tov[i]
    case 'PRA': return s.pts[i] + s.reb[i] + s.ast[i]
    case 'PR': return s.pts[i] + s.reb[i]
    case 'PA': return s.pts[i] + s.ast[i]
    case 'RA': return s.reb[i] + s.ast[i]
    case 'STK': return s.stl[i] + s.blk[i]
    case 'FP': return fpOf(s.pts[i], s.reb[i], s.ast[i], s.stl[i], s.blk[i], s.tov[i])
    case 'MIN': return s.min[i]
    case 'PF': return s.pf[i]
    case 'Q1PTS': return s.q1p[i]
    case 'Q1REB': return s.q1r[i]
    case 'Q1AST': return s.q1a[i]
    case 'H1PTS': return s.h1p[i]
    case 'H1REB': return s.h1r[i]
    case 'H1AST': return s.h1a[i]
    case 'DDC': return (s.pts[i] >= 10 ? 1 : 0) + (s.reb[i] >= 10 ? 1 : 0) + (s.ast[i] >= 10 ? 1 : 0) + (s.stl[i] >= 10 ? 1 : 0) + (s.blk[i] >= 10 ? 1 : 0)
  }
}

/** Points scored in a period by team 0 or 1. Period 'G' is the whole game including overtime. */
export function periodPoints(g: GameSeries, i: number, team: 0 | 1, per: Period): number {
  const o = team * 5, q = g.q
  switch (per) {
    case 'Q1': return q[i * 10 + o]
    case 'Q2': return q[i * 10 + o + 1]
    case 'Q3': return q[i * 10 + o + 2]
    case 'Q4': return q[i * 10 + o + 3]
    case 'H1': return q[i * 10 + o] + q[i * 10 + o + 1]
    case 'H2': return q[i * 10 + o + 2] + q[i * 10 + o + 3]
    default: return q[i * 10 + o] + q[i * 10 + o + 1] + q[i * 10 + o + 2] + q[i * 10 + o + 3] + q[i * 10 + o + 4]
  }
}

function addTo(m: Record<string, number>, k: string, v = 1) { m[k] = (m[k] ?? 0) + v }

export function summarize(args: { n: number; teamOf: Uint8Array; ids: string[]; homeScore: Int16Array; awayScore: Int16Array; ot: Uint8Array; players: PlayerSimSeries[]; g: GameSeries; tipHome: number }): GameSummary {
  const { n, teamOf, ids, homeScore, awayScore, ot, players, g } = args
  const P = ids.length
  const home = {} as Record<Period, Pmf>, away = {} as Record<Period, Pmf>, total = {} as Record<Period, Pmf>, margin = {} as Record<Period, Pmf>
  const tmpH = new Int16Array(n), tmpA = new Int16Array(n), tmpT = new Int16Array(n), tmpM = new Int16Array(n)
  for (const per of PERIODS) {
    for (let i = 0; i < n; i++) { const h = periodPoints(g, i, 0, per), a = periodPoints(g, i, 1, per); tmpH[i] = h; tmpA[i] = a; tmpT[i] = h + a; tmpM[i] = h - a }
    home[per] = pmfFrom(tmpH); away[per] = pmfFrom(tmpA); total[per] = pmfFrom(tmpT); margin[per] = pmfFrom(tmpM)
  }
  let homeWin = 0
  const hq = [0, 0, 0, 0]
  let hqTie = 0
  const race: [number, number][] = RACE_TO.map(() => [0, 0])
  const firstTeam: [number, number] = [0, 0]
  let tipFirst = 0
  const first = { scorer: {}, scorerTeam: {}, scorerMethod: {}, scorerMethodPlayer: {}, scorerMethodTeam: {}, fg: {}, fgTeam: {}, fgMethod: {}, three: {}, threeTeam: {}, reb: {}, ast: {}, ft: {} } as GameSummary['first']
  const top = { pts: {} as Record<string, number>, reb: {} as Record<string, number>, ast: {} as Record<string, number> }
  const mLead = new Int16Array(n)
  const idOf = (k: number) => (k < 0 ? 'none' : ids[k])
  const topOf = (stat: 'pts' | 'reb' | 'ast', i: number, into: Record<string, number>) => {
    let best = -1, cnt = 0
    for (let p = 0; p < P; p++) { const v = players[p][stat][i]; if (v > best) { best = v; cnt = 1 } else if (v === best) cnt++ }
    for (let p = 0; p < P; p++) if (players[p][stat][i] === best) addTo(into, ids[p], 1 / cnt)
  }
  for (let i = 0; i < n; i++) {
    if (homeScore[i] > awayScore[i]) homeWin++
    const qs = [0, 1, 2, 3].map(k => g.q[i * 10 + k] + g.q[i * 10 + 5 + k])
    const mx = Math.max(...qs)
    const ties = qs.filter(v => v === mx).length
    for (let k = 0; k < 4; k++) if (qs[k] === mx) hq[k] += 1 / ties
    if (ties > 1) hqTie++
    for (let k = 0; k < 3; k++) { const r = g.race[i * 3 + k]; if (r >= 0) race[k][r]++ }
    const f = g.first
    const o = i * FIRST_LEN
    const ft = f[o + F.TEAM]; if (ft >= 0) firstTeam[ft]++
    if (ft === f[o + F.TIP]) tipFirst++
    const sc = f[o + F.SCORER], meth = f[o + F.SCORER_METHOD], st = f[o + F.SCORER_TEAM]
    addTo(first.scorer, idOf(sc)); addTo(first.scorerTeam, String(st)); addTo(first.scorerMethod, String(meth))
    addTo(first.scorerMethodPlayer, `${idOf(sc)}|${meth}`); addTo(first.scorerMethodTeam, `${st}|${meth}`)
    addTo(first.fg, idOf(f[o + F.FG])); addTo(first.fgTeam, String(f[o + F.FG_TEAM])); addTo(first.fgMethod, String(f[o + F.FG_METHOD]))
    addTo(first.three, idOf(f[o + F.THREE])); addTo(first.threeTeam, String(f[o + F.THREE_TEAM]))
    addTo(first.reb, idOf(f[o + F.REB])); addTo(first.ast, idOf(f[o + F.AST])); addTo(first.ft, idOf(f[o + F.FT]))
    topOf('pts', i, top.pts); topOf('reb', i, top.reb); topOf('ast', i, top.ast)
    mLead[i] = Math.max(g.maxLeadH[i], g.maxLeadA[i])
  }
  const stats: PlayerSummary[] = []
  const buf = new Float32Array(n)
  for (let p = 0; p < P; p++) {
    const rec = {} as Record<PlayerStatId, Pmf>
    for (const st of PLAYER_STATS) {
      for (let i = 0; i < n; i++) buf[i] = playerStatAt(players[p], st, i)
      rec[st] = pmfFrom(buf, STAT_SCALE[st] ?? 1)
    }
    stats.push({ id: ids[p], team: teamOf[p] as 0 | 1, stats: rec })
  }
  return {
    n, homeWin: homeWin / n, ot: pmfFrom(ot), home, away, total, margin,
    leadChanges: pmfFrom(g.leadChanges), maxLeadH: pmfFrom(g.maxLeadH), maxLeadA: pmfFrom(g.maxLeadA), maxLeadAny: pmfFrom(mLead),
    highQuarter: hq.map(v => v / n), highQuarterTie: hqTie / n, race, firstTeam, tipHome: args.tipHome, tipWinnerFirst: tipFirst / n, first, top, players: stats,
  }
}

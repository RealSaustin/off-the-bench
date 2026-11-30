import { FP_WEIGHTS } from '../sim/series'
import type { PlayerStatId } from '../sim/summary'
import type { GameRow } from './types'

export type ResearchStatId = 'pts' | 'reb' | 'ast' | '3pm' | 'pra' | 'pr' | 'pa' | 'ra' | 'stl' | 'blk' | 'to' | 'fp'

export interface ResearchStat {
  id: ResearchStatId
  label: string
  name: string
  /** The sim's stat id for the same thing, so the sim probability can sit beside the history */
  sim: PlayerStatId
  value(r: GameRow): number
  /** Step for the line buttons */
  step: number
}

const r1 = (n: number) => Math.round(n * 10) / 10

export const RESEARCH_STATS: ResearchStat[] = [
  { id: 'pts', label: 'PTS', name: 'Points', sim: 'PTS', value: r => r.pts, step: 0.5 },
  { id: 'reb', label: 'REB', name: 'Rebounds', sim: 'REB', value: r => r.reb, step: 0.5 },
  { id: 'ast', label: 'AST', name: 'Assists', sim: 'AST', value: r => r.ast, step: 0.5 },
  { id: '3pm', label: '3PM', name: 'Three pointers made', sim: '3PM', value: r => r.tpm, step: 0.5 },
  { id: 'pra', label: 'PRA', name: 'Points + rebounds + assists', sim: 'PRA', value: r => r.pts + r.reb + r.ast, step: 0.5 },
  { id: 'pr', label: 'P+R', name: 'Points + rebounds', sim: 'PR', value: r => r.pts + r.reb, step: 0.5 },
  { id: 'pa', label: 'P+A', name: 'Points + assists', sim: 'PA', value: r => r.pts + r.ast, step: 0.5 },
  { id: 'ra', label: 'R+A', name: 'Rebounds + assists', sim: 'RA', value: r => r.reb + r.ast, step: 0.5 },
  { id: 'stl', label: 'STL', name: 'Steals', sim: 'STL', value: r => r.stl, step: 0.5 },
  { id: 'blk', label: 'BLK', name: 'Blocks', sim: 'BLK', value: r => r.blk, step: 0.5 },
  { id: 'to', label: 'TO', name: 'Turnovers', sim: 'TOV', value: r => r.tov, step: 0.5 },
  { id: 'fp', label: 'Fantasy', name: 'Fantasy score (PrizePicks style weights)', sim: 'FP', value: r => r1(r.pts * FP_WEIGHTS.pts + r.reb * FP_WEIGHTS.reb + r.ast * FP_WEIGHTS.ast + r.stl * FP_WEIGHTS.stl + r.blk * FP_WEIGHTS.blk + r.tov * FP_WEIGHTS.tov), step: 0.5 },
]

export const statById = (id: string | null | undefined): ResearchStat => RESEARCH_STATS.find(s => s.id === (id ?? '').toLowerCase()) ?? RESEARCH_STATS[0]
export const researchStatFromSim = (sim: string): ResearchStat | undefined => RESEARCH_STATS.find(s => s.sim === sim)

/** Usage proxy: shot attempts, free throw trips and turnovers per 36 minutes. It is a box score stand in for usage rate, not ESPN's usage figure. */
export function usageProxy(r: GameRow): number {
  return r.min > 0 ? ((r.fga + 0.44 * r.fta + r.tov) / r.min) * 36 : 0
}

/** Half point line near the middle of a list of values, used when there is no sim to start from. */
export function suggestLine(values: number[]): number {
  if (!values.length) return 0.5
  const avg = values.reduce((a, b) => a + b, 0) / values.length
  return Math.max(0.5, Math.floor(avg) + 0.5)
}

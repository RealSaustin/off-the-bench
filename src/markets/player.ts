import { isCbb } from '../league'
import type { Pmf } from '../sim/pmf'
import { pAtLeast, pmfMean, pmfQuantile } from '../sim/pmf'
import type { PlayerStatId } from '../sim/summary'

/** Grid stats shown as filter chips, in the order a bettor expects. */
export const GRID_STATS: PlayerStatId[] = ['PTS', 'REB', 'AST', '3PM', 'PRA', 'PR', 'PA', 'RA', 'STL', 'BLK', 'STK', 'TOV', 'FP', 'MIN', 'Q1PTS', 'Q1REB', 'Q1AST', 'H1PTS', 'H1REB', 'H1AST']
/** College has no quarters, so its grid drops the 1Q props */
export const gridStats = (): PlayerStatId[] => (isCbb() ? GRID_STATS.filter(k => !k.startsWith('Q1')) : GRID_STATS)

export const STAT_NAME: Record<string, string> = {
  PTS: 'Points', REB: 'Rebounds', AST: 'Assists', '3PM': 'Threes made', STL: 'Steals', BLK: 'Blocks', TOV: 'Turnovers', PRA: 'Pts + Reb + Ast', PR: 'Pts + Reb', PA: 'Pts + Ast', RA: 'Reb + Ast',
  STK: 'Stocks (Stl + Blk)', FP: 'Fantasy score', MIN: 'Minutes', PF: 'Fouls', Q1PTS: '1Q points', Q1REB: '1Q rebounds', Q1AST: '1Q assists', H1PTS: '1H points', H1REB: '1H rebounds', H1AST: '1H assists', DDC: 'Categories with 10+',
}
export const STAT_SHORT: Record<string, string> = { ...STAT_NAME, '3PM': '3PM', PRA: 'PRA', PR: 'P+R', PA: 'P+A', RA: 'R+A', STK: 'STK', FP: 'FP', MIN: 'MIN', Q1PTS: '1Q PTS', Q1REB: '1Q REB', Q1AST: '1Q AST', H1PTS: '1H PTS', H1REB: '1H REB', H1AST: '1H AST', PTS: 'PTS', REB: 'REB', AST: 'AST', STL: 'STL', BLK: 'BLK', TOV: 'TOV' }

/** Milestone ladders (X or more) per stat. */
export const MILESTONES: Partial<Record<PlayerStatId, number[]>> = {
  PTS: [10, 15, 20, 25, 30, 35, 40], REB: [4, 6, 8, 10, 12, 14], AST: [3, 5, 7, 9, 11], '3PM': [1, 2, 3, 4, 5, 6], STL: [1, 2, 3], BLK: [1, 2, 3], PRA: [20, 25, 30, 35, 40, 45, 50], FP: [30, 40, 50, 60],
}

export interface Splits { mean: number; median: number; p10: number; p90: number }
export function splits(p: Pmf): Splits { return { mean: pmfMean(p), median: pmfQuantile(p, 0.5), p10: pmfQuantile(p, 0.1), p90: pmfQuantile(p, 0.9) } }

/** Double double, triple double and fouled out chances, straight from the category count and foul tables. */
export function special(stats: Record<PlayerStatId, Pmf>): { dd: number; td: number; foulOut: number } {
  return { dd: pAtLeast(stats.DDC, 2), td: pAtLeast(stats.DDC, 3), foulOut: pAtLeast(stats.PF, 6) }
}

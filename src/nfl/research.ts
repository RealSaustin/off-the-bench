import type { NflStatId } from './summary'

export interface GlRow { id: string; week: number; date: string; opp: string; home: boolean; season: number; stats: Record<string, number> }
export interface ResPlayer { id: string; name: string; pos: string; team: string; opp: string; gameId: string; rows: GlRow[] }
export interface ResFile { builtAt: number; season: number; week: number; source: string; players: ResPlayer[] }

export interface RStat { id: string; label: string; pos: string[]; value(r: GlRow): number; sim: NflStatId | null; step: number }
const DEFP = ['DL', 'LB', 'CB', 'S']
const g = (r: GlRow, k: string) => r.stats[k] ?? 0
/** What ESPN game logs can answer. Stats the logs do not carry (first touchdown, passes by coverage) are simulation only. */
export const R_STATS: RStat[] = [
  { id: 'pyds', label: 'Passing yards', pos: ['QB'], value: r => g(r, 'passingYards'), sim: 'pyds', step: 5 },
  { id: 'cmp', label: 'Completions', pos: ['QB'], value: r => g(r, 'completions'), sim: 'cmp', step: 1 },
  { id: 'att', label: 'Pass attempts', pos: ['QB'], value: r => g(r, 'passingAttempts'), sim: 'att', step: 1 },
  { id: 'ptd', label: 'Passing TDs', pos: ['QB'], value: r => g(r, 'passingTouchdowns'), sim: 'ptd', step: 1 },
  { id: 'int', label: 'Interceptions', pos: ['QB'], value: r => g(r, 'interceptions'), sim: 'int', step: 1 },
  { id: 'ryds', label: 'Rushing yards', pos: ['QB', 'RB', 'WR', 'TE'], value: r => g(r, 'rushingYards'), sim: 'ryds', step: 5 },
  { id: 'ratt', label: 'Rushing attempts', pos: ['RB', 'QB'], value: r => g(r, 'rushingAttempts'), sim: 'ratt', step: 1 },
  { id: 'lrush', label: 'Longest rush', pos: ['RB', 'QB'], value: r => g(r, 'longRushing'), sim: 'lrush', step: 2 },
  { id: 'rec', label: 'Receptions', pos: ['WR', 'TE', 'RB'], value: r => g(r, 'receptions'), sim: 'rec', step: 1 },
  { id: 'ryd', label: 'Receiving yards', pos: ['WR', 'TE', 'RB'], value: r => g(r, 'receivingYards'), sim: 'ryd', step: 5 },
  { id: 'lrec', label: 'Longest reception', pos: ['WR', 'TE', 'RB'], value: r => g(r, 'longReception'), sim: 'lrec', step: 2 },
  { id: 'tgt', label: 'Targets', pos: ['WR', 'TE', 'RB'], value: r => g(r, 'receivingTargets'), sim: 'tgt', step: 1 },
  { id: 'scrim', label: 'Rush plus receiving yards', pos: ['RB'], value: r => g(r, 'rushingYards') + g(r, 'receivingYards'), sim: 'scrim', step: 5 },
  { id: 'tds', label: 'Touchdowns (rush + rec)', pos: ['QB', 'RB', 'WR', 'TE'], value: r => g(r, 'rushingTouchdowns') + g(r, 'receivingTouchdowns'), sim: 'tds', step: 1 },
  { id: 'dtk', label: 'Tackles plus assists', pos: DEFP, value: r => g(r, 'totalTackles'), sim: 'dtk', step: 1 },
  { id: 'dsol', label: 'Solo tackles', pos: DEFP, value: r => g(r, 'soloTackles'), sim: 'dsol', step: 1 },
  { id: 'dsk', label: 'Sacks', pos: DEFP, value: r => g(r, 'sacks'), sim: 'dsk', step: 1 },
  { id: 'dtfl', label: 'Tackles for loss', pos: DEFP, value: r => g(r, 'stuffs'), sim: 'dtfl', step: 1 },
  { id: 'dint', label: 'Interceptions', pos: DEFP, value: r => g(r, 'interceptions'), sim: 'dint', step: 1 },
  { id: 'dpd', label: 'Passes defended', pos: DEFP, value: r => g(r, 'passesDefended'), sim: 'dpd', step: 1 },
  { id: 'kpts', label: 'Kicker points', pos: ['K'], value: r => g(r, 'totalKickingPoints'), sim: 'kpts', step: 1 },
]
export const statsFor = (pos: string) => R_STATS.filter(s => s.pos.includes(pos))
export const primaryStat = (pos: string) => ({ QB: 'pyds', RB: 'ryds', WR: 'ryd', TE: 'ryd', K: 'kpts', DL: 'dsk', LB: 'dtk', CB: 'dpd', S: 'dtk' } as Record<string, string>)[pos] ?? 'ryd'

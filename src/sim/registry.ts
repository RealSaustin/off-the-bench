import type { League } from '../types'

/**
 * League engine registry. NBA is implemented. NFL is a stub so the UI, types and data layer
 * already carry a league field and stat keys (PASS_YDS, RUSH_YDS, REC, ...), and adding an engine is one file.
 *
 * To add NFL: write src/sim/nflEngine.ts exporting `playNflGame(ctx, rng, state, log?)` and `simulateManyNfl(...)` that return
 * the same SimResult shape (per player series keyed by stat), then flip `implemented` below and teach `statSeries` the NFL keys.
 */
export interface LeagueEngine {
  league: League
  implemented: boolean
  label: string
  note: string
}

export const ENGINES: Record<League, LeagueEngine> = {
  NBA: { league: 'NBA', implemented: true, label: 'NBA possession simulator', note: 'Possession based Monte Carlo.' },
  CBB: { league: 'CBB', implemented: true, label: 'College basketball possession simulator', note: 'Same possession engine with NCAA rules.' },
  NFL: { league: 'NFL', implemented: false, label: 'NFL drive simulator', note: 'NFL engine not implemented in v1.' },
}

export function requireEngine(league: League): LeagueEngine {
  const e = ENGINES[league]
  if (!e.implemented) throw new Error(e.note)
  return e
}

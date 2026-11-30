import { devig } from '../lib/odds'
import type { NflOdds } from './bundle'

/**
 * Sim against the DraftKings line ESPN carries. On 2025 and 2026 weeks 1 to 8 (242 games, scripts/nflfix/eval.mjs) the closing line beat the raw
 * sim on Brier score and log loss, and in games where the two were far apart the line was right far more often (Brier 0.16 to 0.21 for the line
 * against 0.23 to 0.25 for the sim). So a big gap reads as "the sim is missing news", not as an edge: such games get a neutral tag, and the fair
 * price shown is a 50/50 blend (in log odds) of the sim and the line, which scored better than the raw sim in both seasons. The raw sim stays visible.
 */
export const FAR_PP = 0.12
export const FAR_PTS = 4
export interface MarketCheck {
  /** DK no vig home win chance */
  mkt: number
  /** Sim minus market, home side */
  gap: number
  /** Sim spread (home, negative favored) minus the DK spread */
  spreadGap: number | null
  far: boolean
  /** The home win chance to price: the raw sim when close, the blend when far */
  shown: number
  blended: number
}
const lg = (p: number) => Math.log(p / (1 - p)), ex = (x: number) => 1 / (1 + Math.exp(-x))
export function marketCheck(simHome: number | undefined, simSpreadHome: number | null, odds: NflOdds | null | undefined): MarketCheck | null {
  if (simHome === undefined || !odds || odds.mlHome === undefined || odds.mlAway === undefined || odds.mlHome === null || odds.mlAway === null) return null
  const mkt = devig(odds.mlHome, odds.mlAway)[0]
  const gap = simHome - mkt
  const spreadGap = simSpreadHome === null ? null : simSpreadHome - odds.spreadHome
  const far = Math.abs(gap) > FAR_PP || (spreadGap !== null && Math.abs(spreadGap) > FAR_PTS)
  const p = Math.min(0.995, Math.max(0.005, simHome))
  const blended = ex(0.5 * lg(p) + 0.5 * lg(Math.min(0.995, Math.max(0.005, mkt))))
  return { mkt, gap, spreadGap, far, shown: far ? blended : simHome, blended }
}

import { pAtLeast, pBetween, pEq, pOver, pmfMax, pmfMin, type Pmf } from '../sim/pmf'
import type { GameSummary, Period } from '../sim/summary'

export interface Pick3 { home: number; away: number; tie: number }
/** Who wins a period. Whole game has no tie because overtime settles it. */
export function periodWinner(s: GameSummary, per: Period): Pick3 {
  const m = s.margin[per]
  const tie = pEq(m, 0)
  const home = pAtLeast(m, 1)
  return { home, tie, away: 1 - home - tie }
}

/** Margin of victory ranges, winning team perspective. */
export const MARGIN_BUCKETS: [number, number][] = [[1, 5], [6, 10], [11, 15], [16, 20], [21, 25], [26, 99]]
export function marginBuckets(s: GameSummary): { lo: number; hi: number; home: number; away: number }[] {
  const m = s.margin.G
  return MARGIN_BUCKETS.map(([lo, hi]) => ({ lo, hi, home: pBetween(m, lo, hi), away: pBetween(m, -hi, -lo) }))
}

/** P(home covers) when the home spread is `spread` (negative = favourite). A tie on the number is split. */
export const homeCover = (s: GameSummary, per: Period, spread: number) => pOver(s.margin[per], -spread)

/** A team side bundle for convenience. */
export function teamPmf(s: GameSummary, team: 0 | 1, per: Period): Pmf { return team === 0 ? s.home[per] : s.away[per] }

export const PERIOD_LABEL: Record<Period, string> = { G: 'Full game', H1: '1st half', H2: '2nd half', Q1: '1st quarter', Q2: '2nd quarter', Q3: '3rd quarter', Q4: '4th quarter' }

export function range(p: Pmf): [number, number] { return [pmfMin(p), pmfMax(p)] }

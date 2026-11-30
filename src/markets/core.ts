import { pAtLeast, pEq, pOver, pmfQuantile, type Pmf } from '../sim/pmf'
import { probToAmerican } from '../lib/odds'
import { calibrateOU } from '../sim/calibration'
import { isCbb } from '../league'
import { outcome, type Outcome } from '../lib/ev'

/** Fair American odds for a probability, as text. A model estimate with no vig. */
export function fair(p: number): string {
  if (!(p > 0)) return 'n/a'
  if (p >= 0.995) return '-20000'
  const o = probToAmerican(p)
  return o > 0 ? `+${o}` : `${o}`
}
export const fairNum = (p: number) => probToAmerican(p)
export const pctText = (p: number, d = 1) => `${(p * 100).toFixed(d)}%`
export const sgn = (v: number, d = 1) => `${v > 0 ? '+' : ''}${v.toFixed(d)}`

/**
 * Over, under and push at one line. On a whole number line a tie is a push: the stake comes back, so it is neither side. over + under + push = 1.
 * Over and under carry the validated prop recalibration (src/sim/calibration.ts) when a stat is passed; the push chance is kept as simulated.
 */
export interface OU { line: number; over: number; under: number; push: number }
export function ouAt(p: Pmf, line: number, stat?: string): OU {
  const whole = p.scale === 1 && Number.isInteger(line)
  const push = whole ? pEq(p, line) : 0
  // pOver splits a tie evenly, so take half the push back out to get the strict over chance
  const r = calibrateOU(isCbb() ? 'CBB' : 'NBA', stat, Math.max(0, pOver(p, line) - push / 2), push)
  return { line, over: r.over, under: r.under, push }
}

/** Win, push and loss for "value lands above the line" on a sim distribution, uncalibrated (team markets). A whole number line pushes on a tie. */
export function pmfOutcome(p: Pmf, line: number): Outcome {
  const push = Number.isInteger(line) ? pEq(p, line) : 0
  return outcome(pOver(p, line) - push / 2, push)
}
/** Fair American odds for one side when a push returns the stake: the no vig price of that side among decided bets */
export const fairPush = (win: number, push: number) => fair(push > 0 ? win / Math.max(1e-9, 1 - push) : win)

/** The half point line where over is closest to a coin flip. Used as the starting line when no book line exists. */
export function defaultLine(p: Pmf): number {
  if (!p.n) return 0.5
  const med = pmfQuantile(p, 0.5)
  let best = Math.floor(med) + 0.5, bd = 9
  for (let l = Math.floor(med) - 1.5; l <= med + 2; l += 1) {
    const d = Math.abs(pOver(p, l) - 0.5)
    if (d < bd) { bd = d; best = l }
  }
  return Math.max(0.5, best)
}

/** A run of lines around the middle of the distribution for the ladder view. */
export function ladder(p: Pmf, center: number, step: number, count = 9, stat?: string): OU[] {
  const out: OU[] = []
  const half = Math.floor(count / 2)
  for (let k = -half; k <= half; k++) out.push(ouAt(p, +(center + k * step).toFixed(2), stat))
  return out
}

/** Break even win rates for common DFS entry types. DFS lines are flat priced, so edge is measured against one of these. */
export const BREAK_EVENS = [
  { key: 'flat', label: '50% (coin flip)', value: 0.5 },
  { key: 'flex5', label: '54.3% (5 pick flex)', value: 0.543 },
  { key: 'power2', label: '57.7% (2 pick power)', value: 0.577 },
] as const

export interface Eval { side: 'Over' | 'Under'; p: number; over: number; under: number; push: number }
export function evalLine(p: Pmf, line: number, stat?: string): Eval {
  const o = ouAt(p, line, stat)
  return o.over >= o.under ? { side: 'Over', p: o.over, over: o.over, under: o.under, push: o.push } : { side: 'Under', p: o.under, over: o.over, under: o.under, push: o.push }
}

export { pAtLeast, pEq, pOver }

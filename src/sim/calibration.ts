import cal from './calibration.json'
import { isCbb } from '../league'

/**
 * Calibration layer. The maps below were fit by scripts/backtest/calib.ts on 2,442 games of real box scores (2024-25 and 2025-26 seasons plus the
 * first 53 games of 2026-27) and each one was checked out of sample: fit on one season, scored on the other. Only maps that improved the
 * held out season in both directions are applied. Game win, margin and total maps were tested and rejected, because they gained nothing out of sample.
 */
export const CALIBRATION = cal

const logit = (p: number) => { const q = Math.min(1 - 1e-4, Math.max(1e-4, p)); return Math.log(q / (1 - q)) }
const sig = (x: number) => 1 / (1 + Math.exp(-x))

export type PropLeague = 'NBA' | 'CBB' | 'NFL' | 'CFB'
const SLOPES = (cal as unknown as { props: Record<PropLeague, Record<string, number>> }).props

/**
 * Player prop recalibration. The sim's spread of outcomes matches real games when the line comes from the sim itself, but at a line set somewhere
 * else (a book line, or the median of a player's last 10 games) the sim was far too sure of itself: in the NBA backtest a stated 84% at the L10
 * median hit 68%. That line carries information the sim lacks. Each market gets a logit slope fit at those lines (scripts/backtest/calib2.ts for
 * NBA and college, scripts/nfl-calib.ts for NFL) and checked on a held out season or half: shown chance = sigmoid(a * logit(sim chance)).
 * Slope only, so 50% stays 50% and the lean never flips side. Stats with no validated slope pass through unchanged.
 */
export function propSlope(league: PropLeague, stat: string | null | undefined): number {
  return (stat && SLOPES[league]?.[stat]) || 1
}

/** Stats with a validated over/under recalibration (NBA) */
export const CALIBRATED_STATS = Object.keys(SLOPES.NBA)

/** Recalibrated chance of going over a line. league defaults to the basketball league that is active (NBA or college). */
export function calibrateOver(stat: string | null | undefined, p: number, league?: PropLeague): number {
  const a = propSlope(league ?? (isCbb() ? 'CBB' : 'NBA'), stat)
  return a === 1 ? p : sig(a * logit(p))
}

/** Over, under and push at one line, recalibrated. The push chance is kept, and over and under are shrunk toward an even split of the rest. */
export function calibrateOU(league: PropLeague, stat: string | null | undefined, over: number, push = 0): { over: number; under: number; push: number } {
  const a = propSlope(league, stat), rest = Math.max(1e-9, 1 - push)
  if (a === 1) return { over, under: Math.max(0, rest - over), push }
  const q = sig(a * logit(Math.min(1, Math.max(0, over / rest))))
  return { over: q * rest, under: (1 - q) * rest, push }
}

/** A chance for one side (over or under) of a line, recalibrated. Pass the push chance on whole number lines. */
export function calibrateSide(league: PropLeague, stat: string | null | undefined, side: 'over' | 'under', p: number, push = 0): number {
  const r = calibrateOU(league, stat, side === 'over' ? p : Math.max(0, 1 - push - p), push)
  return side === 'over' ? r.over : r.under
}

/**
 * After the validated logit slope, pull a stated chance toward this player's own hit rate at the same line.
 * Credibility k = 10: with 10 recent games it is a 50/50 blend. A display cap then keeps a routine prop out of the
 * 95%+ range unless the player's own recent games also landed that way often (at least 8 games and an 85% hit rate
 * on the same side). The slope itself was checked on a held-out season. This second shrink is a per-player regularizer.
 * Walk-forward on logged box scores (see calibration.test.ts) shows the L10-median line hits near 50% on the next game,
 * so a raw 90%+ at that default line is almost never earned.
 */
export const HISTORY_K = 10
export const DISPLAY_CAP = 0.92
export const DISPLAY_FLOOR = 0.08

export function blendWithHistory(p: number, hits: number, n: number, k = HISTORY_K): number {
  const raw = Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0.5
  const h = n > 0 ? Math.min(n, Math.max(0, hits)) / n : 0.5
  const blended = n > 0 ? (n / (n + k)) * h + (k / (n + k)) * raw : raw
  const highOk = n >= 8 && h >= 0.85 && blended >= 0.85
  const lowOk = n >= 8 && h <= 0.15 && blended <= 0.15
  if (highOk) return Math.min(0.97, blended)
  if (lowOk) return Math.max(0.03, blended)
  return Math.min(DISPLAY_CAP, Math.max(DISPLAY_FLOOR, blended))
}

/** Calibrated, history-shrunk chance of one side. Use this for every displayed prop probability. */
export function shownSideChance(league: PropLeague, stat: string | null | undefined, side: 'over' | 'under', p: number, push: number, hits: number, n: number): number {
  return blendWithHistory(calibrateSide(league, stat, side, p, push), hits, n)
}

/** The L10 (or last n) median, same rule the analyzer uses, for walk-forward checks. */
export function medianHalf(vals: number[]): number {
  if (!vals.length) return 0.5
  const v = [...vals].sort((a, b) => a - b), m = v.length
  const mid = m % 2 ? v[(m - 1) / 2] : (v[m / 2 - 1] + v[m / 2]) / 2
  return Math.max(0.5, Math.floor(mid) + 0.5)
}

/** Out-of-sample hit rate of "over the previous 10-game median" on the next game. Near 50% means that line is not a genuine edge. */
export function walkForwardMedianHit(vals: number[], window = 10): { hits: number; n: number; rate: number } {
  let hits = 0, n = 0
  for (let i = window; i < vals.length; i++) {
    const line = medianHalf(vals.slice(i - window, i))
    if (vals[i] === line) continue
    n++
    if (vals[i] > line) hits++
  }
  return { hits, n, rate: n ? hits / n : 0 }
}


/**
 * First scorer mixture. The raw sim is too confident about who takes the first shot (log loss 2.99 to 3.0 with a probability floor, no better than
 * a uniform guess over 20 players). Mixing it with a minutes squared share of the roster, and holding some mass back for players outside the
 * modeled rotation, scored 2.89 and 2.88 on held out seasons.
 * Returns the blended probability for each entry, plus the mass held for everyone else.
 */
export function blendFirst(sim: number[], minutes: number[]): { p: number[]; other: number } {
  const { lam, d, eps, g } = cal.first
  const sp = sim.reduce((t, v) => t + Math.pow(Math.max(v, 1e-6), g), 0) || 1
  const w = minutes.map(m => Math.pow(Math.max(m, 1), d))
  const sw = w.reduce((t, v) => t + v, 0) || 1
  return { p: sim.map((v, i) => (1 - eps) * ((1 - lam) * Math.pow(Math.max(v, 1e-6), g) / sp + lam * w[i] / sw)), other: eps }
}

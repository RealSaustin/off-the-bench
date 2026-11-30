import type { StatKey } from '../types'
import type { SimResult } from './engine'

/** PrizePicks NBA fantasy score weights as commonly published. Verify in the PrizePicks app before relying on FP props. */
export const FP_WEIGHTS = { pts: 1, reb: 1.2, ast: 1.5, stl: 3, blk: 3, tov: -1 }

/** Per game values of a stat for one player across all sims. */
export function statSeries(res: SimResult, playerId: string, stat: StatKey): Float32Array | null {
  const s = res.players[playerId]
  if (!s) return null
  const n = res.n
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    switch (stat) {
      case 'PTS': out[i] = s.pts[i]; break
      case 'REB': out[i] = s.reb[i]; break
      case 'AST': out[i] = s.ast[i]; break
      case 'PRA': out[i] = s.pts[i] + s.reb[i] + s.ast[i]; break
      case 'PR': out[i] = s.pts[i] + s.reb[i]; break
      case 'PA': out[i] = s.pts[i] + s.ast[i]; break
      case 'RA': out[i] = s.reb[i] + s.ast[i]; break
      case '3PM': out[i] = s.tpm[i]; break
      case 'STL': out[i] = s.stl[i]; break
      case 'BLK': out[i] = s.blk[i]; break
      case 'STK': out[i] = s.stl[i] + s.blk[i]; break
      case 'TOV': out[i] = s.tov[i]; break
      case 'FP': out[i] = s.pts[i] * FP_WEIGHTS.pts + s.reb[i] * FP_WEIGHTS.reb + s.ast[i] * FP_WEIGHTS.ast + s.stl[i] * FP_WEIGHTS.stl + s.blk[i] * FP_WEIGHTS.blk + s.tov[i] * FP_WEIGHTS.tov; break
      default: return null
    }
  }
  return out
}

export function mean(a: ArrayLike<number>): number {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i]
  return s / a.length
}
export function sd(a: ArrayLike<number>): number {
  const m = mean(a)
  let s = 0
  for (let i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m)
  return Math.sqrt(s / a.length)
}
/** P(X > line). Ties with a whole number line (pushes) are split evenly. */
export function probOver(a: ArrayLike<number>, line: number): number {
  let c = 0
  for (let i = 0; i < a.length; i++) { if (a[i] > line) c++; else if (a[i] === line) c += 0.5 }
  return c / a.length
}
export function sortedCopy(a: Float32Array): Float32Array {
  const c = new Float32Array(a)
  c.sort()
  return c
}
interface IntTable { isInt: boolean; min: number; pmf: Float64Array; sf: Float64Array }
const tables = new WeakMap<Float32Array, IntTable>()
function tableFor(sorted: Float32Array): IntTable {
  let t = tables.get(sorted)
  if (t) return t
  const n = sorted.length
  let isInt = true
  for (let i = 0; i < n; i++) if (sorted[i] !== Math.round(sorted[i])) { isInt = false; break }
  const min = n ? sorted[0] : 0
  const size = n ? Math.round(sorted[n - 1] - min) + 2 : 2
  const pmf = new Float64Array(size), sf = new Float64Array(size + 1)
  if (isInt) {
    for (let i = 0; i < n; i++) pmf[Math.round(sorted[i] - min)] += 1 / n
    for (let k = size - 1; k >= 0; k--) sf[k] = sf[k + 1] + pmf[k] // sf[k] = P(X >= min + k)
  }
  t = { isInt, min, pmf, sf }
  tables.set(sorted, t)
  return t
}

/**
 * P(X + delta > line) from a sorted sample.
 * Count stats are whole numbers, so ties with a whole number line (a push) are split evenly between over and under.
 * That is the same as smearing each count by a uniform half unit either way. Lines ending in .5 are exact.
 */
export function probOverShifted(sorted: Float32Array, delta: number, line: number): number {
  const thr = line - delta
  const tb = tableFor(sorted)
  if (tb.isInt) {
    const k = Math.floor(thr + 0.5) // nearest whole number to thr
    const idx = (v: number) => v - tb.min
    const geq = (v: number) => (idx(v) <= 0 ? 1 : idx(v) >= tb.sf.length - 1 ? 0 : tb.sf[idx(v)])
    const pk = idx(k) < 0 || idx(k) >= tb.pmf.length ? 0 : tb.pmf[idx(k)]
    return geq(k + 1) + pk * (k + 0.5 - thr)
  }
  let lo = 0, hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (sorted[mid] > thr) hi = mid; else lo = mid + 1
  }
  return (sorted.length - lo) / sorted.length
}
/** Find delta so that P(X + delta > line) = p, by bisection. Result is a continuous mean shift in stat units. */
export function solveShift(sorted: Float32Array, line: number, p: number): number {
  let lo = -40, hi = 40
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    if (probOverShifted(sorted, mid, line) < p) lo = mid; else hi = mid
  }
  return (lo + hi) / 2
}
export function histogram(a: ArrayLike<number>, binCount = 24): { min: number; step: number; counts: number[] } {
  let mn = Infinity, mx = -Infinity
  for (let i = 0; i < a.length; i++) { if (a[i] < mn) mn = a[i]; if (a[i] > mx) mx = a[i] }
  const range = mx - mn
  const isInt = true
  const step = range <= binCount ? 1 : Math.ceil(range / binCount)
  const nb = Math.floor(range / step) + 1
  const counts = new Array(nb).fill(0)
  for (let i = 0; i < a.length; i++) counts[Math.min(nb - 1, Math.floor((a[i] - mn) / step))]++
  void isInt
  return { min: mn, step, counts }
}

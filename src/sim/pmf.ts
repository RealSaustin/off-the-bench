/**
 * Compact distribution of one simulated quantity. Value v is stored in bucket round(v * scale) - min, so counts and
 * most stats use scale 1, fantasy score uses scale 10 (values are multiples of 0.1) and minutes use scale 2.
 * Counts are Uint16, which holds up to 65,535 sims per game.
 */
export interface Pmf { n: number; scale: number; min: number; c: Uint16Array }

export function pmfFrom(values: ArrayLike<number>, scale = 1): Pmf {
  const n = values.length
  let mn = Infinity, mx = -Infinity
  for (let i = 0; i < n; i++) { const k = Math.round(values[i] * scale); if (k < mn) mn = k; if (k > mx) mx = k }
  if (n === 0) return { n: 0, scale, min: 0, c: new Uint16Array(1) }
  const c = new Uint16Array(mx - mn + 1)
  for (let i = 0; i < n; i++) c[Math.round(values[i] * scale) - mn]++
  return { n, scale, min: mn, c }
}

const idx = (p: Pmf, t: number) => t - p.min

/** P(X > line). A whole bucket tie with the line (a push) is split evenly between over and under. */
export function pOver(p: Pmf, line: number): number {
  if (!p.n) return 0
  const t = line * p.scale
  const k = Math.floor(t + 1e-9)
  const exact = Math.abs(t - k) < 1e-9
  // First bucket strictly above the line: k + 1 when the line sits on a bucket, else also k + 1 (floor)
  let above = 0
  for (let i = Math.max(0, idx(p, k + 1)); i < p.c.length; i++) above += p.c[i]
  const tie = exact && idx(p, k) >= 0 && idx(p, k) < p.c.length ? p.c[idx(p, k)] : 0
  return (above + 0.5 * tie) / p.n
}
export const pUnder = (p: Pmf, line: number) => 1 - pOver(p, line)
/** P(X >= v) for a whole threshold in value units, used by milestones such as 20+ points */
export function pAtLeast(p: Pmf, v: number): number {
  if (!p.n) return 0
  const t = Math.ceil(v * p.scale - 1e-9)
  let s = 0
  for (let i = Math.max(0, idx(p, t)); i < p.c.length; i++) s += p.c[i]
  return s / p.n
}
/** P(X = v) */
export function pEq(p: Pmf, v: number): number {
  const i = idx(p, Math.round(v * p.scale))
  return i >= 0 && i < p.c.length && p.n ? p.c[i] / p.n : 0
}
/** P(lo <= X <= hi), values in stat units */
export function pBetween(p: Pmf, lo: number, hi: number): number {
  if (!p.n) return 0
  const a = Math.max(0, idx(p, Math.ceil(lo * p.scale - 1e-9))), b = Math.min(p.c.length - 1, idx(p, Math.floor(hi * p.scale + 1e-9)))
  let s = 0
  for (let i = a; i <= b; i++) s += p.c[i]
  return s / p.n
}
export function pmfMean(p: Pmf): number {
  let s = 0
  for (let i = 0; i < p.c.length; i++) s += p.c[i] * (p.min + i)
  return p.n ? s / p.n / p.scale : 0
}
export function pmfSd(p: Pmf): number {
  const m = pmfMean(p) * p.scale
  let s = 0
  for (let i = 0; i < p.c.length; i++) s += p.c[i] * (p.min + i - m) ** 2
  return p.n ? Math.sqrt(s / p.n) / p.scale : 0
}
export function pmfQuantile(p: Pmf, q: number): number {
  let s = 0
  const target = q * p.n
  for (let i = 0; i < p.c.length; i++) { s += p.c[i]; if (s >= target) return (p.min + i) / p.scale }
  return (p.min + p.c.length - 1) / p.scale
}
export function pmfMax(p: Pmf): number { return (p.min + p.c.length - 1) / p.scale }
export function pmfMin(p: Pmf): number { return p.min / p.scale }

/** Bars for a histogram: merges buckets so there are at most maxBars, each bar covering `step` stat units. */
export function pmfBars(p: Pmf, maxBars = 28): { x: number; step: number; p: number }[] {
  const lo = p.min, hi = p.min + p.c.length - 1
  const widthBuckets = hi - lo + 1
  const group = Math.max(1, Math.ceil(widthBuckets / maxBars))
  const out: { x: number; step: number; p: number }[] = []
  for (let b = 0; b < widthBuckets; b += group) {
    let s = 0
    for (let i = b; i < Math.min(widthBuckets, b + group); i++) s += p.c[i]
    out.push({ x: (lo + b) / p.scale, step: group / p.scale, p: p.n ? s / p.n : 0 })
  }
  return out
}

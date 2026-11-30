/** Situation buckets shared by the data build and the engine. Keep both sides on this file so the tables line up. */
/**
 * Quantile grid: both tails are kept at 0.1% steps (0 to 1% and 99 to 100%), with whole percentiles between. A grid that jumps from the
 * sample minimum straight to the 1st percentile makes the bottom 1% of draws a straight line down to the worst play of three seasons
 * (a -34 yard run), which put about 0.6% of all runs at -15 or worse when the real rate is 0.02%.
 */
export const QN = 119

export const ytgB = (y: number) => (y <= 1 ? 0 : y <= 3 ? 1 : y <= 6 ? 2 : y <= 10 ? 3 : y <= 15 ? 4 : 5)
/** Yards to the goal line in 8 bands */
export const ylB = (yl: number) => (yl <= 2 ? 0 : yl <= 5 ? 1 : yl <= 10 ? 2 : yl <= 20 ? 3 : yl <= 35 ? 4 : yl <= 50 ? 5 : yl <= 65 ? 6 : 7)
/** Score margin in 9 bands, offense perspective */
export const diffB = (d: number) => (d <= -17 ? 0 : d <= -9 ? 1 : d <= -4 ? 2 : d <= -1 ? 3 : d === 0 ? 4 : d <= 3 ? 5 : d <= 8 ? 6 : d <= 16 ? 7 : 8)
/** Game clock in 8 bands. Seconds remaining in the game. */
export const timeB = (s: number, ot = false) => (ot ? 7 : s > 2100 ? 0 : s > 1920 ? 1 : s > 1800 ? 2 : s > 900 ? 3 : s > 480 ? 4 : s > 120 ? 5 : 6)
export const stateB = (diff: number, secs: number, ot = false) => timeB(secs, ot) * 9 + diffB(diff)
export const STATES = 72
export const passIdx = (down: number, ytg: number, yl: number) => ((Math.min(down, 4) - 1) * 6 + ytgB(ytg)) * 8 + ylB(yl)
export const PASS_CELLS = 4 * 6 * 8

/** Coarse state for the fourth down table: 4 margin bands by 3 clock bands */
export const diffC = (d: number) => (d <= -9 ? 0 : d <= -1 ? 1 : d <= 8 ? 2 : 3)
export const timeC = (s: number, ot = false) => (ot || s <= 300 ? 2 : s <= 900 ? 1 : 0)
export const fourthIdx = (yl: number, ytg: number, diff: number, secs: number, ot = false) => ((ylB(yl) * 6 + ytgB(ytg)) * 4 + diffC(diff)) * 3 + timeC(secs, ot)
export const FOURTH_CELLS = 8 * 6 * 4 * 3

/** Clock states for play length: 0 normal, 1 hurry up, 2 running the clock, 3 late in a half with the game open */
export const clockState = (diff: number, secs: number) => {
  if (secs <= 600 && diff > 0) return 2
  if ((secs <= 540 && diff < 0) || (secs > 1800 && secs <= 1920)) return 1
  if ((secs > 1920 && secs <= 2100) || (secs <= 540 && diff === 0)) return 3
  return 0
}
/** Play length categories: 0 run, 1 completion, 2 incompletion, 3 sack or scramble */
export const dtIdx = (cat: number, state: number) => cat * 4 + state

export const fgBucket = (dist: number) => (dist < 30 ? 0 : dist < 40 ? 1 : dist < 45 ? 2 : dist < 50 ? 3 : dist < 55 ? 4 : dist < 60 ? 5 : 6)
export const FG_BUCKETS = 7

export const quantAt = (i: number) => (i < 10 ? i / 1000 : i <= 108 ? (i - 9) / 100 : 0.99 + (i - 108) / 1000)
export function quantiles(vals: number[]): number[] {
  const a = vals.filter(v => v === v).sort((x, y) => x - y)
  if (!a.length) return new Array(QN).fill(0)
  const out: number[] = []
  for (let i = 0; i < QN; i++) {
    const pos = quantAt(i) * (a.length - 1)
    const lo = Math.floor(pos), hi = Math.min(a.length - 1, lo + 1)
    out.push(a[lo] + (a[hi] - a[lo]) * (pos - lo))
  }
  // The grid is coarse between the tails, so rescale the positive side until the table integrates to the sample mean
  const mu = a.reduce((x, y) => x + y, 0) / a.length
  const integral = (q: number[]) => { let s = 0; for (let i = 0; i + 1 < QN; i++) s += (q[i] + q[i + 1]) / 2 * (quantAt(i + 1) - quantAt(i)); return s }
  const t = integral(out)
  if (Math.abs(t - mu) > 1e-9 && a.length > 50) {
    let lo = 0.5, hi = 2
    const scaled = (k: number) => out.map(v => (v > 0 ? v * k : v))
    for (let it = 0; it < 40; it++) { const mid = (lo + hi) / 2; if (integral(scaled(mid)) < mu) lo = mid; else hi = mid }
    const k = (lo + hi) / 2
    return scaled(k).map(v => +v.toFixed(2))
  }
  return out.map(v => +v.toFixed(2))
}
/** Draw from a quantile table with a uniform number */
export function qSample(q: number[], u: number): number {
  const pos = u < 0.01 ? u * 1000 : u < 0.99 ? 9 + u * 100 : 108 + (u - 0.99) * 1000
  const lo = pos | 0
  const hi = lo >= QN - 1 ? QN - 1 : lo + 1
  return q[lo] + (q[hi] - q[lo]) * (pos - lo)
}

/**
 * Prop calibration v2 (not wired into the app yet). Two steps per player stat distribution, after the sim:
 * 1. Ratio: scale the distribution by a ratio for the player's group (stat, starter, scoring tier, position group,
 *    game script), fit with empirical Bayes shrinkage toward the stat's pooled ratio so small groups barely move.
 * 2. CDF map: replace the cumulative probability F at every value with H(F), a monotone map fit so that the over
 *    probability is calibrated at every line (isotonic fit of how often the actual landed at or under each line).
 *    This fixes the median, the spread and the skew at once.
 * Tables come from scripts/bt2/v2fit.ts.
 */
import type { Pmf } from '../sim/pmf'

/** H on a uniform grid of cumulative probabilities 0, 1/(G-1), ..., 1 */
export type CdfMap = number[]
export interface V2Table { ratio: Record<string, number>; pool: Record<string, number>; cdf: Record<string, CdfMap> }

/** Probabilities over values (min + i) / scale */
export interface Dist { min: number; scale: number; p: Float64Array }
export const toDist = (x: Pmf): Dist => { const p = new Float64Array(x.c.length); for (let i = 0; i < p.length; i++) p[i] = x.n ? x.c[i] / x.n : 0; return { min: x.min, scale: x.scale, p } }
export function toPmf(d: Dist, n: number): Pmf {
  const c = new Uint16Array(d.p.length); let used = 0
  const rem: [number, number][] = []
  for (let i = 0; i < c.length; i++) { const v = d.p[i] * n; c[i] = Math.floor(v); used += c[i]; rem.push([v - c[i], i]) }
  rem.sort((a, b) => b[0] - a[0])
  for (let j = 0; j < n - used && j < rem.length; j++) c[rem[j][1]]++
  return { n, scale: d.scale, min: d.min, c }
}
export function distMean(d: Dist): number { let t = 0; for (let i = 0; i < d.p.length; i++) t += d.p[i] * (d.min + i); return t / d.scale }

/** Scale values by r (zero stays zero), splitting each bucket between the two nearest buckets */
export function scaleDist(d: Dist, r: number): Dist {
  if (r === 1) return d
  let lo = Infinity, hi = -Infinity
  for (let i = 0; i < d.p.length; i++) if (d.p[i] > 0) { const t = (d.min + i) * r; lo = Math.min(lo, Math.floor(t)); hi = Math.max(hi, Math.ceil(t)) }
  if (!Number.isFinite(lo)) return d
  const p = new Float64Array(hi - lo + 1)
  for (let i = 0; i < d.p.length; i++) { if (!(d.p[i] > 0)) continue; const t = (d.min + i) * r, k = Math.floor(t), f = t - k; p[k - lo] += d.p[i] * (1 - f); if (f > 0) p[k + 1 - lo] += d.p[i] * f }
  return { min: lo, scale: d.scale, p }
}

/** Shift values by delta (in value units), floored at zero, splitting between neighbouring buckets */
export function shiftDist(d: Dist, delta: number): Dist {
  const t = delta * d.scale, k = Math.floor(t), f = t - k
  const p = new Float64Array(d.p.length + 1), min = d.min + k
  for (let i = 0; i < d.p.length; i++) { p[i] += d.p[i] * (1 - f); p[i + 1] += d.p[i] * f }
  if (min >= 0 || d.min < 0) return { min, scale: d.scale, p }
  // Pile any mass pushed below zero onto zero
  const cut = -min, q = new Float64Array(Math.max(1, p.length - cut))
  for (let i = 0; i < p.length; i++) q[Math.max(0, i - cut)] += p[i]
  return { min: 0, scale: d.scale, p: q }
}

export function evalMap(H: CdfMap, c: number): number {
  if (c <= 0) return 0
  if (c >= 1) return 1
  const g = H.length - 1, x = c * g, i = Math.min(g - 1, Math.floor(x)), f = x - i
  return H[i] * (1 - f) + H[i + 1] * f
}
/** New cumulative at every value is H(old cumulative) */
export function mapCdf(d: Dist, H: CdfMap | undefined): Dist {
  if (!H) return d
  const p = new Float64Array(d.p.length)
  let F = 0, prev = 0
  for (let i = 0; i < p.length; i++) { F += d.p[i]; const G = i === p.length - 1 ? 1 : evalMap(H, Math.min(1, F)); p[i] = Math.max(0, G - prev); prev = Math.max(prev, G) }
  return { min: d.min, scale: d.scale, p }
}
/** P(value > line) */
export function distOver(d: Dist, line: number): number { let s = 0; for (let i = d.p.length - 1; i >= 0; i--) { if ((d.min + i) / d.scale > line) s += d.p[i]; else break } return s }
export function distQuantile(d: Dist, q: number): number { let s = 0; for (let i = 0; i < d.p.length; i++) { s += d.p[i]; if (s >= q - 1e-12) return (d.min + i) / d.scale } return (d.min + d.p.length - 1) / d.scale }

/** Hoops group keys. Tier comes from the sim's own points mean, so it is known before the game. */
export function hoopsTier(league: 'NBA' | 'CBB', ptsMean: number): 'hi' | 'mid' | 'lo' {
  const [a, b] = league === 'CBB' ? [14, 8] : [19, 11]
  return ptsMean >= a ? 'hi' : ptsMean >= b ? 'mid' : 'lo'
}
export function scriptOf(teamSpread: number | undefined, big: number): 'fav' | 'even' | 'dog' {
  if (teamSpread == null || !Number.isFinite(teamSpread)) return 'even'
  return teamSpread <= -big ? 'fav' : teamSpread >= big ? 'dog' : 'even'
}
/** Season phase from the player's games played this season. Early profiles lean on last season and miss differently. */
export const hoopsPhase = (gp: number | undefined) => (gp == null ? 'l' : gp < 5 ? 'e' : gp < 20 ? 'm' : 'l')
export const hoopsParent = (stat: string, starter: boolean) => `${stat}|${starter ? 'st' : 'bn'}`
export const hoopsPool = (stat: string, starter: boolean, phase: string) => `${hoopsParent(stat, starter)}|${phase}`
export const hoopsGroup = (stat: string, starter: boolean, phase: string, tier: string, pg: string, script: string) => `${hoopsPool(stat, starter, phase)}|${tier}|${pg}|${script}`
export const nflPool = (stat: string, pos: string) => `${stat}|${pos}`
export const nflGroup = (stat: string, pos: string, script: string) => `${nflPool(stat, pos)}|${script}`

/** Full v2 correction of one distribution: group ratio (falls back to the pool ratio), then the pool's CDF map */
export function correctDist(d: Dist, t: V2Table, pool: string, group: string): Dist {
  const r = t.ratio[group] ?? t.pool[pool] ?? 1
  return mapCdf(scaleDist(d, r), t.cdf[pool])
}

// ---------- app wiring ----------
import type { GameSummary } from '../sim/summary'
import type { NflSummary } from '../nfl/summary'
import { posGroup } from '../data/espnProfiles'
import { V2_TABLES } from './propBiasV2.data'

export const PROP_V2_ON = { v: true }
const meanOf = (x: Pmf) => distMean(toDist(x))
const fix = (x: Pmf, t: V2Table, pool: string, group: string) => toPmf(correctDist(toDist(x), t, pool, group), x.n)
const shiftPmf = (x: Pmf, d: number): Pmf => (d ? toPmf(shiftDist(toDist(x), d), x.n) : x)

interface HoopsProfile { id: string; pos: string; starter: boolean; gpCur?: number }
/** v2 correction of a hoops summary's player props, in place. spreadHome is the book spread (negative = home favored). */
export function applyV2Hoops(s: GameSummary, league: string, home: { players: HoopsProfile[] }, away: { players: HoopsProfile[] }, spreadHome?: number): GameSummary {
  const lg = league === 'CBB' ? 'CBB' : 'NBA', t = V2_TABLES[lg === 'CBB' ? 'cbb' : 'nba']
  if (!PROP_V2_ON.v || !t) return s
  const prof = new Map<string, { p: HoopsProfile; home: boolean }>()
  for (const p of home.players) prof.set(p.id, { p, home: true })
  for (const p of away.players) prof.set(p.id, { p, home: false })
  for (const pl of s.players) {
    const pr = prof.get(pl.id); if (!pr) continue
    const st = pl.stats as Record<string, Pmf>
    if (!st.PTS) continue
    const tier = hoopsTier(lg, meanOf(st.PTS)), ph = hoopsPhase(pr.p.gpCur), pg = posGroup(pr.p.pos || 'G')
    const spr = spreadHome != null && Number.isFinite(spreadHome) && spreadHome !== 0 ? (pr.home ? spreadHome : -spreadHome) : undefined
    const script = scriptOf(spr != null && Math.abs(spr) >= 10 ? spr : 0, 10)
    const d: Record<string, number> = {}
    for (const k of ['PTS', 'REB', 'AST', '3PM']) {
      if (!st[k]) continue
      const before = meanOf(st[k])
      st[k] = fix(st[k], t, hoopsPool(k, pr.p.starter, ph), hoopsGroup(k, pr.p.starter, ph, tier, pg, script))
      d[k] = meanOf(st[k]) - before
      const r = before > 0 ? (before + d[k]) / before : 1
      for (const q of ({ PTS: ['Q1PTS', 'H1PTS'], REB: ['Q1REB', 'H1REB'], AST: ['Q1AST', 'H1AST'] } as Record<string, string[]>)[k] ?? []) if (st[q]) st[q] = toPmf(scaleDist(toDist(st[q]), r), st[q].n)
    }
    const add = (key: string, x: number) => { if (x && st[key]) st[key] = shiftPmf(st[key], x) }
    add('PRA', (d.PTS ?? 0) + (d.REB ?? 0) + (d.AST ?? 0)); add('PR', (d.PTS ?? 0) + (d.REB ?? 0)); add('PA', (d.PTS ?? 0) + (d.AST ?? 0)); add('RA', (d.REB ?? 0) + (d.AST ?? 0))
    add('FP', (d.PTS ?? 0) + 1.2 * (d.REB ?? 0) + 1.5 * (d.AST ?? 0) + 0.5 * (d['3PM'] ?? 0))
  }
  return s
}

const NFL_MAP: [stat: 'pyds' | 'ryds' | 'ryd', key: string, pos: string][] = [['pyds', 'PASS', 'QB'], ['ryds', 'RUSH', 'RB'], ['ryd', 'REC', 'WR'], ['ryd', 'REC', 'TE'], ['ryd', 'REC', 'RB']]
/** v2 correction of an NFL summary's yardage props, in place */
export function applyV2Nfl(s: NflSummary, spreadHome?: number): NflSummary {
  const t = V2_TABLES.nfl
  if (!PROP_V2_ON.v || !t) return s
  for (const pl of s.players) {
    const st = pl.stats as Record<string, Pmf>
    const spr = spreadHome != null && Number.isFinite(spreadHome) ? (pl.team === 0 ? spreadHome : -spreadHome) : undefined
    let dScrim = 0
    for (const [k, key, pos] of NFL_MAP) {
      if (pl.pos !== pos || !st[k]) continue
      const before = meanOf(st[k])
      st[k] = fix(st[k], t, nflPool(key, pos), nflGroup(key, pos, scriptOf(spr, 3.5)))
      if (k !== 'pyds') dScrim += meanOf(st[k]) - before
    }
    if (dScrim && st.scrim) st.scrim = shiftPmf(st.scrim, dScrim)
  }
  return s
}

/**
 * Prop bias layer. Applied to player stat distributions after the sim, before markets read them. The engines and
 * calibration.json are untouched. Each correction multiplies a stat's distribution by a ratio (zero stays zero, so the
 * median and the spread move with the mean, not only the mean). Linked stats (PRA, first half points, scrimmage yards...)
 * are shifted by the same change in mean so they stay consistent. Ratios were fit on the first half of the Nov 2026
 * backtest (scripts/bt2) and checked on the second half; only corrections that helped out of sample are listed.
 * Raw per sim arrays (parlay checker, player vs player) are not corrected.
 */
import type { Pmf } from '../sim/pmf'
import type { GameSummary } from '../sim/summary'
import type { NflSummary } from '../nfl/summary'
import { applyV2Hoops, applyV2Nfl, PROP_V2_ON } from './propBiasV2'

type Hoops = 'NBA' | 'CBB'
type CalLeague = Hoops | 'NFL' | 'CFB'
/** Ratio per league, stat, starter (st) or bench (bn) */
export const HOOPS_BIAS: Record<Hoops, Partial<Record<'PTS' | 'REB' | 'AST' | '3PM', { st?: number; bn?: number }>>> = {
  NBA: { PTS: { st: 1.075, bn: 1.027 }, REB: { bn: 1.087 }, AST: { st: 1.069, bn: 1.057 }, '3PM': { bn: 0.99 } },
  CBB: { PTS: { st: 1.09, bn: 0.948 }, REB: { bn: 0.984 }, AST: { st: 1.072, bn: 0.924 }, '3PM': { st: 1.038, bn: 0.865 } },
}
/** Game total shift in points (NBA ran high early season; CBB fit was zero so no entry). NFL +1.85 was fit on the 2024-25 historical bias (-1.75) and 2026 weeks 2-4 (-1.93) after recency was left unchanged; it cut weeks 5-9 total MAE and left leftover bias under a point. Week 1 of 2026 was excluded from the fit (one-week -13 outlier). Total SD was already in line with residuals, so the spread was not widened. */
export const TOTAL_SHIFT: Partial<Record<CalLeague, number>> = { NBA: -2.92, NFL: 1.85 }
/** Home-margin shift in points (positive = more home points). NFL -2 was fit on 2026 weeks 5-8 (n=57) and held on week 9 (n=15): after the live total shift, weeks 5-9 (n=72) had a +2.20 home-margin bias and margin MAE 10.15; a -2 shift cut MAE to 9.90, zeroed the bias, and lifted ATS from 47% to 54% and win accuracy from 61% to 65%. 2024-25 (n=416) was already unbiased (bias -0.18) with HFA 0.02, so this is applied only in the live calibration layer, not by changing league HFA. */
export const MARGIN_SHIFT: Partial<Record<CalLeague, number>> = { NFL: -2 }
/** NFL ratio per stat and position */
export const NFL_BIAS: Partial<Record<'pyds' | 'ryds' | 'ryd', Partial<Record<'QB' | 'RB' | 'WR' | 'TE', number>>>> = { ryds: { RB: 0.907 }, ryd: { WR: 1.135 } }
export const PROP_BIAS_ON = { v: true }

export function pmfMeanOf(p: Pmf): number { let t = 0; for (let i = 0; i < p.c.length; i++) t += p.c[i] * (p.min + i); return p.n ? t / p.n / p.scale : 0 }

/** Maps every bucket value v to f(v), splitting each bucket's count between the two nearest buckets */
export function remapPmf(p: Pmf, f: (v: number) => number): Pmf {
  if (!p.n) return p
  const s = p.scale
  let lo = Infinity, hi = -Infinity
  const tgt: number[] = []
  for (let i = 0; i < p.c.length; i++) { const t = f((p.min + i) / s) * s; tgt.push(t); if (p.c[i]) { lo = Math.min(lo, Math.floor(t)); hi = Math.max(hi, Math.ceil(t)) } }
  const acc = new Float64Array(hi - lo + 1)
  for (let i = 0; i < p.c.length; i++) { if (!p.c[i]) continue; const t = tgt[i], k = Math.floor(t), fr = t - k; acc[k - lo] += p.c[i] * (1 - fr); if (fr > 0) acc[k + 1 - lo] += p.c[i] * fr }
  // Round counts while keeping the total: largest remainders
  const c = new Uint16Array(acc.length); let used = 0
  const rem: [number, number][] = []
  for (let i = 0; i < acc.length; i++) { c[i] = Math.floor(acc[i]); used += c[i]; rem.push([acc[i] - c[i], i]) }
  rem.sort((a, b) => b[0] - a[0])
  for (let j = 0; j < p.n - used && j < rem.length; j++) c[rem[j][1]]++
  return { n: p.n, scale: s, min: lo, c }
}
const scale = (p: Pmf | undefined, r: number) => (p ? remapPmf(p, v => v * r) : p)
const shift = (p: Pmf | undefined, d: number) => (p && d ? remapPmf(p, v => Math.max(0, v + d)) : p)
/** Like shift, but margins can be negative so values are not floored at zero */
const shiftSigned = (p: Pmf | undefined, d: number) => (p && d ? remapPmf(p, v => v + d) : p)
const PERIOD_W: Record<string, number> = { G: 1, H1: 0.5, H2: 0.5, Q1: 0.25, Q2: 0.25, Q3: 0.25, Q4: 0.25 }

/**
 * When ESPN/DK posted a line, move the CBB sim this share of the way toward the market. A constant total shift
 * does not work for college: raw total bias flipped sign across 2025-26 (early +0.5, late -4.5) while 2026-27
 * opening week ran +4.2. Blend weights were checked on 2025-26 dumps (n=1746) and the 2026-27 opening week
 * (n=236): margin 0.5 cut opening-week MAE from 11.32 to 9.39 and late dumps from 9.72 to 9.33, and raised
 * late-season winner accuracy from 68.9% (sim) / 67.8% (DK) to 70.0%. Total 0.4 cut MAE on every split
 * (all dumps 14.59 to 13.83; opening week 14.95 to 13.83). Games without a book line are left alone.
 */
export const CBB_MKT_BLEND = { margin: 0.5, total: 0.4 }
/** Same idea as CBB: when ESPN/DK posted a line, move the CFB sim this share of the way toward the market.
 *  Picked on 2026 weeks 4-7 (n=250) and checked on weeks 8-10 (n=175): margin 0.65 cut held-out MAE from 14.11 to 12.43
 *  and raised winner accuracy from 64.6% to 67.4% (DK 71.4%); total 0.55 cut held-out MAE from 14.70 to 13.58.
 *  A constant total shift did not help the fit week totals enough to keep. Games without a book line are left alone. */
export const CFB_MKT_BLEND = { margin: 0.65, total: 0.55 }

export interface HoopsBiasExtra { total?: number; lineSource?: string }

export function pHomeFromMargin(p: Pmf): number {
  if (!p.n) return 0.5
  let gt = 0, eq = 0
  for (let i = 0; i < p.c.length; i++) {
    const v = (p.min + i) / p.scale
    if (v > 0) gt += p.c[i]
    else if (v === 0) eq += p.c[i]
  }
  return (gt + 0.5 * eq) / p.n
}

function applyCbbMarketBlend(s: GameSummary, spreadHome?: number, extra?: HoopsBiasExtra): void {
  if (extra?.lineSource !== 'espn') return
  const kM = CBB_MKT_BLEND.margin, kT = CBB_MKT_BLEND.total
  const hasSpread = spreadHome != null && Number.isFinite(spreadHome)
  const hasTotal = extra.total != null && Number.isFinite(extra.total) && extra.total > 50
  if (hasSpread && kM && s.margin?.G) {
    const d = kM * (-spreadHome! - pmfMeanOf(s.margin.G))
    if (d) {
      const mg = s.margin as Record<string, Pmf>, h = s.home as Record<string, Pmf>, a = s.away as Record<string, Pmf>
      for (const [pd, w] of Object.entries(PERIOD_W)) {
        if (mg[pd]) mg[pd] = shiftSigned(mg[pd], d * w)!
        if (h[pd]) h[pd] = shift(h[pd], (d * w) / 2)!
        if (a[pd]) a[pd] = shift(a[pd], -(d * w) / 2)!
      }
      s.homeWin = pHomeFromMargin(s.margin.G)
    }
  }
  if (hasTotal && kT && s.total?.G) {
    const d = kT * (extra.total! - pmfMeanOf(s.total.G))
    if (d) {
      const t = s.total as Record<string, Pmf>, h = s.home as Record<string, Pmf>, a = s.away as Record<string, Pmf>
      for (const [pd, w] of Object.entries(PERIOD_W)) {
        if (t[pd]) t[pd] = shift(t[pd], d * w)!
        if (h[pd]) h[pd] = shift(h[pd], (d * w) / 2)!
        if (a[pd]) a[pd] = shift(a[pd], (d * w) / 2)!
      }
    }
  }
}

/** Applies the prop layer and the game total shift to a hoops sim result's summary, in place */
export function biasHoopsSummary(s: GameSummary, league: string, home: { players: { id: string; pos: string; starter: boolean; gpCur?: number }[] }, away: { players: { id: string; pos: string; starter: boolean; gpCur?: number }[] }, spreadHome?: number, extra?: HoopsBiasExtra): GameSummary {
  if (!PROP_BIAS_ON.v) return s
  const k = TOTAL_SHIFT[(league === 'CBB' ? 'CBB' : 'NBA') as Hoops]
  if (k) {
    for (const [pd, w] of Object.entries(PERIOD_W)) {
      const t = s.total as Record<string, Pmf>, h = s.home as Record<string, Pmf>, a = s.away as Record<string, Pmf>
      if (t[pd]) t[pd] = shift(t[pd], k * w)!
      if (h[pd]) h[pd] = shift(h[pd], (k * w) / 2)!
      if (a[pd]) a[pd] = shift(a[pd], (k * w) / 2)!
    }
  }
  if (league === 'CBB') applyCbbMarketBlend(s, spreadHome, extra)
  // v2 (phase, role, tier, position and game script aware, plus a calibrated CDF map) replaces the v1 ratios
  if (PROP_V2_ON.v) return applyV2Hoops(s, league, home, away, spreadHome)
  return applyHoopsPropBias(s, league, new Set([...home.players, ...away.players].filter(p => p.starter).map(p => p.id)))
}

function applyCfbMarketBlend(s: NflSummary, spreadHome?: number, total?: number): void {
  const kM = CFB_MKT_BLEND.margin, kT = CFB_MKT_BLEND.total
  const hasSpread = spreadHome != null && Number.isFinite(spreadHome)
  const hasTotal = total != null && Number.isFinite(total) && total > 20
  if (hasSpread && kM && s.margin?.G) {
    const d = kM * (-spreadHome! - pmfMeanOf(s.margin.G))
    if (d) {
      const mg = s.margin as Record<string, Pmf>, h = s.home as Record<string, Pmf>, a = s.away as Record<string, Pmf>
      for (const [pd, w] of Object.entries(PERIOD_W)) {
        if (mg[pd]) mg[pd] = shiftSigned(mg[pd], d * w)!
        if (h[pd]) h[pd] = shift(h[pd], (d * w) / 2)!
        if (a[pd]) a[pd] = shift(a[pd], -(d * w) / 2)!
      }
      s.homeWin = pHomeFromMargin(s.margin.G)
    }
  }
  if (hasTotal && kT && s.total?.G) {
    const d = kT * (total! - pmfMeanOf(s.total.G))
    if (d) {
      const tt = s.total as Record<string, Pmf>, h = s.home as Record<string, Pmf>, a = s.away as Record<string, Pmf>
      for (const [pd, w] of Object.entries(PERIOD_W)) {
        if (tt[pd]) tt[pd] = shift(tt[pd], d * w)!
        if (h[pd]) h[pd] = shift(h[pd], (d * w) / 2)!
        if (a[pd]) a[pd] = shift(a[pd], (d * w) / 2)!
      }
    }
  }
}

/** NFL prop layer: optional total-point shift (margin unchanged), then v2 when on, else the v1 ratios.
 *  Pass extra.sport = 'cfb' for college: no NFL shift or NFL prop bias, optional CFB total shift, then a market blend. */
export function biasNflSummary(s: NflSummary, spreadHome?: number, extra?: { sport?: 'nfl' | 'cfb'; total?: number }): NflSummary {
  if (!PROP_BIAS_ON.v) return s
  if (extra?.sport === 'cfb') {
    const k = TOTAL_SHIFT.CFB
    if (k) {
      for (const [pd, w] of Object.entries(PERIOD_W)) {
        const tt = s.total as Record<string, Pmf>, h = s.home as Record<string, Pmf>, a = s.away as Record<string, Pmf>
        if (tt[pd]) tt[pd] = shift(tt[pd], k * w)!
        if (h[pd]) h[pd] = shift(h[pd], (k * w) / 2)!
        if (a[pd]) a[pd] = shift(a[pd], (k * w) / 2)!
      }
    }
    applyCfbMarketBlend(s, spreadHome, extra.total)
    return s
  }
  const k = TOTAL_SHIFT.NFL
  if (k) {
    const per: Record<string, number> = { G: 1, H1: 0.5, H2: 0.5, Q1: 0.25, Q2: 0.25, Q3: 0.25, Q4: 0.25 }
    for (const [pd, w] of Object.entries(per)) {
      const t = s.total as Record<string, Pmf>, h = s.home as Record<string, Pmf>, a = s.away as Record<string, Pmf>
      if (t[pd]) t[pd] = shift(t[pd], k * w)!
      if (h[pd]) h[pd] = shift(h[pd], (k * w) / 2)!
      if (a[pd]) a[pd] = shift(a[pd], (k * w) / 2)!
    }
  }
  const m = MARGIN_SHIFT.NFL
  if (m) {
    const per: Record<string, number> = { G: 1, H1: 0.5, H2: 0.5, Q1: 0.25, Q2: 0.25, Q3: 0.25, Q4: 0.25 }
    for (const [pd, w] of Object.entries(per)) {
      const mg = s.margin as Record<string, Pmf>, h = s.home as Record<string, Pmf>, a = s.away as Record<string, Pmf>
      if (mg[pd]) mg[pd] = shiftSigned(mg[pd], m * w)!
      if (h[pd]) h[pd] = shift(h[pd], (m * w) / 2)!
      if (a[pd]) a[pd] = shift(a[pd], -(m * w) / 2)!
    }
    if (s.margin?.G) s.homeWin = pHomeFromMargin(s.margin.G)
  }
  return PROP_V2_ON.v ? applyV2Nfl(s, spreadHome) : applyNflPropBias(s)
}

export function applyHoopsPropBias(s: GameSummary, league: string, starters: Set<string>): GameSummary {
  const tbl = HOOPS_BIAS[(league === 'CBB' ? 'CBB' : 'NBA') as Hoops]
  if (!PROP_BIAS_ON.v || !tbl) return s
  for (const pl of s.players) {
    const st = pl.stats as Record<string, Pmf>
    const d: Record<string, number> = {}
    for (const k of ['PTS', 'REB', 'AST', '3PM'] as const) {
      const r = tbl[k]?.[starters.has(pl.id) ? 'st' : 'bn']
      if (!r || r === 1 || !st[k]) continue
      const before = pmfMeanOf(st[k]); st[k] = scale(st[k], r)!; d[k] = pmfMeanOf(st[k]) - before
      const part = { PTS: ['Q1PTS', 'H1PTS'], REB: ['Q1REB', 'H1REB'], AST: ['Q1AST', 'H1AST'], '3PM': [] }[k]
      for (const q of part) if (st[q]) st[q] = scale(st[q], r)!
    }
    const add = (key: string, parts: string[], w = 1) => { const x = parts.reduce((a, k) => a + (d[k] ?? 0), 0) * w; if (x && st[key]) st[key] = shift(st[key], x)! }
    add('PRA', ['PTS', 'REB', 'AST']); add('PR', ['PTS', 'REB']); add('PA', ['PTS', 'AST']); add('RA', ['REB', 'AST'])
    if (st.FP) { const x = (d.PTS ?? 0) + 1.2 * (d.REB ?? 0) + 1.5 * (d.AST ?? 0); if (x) st.FP = shift(st.FP, x)! }
  }
  return s
}

export function applyNflPropBias(s: NflSummary): NflSummary {
  if (!PROP_BIAS_ON.v) return s
  for (const pl of s.players) {
    const st = pl.stats as Record<string, Pmf>
    let dScrim = 0
    for (const k of ['pyds', 'ryds', 'ryd'] as const) {
      const r = NFL_BIAS[k]?.[pl.pos as 'QB']
      if (!r || r === 1 || !st[k]) continue
      const before = pmfMeanOf(st[k]); st[k] = scale(st[k], r)!
      if (k !== 'pyds') dScrim += pmfMeanOf(st[k]) - before
    }
    if (dScrim && st.scrim) st.scrim = shift(st.scrim, dScrim)!
  }
  return s
}

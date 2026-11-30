/**
 * Standalone props hit model: P(stat > line) from player history only. No sim inputs.
 *
 * For NBA, NFL and CFB: empirical-Bayes mean of L10 (and a bit of L5) shrunk toward
 * the longer window, small context shifts (venue, H2H, opponent defense, minutes,
 * back to back), a Gaussian survival at the line, then a log-odds blend with the
 * Laplace-smoothed L10 hit rate. Coefficients were chosen on the previous season
 * and scored on the current one (scripts/props-hit-model/eval_shrink.py).
 *
 * For CBB: a plain L10 Gaussian, which beat the blend on the held-out L10-median
 * log loss and on pick-side hit rate at fair-ish lines.
 *
 * P(under) = 1 - P(over). Pushes are left out of training; half-point lines have
 * no push. Display is capped at the validated floors and ceilings.
 */
import coeffs from './coeffs.json'

export type PropLeague = 'NBA' | 'CBB' | 'NFL' | 'CFB'
export type Confidence = 'slight' | 'modest' | 'clear' | 'strong'

export interface PriorGame {
  value: number
  home: boolean
  opp: string
  date: number
  min: number
  season: number
}

export interface PropsInput {
  league: PropLeague
  market: string
  line: number
  home: boolean
  opp: string
  /** Oldest first, games strictly before the one being predicted. For a live slate that is every logged game. */
  prior: PriorGame[]
  restDays?: number | null
  oppZ?: number
  curSeason: number
  /** Team level opponent and teammate context (src/propsModel/context.ts). Only the parts validated for the sport move the number. */
  ctx?: PropsCtx
}

export interface PropsCtx {
  /** Opponent's effect on a team's total of this stat versus that team's norm, e.g. 0.06 is 6% more */
  allow?: number
  /** Opponent's effect on possessions or plays, same scale */
  pace?: number
  /** Teammates ruled out tonight: his own with and without gap, weighted (stat units) */
  emp?: number
  /** Teammates ruled out tonight: share of the team's recent production of this stat they take with them */
  xRel?: number
  /** Names of the teammates ruled out, for the driver line */
  outNames?: string[]
}

export interface CtxWeights { a_allow?: number; a_pace?: number; a_out?: number; b_emp?: number }

export function ctxWeightsFor(league: PropLeague): CtxWeights {
  return ((coeffs as { sports: Record<string, { context?: CtxWeights }> }).sports[league]?.context) ?? {}
}

/** mu with the validated context applied: multiplicative team effects, then the teammate gap. Same as eval_context.py adj(). */
export function applyCtx(mu: number, ctx: PropsCtx | undefined, w: CtxWeights): number {
  if (!ctx) return mu
  const mult = 1 + (w.a_allow ?? 0) * (ctx.allow ?? 0) + (w.a_pace ?? 0) * (ctx.pace ?? 0) + (w.a_out ?? 0) * (ctx.xRel ?? 0)
  return Math.max(0, mu * Math.min(1.6, Math.max(0.5, mult)) + (w.b_emp ?? 0) * (ctx.emp ?? 0))
}

export interface PropsDriver { label: string; dir: 'up' | 'down' | 'neutral' }

export interface PropsPred {
  pOver: number
  pUnder: number
  n: number
  ok: boolean
  confidence: Confidence
  /** max(pOver, pUnder) */
  confP: number
  side: 'over' | 'under'
  drivers: PropsDriver[]
}

export interface ModelParams {
  k_prior: number
  w5: number
  a_venue: number
  a_h2h: number
  a_opp: number
  a_min: number
  a_b2b: number
  k_sig: number
  w_dist: number
  cap_lo: number
  cap_hi: number
  use_t: boolean
  mode?: string
}

const EPS = (coeffs as { eps: number }).eps ?? 0.5
const LAPLACE = (coeffs as { laplace: number }).laplace ?? 1

export function paramsFor(league: PropLeague): ModelParams {
  const s = (coeffs as { sports: Record<string, { params: ModelParams; mode?: string; ship?: boolean }> }).sports[league]
  const p = { ...(s?.params ?? {}) } as ModelParams
  p.mode = s?.mode ?? 'shrink'
  p.use_t = !!p.use_t
  return p
}

export const modelShips = (league: PropLeague): boolean =>
  !!(coeffs as { sports: Record<string, { ship?: boolean }> }).sports[league]?.ship

export function confidenceOf(confP: number): Confidence {
  if (confP >= 0.65) return 'strong'
  if (confP >= 0.60) return 'clear'
  if (confP >= 0.55) return 'modest'
  return 'slight'
}

export const CONF_LABEL: Record<Confidence, string> = {
  slight: 'Slight lean',
  modest: 'Modest lean',
  clear: 'Clear lean',
  strong: 'Strong lean',
}

/** A&S 7.1.26 complementary error function, relative error under 1.5e-7. */
export function erfc(x: number): number {
  const z = Math.abs(x)
  const t = 1 / (1 + 0.3275911 * z)
  const a = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592)
  const y = a * t * Math.exp(-z * z)
  return x >= 0 ? y : 2 - y
}

export function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0
}

/** Sample standard deviation (n-1), same as Python's statistics used in training. */
export function stdev(xs: number[], mu?: number): number {
  if (xs.length < 2) return 0
  const m = mu ?? mean(xs)
  let s = 0
  for (const x of xs) s += (x - m) * (x - m)
  return Math.sqrt(s / (xs.length - 1))
}

export function window<T>(xs: T[], k: number): T[] {
  return k < xs.length ? xs.slice(-k) : xs
}

export function hitOver(vals: number[], line: number): { over: number; under: number; n: number } {
  let over = 0, under = 0
  for (const v of vals) {
    if (v > line) over++
    else if (v < line) under++
  }
  return { over, under, n: over + under }
}

export function laplaceHr(vals: number[], line: number): number {
  const { over, n } = hitOver(vals, line)
  return (over + LAPLACE) / (n + 2 * LAPLACE)
}

const logit = (p: number, lo = 0.02, hi = 0.98) => {
  const q = Math.min(hi, Math.max(lo, p))
  return Math.log(q / (1 - q))
}
const sigmoid = (x: number) => {
  const z = Math.min(30, Math.max(-30, x))
  return 1 / (1 + Math.exp(-z))
}

export function gaussPOver(mu: number, sig: number, line: number): number {
  const s = Math.max(sig, EPS)
  const cc = Math.abs(line - Math.round(line)) < 1e-9 ? 0.5 : 0
  const z = (line + cc - mu) / s
  const p = 0.5 * erfc(z / Math.SQRT2)
  return Math.min(0.98, Math.max(0.02, p))
}

export interface Ingredients {
  line: number
  mu5: number
  n5: number
  mu10: number
  n10: number
  s10: number
  mu20: number
  n20: number
  muS: number
  nS: number
  hr10_lap: number
  hr10_raw: number
  hr5_lap: number
  venue_mu: number
  venue_n: number
  h2h_mu: number
  h2h_n: number
  opp_z: number
  rest: number
  b2b: number
  min_trend: number
  home: number
  ctx?: PropsCtx
}

export function extractIngredients(input: PropsInput): Ingredients | null {
  const vals = input.prior.map(g => g.value)
  if (vals.length < 5) return null
  const v5 = window(vals, 5), v10 = window(vals, 10), v20 = window(vals, 20)
  const vszn = vals.filter((_, i) => input.prior[i].season === input.curSeason)
  const seasonVals = vszn.length ? vszn : v20
  const mu5 = mean(v5), mu10 = mean(v10), mu20 = mean(v20), muS = mean(seasonVals)
  const s10 = Math.max(EPS, stdev(v10, mu10))
  const venue = input.prior.filter(g => g.home === input.home).map(g => g.value)
  const h2h = input.prior.filter(g => g.opp === input.opp).map(g => g.value)
  const m5 = window(input.prior.map(g => g.min), 5)
  const msznRaw = input.prior.filter(g => g.season === input.curSeason)
  const mszn = (msznRaw.length ? msznRaw : input.prior).map(g => g.min)
  const muM5 = m5.length ? mean(m5) : 0
  const muMs = mszn.length ? mean(mszn) : 0
  const minTrend = (muMs > 0 || muM5 > 0) ? (muM5 - muMs) / (muMs + 1) : 0
  const rd = input.restDays
  return {
    line: input.line,
    mu5, n5: v5.length, mu10, n10: v10.length, s10, mu20, n20: v20.length, muS, nS: seasonVals.length,
    hr10_lap: laplaceHr(v10, input.line),
    hr10_raw: (() => { const h = hitOver(v10, input.line); return h.n ? h.over / h.n : 0.5 })(),
    hr5_lap: laplaceHr(v5, input.line),
    venue_mu: venue.length ? mean(venue) : mu10,
    venue_n: venue.length,
    h2h_mu: h2h.length ? mean(h2h) : mu10,
    h2h_n: h2h.length,
    opp_z: input.oppZ ?? 0,
    rest: rd === null || rd === undefined ? 2 : Math.min(7, Math.max(0, rd)),
    b2b: rd === 0 ? 1 : 0,
    min_trend: minTrend,
    home: input.home ? 1 : 0,
    ctx: input.ctx,
  }
}

/** Core probability. Exported so tests can feed golden ingredients directly. */
export function predictFromIngredients(ing: Ingredients, params: ModelParams, w: CtxWeights = {}): number {
  if (params.mode === 'gauss') return clip(gaussPOver(applyCtx(ing.mu10, ing.ctx, w), ing.s10, ing.line), params.cap_lo, params.cap_hi)
  const n10 = ing.n10
  const mu10 = ing.mu10
  const s10 = Math.max(ing.s10, EPS)
  const priorMu = ing.nS >= 8 ? ing.muS : (ing.n20 >= 8 ? ing.mu20 : mu10)
  const k = params.k_prior
  let mu = (n10 * mu10 + k * priorMu) / (n10 + k)
  if (ing.n5 >= 3) mu = params.w5 * ing.mu5 + (1 - params.w5) * mu
  if (ing.venue_n >= 4) mu = mu + params.a_venue * (ing.venue_mu - mu) * (ing.venue_n / (ing.venue_n + 8))
  if (ing.h2h_n >= 2) mu = mu + params.a_h2h * (ing.h2h_mu - mu) * (ing.h2h_n / (ing.h2h_n + 10))
  mu = mu + params.a_opp * ing.opp_z * s10
  mu = mu + params.a_min * ing.min_trend * Math.max(mu, 0)
  mu = mu + params.a_b2b * ing.b2b * Math.max(mu, 0)
  mu = applyCtx(mu, ing.ctx, w)
  const priorS = Math.max(EPS, 0.85 * s10 + 0.15 * Math.sqrt(Math.abs(priorMu) + 0.25))
  const ks = params.k_sig
  const df = Math.max(n10 - 1, 1)
  const v = (df * s10 * s10 + ks * priorS * priorS) / (df + ks)
  let sig = Math.sqrt(Math.max(v, EPS * EPS))
  sig = Math.max(sig, 0.35 * Math.sqrt(Math.abs(mu) + 0.25))
  const pDist = gaussPOver(mu, sig, ing.line)
  const pLap = ing.hr10_lap
  const z = params.w_dist * logit(pDist) + (1 - params.w_dist) * logit(pLap)
  return clip(sigmoid(z), params.cap_lo, params.cap_hi)
}

const clip = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

function driversFor(ing: Ingredients, side: 'over' | 'under', params: ModelParams, w: CtxWeights = {}): PropsDriver[] {
  const helpOver = (pos: boolean): 'up' | 'down' | 'neutral' => {
    // 'up' means this fact supports the shown side
    const supportsOver = pos
    if (side === 'over') return supportsOver ? 'up' : 'down'
    return supportsOver ? 'down' : 'up'
  }
  const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))
  const out: PropsDriver[] = []
  const h = hitOver(
    // we only have rates, not the raw window, so show Laplace-adjacent raw if available
    [], 0,
  )
  void h
  const raw = ing.hr10_raw
  const n10 = Math.round(ing.n10)
  const overHits = Math.round(raw * n10)
  const underHits = Math.max(0, n10 - overHits)
  const shownHits = side === 'over' ? overHits : underHits
  out.push({ label: `L10 ${shownHits}/${n10} ${side}`, dir: raw >= 0.55 ? helpOver(true) : raw <= 0.45 ? helpOver(false) : 'neutral' })
  const gap = ing.mu10 - ing.line
  if (Math.abs(gap) >= 0.25) {
    out.push({ label: `L10 avg ${fmt(ing.mu10)} vs line ${fmt(ing.line)}`, dir: helpOver(gap > 0) })
  }
  if (params.mode !== 'gauss' && ing.venue_n >= 4 && Math.abs(ing.venue_mu - ing.mu10) >= 0.4) {
    out.push({ label: ing.home ? 'Home' : 'Away', dir: helpOver(ing.venue_mu > ing.mu10) })
  }
  if (params.mode !== 'gauss' && ing.h2h_n >= 2 && Math.abs(ing.h2h_mu - ing.mu10) >= 0.4) {
    out.push({ label: `H2H ${ing.h2h_n} games, avg ${fmt(ing.h2h_mu)}`, dir: helpOver(ing.h2h_mu > ing.mu10) })
  }
  if (params.mode !== 'gauss' && Math.abs(ing.opp_z) >= 0.3) {
    out.push({ label: ing.opp_z > 0 ? 'vs a softer defense' : 'vs a tougher defense', dir: helpOver(ing.opp_z > 0) })
  }
  const c = ing.ctx
  if (c && (w.b_emp || w.a_out) && c.outNames?.length) {
    const moved = (w.a_out ?? 0) * (c.xRel ?? 0) * ing.mu10 + (w.b_emp ?? 0) * (c.emp ?? 0)
    if (Math.abs(moved) > 1e-6) out.unshift({ label: `${c.outNames.length === 1 ? c.outNames[0] : `${c.outNames.length} teammates`} out`, dir: helpOver(moved > 0) })
  }
  if (c && w.a_allow && Math.abs(c.allow ?? 0) >= 0.04) out.push({ label: (c.allow ?? 0) > 0 ? 'Opponent allows more' : 'Opponent allows less', dir: helpOver((c.allow ?? 0) > 0) })
  if (c && w.a_pace && Math.abs(c.pace ?? 0) >= 0.03) out.push({ label: (c.pace ?? 0) > 0 ? 'Faster opponent' : 'Slower opponent', dir: helpOver((c.pace ?? 0) > 0) })
  if (params.mode !== 'gauss' && ing.b2b) out.push({ label: 'Back to back', dir: helpOver(params.a_b2b > 0) })
  if (params.mode !== 'gauss' && Math.abs(ing.min_trend) >= 0.08) {
    out.push({ label: ing.min_trend > 0 ? 'Minutes up' : 'Minutes down', dir: helpOver(ing.min_trend > 0) })
  }
  return out.slice(0, 4)
}

/** P(over) and P(under) at this line from history only. ok is false with fewer than 5 prior games. */
export function propsPredict(input: PropsInput): PropsPred {
  const params = paramsFor(input.league)
  const n = input.prior.length
  if (n < 5) {
    return { pOver: 0.5, pUnder: 0.5, n, ok: false, confidence: 'slight', confP: 0.5, side: 'over', drivers: [] }
  }
  const ing = extractIngredients(input)!
  const w = ctxWeightsFor(input.league)
  const pOver = predictFromIngredients(ing, params, w)
  const pUnder = 1 - pOver
  const side: 'over' | 'under' = pOver >= pUnder ? 'over' : 'under'
  const confP = Math.max(pOver, pUnder)
  return {
    pOver, pUnder, n, ok: true,
    confidence: confidenceOf(confP),
    confP, side,
    drivers: driversFor(ing, side, params, w),
  }
}

/** Shown-side chance, for a rail or a panel already toggled to Over or Under. */
export const propsSideChance = (pred: PropsPred, side: 'over' | 'under') => (side === 'over' ? pred.pOver : pred.pUnder)

/**
 * Opponent defense z: what this opponent has allowed of the stat, versus the league,
 * from games already in the log. Positive means a softer matchup (higher P(over)).
 * Matches the training walk: need at least 8 games against the opponent and 20 league games.
 */
export function oppDefenseZ(allowed: { opp: string; value: number }[], opp: string): number {
  if (!allowed.length) return 0
  const vs = allowed.filter(a => a.opp === opp).map(a => a.value)
  if (vs.length < 8 || allowed.length < 20) return 0
  const muL = mean(allowed.map(a => a.value))
  const sd = stdev(allowed.map(a => a.value), muL)
  if (sd < 1e-6) return 0
  const z = (mean(vs) - muL) / (sd + 0.01)
  return Math.max(-3, Math.min(3, z))
}

/** oppDefenseZ for every opponent in one pass. Same numbers as calling oppDefenseZ(allowed, o) per opponent (same mean and stdev over the
 *  same values in the same order), without rescanning the whole list for each team. */
export function oppDefenseZAll(allowed: { opp: string; value: number }[]): Map<string, number> {
  const out = new Map<string, number>()
  const by = new Map<string, number[]>()
  for (const a of allowed) { const v = by.get(a.opp); if (v) v.push(a.value); else by.set(a.opp, [a.value]) }
  if (!allowed.length) { for (const o of by.keys()) out.set(o, 0); return out }
  const all = allowed.map(a => a.value)
  const muL = mean(all)
  const sd = stdev(all, muL)
  for (const [o, vs] of by) {
    if (vs.length < 8 || allowed.length < 20 || sd < 1e-6) { out.set(o, 0); continue }
    const z = (mean(vs) - muL) / (sd + 0.01)
    out.set(o, Math.max(-3, Math.min(3, z)))
  }
  return out
}

/** Full days off before a game: 0 is a back to back. Null when unknown or a season gap over 14 days. */
export function restBefore(gameYmd: number, teamDates: number[]): number | null {
  let prev: number | null = null
  for (const d of teamDates) if (d < gameYmd && (prev === null || d > prev)) prev = d
  if (prev === null) return null
  const gap = dayNum(gameYmd) - dayNum(prev) - 1
  return gap > 14 ? null : gap
}

export function dayNum(ymd: number): number {
  const y = Math.floor(ymd / 10000), m = Math.floor((ymd % 10000) / 100), d = ymd % 100
  return Date.UTC(y, m - 1, d) / 86400000
}

/** YYYYMMDD in US Eastern, matching the research logs. */
// One formatter for every call (building an Intl.DateTimeFormat costs far more than using one) and a cache of answers: the Props page
// asks for the same few thousand dates on every render. Same output as before.
let ymdFmt: Intl.DateTimeFormat | undefined
const ymdMemo = new Map<number, number>()
export function ymdET(ms: number): number {
  const hit = ymdMemo.get(ms)
  if (hit !== undefined) return hit
  ymdFmt ??= new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
  const v = Number(ymdFmt.format(new Date(ms)).replace(/-/g, ''))
  if (ymdMemo.size > 50_000) ymdMemo.clear()
  ymdMemo.set(ms, v)
  return v
}

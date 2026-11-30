/**
 * Shift a book's no-vig over chance from its own number onto a nearby target number.
 * Used when the target (a pick'em app or another book) sits on a different main line
 * than the reference sportsbooks. This is an estimate, never a substitute for an
 * exact-number devig: Poisson for low-count stats, a normal with a market-typical
 * SD for yards, points, and combos. Half-point lines have no push; integer lines
 * use the two-way (push-out) chance. Gaps beyond maxGap() are skipped as alt-like.
 */
export type HitSrc = 'exact' | 'single' | 'est'

/** Low-count integer stats: a Poisson is the right shape. */
export const POISSON_STATS = new Set(['rec', 'tds', 'ptd', '3pm', 'ast', 'kpts', 'reb'])

export function familyOf(stat: string): 'poisson' | 'normal' {
  return POISSON_STATS.has(stat) ? 'poisson' : 'normal'
}

/** Largest |target - book| we will shift across. Wider than this looks like an alt, not a main-line disagreement. */
export function maxGap(stat: string): number {
  if (familyOf(stat) === 'poisson') return stat === 'tds' || stat === 'ptd' ? 2 : 3
  if (stat === 'pyds' || stat === 'ryds' || stat === 'ryd' || stat === 'scrim') return 15
  return 6
}

/** Typical main-line residual width as a function of the book's number, not a player projection. */
export function normalSd(stat: string, line: number): number {
  const L = Math.max(0.5, Math.abs(line))
  switch (stat) {
    case 'pts': return Math.max(4, 0.32 * L)
    case 'pra': return Math.max(5, 0.28 * L)
    case 'pr':
    case 'pa': return Math.max(4.5, 0.3 * L)
    case 'ra': return Math.max(3, 0.32 * L)
    case 'pyds': return Math.max(18, 0.14 * L)
    case 'ryds': return Math.max(12, 0.35 * L)
    case 'ryd': return Math.max(10, 0.4 * L)
    case 'scrim': return Math.max(14, 0.28 * L)
    case 'dtk': return Math.max(1.8, 0.35 * L)
    default: return Math.max(3, 0.3 * L)
  }
}

/** Complementary error function, same approximation as the props hit model. */
export function erfc(x: number): number {
  const z = Math.abs(x)
  const t = 1 / (1 + 0.3275911 * z)
  const a = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592)
  const y = a * t * Math.exp(-z * z)
  return x >= 0 ? y : 2 - y
}
const phi = (z: number) => 1 - 0.5 * erfc(z / Math.SQRT2)

function poissonCdfPmf(k: number, lambda: number): { cdf: number; pmf: number } {
  if (k < 0) return { cdf: 0, pmf: 0 }
  if (lambda <= 0) return { cdf: 1, pmf: k === 0 ? 1 : 0 }
  if (lambda > 80 || Math.exp(-lambda) === 0) {
    const sd = Math.sqrt(lambda)
    const cdf = phi((k + 0.5 - lambda) / sd)
    const pmf = Math.max(0, phi((k + 0.5 - lambda) / sd) - phi((k - 0.5 - lambda) / sd))
    return { cdf: Math.min(1, Math.max(0, cdf)), pmf }
  }
  let term = Math.exp(-lambda), s = term, pmf = k === 0 ? term : 0
  for (let i = 1; i <= k; i++) {
    term *= lambda / i
    s += term
    if (i === k) pmf = term
  }
  return { cdf: Math.min(1, s), pmf }
}

/** Two-way P(X > line): half-points have no push; integer lines drop the push and renormalize. */
export function poissonOver(lambda: number, line: number): number {
  if (Math.abs(line - Math.round(line)) > 1e-9) {
    return 1 - poissonCdfPmf(Math.floor(line), lambda).cdf
  }
  const { cdf, pmf } = poissonCdfPmf(Math.round(line), lambda)
  const gt = 1 - cdf, lt = cdf - pmf, den = gt + lt
  return den > 1e-12 ? gt / den : 0.5
}

function invertPoisson(p: number, line: number): number {
  let lo = 1e-6, hi = Math.max(20, Math.abs(line) * 6 + 8)
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (poissonOver(mid, line) > p) hi = mid
    else lo = mid
  }
  return (lo + hi) / 2
}

/** Two-way P(X > line) for an integer-valued stat approximated as Normal(mu, sd). */
export function normalOver(mu: number, sd: number, line: number): number {
  const s = Math.max(sd, 1e-6)
  if (Math.abs(line - Math.round(line)) > 1e-9) {
    return 0.5 * erfc((line - mu) / s / Math.SQRT2)
  }
  const n = Math.round(line)
  const gt = 0.5 * erfc((n + 0.5 - mu) / s / Math.SQRT2)
  const lt = phi((n - 0.5 - mu) / s)
  const den = gt + lt
  return den > 1e-12 ? gt / den : 0.5
}

function invertNormalMu(p: number, line: number, sd: number): number {
  const s = Math.max(sd, 1e-6)
  let lo = line - 8 * s, hi = line + 8 * s
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (normalOver(mid, s, line) > p) hi = mid
    else lo = mid
  }
  return (lo + hi) / 2
}

/**
 * Move a no-vig over chance from fromLine to toLine under the market's distribution.
 * Returns null when the gap is too wide or the input chance is not a real probability.
 */
export function shiftOver(pFrom: number, fromLine: number, toLine: number, stat: string): number | null {
  if (!Number.isFinite(pFrom) || pFrom <= 0 || pFrom >= 1) return null
  if (fromLine === toLine) return pFrom
  if (Math.abs(toLine - fromLine) > maxGap(stat) + 1e-9) return null
  if (familyOf(stat) === 'poisson') return poissonOver(invertPoisson(pFrom, fromLine), toLine)
  const sd = normalSd(stat, fromLine)
  return normalOver(invertNormalMu(pFrom, fromLine, sd), sd, toLine)
}

/** Short label for a market hit %: "~61.2% to hit" when estimated, "61.2% to hit (1 book)" when thin. */
export function hitPctText(over: number | null | undefined, src: HitSrc | null | undefined): string | null {
  if (over == null || !Number.isFinite(over)) return null
  const n = `${(over * 100).toFixed(1)}% to hit`
  if (src === 'est') return `~${n}`
  if (src === 'single') return `${n} (1 book)`
  return n
}

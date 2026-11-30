import { americanToDecimal, americanToProb, devig } from './odds'

/**
 * Betting math in one place. Three different numbers that are easy to mix up:
 *
 * 1. Market disagreement: the model's chance minus the book's no vig chance (vig removed from both sides). This is how far the sim is from the
 *    market's view. It is not a return, because nobody can bet at the no vig price.
 * 2. Break even: the win rate the actual offered price needs, vig included (americanToProb of that price). -114 needs 53.27%.
 * 3. Model EV: what $1 returns on average at the actual offered price if the model's chance is right. A push returns the stake, so it neither wins
 *    nor loses: EV = P(win) * (decimal - 1) - P(loss). It is a model estimate, never a proven edge; the backtests say the closing line is usually
 *    closer than the sim.
 *
 * Nothing here invents a price: every function that talks about a return takes the price the book actually offered.
 */

/** Win, push and loss chances for one side of a bet. They sum to 1. */
export interface Outcome { win: number; push: number; loss: number }

export const outcome = (win: number, push = 0): Outcome => {
  const w = Math.min(1, Math.max(0, win)), p = Math.min(1 - w, Math.max(0, push))
  return { win: w, push: p, loss: Math.max(0, 1 - w - p) }
}

/** Break even win rate at an offered American price, vig included. With pushes possible it is the share of non push results that must win. */
export const breakEven = (american: number): number => americanToProb(american)

/** Expected profit per $1 staked at the offered price, pushes refunded. Positive means the model thinks the price is long. */
export function expectedValue(o: Outcome, american: number): number {
  const dec = americanToDecimal(american)
  return o.win * (dec - 1) - o.loss
}

/** The model's chance with pushes left out, the number to set against a no vig price (books void a push, so their two sides cover only decided bets) */
export const decidedChance = (o: Outcome): number => (o.win + o.loss > 0 ? o.win / (o.win + o.loss) : 0)

/** Model chance minus the no vig market chance for the first side of a two sided price. Market disagreement, not a return. */
export function marketGap(o: Outcome, priceThisSide: number, priceOtherSide: number): { market: number; gap: number } {
  const market = devig(priceThisSide, priceOtherSide)[0]
  return { market, gap: decidedChance(o) - market }
}

/** Fair decimal price for a bet with pushes refunded: the price where EV is zero, 1 + P(loss) / P(win) */
export const fairDecimal = (o: Outcome): number => (o.win > 0 ? 1 + o.loss / o.win : Infinity)

/** Decimal to American, rounded to the nearest whole price */
export function decimalToAmerican(dec: number): number {
  if (!Number.isFinite(dec) || dec <= 1) return NaN
  return dec >= 2 ? Math.round((dec - 1) * 100) : Math.round(-100 / (dec - 1))
}

/** Fair American price as text for an outcome with pushes refunded, or n/a */
export function fairAmericanText(o: Outcome): string {
  const a = decimalToAmerican(fairDecimal(o))
  if (!Number.isFinite(a)) return 'n/a'
  if (a < -20000) return '-20000'
  return a > 0 ? `+${a}` : `${a}`
}

/** Win, push and loss for "value lands above the line" from a list of simulated values (whole lines push on a tie) */
export function overOutcomeOf(values: ArrayLike<number>, line: number): Outcome {
  let w = 0, p = 0
  for (let i = 0; i < values.length; i++) { const v = values[i]; if (v > line) w++; else if (v === line) p++ }
  const n = values.length || 1
  return outcome(w / n, p / n)
}

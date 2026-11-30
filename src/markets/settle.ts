/**
 * Parlay settlement, shared by the NBA, college and NFL parlay checkers.
 *
 * The rule is the standard US sportsbook one (DraftKings, FanDuel and most others, same game parlays included): a leg that loses loses the
 * ticket. A leg that pushes (a whole number line landing exactly, or an NFL tie on a two way moneyline) is removed and the parlay is settled on
 * the legs left, at a reduced price. If every leg pushes the stake comes back. A pushed leg is never "half a win".
 *
 * Each simulated game is settled on its own, so correlation between legs stays exactly as simulated.
 */
export const WIN = 1, PUSH = 0, LOSS = -1
export type LegResult = typeof WIN | typeof PUSH | typeof LOSS

/** Over or under a line for one simulated value */
export const settleSide = (v: number, line: number, side: 'Over' | 'Under'): LegResult => (v === line ? PUSH : (side === 'Over') === (v > line) ? WIN : LOSS)
/** A margin after the spread is added: above zero covers, zero pushes */
export const settleMargin = (m: number): LegResult => (m === 0 ? PUSH : m > 0 ? WIN : LOSS)

export interface LegStats { win: number; push: number; loss: number }
export function legStats(r: Int8Array): LegStats {
  let w = 0, p = 0
  for (let i = 0; i < r.length; i++) { if (r[i] === WIN) w++; else if (r[i] === PUSH) p++ }
  const n = r.length || 1
  return { win: w / n, push: p / n, loss: (r.length - w - p) / n }
}

export interface TicketStats {
  /** Every leg won */
  full: number
  /** No leg lost, at least one pushed and at least one won: paid at the reduced price on the legs left */
  reduced: number
  /** Every leg pushed: stake returned */
  void: number
  /** At least one leg lost */
  loss: number
}
/** Settles the whole ticket in each simulated game */
export function ticketStats(results: Int8Array[], n: number): TicketStats {
  let full = 0, reduced = 0, voided = 0, loss = 0
  for (let i = 0; i < n; i++) {
    let lost = false, pushes = 0
    for (const r of results) { const x = r[i]; if (x === LOSS) { lost = true; break } if (x === PUSH) pushes++ }
    if (lost) loss++
    else if (pushes === 0) full++
    else if (pushes === results.length) voided++
    else reduced++
  }
  const d = n || 1
  return { full: full / d, reduced: reduced / d, void: voided / d, loss: loss / d }
}

export interface ParlayResult {
  /** Each leg alone: its win and push chances (player legs recalibrated as on the props grid) */
  legs: { p: number; push: number; ok: boolean }[]
  /** Chance every leg wins in the same game, with the sim's correlation */
  joint: number
  /** Chance no leg loses but at least one pushes (reduced or void ticket) */
  pushed: number
  /** Chance at least one leg loses */
  loss: number
  /** Every leg winning if the legs were unrelated */
  independent: number
  /** joint divided by independent, both raw: above 1 means the legs help each other */
  lift: number
  n: number
}

/**
 * Prices a parlay from per game leg results. `cal(i, win, push)` recalibrates leg i's win chance (identity for team legs). The correlation lift is
 * measured on the raw sims and applied to the recalibrated legs, the method the checker has always used, now with pushes kept out of "win".
 */
export function priceParlay(results: (Int8Array | null)[], n: number, cal: (i: number, win: number, push: number) => number): ParlayResult {
  const valid = results.filter((r): r is Int8Array => r !== null)
  const raw = results.map(r => (r ? legStats(r) : null))
  const t = ticketStats(valid, n)
  const rawIndep = raw.reduce((a, s) => (s ? a * s.win : a), 1)
  const lift = rawIndep > 0 ? t.full / rawIndep : 1
  const legs = raw.map((s, i) => (s ? { p: cal(i, s.win, s.push), push: s.push, ok: true } : { p: 0, push: 0, ok: false }))
  const independent = legs.reduce((a, l) => (l.ok ? a * l.p : a), 1)
  const cap = Math.min(1, ...legs.filter(l => l.ok).map(l => l.p))
  const joint = valid.length ? Math.min(cap, independent * lift) : 0
  const pushed = Math.min(1 - joint, t.reduced + t.void)
  return { legs, joint, pushed, loss: Math.max(0, 1 - joint - pushed), independent, lift, n }
}

/**
 * EV per $1 at an offered parlay price (American odds), if the sim is right. A reduced ticket's real payout depends on how the book reprices the
 * legs left, which we do not know, so it is counted as a refund. Every reduced ticket pays at least the stake, so this is a floor.
 */
export function parlayEv(r: Pick<ParlayResult, 'joint' | 'loss'>, offeredDecimal: number): number {
  return r.joint * (offeredDecimal - 1) - r.loss
}
/** Fair decimal price for the full ticket with pushes counted as refunds: EV zero at the price */
export const parlayFairDecimal = (r: Pick<ParlayResult, 'joint' | 'loss'>): number => (r.joint > 0 ? 1 + r.loss / r.joint : Infinity)

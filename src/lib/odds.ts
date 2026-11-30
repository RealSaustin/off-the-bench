export function americanToProb(odds: number): number {
  return odds < 0 ? -odds / (-odds + 100) : 100 / (odds + 100)
}
export function probToAmerican(p: number): number {
  const c = Math.min(0.995, Math.max(0.005, p))
  return c >= 0.5 ? Math.round((-100 * c) / (1 - c)) : Math.round((100 * (1 - c)) / c)
}
export function fmtAmerican(o: number | undefined): string {
  if (o === undefined || Number.isNaN(o)) return ''
  return o > 0 ? `+${o}` : `${o}`
}
/** Proportional (multiplicative) de-vig of a two sided market. Returns [pOver, pUnder] summing to 1. */
export function devig(overOdds: number, underOdds: number): [number, number] {
  const o = americanToProb(overOdds), u = americanToProb(underOdds)
  const t = o + u
  return [o / t, u / t]
}

/** Decimal payout multiple (stake included) for American odds. +450 pays 5.5x. */
export function americanToDecimal(odds: number): number {
  return odds > 0 ? 1 + odds / 100 : 1 + 100 / -odds
}

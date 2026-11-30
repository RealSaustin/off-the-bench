import type { BookLine, PropMarket } from '../types'
import type { LinesBundle } from '../data/bundle'

/** Optional book lines. Everything here is empty when no lines snapshot was baked, and the UI hides book columns then. */
export interface BookView {
  has: boolean
  fetchedAt: number | null
  markets: string[]
  byKey: Map<string, PropMarket>
  parse: LinesBundle['parse'] | null
  outPlayers: LinesBundle['outPlayers']
}
export const NO_BOOK: BookView = { has: false, fetchedAt: null, markets: [], byKey: new Map(), parse: null, outPlayers: [] }

export function buildBook(lines: LinesBundle | null): BookView {
  if (!lines || !lines.props.length) return NO_BOOK
  const byKey = new Map<string, PropMarket>()
  for (const p of lines.props) byKey.set(`${p.gameId}|${p.playerId}|${p.stat}`, p)
  return { has: true, fetchedAt: lines.fetchedAt, markets: lines.markets, byKey, parse: lines.parse, outPlayers: lines.outPlayers }
}

export interface BookRef { line: number; source: string; others: BookLine[]; updated?: string }
export function bookFor(b: BookView, gameId: string, playerId: string, stat: string): BookRef | null {
  const m = b.byKey.get(`${gameId}|${playerId}|${stat}`)
  if (!m) return null
  return { line: m.prizePicks, source: 'PrizePicks', others: m.books, updated: m.updated }
}
export function gameHasBook(b: BookView, gameId: string): boolean {
  for (const k of b.byKey.keys()) if (k.startsWith(`${gameId}|`)) return true
  return false
}

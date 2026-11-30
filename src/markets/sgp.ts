import type { SimResult } from '../sim/engine'
import { calibrateSide, type PropLeague } from '../sim/calibration'
import { isCbb } from '../league'
import { priceParlay, settleMargin, settleSide, LOSS, WIN, type ParlayResult } from './settle'
import { playerStatAt, type PlayerStatId } from '../sim/summary'

export type Side = 'Over' | 'Under'
export type Leg =
  | { kind: 'player'; playerId: string; stat: PlayerStatId; side: Side; line: number }
  | { kind: 'ml'; team: 0 | 1 }
  | { kind: 'spread'; team: 0 | 1; line: number }
  | { kind: 'total'; side: Side; line: number }
  | { kind: 'teamTotal'; team: 0 | 1; side: Side; line: number }

const LEAGUE = (): PropLeague => (isCbb() ? 'CBB' : 'NBA')

/** Per simulated game result of one leg: win, push or loss (src/markets/settle.ts). Returns null if the player has no sim. */
export function legResults(res: SimResult, leg: Leg): Int8Array | null {
  const n = res.n
  const w = new Int8Array(n)
  switch (leg.kind) {
    case 'player': {
      const s = res.players[leg.playerId]
      if (!s) return null
      for (let i = 0; i < n; i++) w[i] = settleSide(playerStatAt(s, leg.stat, i), leg.line, leg.side)
      return w
    }
    // Basketball has no ties
    case 'ml': for (let i = 0; i < n; i++) w[i] = (res.home[i] > res.away[i]) === (leg.team === 0) ? WIN : LOSS; return w
    case 'spread': for (let i = 0; i < n; i++) w[i] = settleMargin((leg.team === 0 ? res.home[i] - res.away[i] : res.away[i] - res.home[i]) + leg.line); return w
    case 'total': for (let i = 0; i < n; i++) w[i] = settleSide(res.home[i] + res.away[i], leg.line, leg.side); return w
    case 'teamTotal': for (let i = 0; i < n; i++) w[i] = settleSide(leg.team === 0 ? res.home[i] : res.away[i], leg.line, leg.side); return w
  }
}

export type { ParlayResult }

/** Joint chance from the same simulated games. Pushes follow the sportsbook rule in settle.ts (the leg drops out), never half a win. */
export function parlay(res: SimResult, legs: Leg[]): ParlayResult {
  // player legs get the same recalibration the props grid and analyzer show; the sim's correlation (lift) is kept as simulated
  return priceParlay(legs.map(l => legResults(res, l)), res.n, (i, win, push) => {
    const l = legs[i]
    return l.kind === 'player' ? calibrateSide(LEAGUE(), l.stat, l.side === 'Over' ? 'over' : 'under', win, push) : win
  })
}

export function legLabel(leg: Leg, name: (id: string) => string, abbr: [string, string]): string {
  switch (leg.kind) {
    case 'player': return `${name(leg.playerId)} ${leg.side} ${leg.line} ${leg.stat}`
    case 'ml': return `${abbr[leg.team]} moneyline`
    case 'spread': return `${abbr[leg.team]} ${leg.line > 0 ? '+' : ''}${leg.line}`
    case 'total': return `Game total ${leg.side} ${leg.line}`
    case 'teamTotal': return `${abbr[leg.team]} team total ${leg.side} ${leg.line}`
  }
}

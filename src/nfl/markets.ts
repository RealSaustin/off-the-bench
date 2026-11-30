import { pAtLeast, pEq, pOver, pmfMean, pmfQuantile, type Pmf } from '../sim/pmf'
import { fb } from './sportCfg'
import { calibrateOU, calibrateSide } from '../sim/calibration'
import { priceParlay, settleMargin, settleSide, LOSS, PUSH, WIN, type ParlayResult } from '../markets/settle'
import { SI, type NflSimResult } from './types'
import type { NflPlayerSummary, NflStatId, NflSummary } from './summary'

export interface PropMarket { id: string; label: string; short: string; stat: NflStatId; pos: string[]; unit?: string; step: number; note?: string }
const DEF_POS = ['DL', 'LB', 'CB', 'S']
const DEF_NOTE = 'Defenders are credited by allocating the sim\'s team sacks, tackles, interceptions and passes defended using each player\'s snap share and real nflverse rates, shrunk toward his position average when he has few snaps. The sim does not play each defender individually, and no defender prop lines are published, so start from the sim median and type your book\'s line.'
/** Every player market the grid prices. Anytime and 2+ touchdowns use the touchdown count. */
export const PROP_MARKETS: PropMarket[] = [
  { id: 'pyds', label: 'Passing yards', short: 'Pass yds', stat: 'pyds', pos: ['QB'], step: 5 },
  { id: 'cmp', label: 'Pass completions', short: 'Cmp', stat: 'cmp', pos: ['QB'], step: 1 },
  { id: 'att', label: 'Pass attempts', short: 'Att', stat: 'att', pos: ['QB'], step: 1 },
  { id: 'ptd', label: 'Passing touchdowns', short: 'Pass TD', stat: 'ptd', pos: ['QB'], step: 1 },
  { id: 'int', label: 'Interceptions thrown', short: 'INT', stat: 'int', pos: ['QB'], step: 1 },
  { id: 'qbr', label: 'QB rushing yards', short: 'QB rush yds', stat: 'ryds', pos: ['QB'], step: 3 },
  { id: 'ryds', label: 'Rushing yards', short: 'Rush yds', stat: 'ryds', pos: ['RB', 'WR', 'TE'], step: 5 },
  { id: 'ratt', label: 'Rushing attempts', short: 'Rush att', stat: 'ratt', pos: ['RB'], step: 1 },
  { id: 'lrush', label: 'Longest rush', short: 'Long rush', stat: 'lrush', pos: ['RB', 'QB'], step: 2 },
  { id: 'rec', label: 'Receptions', short: 'Rec', stat: 'rec', pos: ['WR', 'TE', 'RB'], step: 1 },
  { id: 'ryd', label: 'Receiving yards', short: 'Rec yds', stat: 'ryd', pos: ['WR', 'TE', 'RB'], step: 5 },
  { id: 'lrec', label: 'Longest reception', short: 'Long rec', stat: 'lrec', pos: ['WR', 'TE', 'RB'], step: 2 },
  { id: 'scrim', label: 'Rush plus receiving yards', short: 'Scrim yds', stat: 'scrim', pos: ['RB'], step: 5 },
  { id: 'tds', label: 'Touchdowns (anytime and 2+)', short: 'TDs', stat: 'tds', pos: ['QB', 'RB', 'WR', 'TE'], step: 1, note: 'Rushing plus receiving touchdowns, the usual anytime touchdown market. Passing touchdowns are a separate market.' },
  { id: 'fgm', label: 'Field goals made', short: 'FG', stat: 'fgm', pos: ['K'], step: 1 },
  { id: 'kpts', label: 'Kicker points', short: 'K pts', stat: 'kpts', pos: ['K'], step: 1 },
  { id: 'dtk', label: 'Tackles plus assists', short: 'Tkl+Ast', stat: 'dtk', pos: DEF_POS, step: 1, note: DEF_NOTE },
  { id: 'dsol', label: 'Solo tackles', short: 'Solo tkl', stat: 'dsol', pos: DEF_POS, step: 1, note: DEF_NOTE },
  { id: 'dsk', label: 'Sacks', short: 'Sacks', stat: 'dsk', pos: DEF_POS, step: 1, note: DEF_NOTE + ' Sacks are whole numbers here; a half sack in a real box score counts as one in the sim.' },
  { id: 'dtfl', label: 'Tackles for loss', short: 'TFL', stat: 'dtfl', pos: DEF_POS, step: 1, note: DEF_NOTE },
  { id: 'dint', label: 'Interceptions', short: 'Def INT', stat: 'dint', pos: DEF_POS, step: 1, note: DEF_NOTE },
  { id: 'dpd', label: 'Passes defended', short: 'PD', stat: 'dpd', pos: DEF_POS, step: 1, note: DEF_NOTE },
]

export const marketPlayers = (s: NflSummary, m: PropMarket) => s.players.filter(p => m.pos.includes(p.pos) && p.stats[m.stat] && (m.id !== 'qbr' || p.pos === 'QB') && (m.id !== 'lrush' || (p.stats.ratt ? pmfMean(p.stats.ratt) >= 1.5 : true)) && pmfMean(p.stats[m.stat]!) > 0.02)

/** A half point line near the median, or a whole number for count stats */
export function startLine(p: Pmf, step: number): number {
  const med = pmfQuantile(p, 0.5)
  let best = Math.floor(med) + 0.5, bd = 9
  for (let l = Math.floor(med) - 2.5; l <= med + 3; l += 1) {
    if (l < 0.5) continue
    const d = Math.abs(pOver(p, l) - 0.5)
    if (d < bd) { bd = d; best = l }
  }
  void step
  return best
}

export interface OU { line: number; over: number; under: number; push: number }
/** Over, under and push at a line. Pass the stat to apply the player prop recalibration (src/sim/calibration.ts); team markets leave it out. */
export function ouAt(p: Pmf, line: number, stat?: string): OU {
  const push = Number.isInteger(line) ? pEq(p, line) : 0
  // A push returns the stake, so it belongs to neither side: over + under + push = 1 (pOver splits a tie, so half the push comes back out)
  const r = calibrateOU(fb().propLeague, stat, Math.max(0, pOver(p, line) - push / 2), push)
  return { line, over: r.over, under: r.under, push }
}
export function ladder(p: Pmf, center: number, step: number, count = 9, stat?: string): OU[] {
  const out: OU[] = []
  const half = Math.floor(count / 2)
  for (let k = -half; k <= half; k++) { const l = center + k * step; if (l >= 0.5 - 1e-9) out.push(ouAt(p, +l.toFixed(2), stat)) }
  return out
}
/** Chance of at least k touchdowns */
export const tdAtLeast = (p: NflPlayerSummary, k: number) => (p.stats.tds ? pAtLeast(p.stats.tds, k) : 0)

export type Side = 'Over' | 'Under'
export type Leg =
  | { kind: 'player'; playerId: string; stat: NflStatId; side: Side; line: number }
  | { kind: 'ml'; team: 0 | 1 }
  | { kind: 'spread'; team: 0 | 1; line: number }
  | { kind: 'total'; side: Side; line: number }
  | { kind: 'teamTotal'; team: 0 | 1; side: Side; line: number }
  | { kind: 'firstTd'; playerId: string }
  | { kind: 'firstScore'; team: 0 | 1 }

/** One player stat for every simulated game */
export function statSeries(r: NflSimResult, playerIdx: number, stat: NflStatId): Int16Array | null {
  const s = r.stat[playerIdx]
  const n = r.n
  const one = (k: keyof typeof SI) => s[SI[k]]
  const sum = (ks: (keyof typeof SI)[]) => {
    const xs = ks.map(one).filter((x): x is Int16Array => !!x)
    if (!xs.length) return null
    const out = new Int16Array(n)
    for (const x of xs) for (let i = 0; i < n; i++) out[i] += x[i]
    return out
  }
  switch (stat) {
    case 'tds': return sum(['rtd', 'rectd'])
    case 'scrim': return sum(['ryds', 'ryd'])
    case 'kpts': {
      const f = one('fgm'), x = one('xpm')
      if (!f && !x) return null
      const out = new Int16Array(n)
      for (let i = 0; i < n; i++) out[i] = (f ? f[i] * 3 : 0) + (x ? x[i] : 0)
      return out
    }
    default: return one(stat as keyof typeof SI)
  }
}

/** Per simulated game result of one leg: win, push or loss (src/markets/settle.ts). A tie pushes a two way moneyline. */
export function legResults(r: NflSimResult, leg: Leg): Int8Array | null {
  const n = r.n
  const w = new Int8Array(n)
  switch (leg.kind) {
    case 'player': {
      const idx = r.ids.indexOf(leg.playerId)
      if (idx < 0) return null
      const s = statSeries(r, idx, leg.stat)
      if (!s) return null
      for (let i = 0; i < n; i++) w[i] = settleSide(s[i], leg.line, leg.side)
      return w
    }
    case 'ml': for (let i = 0; i < n; i++) w[i] = r.home[i] === r.away[i] ? PUSH : (r.home[i] > r.away[i]) === (leg.team === 0) ? WIN : LOSS; return w
    case 'spread': for (let i = 0; i < n; i++) w[i] = settleMargin((leg.team === 0 ? r.home[i] - r.away[i] : r.away[i] - r.home[i]) + leg.line); return w
    case 'total': for (let i = 0; i < n; i++) w[i] = settleSide(r.home[i] + r.away[i], leg.line, leg.side); return w
    case 'teamTotal': for (let i = 0; i < n; i++) w[i] = settleSide(leg.team === 0 ? r.home[i] : r.away[i], leg.line, leg.side); return w
    case 'firstTd': { const idx = r.ids.indexOf(leg.playerId); if (idx < 0) return null; for (let i = 0; i < n; i++) w[i] = r.firstTd[i] === idx ? WIN : LOSS; return w }
    case 'firstScore': for (let i = 0; i < n; i++) w[i] = r.firstTeam[i] === leg.team ? WIN : LOSS; return w
  }
}

export type { ParlayResult }
/** Joint chance from the same simulated games. Pushes follow the sportsbook rule in settle.ts (the leg drops out), never half a win. */
export function parlay(r: NflSimResult, legs: Leg[]): ParlayResult {
  // player legs get the same recalibration the props grid and analyzer show; the sim's correlation (lift) is kept as simulated
  return priceParlay(legs.map(l => legResults(r, l)), r.n, (i, win, push) => {
    const l = legs[i]
    return l.kind === 'player' ? calibrateSide(fb().propLeague, l.stat, l.side === 'Over' ? 'over' : 'under', win, push) : win
  })
}

export function legLabel(leg: Leg, name: (id: string) => string, abbr: [string, string]): string {
  switch (leg.kind) {
    case 'player': return `${name(leg.playerId)} ${leg.side} ${leg.line} ${PROP_MARKETS.find(m => m.stat === leg.stat)?.short ?? leg.stat}`
    case 'ml': return `${abbr[leg.team]} moneyline`
    case 'spread': return `${abbr[leg.team]} ${leg.line > 0 ? '+' : ''}${leg.line}`
    case 'total': return `Game total ${leg.side} ${leg.line}`
    case 'teamTotal': return `${abbr[leg.team]} team total ${leg.side} ${leg.line}`
    case 'firstTd': return `${name(leg.playerId)} first touchdown`
    case 'firstScore': return `${abbr[leg.team]} scores first`
  }
}

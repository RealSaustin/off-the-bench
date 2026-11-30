import { useSyncExternalStore } from 'react'

/**
 * The slip: props picked from any sheet, kept on this device. Combined chance is the product of each leg's chance (the props model where
 * it has one, else the sim), which assumes the legs are independent. Legs from the same game are not independent, so each same game group
 * is checked against the logs: over the games where every leg's player played, how often did all of them hit together, compared with
 * what independence predicts from the same games. With enough shared games that ratio (shrunk toward 1) adjusts the group; otherwise the
 * group is flagged and left independent. Nothing here is a sportsbook price.
 */
export interface SlipLeg {
  /** sport|game|player|market|side */
  k: string
  sport: string
  gameId: string
  tip?: number
  pid: string
  name: string
  team: string
  opp: string
  home: boolean
  m: string
  ml: string
  line: number
  side: 'over' | 'under'
  /** The chance shown on the sheet when it was added, and where it came from */
  p: number
  src: 'props' | 'sim'
  headshot?: string
  color?: string
  /** His logged games at this line and side, oldest first: event id and 1 hit, 0 miss (pushes left out) */
  hist: [string, 0 | 1][]
  addedAt: number
}

const KEY = 'otb.slip.v1'
export const SLIP_MAX = 8
const subs = new Set<() => void>()
let cache: SlipLeg[] | null = null
function read(): SlipLeg[] {
  if (cache) return cache
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); cache = Array.isArray(v) ? v : [] } catch { cache = [] }
  // a leg whose game started more than a day ago is stale
  const cut = Date.now() - 30 * 3600e3
  cache = cache.filter(l => !l.tip || l.tip > cut)
  return cache
}
function write(v: SlipLeg[]) { cache = v; try { localStorage.setItem(KEY, JSON.stringify(v)) } catch { /* private mode */ } subs.forEach(f => f()) }
if (typeof window !== 'undefined') window.addEventListener('storage', e => { if (e.key === KEY) { cache = null; subs.forEach(f => f()) } })

export const slipKey = (l: Pick<SlipLeg, 'sport' | 'gameId' | 'pid' | 'm' | 'side'>) => `${l.sport}|${l.gameId}|${l.pid}|${l.m}|${l.side}`
export const slip = {
  get: read,
  has: (k: string) => read().some(l => l.k === k),
  /** Adding the same prop again replaces it (new line or side); the other side of the same prop is swapped out */
  add(l: SlipLeg) {
    const other = slipKey({ ...l, side: l.side === 'over' ? 'under' : 'over' })
    const rest = read().filter(x => x.k !== l.k && x.k !== other)
    if (rest.length >= SLIP_MAX) return false
    write([...rest, l]); return true
  },
  remove: (k: string) => write(read().filter(l => l.k !== k)),
  clear: () => write([]),
  /** Account sync: replace the whole slip */
  replace: (v: SlipLeg[]) => write(v.slice(0, SLIP_MAX)),
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f) } },
}
export const useSlip = () => useSyncExternalStore(slip.subscribe, slip.get, () => [] as SlipLeg[])

/** Last n logged games at a line and side, as the slip stores them */
export function legHist(rows: { key: string; v: number }[], line: number, side: 'over' | 'under', n = 82): SlipLeg['hist'] {
  return rows.filter(r => r.v !== line).slice(-n).map(r => [r.key, (side === 'over' ? r.v > line : r.v < line) ? 1 : 0])
}

export const JOINT_MIN = 10
const SHRINK_K = 20
/**
 * Held out (scripts/props-hit-model/eval_slip.py, current season, audits/props-2026-11-25/validation-slip.json): the lift improved log loss
 * and Brier for two markets of the same player (NBA 0.633 to 0.614, CBB 0.815 to 0.732) but was slightly worse for teammate pairs
 * (NBA 0.4615 to 0.4632, CBB 0.5503 to 0.5508). Football was not tested. So it adjusts only same player basketball pairs; other same game
 * pairs are flagged, shown with their shared game record, and counted as independent.
 */
const ADJUSTS = (a: SlipLeg, b: SlipLeg) => a.pid === b.pid && (a.sport === 'nba' || a.sport === 'cbb')
export interface SlipPair {
  a: SlipLeg
  b: SlipLeg
  /** Logged games both played, how many had both legs hit, and the independence expectation from those games' own hit rates */
  n: number
  together: number
  expect: number
  /** together / expect shrunk toward 1; exactly 1 when there are fewer than JOINT_MIN shared games or the pair kind is not adjusted */
  lift: number
  used: boolean
}
export interface SlipGroup { gameId: string; legs: SlipLeg[]; pairs: SlipPair[]; indep: number; chance: number; used: boolean }
export interface SlipMath { legs: number; indep: number; chance: number; groups: SlipGroup[]; sameGame: boolean; adjusted: boolean }

export function pairOf(a: SlipLeg, b: SlipLeg): SlipPair {
  const ma = new Map(a.hist), mb = new Map(b.hist)
  const shared = [...ma.keys()].filter(e => mb.has(e))
  const n = shared.length
  const together = shared.filter(e => ma.get(e) === 1 && mb.get(e) === 1).length
  const ra = shared.filter(e => ma.get(e) === 1).length / Math.max(1, n), rb = shared.filter(e => mb.get(e) === 1).length / Math.max(1, n)
  const expect = n * ra * rb
  if (n < JOINT_MIN || expect <= 0 || !ADJUSTS(a, b)) return { a, b, n, together, expect, lift: 1, used: false }
  const raw = together / expect
  return { a, b, n, together, expect, lift: 1 + (raw - 1) * (n / (n + SHRINK_K)), used: true }
}

/**
 * Same game groups and the combined chance. Within a game, each pair of legs with enough shared games multiplies in its own
 * shrunk together/expected ratio (a pairwise approximation; pairs without enough shared games count as independent).
 */
export function slipMath(legs: SlipLeg[]): SlipMath {
  const by = new Map<string, SlipLeg[]>()
  for (const l of legs) { const a = by.get(`${l.sport}|${l.gameId}`) ?? []; a.push(l); by.set(`${l.sport}|${l.gameId}`, a) }
  const groups: SlipGroup[] = []
  let chance = 1, indep = 1
  for (const [gk, ls] of by) {
    const pi = ls.reduce((a, l) => a * l.p, 1)
    indep *= pi
    if (ls.length < 2) { chance *= pi; continue }
    const pairs: SlipPair[] = []
    for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) pairs.push(pairOf(ls[i], ls[j]))
    const lift = pairs.reduce((a, p) => a * p.lift, 1)
    // a group can never be likelier than its least likely leg
    const c = Math.min(pi * lift, Math.min(...ls.map(l => l.p)))
    chance *= c
    groups.push({ gameId: gk.split('|')[1], legs: ls, pairs, indep: pi, chance: c, used: pairs.some(p => p.used) })
  }
  return { legs: legs.length, indep, chance, groups, sameGame: groups.length > 0, adjusted: groups.some(g => g.used && Math.abs(g.chance - g.indep) > 0.0005) }
}

import type { GameDetail, HubGame } from '../hub/espn'
import type { GameRow } from '../research/types'
import { RESEARCH_STATS } from '../research/stats'
import { R_STATS, type GlRow } from '../nfl/research'

/** One player's live line read from ESPN's box score, in the same shape as the baked game logs, so a market's value() reads it unchanged */
export interface LivePlayer { hoops?: GameRow; fb?: GlRow; dnp?: boolean }
export interface LiveGame { id: string; state: HubGame['state']; status: string; players: Record<string, LivePlayer>; /** Football: the log keys this box score carries (college boxes have no targets) */ keys?: string[] }

const num = (s: string | undefined) => { const n = Number.parseFloat(String(s ?? '').replace(/[^\d.\-]/g, '')); return Number.isFinite(n) ? n : 0 }
const made = (s: string | undefined) => num(String(s ?? '').split('-')[0])
const slash = (s: string | undefined, i: number) => num(String(s ?? '').split('/')[i])

/** Basketball box score rows by athlete id */
function hoopsRows(d: GameDetail): Record<string, LivePlayer> {
  const out: Record<string, LivePlayer> = {}
  for (const t of d.box) for (const g of t.groups) {
    const ix = (l: string) => g.labels.indexOf(l)
    const at = (a: string[], l: string) => (ix(l) >= 0 ? a[ix(l)] : undefined)
    for (const a of g.athletes) {
      // empty stats: listed but has not checked in (live) or never did (final)
      if (a.dnp || !a.stats.length || a.stats.every(x => !x || x === '--')) { out[a.id] = { dnp: true }; continue }
      const s = a.stats
      out[a.id] = {
        hoops: {
          eventId: Number(d.game?.id ?? 0), date: 0, season: 0, team: t.abbr, opp: '', home: t.side === 'home', win: false,
          min: num(at(s, 'MIN')), pts: num(at(s, 'PTS')), reb: num(at(s, 'REB')), ast: num(at(s, 'AST')), tpm: made(at(s, '3PT')),
          stl: num(at(s, 'STL')), blk: num(at(s, 'BLK')), tov: num(at(s, 'TO')), fga: slash(String(at(s, 'FG') ?? '').replace('-', '/'), 1), fta: slash(String(at(s, 'FT') ?? '').replace('-', '/'), 1),
        } as GameRow,
      }
    }
  }
  return out
}

/** ESPN football box labels to the game log keys the markets read */
const FB_MAP: Record<string, [string, string, ((s: string) => number)?][]> = {
  passing: [['C/ATT', 'completions', s => slash(s, 0)], ['C/ATT', 'passingAttempts', s => slash(s, 1)], ['YDS', 'passingYards'], ['TD', 'passingTouchdowns'], ['INT', 'interceptions']],
  rushing: [['CAR', 'rushingAttempts'], ['YDS', 'rushingYards'], ['TD', 'rushingTouchdowns'], ['LONG', 'longRushing']],
  receiving: [['REC', 'receptions'], ['YDS', 'receivingYards'], ['TD', 'receivingTouchdowns'], ['LONG', 'longReception'], ['TGTS', 'receivingTargets']],
  defensive: [['TOT', 'totalTackles'], ['SOLO', 'soloTackles'], ['SACKS', 'sacks'], ['TFL', 'stuffs'], ['PD', 'passesDefended']],
  interceptions: [['INT', 'defInterceptions']],
  kicking: [['PTS', 'totalKickingPoints']],
}
function fbRows(d: GameDetail, keys: Set<string>): Record<string, LivePlayer> {
  const out: Record<string, LivePlayer> = {}
  for (const t of d.box) for (const g of t.groups) {
    const map = FB_MAP[g.key ?? '']
    if (!map) continue
    for (const a of g.athletes) {
      const p = (out[a.id] ??= { fb: { id: d.game?.id ?? '', week: 0, date: '', opp: '', home: t.side === 'home', season: 0, stats: {} } })
      for (const [l, k, f] of map) { const i = g.labels.indexOf(l); if (i >= 0) { p.fb!.stats[k] = (f ?? num)(a.stats[i] ?? ''); keys.add(k) } }
    }
  }
  // a defender's picks count as interceptions only when he threw none
  for (const p of Object.values(out)) { const s = p.fb!.stats; if (s.defInterceptions !== undefined && s.passingAttempts === undefined) s.interceptions = s.defInterceptions }
  return out
}

/** The box keys each football market needs. Tackles for loss is left out: the logs count ESPN run stuffs, which the box does not show. */
const FB_LIVE: Record<string, string[]> = {
  pyds: ['passingYards'], cmp: ['completions'], att: ['passingAttempts'], ptd: ['passingTouchdowns'], int: ['interceptions'],
  ryds: ['rushingYards'], ratt: ['rushingAttempts'], lrush: ['longRushing'], rec: ['receptions'], ryd: ['receivingYards'], lrec: ['longReception'],
  tgt: ['receivingTargets'], scrim: ['rushingYards', 'receivingYards'], tds: ['rushingTouchdowns', 'receivingTouchdowns'],
  dtk: ['totalTackles'], dsol: ['soloTackles'], dsk: ['sacks'], dint: [], dpd: ['passesDefended'], kpts: ['totalKickingPoints'],
}

/** "Q3 5:12", "H2 8:40", "OT 1:02", "Half", "End Q3": the clock without ESPN's dash */
export function liveStatus(g: HubGame, halves: boolean): string {
  if (g.state === 'post') return 'Final'
  if (g.state === 'pre') return ''
  const st = g.status ?? ''
  const reg = halves ? 2 : 4
  const per = g.period > reg ? (g.period - reg > 1 ? `${g.period - reg}OT` : 'OT') : `${halves ? 'H' : 'Q'}${g.period || 1}`
  if (/HALFTIME/.test(st)) return 'Half'
  if (/END_PERIOD/.test(st)) return `End ${per}`
  if (/END_OF_REGULATION|STATUS_END/.test(st)) return 'End'
  return g.clock && g.clock !== '0.0' && g.clock !== '0:00' ? `${per} ${g.clock}` : per
}

export function liveGameOf(d: GameDetail, hoops: boolean): LiveGame | null {
  const g = d.game
  if (!g) return null
  const keys = new Set<string>()
  const players = hoops ? hoopsRows(d) : fbRows(d, keys)
  return { id: g.id, state: g.state, status: liveStatus(g, g.sport === 'cbb'), players, ...(hoops ? {} : { keys: [...keys] }) }
}

/**
 * A market's live value for one player. Undefined when the game has not started or the box has no line for him yet.
 * Football: a player missing from every group has no stat yet, which is 0 once the game is on.
 */
export function liveValue(g: LiveGame | undefined, pid: string, market: string, hoops: boolean): { v: number; dnp?: boolean } | undefined {
  if (!g || g.state === 'pre') return undefined
  const p = g.players[pid]
  if (hoops) {
    if (!p) return g.state === 'post' ? { v: 0, dnp: true } : undefined
    if (p.dnp || !p.hoops) return g.state === 'post' ? { v: 0, dnp: true } : { v: 0 }
    const st = RESEARCH_STATS.find(s => s.id === market)
    return st ? { v: st.value(p.hoops) } : undefined
  }
  const st = R_STATS.find(s => s.id === market)
  if (!st || !FB_LIVE[market] || (g.keys && !FB_LIVE[market].every(k => g.keys!.includes(k)))) return undefined
  return { v: p?.fb ? st.value(p.fb) : 0 }
}

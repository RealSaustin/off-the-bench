import type { GameRow, ResearchPlayer } from './types'
import { RESEARCH_STATS, type ResearchStat } from './stats'
import { hitRate, mean, streakAt, valuesOf, type Hit } from './hit'

/** Every trend needs at least this many games behind it. A window that is not full does not count. */
export const MIN_SAMPLE = 5
/** Opponent history is thin because two seasons hold only a few games against one team. This is the floor when small samples are switched on. */
export const MIN_SAMPLE_OPP_SMALL = 3
export const MIN_STREAK = 4

export type TrendWindow = 'l5' | 'l10' | 'l20' | 'season' | 'streak' | 'opp'
export type Side = 'over' | 'under'

export interface Badge {
  kind: TrendWindow
  /** Short text: "5 of last 5" */
  text: string
  hits: number
  n: number
  pct: number
  /** True when the sample is under MIN_SAMPLE, only possible for the opponent badge with small samples switched on */
  small?: boolean
}

export interface TrendCard {
  key: string
  type: 'hit' | 'minutes'
  playerId: string
  name: string
  team: string
  pos: string
  opp: string
  gameId: string
  tipoff: string
  home: boolean
  stat: ResearchStat | null
  line: number
  lineFrom: 'sim' | 'last10' | 'real'
  side: Side
  badges: Badge[]
  /** Strongest badge, used for the headline */
  top: Badge
  /** Last games as values with the line, oldest first, for the mini chart */
  recent: { v: number; date: number; opp: string; home: boolean }[]
  h5: Hit | null
  h10: Hit | null
  hSeason: Hit | null
  /** Every logged game against this game's opponent, both seasons */
  hH2h: Hit | null
  streakLen: number
  /** Minutes trend only */
  minutes?: { dir: 'up' | 'down'; len: number; values: number[] }
  injury?: string
}

export interface TrendTarget {
  player: ResearchPlayer
  opp: string
  home: boolean
  gameId: string
  tipoff: string
  injury?: string
  /** Line for a stat from the sim when it has one */
  simLine?(stat: ResearchStat): number | undefined
  /** Posted sportsbook main line (Unabated consensus) when one exists */
  marketLine?(stat: ResearchStat): number | undefined
}

export interface TrendOptions {
  curSeason: number
  /** Show opponent trends from 3 or 4 games, flagged as small samples */
  smallSamples?: boolean
  /** Only keep a badge whose rate is at least this, 0 to 1 */
  minRate?: number
}

const windows: { id: 'l5' | 'l10' | 'l20'; n: number; label: string }[] = [{ id: 'l5', n: 5, label: 'last 5' }, { id: 'l10', n: 10, label: 'last 10' }, { id: 'l20', n: 20, label: 'last 20' }]

/** Minutes up (or down) in each of the last len games, counted back from the latest. Needs MIN_SAMPLE games of history. */
export function minutesRun(rows: GameRow[]): { dir: 'up' | 'down'; len: number; values: number[] } | null {
  if (rows.length < MIN_SAMPLE) return null
  const m = rows.map(r => r.min)
  let up = 0, down = 0
  for (let i = m.length - 1; i > 0 && m[i] > m[i - 1]; i--) up++
  for (let i = m.length - 1; i > 0 && m[i] < m[i - 1]; i--) down++
  const len = Math.max(up, down)
  if (len < MIN_STREAK) return null
  return { dir: up >= down ? 'up' : 'down', len, values: m.slice(-(len + 1)) }
}

/** Badges for one player, stat and side at one line. Empty when nothing clears the sample guard and the rate floor. */
export function badgesFor(rows: GameRow[], stat: ResearchStat, line: number, side: Side, opp: string | undefined, o: TrendOptions): Badge[] {
  const out: Badge[] = []
  const vals = valuesOf(rows, stat)
  const floor = o.minRate ?? 0.8
  const rate = (h: Hit) => (side === 'over' ? h.overPct : h.underPct)
  const count = (h: Hit) => (side === 'over' ? h.over : h.under)
  for (const w of windows) {
    if (vals.length < w.n) continue
    const h = hitRate(vals.slice(-w.n), line)
    if (rate(h) >= floor) out.push({ kind: w.id, text: `${count(h)} of ${w.label}`, hits: count(h), n: h.n, pct: rate(h) })
  }
  const season = rows.filter(r => r.season === o.curSeason)
  if (season.length >= MIN_SAMPLE) {
    const h = hitRate(valuesOf(season, stat), line)
    if (rate(h) >= floor) out.push({ kind: 'season', text: `${count(h)} of ${h.n} this season`, hits: count(h), n: h.n, pct: rate(h) })
  }
  const st = streakAt(vals, line)
  if (vals.length >= MIN_SAMPLE && st.kind === side && st.len >= MIN_STREAK) out.push({ kind: 'streak', text: `${st.len} straight`, hits: st.len, n: st.len, pct: 1 })
  if (opp) {
    const vs = rows.filter(r => r.opp === opp)
    const need = o.smallSamples ? MIN_SAMPLE_OPP_SMALL : MIN_SAMPLE
    if (vs.length >= need && vals.length >= MIN_SAMPLE) {
      const h = hitRate(valuesOf(vs, stat), line)
      if (rate(h) >= floor) out.push({ kind: 'opp', text: `${count(h)} of ${h.n} vs ${opp}`, hits: count(h), n: h.n, pct: rate(h), small: h.n < MIN_SAMPLE })
    }
  }
  return out
}

const strength = (b: Badge) => b.pct * 100 + Math.min(b.n, 20) / 4 + (b.kind === 'streak' ? 0 : 0.5)

/** All the trend cards for a slate. Lines prefer the posted sportsbook main line, then the sim median, then the last 10 average. */
/** A line so far from the player's normal output that clearing it says nothing, such as under 0.5 threes for a non shooter. */
export function trivialLine(vals: number[], line: number, side: Side): boolean {
  const m = mean(vals.slice(-20))
  return side === 'under' ? line < 2 || m < line * 0.4 : m > line * 2.5 && line >= 1
}

export function buildTrends(targets: TrendTarget[], o: TrendOptions): TrendCard[] {
  const out: TrendCard[] = []
  for (const t of targets) {
    const rows = t.player.rows
    if (rows.length < MIN_SAMPLE) continue
    const base = { playerId: t.player.id, name: t.player.name, team: t.player.team, pos: t.player.pos, opp: t.opp, gameId: t.gameId, tipoff: t.tipoff, home: t.home, injury: t.injury }
    const mins = minutesRun(rows)
    if (mins) {
      out.push({ ...base, key: `${t.player.id}|${t.gameId}|min`, type: 'minutes', stat: null, line: 0, lineFrom: 'last10', side: 'over', badges: [], top: { kind: 'streak', text: `minutes ${mins.dir} ${mins.len} straight`, hits: mins.len, n: mins.len, pct: 1 }, recent: rows.slice(-10).map(r => ({ v: r.min, date: r.date, opp: r.opp, home: r.home })), h5: null, h10: null, hSeason: null, hH2h: null, streakLen: mins.len, minutes: mins })
    }
    for (const stat of RESEARCH_STATS) {
      const vals = valuesOf(rows, stat)
      const mkt = t.marketLine?.(stat)
      const sim = t.simLine?.(stat)
      const line = mkt ?? sim ?? Math.max(0.5, Math.floor(mean(vals.slice(-10))) + 0.5)
      const season = rows.filter(r => r.season === o.curSeason)
      const mk = (n: number) => (vals.length >= n ? hitRate(vals.slice(-n), line) : null)
      for (const side of ['over', 'under'] as Side[]) {
        if (trivialLine(vals, line, side)) continue
        const badges = badgesFor(rows, stat, line, side, t.opp, o)
        if (!badges.length) continue
        const top = [...badges].sort((a, b) => strength(b) - strength(a))[0]
        const st = streakAt(vals, line)
        out.push({
          ...base, key: `${t.player.id}|${t.gameId}|${stat.id}|${side}`, type: 'hit', stat, line, lineFrom: mkt !== undefined ? 'real' : sim === undefined ? 'last10' : 'sim', side, badges, top,
          recent: rows.slice(-10).map(r => ({ v: stat.value(r), date: r.date, opp: r.opp, home: r.home })),
          h5: mk(5), h10: mk(10), hSeason: season.length >= MIN_SAMPLE ? hitRate(valuesOf(season, stat), line) : null,
          hH2h: (() => { const v = valuesOf(rows.filter(r => r.opp === t.opp), stat); return v.length ? hitRate(v, line) : null })(),
          streakLen: st.kind === side ? st.len : 0,
        })
      }
    }
  }
  return out
}

export type TrendSort = 'rate' | 'sample' | 'streak' | 'tip'
export interface TrendFilter { stat: string; team: string; game: string; window: 'any' | TrendWindow | 'minutes'; minRate: number; sort: TrendSort }

/** Apply the filters and sort. A window filter keeps only cards that carry that badge and ranks by it. */
export function filterTrends(cards: TrendCard[], f: TrendFilter): TrendCard[] {
  const pick = (c: TrendCard) => (f.window === 'any' || f.window === 'minutes' ? c.top : c.badges.find(b => b.kind === f.window))
  const list = cards.filter(c => {
    if (f.team !== 'all' && c.team !== f.team) return false
    if (f.game !== 'all' && c.gameId !== f.game) return false
    if (f.window === 'minutes') return c.type === 'minutes'
    if (c.type === 'minutes') return f.window === 'any' && (f.stat === 'all' || f.stat === 'min')
    if (f.stat !== 'all' && c.stat?.id !== f.stat) return false
    const b = pick(c)
    return !!b && b.pct >= f.minRate - 1e-9
  })
  const key = (c: TrendCard) => {
    const b = pick(c)
    if (f.sort === 'sample') return (b?.n ?? 0) * 1000 + (b?.pct ?? 0) * 100
    if (f.sort === 'streak') return c.streakLen * 1000 + (b?.pct ?? 0) * 100
    if (f.sort === 'tip') return -Date.parse(c.tipoff) / 1000 + (b?.pct ?? 0)
    return b ? strength(b) : 0
  }
  const sorted = list.sort((a, b) => key(b) - key(a) || a.name.localeCompare(b.name))
  if (f.stat !== 'all') return sorted
  // All stats at once would repeat one player through PTS, PRA, P+R and so on, so each player keeps his two strongest cards
  const seen = new Map<string, number>()
  return sorted.filter(c => { const pk = `${c.playerId}|${c.gameId}`, k = seen.get(pk) ?? 0; seen.set(pk, k + 1); return k < 2 })
}

/** One sentence for the card headline. */
export function headline(c: TrendCard): string {
  if (c.type === 'minutes') return `Minutes ${c.minutes!.dir} ${c.minutes!.len} straight`
  const b = c.top
  const s = c.side === 'over' ? 'Over' : 'Under'
  const stat = c.stat!.label
  if (b.kind === 'streak') return `${s} ${c.line} ${stat} in ${b.n} straight`
  if (b.kind === 'season') return `${s} ${c.line} ${stat} in ${b.hits} of ${b.n} this season`
  if (b.kind === 'opp') return `${s} ${c.line} ${stat} in ${b.hits} of ${b.n} vs ${c.opp}`
  return `${s} ${c.line} ${stat} in ${b.hits} of last ${b.n}`
}

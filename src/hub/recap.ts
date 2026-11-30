/**
 * Final recap, win probability, sim vs actual and player share data. Pure functions over ESPN's game summary and our saved pregame sim.
 * Nothing here makes up a number: every value is read from the ESPN box score / win probability feed or from the pregame file the
 * build saved before tip (scripts/pregame-bake.ts). When a source is missing the caller hides the section.
 */
import type { BoxAthlete, BoxGroup, GameDetail, HubGame, Side, Sport } from './espn'
import { isFootball } from './espn'
import { teamInk } from './scoreTile'

// ---------- pregame sim archive (written by scripts/pregame-bake.ts) ----------
export interface PregameSide { abbr: string; median: number; mean: number }
export interface PregameEntry {
  id: string
  /** Tip time the slate had when the sim ran */
  tip: string
  /** When the build ran this sim (ms). Always before tip, or the entry is not used. */
  bakedAt: number
  slateBuiltAt: number
  sims: number
  engine: string
  home: PregameSide
  away: PregameSide
  homeWin: number
  margin: number
  total: number
  spreadHome?: number
  lineTotal?: number
}
export interface PregameFile { v: 1; sport: string; updatedAt: number; games: Record<string, PregameEntry> }

/** The saved sim only when it was really run before the game started (the game's own ESPN start time). */
export function pregameFor(file: PregameFile | null | undefined, g: Pick<HubGame, 'id' | 'start'>): PregameEntry | null {
  const e = file?.games?.[g.id]
  if (!e) return null
  const start = Date.parse(g.start)
  if (!Number.isFinite(start) || !(e.bakedAt < start)) return null
  if (![e.home?.median, e.away?.median, e.homeWin].every(x => typeof x === 'number' && Number.isFinite(x))) return null
  return e
}

export interface SimVsActual {
  sim: { home: number; away: number }
  real: { home: number; away: number }
  /** Points off per team, absolute */
  miss: { home: number; away: number }
  simMargin: number
  realMargin: number
  /** How far the sim's home margin was from the real one, absolute */
  marginMiss: number
  simTotal: number
  realTotal: number
  totalMiss: number
  /** Side our sim favoured (home win chance at or over 50%) */
  pick: 'home' | 'away'
  pickPct: number
  winner: 'home' | 'away' | null
  correct: boolean | null
}
export function simVsActual(e: PregameEntry, g: Pick<HubGame, 'home' | 'away' | 'state'>): SimVsActual | null {
  if (g.state !== 'post' || g.home.score == null || g.away.score == null) return null
  const sim = { home: e.home.median, away: e.away.median }
  const real = { home: g.home.score, away: g.away.score }
  const simMargin = sim.home - sim.away, realMargin = real.home - real.away
  const simTotal = sim.home + sim.away, realTotal = real.home + real.away
  const pick = e.homeWin >= 0.5 ? 'home' : 'away'
  const winner = g.home.winner ? 'home' : g.away.winner ? 'away' : real.home > real.away ? 'home' : real.away > real.home ? 'away' : null
  return {
    sim, real, miss: { home: Math.abs(real.home - sim.home), away: Math.abs(real.away - sim.away) },
    simMargin, realMargin, marginMiss: Math.abs(realMargin - simMargin), simTotal, realTotal, totalMiss: Math.abs(realTotal - simTotal),
    pick, pickPct: pick === 'home' ? e.homeWin : 1 - e.homeWin, winner, correct: winner ? winner === pick : null,
  }
}

// ---------- win probability ----------
export interface WpPoint { p: number; period?: number; clock?: string; home?: number; away?: number; text?: string }
/** ESPN's home win chance play by play, oldest first. Uses the plays ESPN tied a value to (for period, clock and score), else the bare list. */
export function wpSeries(d: Pick<GameDetail, 'plays' | 'winProb'>): WpPoint[] {
  const tied = d.plays.filter(p => typeof p.homeWinPct === 'number' && Number.isFinite(p.homeWinPct)).sort((a, b) => a.seq - b.seq)
  if (tied.length >= 4 && tied.length >= d.winProb.length * 0.6) return tied.map(p => ({ p: p.homeWinPct!, period: p.period, clock: p.clock, home: p.homeScore, away: p.awayScore, text: p.text }))
  return d.winProb.filter(p => Number.isFinite(p)).map(p => ({ p }))
}
/** The biggest swing in ESPN's chart (for a one-line caption), only when the series is real */
export function wpExtremes(s: WpPoint[]) {
  if (s.length < 2) return null
  let lo = s[0], hi = s[0]
  for (const x of s) { if (x.p < lo.p) lo = x; if (x.p > hi.p) hi = x }
  return { homeLow: lo, homeHigh: hi }
}

// ---------- box score stat lines ----------
const up = (l: string) => l.toUpperCase()
export function statOf(gr: Pick<BoxGroup, 'labels'>, a: Pick<BoxAthlete, 'stats'>, label: string): string | undefined {
  const i = gr.labels.map(up).indexOf(up(label))
  const v = i >= 0 ? a.stats[i] : undefined
  return v === undefined || v === '' || v === '--' ? undefined : v
}
const num = (v?: string) => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
const slash = (v?: string) => (v ? v.replace('-', '/') : undefined)

export interface BigStat { v: string; l: string }
export interface PlayerPerf {
  id: string
  name: string
  short: string
  side: 'home' | 'away'
  headshot?: string
  pos?: string
  jersey?: string
  /** Large numbers for the card, most important first */
  big: BigStat[]
  /** One line, e.g. "31 PTS · 9 REB · 7 AST" */
  line: string
  /** Extra detail lines, e.g. shooting splits */
  extra: string[]
  /** Ranking weight within the game, only for ordering top performers */
  score: number
  /** Every box score number we have for the player, by group (hoops: one group; football: passing, rushing...). Empty values left out. */
  all?: StatGroup[]
}
export interface StatGroup { label: string; stats: BigStat[] }

/** Group headings without the team name ESPN puts in front ("Kansas City Receiving") */
const GROUP_LABEL: Record<string, string> = { passing: 'PASSING', rushing: 'RUSHING', receiving: 'RECEIVING', defensive: 'DEFENSE', interceptions: 'INTERCEPTIONS', kicking: 'KICKING', punting: 'PUNTING', fumbles: 'FUMBLES', kickReturns: 'KICK RETURNS', puntReturns: 'PUNT RETURNS' }
const HOOPS_ORDER = ['MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'TO', 'FG', '3PT', 'FT', 'OREB', 'DREB', 'PF', '+/-']
const signed = (v: string) => (/^[+-]/.test(v) || v === '0' ? v : `+${v}`)
/** Every real number in one box score group for one athlete, in a reading order (hoops) or ESPN's order (football) */
export function groupStats(gr: Pick<BoxGroup, 'labels'>, a: Pick<BoxAthlete, 'stats'>, hoops: boolean): BigStat[] {
  const labels = gr.labels.map(up)
  const order = hoops ? [...HOOPS_ORDER.filter(l => labels.includes(l)), ...labels.filter(l => !HOOPS_ORDER.includes(l))] : labels
  const out: BigStat[] = []
  for (const l of order) {
    const v = statOf(gr, a, l)
    // no attempts (0-0) is an empty category, not a stat
    if (v === undefined || /^0-0$/.test(v)) continue
    out.push({ v: l === '+/-' ? signed(v) : /^\d+-\d+$/.test(v) ? v.replace('-', '/') : v, l })
  }
  return out
}
const nonZero = (st: BigStat[]) => st.some(x => /[1-9]/.test(x.v))

/** Preferred reading order on the Detailed share sheet. Only labels ESPN actually sent are kept. */
const DETAIL_ORDER: Record<string, string[]> = {
  passing: ['C/ATT', 'YDS', 'AVG', 'TD', 'INT', 'SACKS', 'QBR', 'RTG', 'LONG'],
  rushing: ['CAR', 'YDS', 'AVG', 'TD', 'LONG'],
  receiving: ['TGTS', 'TGT', 'REC', 'YDS', 'AVG', 'TD', 'LONG'],
  defensive: ['TOT', 'SOLO', 'SACKS', 'TFL', 'PD', 'QB HTS', 'INT', 'FF', 'FR', 'TD'],
  interceptions: ['INT', 'YDS', 'AVG', 'TD', 'LONG'],
  fumbles: ['FUM', 'LOST', 'REC'],
  kicking: ['FG', 'XP', 'PTS', 'LONG'],
  punting: ['NO', 'PUNTS', 'YDS', 'AVG', 'TB', 'IN 20', 'LONG'],
  kickReturns: ['RET', 'NO', 'YDS', 'AVG', 'TD', 'LONG'],
  puntReturns: ['RET', 'NO', 'YDS', 'AVG', 'TD', 'LONG'],
}
const HOOPS_DETAIL = ['MIN', 'PTS', 'FG', '3PT', 'FT', 'REB', 'OREB', 'DREB', 'AST', 'STL', 'BLK', 'TO', 'PF', '+/-']
const DETAIL_LABEL: Record<string, string> = { TOT: 'TKL', TGTS: 'TGT', 'QB HTS': 'QB HITS' }
function detailLabel(key: string, l: string) {
  const u = l.toUpperCase()
  if (key === 'fumbles' && u === 'REC') return 'FR'
  return DETAIL_LABEL[u] ?? l
}
/** Every ESPN box-score cell for one athlete in one group, including 0 and 0-0. Skips only missing / blank / -- cells. Never invents a label. */
function detailCells(gr: Pick<BoxGroup, 'labels'>, a: Pick<BoxAthlete, 'stats'>, hoops: boolean, key: string): BigStat[] {
  const labels = gr.labels.map(up)
  const prefer = hoops ? HOOPS_DETAIL : (DETAIL_ORDER[key] ?? [])
  const order = [...prefer.filter(l => labels.includes(l)), ...labels.filter(l => !prefer.includes(l))]
  const out: BigStat[] = []
  for (const l of order) {
    const i = labels.indexOf(l)
    if (i < 0) continue
    const raw = a.stats[i]
    if (raw === undefined || raw === '' || raw === '--') continue
    out.push({ v: l === '+/-' ? signed(String(raw)) : String(raw), l: detailLabel(key, l) })
  }
  return out
}
/**
 * Full stat sheet for the Detailed share option: every number ESPN's box gives this player, zeros included.
 * Categories the player never appeared in (no kicking row for a QB) are omitted. Nothing is invented.
 */
export function detailedSheet(d: Pick<GameDetail, 'box'>, sport: Sport, id: string): StatGroup[] {
  const hoops = !isFootball(sport)
  for (const t of d.box) {
    if (hoops) {
      for (const gr of t.groups) {
        const a = gr.athletes.find(x => x.id === id)
        if (!a || a.dnp) continue
        const stats = detailCells(gr, a, true, '')
        return stats.length ? [{ label: '', stats }] : []
      }
      continue
    }
    if (!t.groups.some(g => g.athletes.some(x => x.id === id))) continue
    const all: (StatGroup & { key: string })[] = []
    for (const gr of t.groups) {
      const a = gr.athletes.find(x => x.id === id)
      if (!a || a.dnp) continue
      const key = gr.key ?? gr.name.toLowerCase()
      const stats = detailCells(gr, a, false, key)
      if (!stats.length) continue
      all.push({ key, label: GROUP_LABEL[key] ?? gr.name.toUpperCase(), stats })
    }
    const order = ['passing', 'rushing', 'receiving', 'defensive', 'interceptions', 'fumbles', 'kicking', 'punting', 'kickReturns', 'puntReturns']
    all.sort((x, y) => {
      const ix = order.indexOf(x.key), iy = order.indexOf(y.key)
      return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy)
    })
    return all.map(({ label, stats }) => ({ label, stats }))
  }
  return []
}


function hoopsPerf(a: BoxAthlete, gr: BoxGroup, side: 'home' | 'away'): PlayerPerf | null {
  if (a.dnp) return null
  const s = (l: string) => statOf(gr, a, l)
  const pts = s('PTS'), reb = s('REB'), ast = s('AST')
  if (pts === undefined && reb === undefined && ast === undefined) return null
  const stl = num(s('STL')), blk = num(s('BLK'))
  const tpm = /^(\d+)-/.exec(s('3PT') ?? '')?.[1]
  const big: BigStat[] = [{ v: pts ?? '0', l: 'PTS' }, { v: reb ?? '0', l: 'REB' }, { v: ast ?? '0', l: 'AST' }]
  const more: BigStat[] = []
  if (tpm && +tpm >= 3) more.push({ v: tpm, l: '3PM' })
  if (stl >= 2) more.push({ v: String(stl), l: 'STL' })
  if (blk >= 2) more.push({ v: String(blk), l: 'BLK' })
  const line = [...big, ...more].map(b => `${b.v} ${b.l}`).join(' · ')
  // fourth big number: field goals, as on Player of the Game
  const fg = s('FG')
  big.push(fg ? { v: fg.replace('-', '/'), l: 'FG' } : more[0] ?? { v: String(stl), l: 'STL' })
  const extra: string[] = []
  const sh = [['FG', s('FG')], ['3PT', s('3PT')], ['FT', s('FT')]].filter(([, v]) => v && v !== '0-0').map(([l, v]) => `${l} ${slash(v)}`)
  if (sh.length) extra.push(sh.join(' · '))
  const min = s('MIN'), pm = s('+/-')
  const tail = [min && `${min} MIN`, pm && `${pm.startsWith('-') || pm === '0' ? pm : `+${pm.replace(/^\+/, '')}`} +/-`].filter(Boolean)
  if (tail.length) extra.push(tail.join(' · '))
  const score = num(pts) + 0.8 * num(reb) + 1.0 * num(ast) + 1.5 * (stl + blk)
  const all = groupStats(gr, a, true)
  return { id: a.id, name: a.name, short: a.short || a.name, side, headshot: a.headshot, pos: a.pos, jersey: a.jersey, big, line, extra, score, ...(all.length ? { all: [{ label: '', stats: all }] } : {}) }
}

/** Football: one athlete's numbers across ESPN's groups (passing, rushing, receiving, defense, kicking) */
function footballPerf(id: string, groups: BoxGroup[], side: 'home' | 'away', primary?: string): PlayerPerf | null {
  let who: BoxAthlete | undefined
  const parts: { key: string; big: BigStat[]; line: string; weight: number }[] = []
  const all: (StatGroup & { key: string })[] = []
  for (const gr of groups) {
    const a = gr.athletes.find(x => x.id === id)
    if (!a || a.dnp) continue
    who ??= a
    { const st = groupStats(gr, a, false); if (st.length && nonZero(st)) { const key = gr.key ?? gr.name.toLowerCase(); all.push({ key, label: GROUP_LABEL[key] ?? gr.name.toUpperCase(), stats: st }) } }
    const s = (l: string) => statOf(gr, a, l)
    const k = gr.key ?? gr.name.toLowerCase()
    if (k === 'passing') {
      const ca = s('C/ATT'), y = s('YDS'), td = s('TD'), int = s('INT')
      if (!ca && !y) continue
      parts.push({ key: k, big: [{ v: y ?? '0', l: 'PASS YDS' }, { v: td ?? '0', l: 'TD' }, { v: int ?? '0', l: 'INT' }, ...(ca ? [{ v: slash(ca)!, l: 'C/ATT' }] : [])], line: `${slash(ca) ?? ''}${ca ? ', ' : ''}${y ?? 0} yds, ${td ?? 0} TD${num(int) ? `, ${int} INT` : ''}`, weight: num(y) / 2.5 + 4 * num(td) - 3 * num(int) })
    } else if (k === 'rushing') {
      const c = s('CAR'), y = s('YDS'), td = s('TD'), avg = s('AVG')
      if (!c && !y) continue
      parts.push({ key: k, big: [{ v: y ?? '0', l: 'RUSH YDS' }, { v: c ?? '0', l: 'CAR' }, { v: td ?? '0', l: 'TD' }, ...(avg ? [{ v: avg, l: 'AVG' }] : [])], line: `${c ?? 0} car, ${y ?? 0} yds${num(td) ? `, ${td} TD` : ''}`, weight: num(y) + 6 * num(td) })
    } else if (k === 'receiving') {
      const r = s('REC'), y = s('YDS'), td = s('TD'), lg = s('LONG')
      if (!r && !y) continue
      parts.push({ key: k, big: [{ v: y ?? '0', l: 'REC YDS' }, { v: r ?? '0', l: 'REC' }, { v: td ?? '0', l: 'TD' }, ...(lg ? [{ v: lg, l: 'LONG' }] : [])], line: `${r ?? 0} rec, ${y ?? 0} yds${num(td) ? `, ${td} TD` : ''}`, weight: num(y) + 6 * num(td) })
    } else if (k === 'defensive') {
      const t = s('TOT'), sk = s('SACKS'), tfl = s('TFL'), pd = s('PD')
      if (!t) continue
      parts.push({ key: k, big: [{ v: t, l: 'TACKLES' }, { v: sk ?? '0', l: 'SACKS' }, { v: tfl ?? '0', l: 'TFL' }, ...(pd ? [{ v: pd, l: 'PD' }] : [])], line: `${t} tkl${num(sk) ? `, ${sk} sack${num(sk) === 1 ? '' : 's'}` : ''}${num(tfl) ? `, ${tfl} TFL` : ''}`, weight: 2 * num(t) + 12 * num(sk) + 4 * num(tfl) })
    } else if (k === 'interceptions') {
      const n = s('INT'), y = s('YDS'), td = s('TD')
      if (!num(n)) continue
      parts.push({ key: k, big: [{ v: n!, l: 'INT' }, { v: y ?? '0', l: 'RET YDS' }, { v: td ?? '0', l: 'TD' }], line: `${n} INT${num(td) ? `, ${td} TD` : ''}`, weight: 25 * num(n) + 10 * num(td) })
    } else if (k === 'kicking') {
      const fg = s('FG'), lg = s('LONG'), p = s('PTS'), xp = s('XP')
      if (!fg && !p) continue
      parts.push({ key: k, big: [{ v: slash(fg) ?? '0/0', l: 'FG' }, { v: p ?? '0', l: 'PTS' }, ...(lg ? [{ v: lg, l: 'LONG' }] : []), ...(xp ? [{ v: slash(xp)!, l: 'XP' }] : [])], line: `${slash(fg) ?? '0/0'} FG, ${p ?? 0} pts`, weight: 2 * num(p) })
    }
  }
  if (!who || !parts.length) return null
  const order = [...parts].sort((x, y) => (primary && x.key === primary ? -1 : primary && y.key === primary ? 1 : y.weight - x.weight))
  const main = order[0]
  return {
    id, name: who.name, short: who.short || who.name, side, headshot: who.headshot, pos: who.pos, jersey: who.jersey,
    big: main.big.slice(0, 4), line: order.map(p => p.line).join(' · '), extra: order.slice(1).map(p => p.line),
    score: parts.reduce((a, p) => a + p.weight, 0),
    // every group with a real number, the card's main group first
    ...(all.length ? { all: [...all].sort((x, y) => { const ix = order.findIndex(p => p.key === x.key), iy = order.findIndex(p => p.key === y.key); return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy) }).map(({ label, stats }) => ({ label, stats })) } : {}),
  }
}

/** One player's performance from the box score, or null when ESPN has no numbers for them */
export function playerPerf(d: Pick<GameDetail, 'box'>, sport: Sport, id: string, primary?: string): PlayerPerf | null {
  for (const t of d.box) {
    if (isFootball(sport)) {
      if (t.groups.some(g => g.athletes.some(a => a.id === id))) return footballPerf(id, t.groups, t.side, primary)
      continue
    }
    for (const gr of t.groups) { const a = gr.athletes.find(x => x.id === id); if (a) return hoopsPerf(a, gr, t.side) }
  }
  return null
}

/** Best performers per team from the real box score, best first. Empty when ESPN has no box score. */
export function topPerformers(d: Pick<GameDetail, 'box'>, sport: Sport, perTeam = 2): PlayerPerf[] {
  const out: PlayerPerf[] = []
  for (const side of ['away', 'home'] as const) {
    const t = d.box.find(b => b.side === side)
    if (!t) continue
    const ids = [...new Set(t.groups.flatMap(g => g.athletes.filter(a => !a.dnp).map(a => a.id)))]
    const list = ids.map(id => playerPerf({ box: [t] }, sport, id)).filter((p): p is PlayerPerf => !!p && p.score > 0)
    out.push(...list.sort((a, b) => b.score - a.score).slice(0, perTeam))
  }
  return out
}

export const winnerOf = (g: Pick<HubGame, 'home' | 'away'>): 'home' | 'away' | null =>
  g.home.winner ? 'home' : g.away.winner ? 'away' : g.home.score != null && g.away.score != null ? (g.home.score > g.away.score ? 'home' : g.away.score > g.home.score ? 'away' : null) : null

/** Readable team colour on near-black (the app's tile rule: primary, else alternate, lifted until it reads) */
export const teamTint = (s: Pick<Side, 'color' | 'altColor'>, bg = '#0b0b0b') => teamInk(s.color, s.altColor, bg)

const rgbOf = (h: string) => { const m = /^#?([0-9a-f]{6})$/i.exec(h); if (!m) return [0, 144, 232]; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255] }
const dist = (a: string, b: string) => { const x = rgbOf(a), y = rgbOf(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) }
/** Home and away colours that can be told apart on one chart: the away side moves to its alternate colour, then to bone white, when the two are too alike */
export function pairTints(g: Pick<HubGame, 'home' | 'away'>, bg = '#0b0b0b'): { home: string; away: string } {
  const home = teamTint(g.home, bg)
  let away = teamTint(g.away, bg)
  if (dist(home, away) < 110) {
    const alt = g.away.altColor ? teamInk(g.away.altColor, undefined, bg) : undefined
    away = alt && dist(home, alt) >= 110 ? alt : '#e8e4da'
  }
  return { home, away }
}

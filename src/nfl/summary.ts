import { pmfFrom, type Pmf } from '../sim/pmf'
import { SI, type NflSimResult, type NflStatKey } from './types'
import type { TeamSim } from './types'

export type Period = 'G' | 'H1' | 'H2' | 'Q1' | 'Q2' | 'Q3' | 'Q4'
export const PERIODS: Period[] = ['G', 'H1', 'H2', 'Q1', 'Q2', 'Q3', 'Q4']

/** Stats a player summary carries. Composite ones are sums of simulated stats. */
export const NFL_STATS = ['pyds', 'cmp', 'att', 'ptd', 'int', 'ryds', 'ratt', 'rtd', 'rec', 'ryd', 'rectd', 'tgt', 'lrec', 'lrush', 'scrim', 'tds', 'fgm', 'fga', 'kpts', 'dsk', 'dtk', 'dsol', 'dtfl', 'dint', 'dpd'] as const
export type NflStatId = typeof NFL_STATS[number]

export interface NflPlayerSummary { id: string; team: 0 | 1; name: string; pos: string; number?: number; status?: string; generic?: boolean; stats: Partial<Record<NflStatId, Pmf>> }

export interface NflSummary {
  n: number
  homeWin: number
  tie: number
  ot: number
  home: Record<Period, Pmf>; away: Record<Period, Pmf>; total: Record<Period, Pmf>; margin: Record<Period, Pmf>
  /** [home, away, nobody] */
  firstTeam: [number, number, number]
  /** First score type overall: [touchdown, field goal, safety or defensive score] */
  firstType: [number, number, number]
  /** First score type by team: firstTypeBy[team][type] */
  firstTypeBy: number[][]
  /** Player id counts */
  firstTd: Record<string, number>
  lastTd: Record<string, number>
  firstTdTeam: [number, number, number]
  /** Chance each team scores a touchdown at all, and total touchdowns */
  tdTotal: Pmf
  /** Highest scoring quarter, ties split */
  highQuarter: number[]
  players: NflPlayerSummary[]
  g: Record<string, number>
  /** Team defense counts for each side's defense: [home defense, away defense]. Sacks and interceptions are the ones that defense made; takeaways add fumbles it recovered. */
  team: Record<'sacks' | 'ints' | 'takeaways', [Pmf, Pmf]>
}

const per = (r: NflSimResult, side: 0 | 1, p: Period): ArrayLike<number> => {
  const o = side * 5
  const n = r.n
  if (p === 'G') { const out = new Int16Array(n); for (let i = 0; i < n; i++) out[i] = r.per[o][i] + r.per[o + 1][i] + r.per[o + 2][i] + r.per[o + 3][i] + r.per[o + 4][i]; return out }
  if (p === 'H1') { const out = new Int16Array(n); for (let i = 0; i < n; i++) out[i] = r.per[o][i] + r.per[o + 1][i]; return out }
  if (p === 'H2') { const out = new Int16Array(n); for (let i = 0; i < n; i++) out[i] = r.per[o + 2][i] + r.per[o + 3][i]; return out }
  return r.per[o + Number(p[1]) - 1]
}

const sumArr = (a: (Int16Array | null)[], n: number): Int16Array | null => {
  const xs = a.filter((x): x is Int16Array => !!x)
  if (!xs.length) return null
  const out = new Int16Array(n)
  for (const x of xs) for (let i = 0; i < n; i++) out[i] += x[i]
  return out
}

export function summarize(r: NflSimResult, home: TeamSim, away: TeamSim): NflSummary {
  const n = r.n
  const hm = {} as Record<Period, Pmf>, am = {} as Record<Period, Pmf>, tt = {} as Record<Period, Pmf>, mg = {} as Record<Period, Pmf>
  for (const p of PERIODS) {
    const h = per(r, 0, p), a = per(r, 1, p)
    const t = new Int16Array(n), m = new Int16Array(n)
    for (let i = 0; i < n; i++) { t[i] = h[i] + a[i]; m[i] = h[i] - a[i] }
    hm[p] = pmfFrom(h); am[p] = pmfFrom(a); tt[p] = pmfFrom(t); mg[p] = pmfFrom(m)
  }
  let hw = 0, tie = 0, ot = 0
  const ft: [number, number, number] = [0, 0, 0], fty: [number, number, number] = [0, 0, 0], ftb = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  const ftd: [number, number, number] = [0, 0, 0]
  const first: Record<string, number> = {}, last: Record<string, number> = {}
  const hq = [0, 0, 0, 0]
  const tdt = new Int16Array(n)
  const tdIdx: number[] = []
  r.ids.forEach((_, i) => { if (r.stat[i][SI.rtd] || r.stat[i][SI.rectd]) tdIdx.push(i) })
  for (let i = 0; i < n; i++) {
    if (r.home[i] > r.away[i]) hw++; else if (r.home[i] === r.away[i]) tie++
    ot += r.ot[i]
    ft[r.firstTeam[i]]++
    if (r.firstTeam[i] < 2) { fty[r.firstType[i]]++; ftb[r.firstTeam[i]][r.firstType[i]]++ }
    ftd[r.firstTdTeam[i]]++
    if (r.firstTd[i] >= 0) first[r.ids[r.firstTd[i]]] = (first[r.ids[r.firstTd[i]]] ?? 0) + 1
    if (r.lastTd[i] >= 0) last[r.ids[r.lastTd[i]]] = (last[r.ids[r.lastTd[i]]] ?? 0) + 1
    const q = [0, 1, 2, 3].map(k => r.per[k][i] + r.per[5 + k][i])
    const mx = Math.max(...q), cnt = q.filter(x => x === mx).length
    q.forEach((x, k) => { if (x === mx) hq[k] += 1 / cnt })
  }
  for (const i of tdIdx) { const a = r.stat[i][SI.rtd], b = r.stat[i][SI.rectd]; for (let g = 0; g < n; g++) tdt[g] += (a ? a[g] : 0) + (b ? b[g] : 0) }
  const info = new Map<string, { p: { name: string; pos: string; number?: number; status?: string; generic?: boolean } }>()
  ;[home, away].forEach(t => [t.qb, ...t.rbs, ...t.rec, t.k].forEach(p => info.set(p.id, { p })))
  ;[home, away].forEach(t => (t.dp ?? []).forEach(d => info.set(d.id, { p: { name: d.name, pos: d.g, number: d.number, status: d.status, generic: d.generic } })))
  const players: NflPlayerSummary[] = r.ids.map((id, i) => {
    const s = r.stat[i]
    const get = (k: NflStatKey) => s[SI[k]]
    const out: Partial<Record<NflStatId, Pmf>> = {}
    const put = (k: NflStatId, a: Int16Array | null) => { if (a) out[k] = pmfFrom(a) }
    put('pyds', get('pyds')); put('cmp', get('cmp')); put('att', get('att')); put('ptd', get('ptd')); put('int', get('int'))
    put('ryds', get('ryds')); put('ratt', get('ratt')); put('rtd', get('rtd'))
    put('rec', get('rec')); put('ryd', get('ryd')); put('rectd', get('rectd')); put('tgt', get('tgt')); put('lrec', get('lrec')); put('lrush', get('lrush'))
    put('tds', sumArr([get('rtd'), get('rectd')], n))
    put('scrim', sumArr([get('ryds'), get('ryd')], n))
    put('fgm', get('fgm')); put('fga', get('fga'))
    put('dsk', get('dsk')); put('dtk', get('dtk')); put('dsol', get('dsol')); put('dtfl', get('dtfl')); put('dint', get('dint')); put('dpd', get('dpd'))
    const fgm = get('fgm'), xpm = get('xpm')
    if (fgm || xpm) { const k = new Int16Array(n); for (let g = 0; g < n; g++) k[g] = (fgm ? fgm[g] * 3 : 0) + (xpm ? xpm[g] : 0); out.kpts = pmfFrom(k) }
    const p = info.get(id)?.p
    return { id, team: r.teamOf[i] as 0 | 1, name: p?.name ?? id, pos: p?.pos ?? '', number: p?.number, status: p?.status, generic: p?.generic, stats: out }
  })
  const g: Record<string, number> = {}
  for (const [k, a] of Object.entries(r.g)) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; g[k] = s / n }
  const tm = (k: string): Pmf => pmfFrom(r.g[k] ?? new Int16Array(n))
  return {
    n, homeWin: (hw + tie / 2) / n, tie: tie / n, ot: ot / n, home: hm, away: am, total: tt, margin: mg,
    firstTeam: ft.map(x => x / n) as [number, number, number], firstType: fty.map(x => x / n) as [number, number, number],
    firstTypeBy: ftb.map(a => a.map(x => x / n)), firstTd: first, lastTd: last, firstTdTeam: ftd.map(x => x / n) as [number, number, number],
    tdTotal: pmfFrom(tdt), highQuarter: hq.map(x => x / n), players, g,
    team: { sacks: [tm('sackA'), tm('sackH')], ints: [tm('intA'), tm('intH')], takeaways: [tm('toA'), tm('toH')] },
  }
}

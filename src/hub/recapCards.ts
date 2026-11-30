/**
 * Recap fun cards, built only from ESPN's box score, team totals and play-by-play scores.
 * Nothing is invented: a card is omitted when the numbers are not there, or they are too thin to stand on.
 * Formulas are published on each card ("How we pick").
 */
import { isFootball, periodLabel, type BoxAthlete, type BoxGroup, type BoxTeam, type GameDetail, type HubGame, type Play, type Sport } from './espn'
import { statOf, winnerOf, type BigStat } from './recap'
import { gameFlow } from './espnStyle'

export type RecapKind = 'potg' | 'dpog' | 'rough' | 'bench' | 'efficiency' | 'run' | 'lead' | 'decider'
export interface FunCard {
  kind: RecapKind
  key: string
  /** Small white label */
  eyebrow: string
  title: string
  sub?: string
  /** The actual ESPN stat line shown under the pick */
  line: string
  big?: BigStat[]
  side?: 'home' | 'away'
  /** Player id, when the card is about one person (for the share sheet) */
  id?: string
  rule: string
  /** Light, no insults */
  blurb?: string
}

type Side = 'home' | 'away'
const n0 = (v?: string) => { const x = Number(v); return Number.isFinite(x) ? x : 0 }
const made = (v?: string) => { const m = /^(\d+)[-/](\d+)$/.exec((v ?? '').replace(/\s/g, '')); return m ? [Number(m[1]), Number(m[2])] as const : [0, 0] as const }
const pct = (m: number, a: number) => (a > 0 ? (100 * m) / a : 0)
const slash = (v?: string) => (v ? v.replace('-', '/') : undefined)

/** ESPN box-score fields only: athlete.position.abbreviation and jersey. Never guessed. */
const whoOf = (d: Pick<GameDetail, 'roster' | 'box'>, id: string, side: Side) => {
  const r = d.roster?.[id]
  const a = d.box.find(b => b.side === side)?.groups.flatMap(g => g.athletes).find(x => x.id === id)
  // Prefer the box athlete, then the roster entry (both are filled from ESPN's position.abbreviation).
  const pos = (a?.pos || r?.pos || '').trim() || undefined
  return { short: r?.short || a?.short || '', name: r?.name || a?.name || r?.short || a?.short || '', pos, jersey: a?.jersey || r?.jersey, headshot: r?.headshot || a?.headshot, starter: a?.starter === true }
}
const subOf = (d: GameDetail, g: HubGame, id: string, side: Side) => {
  const w = whoOf(d, id, side), t = g[side]
  return [t.short || t.abbr, w.pos, w.jersey && `#${w.jersey}`].filter(Boolean).join(' · ')
}

// ---------- Player of the Game (existing published rule, moved here) ----------
export interface PotgPick { id: string; side: 'home' | 'away'; score: number; big: BigStat[]; caption: string; rule: string }

export const POTG_RULE_HOOPS = 'Best on the winning team by Game Score plus a scoring bonus: 1.5 PTS + 0.4 FGM − 0.7 FGA − 0.4 (FTA − FTM) + 0.7 OREB + 0.3 DREB + STL + 0.7 AST + 0.7 BLK − 0.4 PF − TO'
export const POTG_RULE_FOOTBALL = 'Highest impact on the winning team: pass yds ÷ 25 + 4 per pass TD − 2 per INT thrown + rush and rec yds ÷ 10 + 6 per rush or rec TD + 1 per catch; defense 0.5 per tackle + 3 per sack + 5 per INT made'

/** One player from the winning team by a fixed, published stat rule. Null without a winner or a box score. */
export function playerOfTheGame(d: Pick<GameDetail, 'box'>, sport: Sport, winner: 'home' | 'away' | null): PotgPick | null {
  if (!winner) return null
  const t = d.box.find(b => b.side === winner)
  if (!t) return null
  if (!isFootball(sport)) {
    const gr = t.groups[0]
    if (!gr) return null
    let best: PotgPick | null = null
    for (const a of gr.athletes) {
      if (a.dnp) continue
      const s = (l: string) => statOf(gr, a, l)
      const [fgm, fga] = made(s('FG')), [ftm, fta] = made(s('FT'))
      const pts = n0(s('PTS')), reb = n0(s('REB')), ast = n0(s('AST'))
      const gs = pts + 0.4 * fgm - 0.7 * fga - 0.4 * (fta - ftm) + 0.7 * n0(s('OREB')) + 0.3 * n0(s('DREB')) + n0(s('STL')) + 0.7 * ast + 0.7 * n0(s('BLK')) - 0.4 * n0(s('PF')) - n0(s('TO')) + 0.5 * pts
      if (best && gs <= best.score) continue
      const big: BigStat[] = [{ v: String(pts), l: 'PTS' }, { v: String(reb), l: 'REB' }, { v: String(ast), l: 'AST' }]
      const fg = s('FG'); big.push(fg ? { v: fg.replace('-', '/'), l: 'FG' } : { v: s('STL') ?? '0', l: 'STL' })
      const extra = [['STL', s('STL')], ['BLK', s('BLK')], ['3PT', s('3PT')]].filter(([l, v]) => v && (l === '3PT' ? made(v)[0] >= 2 : n0(v) >= 2)).map(([l, v]) => (l === '3PT' ? `${v!.replace('-', '/')} 3PT` : `${v} ${l}`))
      best = { id: a.id, side: winner, score: Math.round(gs * 10) / 10, big, caption: [`${pts} PTS`, `${reb} REB`, `${ast} AST`, ...(fg ? [`${fg.replace('-', '/')} FG`] : []), ...extra].join(', '), rule: POTG_RULE_HOOPS }
    }
    return best
  }
  const by = new Map<string, { score: number; parts: { key: string; w: number; big: BigStat[]; line: string }[] }>()
  const add = (id: string, key: string, w: number, big: BigStat[], line: string) => { const x = by.get(id) ?? { score: 0, parts: [] }; x.score += w; x.parts.push({ key, w, big, line }); by.set(id, x) }
  for (const gr of t.groups as BoxGroup[]) for (const a of gr.athletes) {
    if (a.dnp) continue
    const s = (l: string) => statOf(gr, a, l)
    const k = gr.key ?? ''
    if (k === 'passing') { const y = n0(s('YDS')), td = n0(s('TD')), int = n0(s('INT')); add(a.id, k, y / 25 + 4 * td - 2 * int, [{ v: String(y), l: 'PASS YDS' }, { v: String(td), l: 'TD' }, { v: String(int), l: 'INT' }, { v: (s('C/ATT') ?? '0/0').replace('-', '/'), l: 'C/ATT' }], `${(s('C/ATT') ?? '').replace('-', '/')} ${y} pass yds${td ? `, ${td} TD` : ''}, ${int} INT`.trim()) }
    if (k === 'rushing') { const y = n0(s('YDS')), td = n0(s('TD')); add(a.id, k, y / 10 + 6 * td, [{ v: String(y), l: 'RUSH YDS' }, { v: s('CAR') ?? '0', l: 'CAR' }, { v: String(td), l: 'TD' }, { v: s('AVG') ?? '0', l: 'AVG' }], `${s('CAR') ?? 0} car, ${y} rush yds${td ? `, ${td} TD` : ''}`) }
    if (k === 'receiving') { const y = n0(s('YDS')), td = n0(s('TD')), r = n0(s('REC')); add(a.id, k, y / 10 + 6 * td + r, [{ v: String(y), l: 'REC YDS' }, { v: String(r), l: 'REC' }, { v: String(td), l: 'TD' }, ...(s('TGTS') ? [{ v: s('TGTS')!, l: 'TGT' }] : [{ v: s('LONG') ?? '0', l: 'LONG' }])], `${r} rec, ${y} rec yds${td ? `, ${td} TD` : ''}${s('TGTS') ? `, ${s('TGTS')} tgt` : ''}`) }
    if (k === 'defensive') { const tk = n0(s('TOT')), sk = n0(s('SACKS')); add(a.id, k, 0.5 * tk + 3 * sk, [{ v: String(tk), l: 'TACKLES' }, { v: String(sk), l: 'SACKS' }, { v: s('TFL') ?? '0', l: 'TFL' }, { v: s('PD') ?? '0', l: 'PD' }], `${tk} tkl, ${sk} sacks${n0(s('TFL')) ? `, ${s('TFL')} TFL` : ''}`) }
    if (k === 'interceptions') { const i = n0(s('INT')); if (i) add(a.id, k, 5 * i, [{ v: String(i), l: 'INT' }], `${i} INT`) }
  }
  let bestId = '', bestS = -Infinity
  for (const [id, x] of by) if (x.score > bestS) { bestS = x.score; bestId = id }
  const x = by.get(bestId)
  if (!x) return null
  const fb = footballLine(d.box, bestId)
  const h = footballHasOffense(fb) ? footballHeadline(fb) : { big: footballDefChips(fb), line: x.parts.sort((a, b) => b.w - a.w).filter((p, i) => i === 0 || p.w >= 3).map(p => p.line).join(' · ') }
  return { id: bestId, side: winner, score: Math.round(bestS * 10) / 10, big: h.big, caption: h.line, rule: POTG_RULE_FOOTBALL }
}

// ---------- box helpers ----------
interface HoopsRow { a: BoxAthlete; gr: BoxGroup; side: Side }
const hoopsRows = (box: BoxTeam[]): HoopsRow[] => {
  const out: HoopsRow[] = []
  for (const t of box) {
    const gr = t.groups[0]
    if (!gr) continue
    for (const a of gr.athletes) if (!a.dnp) out.push({ a, gr, side: t.side })
  }
  return out
}
const sOf = (gr: BoxGroup, a: BoxAthlete) => (l: string) => statOf(gr, a, l)

/** Read a team total by ESPN abbreviation, label or name (football often has no abbreviation). */
export function teamTotal(t: BoxTeam | undefined, ...keys: string[]): string | undefined {
  if (!t) return undefined
  const want = keys.map(k => k.toLowerCase().replace(/[^a-z0-9%]/g, ''))
  for (const x of t.totals) {
    const have = [x.abbr, x.label].filter((v): v is string => !!v).map(v => v.toLowerCase().replace(/[^a-z0-9%]/g, ''))
    if (have.some(h => want.includes(h))) return x.value || undefined
  }
  return undefined
}
const numTotal = (t: BoxTeam | undefined, ...keys: string[]) => n0(teamTotal(t, ...keys))

const clockSec = (mmss: string) => {
  const m = /^(\d+):(\d+)$/.exec(mmss)
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN
}

/** One player's ESPN football box, summed across passing, rushing, receiving and defense groups. */
export interface FbLine {
  passYds: number; passTd: number; int: number; catt?: string
  rushYds: number; rushTd: number; car: number
  recYds: number; recTd: number; rec: number; tgt?: string; recLong?: string
  tot: number; sacks: number; tfl: number; pd: number; defInt: number; ff: number; fr: number
  fum: number; lost: number
  rtg?: string; passSacks?: string; qbHits?: number
}
export function footballLine(box: BoxTeam[], id: string): FbLine {
  const s: FbLine = { passYds: 0, passTd: 0, int: 0, rushYds: 0, rushTd: 0, car: 0, recYds: 0, recTd: 0, rec: 0, tot: 0, sacks: 0, tfl: 0, pd: 0, defInt: 0, ff: 0, fr: 0, fum: 0, lost: 0 }
  for (const t of box) for (const gr of t.groups) {
    const a = gr.athletes.find(x => x.id === id)
    if (!a || a.dnp) continue
    const get = sOf(gr, a)
    const k = gr.key ?? ''
    if (k === 'passing') {
      s.passYds += n0(get('YDS')); s.passTd += n0(get('TD')); s.int += n0(get('INT'))
      const ca = get('C/ATT'); if (ca) s.catt = ca.replace('-', '/')
      const rtg = get('RTG'); if (rtg && rtg !== '0') s.rtg = rtg
      const sk = get('SACKS'); if (sk && sk !== '0' && sk !== '0-0') s.passSacks = sk
    }
    // 0-carry and 0-catch rows (a QB listed under receiving with 0 rec) are ignored
    if (k === 'rushing') { const car = n0(get('CAR')); if (car <= 0) continue; s.rushYds += n0(get('YDS')); s.rushTd += n0(get('TD')); s.car += car }
    if (k === 'receiving') { const rec = n0(get('REC')); if (rec <= 0) continue; s.recYds += n0(get('YDS')); s.recTd += n0(get('TD')); s.rec += rec; const tg = get('TGTS'); if (tg) s.tgt = tg; const lg = get('LONG'); if (lg) s.recLong = lg }
    if (k === 'defensive') { s.tot += n0(get('TOT')); s.sacks += n0(get('SACKS')); s.tfl += n0(get('TFL')); s.pd += n0(get('PD')); s.ff += ffOf(get); const hits = get('QB HTS'); if (hits) s.qbHits = (s.qbHits ?? 0) + n0(hits) }
    if (k === 'interceptions') s.defInt += n0(get('INT'))
    if (k === 'fumbles') { s.fr += n0(get('REC')); s.fum += n0(get('FUM')); s.lost += n0(get('LOST')) }
  }
  return s
}
export type FootballRole = 'passer' | 'rusher' | 'receiver' | 'dual' | 'defense'
export type FootballHint = 'int' | 'fumble' | 'rush-eff' | 'rec-eff'
export function footballHintFromRecap(kind?: string, blurb?: string, line?: string): FootballHint | undefined {
  if (kind === 'rough') {
    if (blurb && /throws found/.test(blurb)) return 'int'
    if (line && /\bINT\b/.test(line) && !/FUM/.test(line)) return 'int'
    return 'fumble'
  }
  if (kind === 'efficiency') return (blurb && /runner/.test(blurb)) ? 'rush-eff' : 'rec-eff'
  return undefined
}
export function recapShareBadge(kind?: string, eyebrow?: string): string | undefined {
  if (kind === 'potg') return 'Player of the Game'
  if (kind === 'dpog') return 'Defensive Player'
  if (kind === 'rough') return 'Rough Day'
  if (kind === 'efficiency') return 'Efficiency King'
  if (!eyebrow) return undefined
  return eyebrow.replace(/ so far$/, '')
}

export const footballPassAttempts = (s: FbLine) => (s.catt ? made(s.catt)[1] : 0)
const rushMeaningful = (s: FbLine) => s.rushTd > 0 || s.rushYds >= 20 || s.car >= 5

/** Primary role from the stat that triggered the card, then from volume. Pass attempts >= 5, or an INT-thrown pick, is always a passer. */
export function footballRole(s: FbLine, hint?: FootballHint): FootballRole {
  if (hint === 'int' || footballPassAttempts(s) >= 5) return 'passer'
  if (hint === 'rush-eff') return 'rusher'
  if (hint === 'rec-eff') return 'receiver'
  if (s.car > 0 && s.rec > 0) return 'dual'
  if (s.rec > 0) return 'receiver'
  if (s.car > 0) return 'rusher'
  if (s.tot || s.sacks || s.defInt || s.ff || s.fr) return 'defense'
  return 'passer'
}

/** Passing TDs stay in the passing figures; rush and rec TDs are named separately when they are present. Never a combined total next to C/ATT. */
const rushTdBit = (s: FbLine) => s.rushTd > 0 ? `, ${s.rushTd} rush TD` : ''
const recTdBit = (s: FbLine) => s.recTd > 0 ? `, ${s.recTd} rec TD` : ''

export function footballHeadline(s: FbLine, hint?: FootballHint): { role: FootballRole; big: BigStat[]; secondary: BigStat[]; line: string } {
  const role = footballRole(s, hint)
  const scrimTd = s.rushTd + s.recTd
  if (hint === 'fumble') {
    const big: BigStat[] = [{ v: String(s.lost), l: 'LOST' }, { v: String(s.fum), l: 'FUM' }]
    if (s.catt) big.push({ v: s.catt, l: 'C/ATT' })
    else if (s.car > 0) big.push({ v: String(s.car), l: 'CAR' })
    if (s.int) big.push({ v: String(s.int), l: 'INT' })
    const line = `${s.fum} FUM, ${s.lost} lost${s.catt ? ` · ${s.catt}, ${s.passYds} pass yds` : ''}`
    return { role, big: big.slice(0, 4), secondary: [], line }
  }
  if (role === 'passer') {
    const big: BigStat[] = []
    if (s.catt) big.push({ v: s.catt, l: 'C/ATT' })
    big.push({ v: String(s.passYds), l: 'PASS YDS' }, { v: String(s.passTd), l: 'TD' }, { v: String(s.int), l: 'INT' })
    const secondary: BigStat[] = []
    if (s.rtg) secondary.push({ v: s.rtg, l: 'RTG' })
    if (rushMeaningful(s)) secondary.push({ v: String(s.rushYds), l: 'RUSH YDS' })
    if (s.rushTd > 0) secondary.push({ v: String(s.rushTd), l: 'RUSH TD' })
    if (s.recTd > 0) secondary.push({ v: String(s.recTd), l: 'REC TD' })
    if (s.passSacks) secondary.push({ v: s.passSacks, l: 'SACKS' })
    if (s.lost > 0) secondary.push({ v: String(s.lost), l: 'LOST' })
    const rushBit = rushMeaningful(s) ? ` · ${s.car} car, ${s.rushYds} rush yds${rushTdBit(s)}` : rushTdBit(s).replace(/^, /, ' · ')
    const line = `${s.catt ? `${s.catt}, ` : ''}${s.passYds} pass yds${s.passTd ? `, ${s.passTd} TD` : ''}, ${s.int} INT${rushBit}${recTdBit(s)}`
    return { role, big: big.slice(0, 4), secondary, line }
  }
  if (role === 'dual') {
    const scrim = s.rushYds + s.recYds
    const big: BigStat[] = [{ v: String(scrim), l: 'SCRIM YDS' }]
    if (scrimTd > 0) big.push({ v: String(scrimTd), l: 'TD' })
    if (s.recYds >= s.rushYds) { big.push({ v: String(s.recYds), l: 'REC YDS' }); big.push({ v: String(s.rushYds), l: 'RUSH YDS' }) }
    else { big.push({ v: String(s.rushYds), l: 'RUSH YDS' }); big.push({ v: String(s.recYds), l: 'REC YDS' }) }
    const tdLine = s.rushTd && s.recTd ? `${rushTdBit(s)}${recTdBit(s)}` : (scrimTd ? `, ${scrimTd} TD` : '')
    const line = `${s.rec} rec, ${s.recYds} rec yds${s.tgt ? `, ${s.tgt} tgt` : ''} · ${s.car} car, ${s.rushYds} rush yds${tdLine}`
    const secondary: BigStat[] = []
    if (s.rec > 0) secondary.push({ v: String(s.rec), l: 'REC' })
    if (s.car >= 5) secondary.push({ v: String(s.car), l: 'CAR' })
    if (s.tgt && n0(s.tgt) >= 5) secondary.push({ v: s.tgt, l: 'TGT' })
    return { role, big: big.slice(0, 4), secondary, line }
  }
  if (role === 'receiver') {
    const ypr = s.rec ? s.recYds / s.rec : 0
    const big: BigStat[] = [{ v: String(s.recYds), l: 'REC YDS' }, { v: String(s.rec), l: 'REC' }]
    if (hint === 'rec-eff' && s.rec) big.unshift({ v: ypr.toFixed(1), l: 'YDS/REC' })
    if (s.recTd > 0) big.push({ v: String(s.recTd), l: 'TD' })
    else if (s.tgt) big.push({ v: s.tgt, l: 'TGT' })
    else if (s.recLong) big.push({ v: s.recLong, l: 'LONG' })
    const secondary: BigStat[] = []
    if (s.car > 0) secondary.push({ v: String(s.rushYds), l: 'RUSH YDS' })
    if (s.rushTd > 0) secondary.push({ v: String(s.rushTd), l: 'RUSH TD' })
    const extra = s.car > 0 ? ` · ${s.car} car, ${s.rushYds} rush yds${rushTdBit(s)}` : rushTdBit(s).replace(/^, /, ' · ')
    const line = `${s.rec} rec, ${s.recYds} rec yds${hint === 'rec-eff' ? `, ${ypr.toFixed(1)} yds/rec` : ''}${s.recTd ? `, ${s.recTd} TD` : ''}${extra}`
    return { role, big: big.slice(0, 4), secondary, line }
  }
  if (role === 'rusher') {
    const avg = s.car ? s.rushYds / s.car : 0
    const big: BigStat[] = []
    if (hint === 'rush-eff') big.push({ v: avg.toFixed(1), l: 'AVG' })
    big.push({ v: String(s.rushYds), l: 'RUSH YDS' }, { v: String(s.car), l: 'CAR' })
    if (s.rushTd > 0) big.push({ v: String(s.rushTd), l: 'TD' })
    else if (!hint) big.push({ v: avg.toFixed(1), l: 'AVG' })
    const secondary: BigStat[] = []
    if (s.rec > 0) secondary.push({ v: String(s.recYds), l: 'REC YDS' })
    if (s.recTd > 0) secondary.push({ v: String(s.recTd), l: 'REC TD' })
    const extra = s.rec > 0 ? ` · ${s.rec} rec, ${s.recYds} rec yds${recTdBit(s)}` : recTdBit(s).replace(/^, /, ' · ')
    const line = `${s.car} car, ${s.rushYds} rush yds, ${avg.toFixed(1)} AVG${s.rushTd ? `, ${s.rushTd} TD` : ''}${extra}`
    return { role, big: big.slice(0, 4), secondary, line }
  }
  const defBig = footballDefChips(s)
  const defSec: BigStat[] = []
  if (s.qbHits && s.qbHits >= 2 && !defBig.some(b => b.l === 'HITS')) defSec.push({ v: String(s.qbHits), l: 'HITS' })
  return { role, big: defBig, secondary: defSec, line: [s.tot ? `${s.tot} TOT` : '', s.sacks ? `${s.sacks} SACKS` : '', s.tfl ? `${s.tfl} TFL` : ''].filter(Boolean).join(', ') }
}

const footballHasOffense = (s: FbLine) => footballPassAttempts(s) >= 1 || s.passYds > 0 || s.car > 0 || s.rec > 0
function footballOffChips(s: FbLine, hint?: FootballHint): BigStat[] { return footballHeadline(s, hint).big }

/** Defensive chips: real numbers only. Never pad with a 0 PD when they had a sack, INT, FF or FR. */
function footballDefChips(s: { tot: number; sacks: number; tfl: number; pd: number; defInt?: number; int?: number; ff: number; fr: number }): BigStat[] {
  const defInt = s.defInt ?? s.int ?? 0
  return [
    ...(s.tot ? [{ v: String(s.tot), l: 'TACKLES' }] : []),
    ...(s.sacks ? [{ v: String(s.sacks), l: 'SACKS' }] : []),
    ...(defInt ? [{ v: String(defInt), l: 'INT' }] : []),
    ...(s.ff ? [{ v: String(s.ff), l: 'FF' }] : []),
    ...(s.fr ? [{ v: String(s.fr), l: 'FR' }] : []),
    ...(s.tfl ? [{ v: String(s.tfl), l: 'TFL' }] : []),
    ...(s.pd ? [{ v: String(s.pd), l: 'PD' }] : []),
  ].slice(0, 4)
}

// ---------- defensive player ----------
export const DPOG_RULE_HOOPS = 'Highest defensive mark in the game: 2 per steal + 2 per block + 1 per defensive rebound. Shown when that mark is at least 4.'
export const DPOG_RULE_FOOTBALL = 'Highest defensive mark in the game: 0.5 per tackle + 3 per sack + 5 per INT + 3 per forced fumble (when ESPN lists FF) + 2 per TFL + 1 per pass defended + 1.5 per fumble recovery. Shown when that mark is at least 5.'

function hoopsDpog(rows: HoopsRow[], skip?: string): { id: string; side: Side; score: number; stl: number; blk: number; dreb: number; line: string; big: BigStat[] } | null {
  let best: { id: string; side: Side; score: number; stl: number; blk: number; dreb: number; line: string; big: BigStat[] } | null = null
  for (const { a, gr, side } of rows) {
    if (a.id === skip) continue
    const s = sOf(gr, a)
    const stl = n0(s('STL')), blk = n0(s('BLK')), dreb = n0(s('DREB'))
    const score = 2 * stl + 2 * blk + dreb
    if (score < 4) continue
    if (best && score <= best.score) continue
    const bits = [stl ? `${stl} STL` : '', blk ? `${blk} BLK` : '', dreb ? `${dreb} DREB` : ''].filter(Boolean)
    best = { id: a.id, side, score, stl, blk, dreb, line: bits.join(', '), big: [{ v: String(stl), l: 'STL' }, { v: String(blk), l: 'BLK' }, { v: String(dreb), l: 'DREB' }, { v: s('REB') ?? '0', l: 'REB' }] }
  }
  return best
}

function ffOf(s: (l: string) => string | undefined) {
  // ESPN sometimes sends FF; many boxes do not. Never invent it.
  for (const l of ['FF', 'FFUM', 'FORCED']) { const v = s(l); if (v !== undefined) return n0(v) }
  return 0
}
function frOf(s: (l: string) => string | undefined) {
  for (const l of ['FR', 'FUM REC']) { const v = s(l); if (v !== undefined) return n0(v) }
  return 0
}

function footballDpog(box: BoxTeam[], skip?: string): { id: string; side: Side; score: number; line: string; big: BigStat[] } | null {
  const by = new Map<string, { side: Side; score: number; tot: number; sacks: number; tfl: number; pd: number; int: number; ff: number; fr: number }>()
  const bump = (id: string, side: Side, part: Partial<typeof by extends Map<string, infer V> ? V : never> & { score: number }) => {
    const x = by.get(id) ?? { side, score: 0, tot: 0, sacks: 0, tfl: 0, pd: 0, int: 0, ff: 0, fr: 0 }
    x.score += part.score
    if (part.tot) x.tot += part.tot
    if (part.sacks) x.sacks += part.sacks
    if (part.tfl) x.tfl += part.tfl
    if (part.pd) x.pd += part.pd
    if (part.int) x.int += part.int
    if (part.ff) x.ff += part.ff
    if (part.fr) x.fr += part.fr
    by.set(id, x)
  }
  for (const t of box) for (const gr of t.groups) {
    const k = gr.key ?? ''
    for (const a of gr.athletes) {
      if (a.dnp || a.id === skip) continue
      const s = sOf(gr, a)
      if (k === 'defensive') {
        const tot = n0(s('TOT')), sk = n0(s('SACKS')), tfl = n0(s('TFL')), pd = n0(s('PD')), ff = ffOf(s)
        bump(a.id, t.side, { score: 0.5 * tot + 3 * sk + 2 * tfl + pd + 3 * ff, tot, sacks: sk, tfl, pd, ff })
      }
      if (k === 'interceptions') { const i = n0(s('INT')); if (i) bump(a.id, t.side, { score: 5 * i, int: i }) }
      if (k === 'fumbles') { const rec = n0(s('REC')); if (rec) bump(a.id, t.side, { score: 1.5 * rec, fr: rec }) }
    }
  }
  let best: { id: string; side: Side; score: number; line: string; big: BigStat[] } | null = null
  for (const [id, x] of by) {
    if (x.score < 5) continue
    if (best && x.score <= best.score) continue
    const bits = [x.tot ? `${x.tot} TOT` : '', x.sacks ? `${x.sacks} SACK${x.sacks === 1 ? '' : 'S'}` : '', x.tfl ? `${x.tfl} TFL` : '', x.int ? `${x.int} INT` : '', x.ff ? `${x.ff} FF` : '', x.fr ? `${x.fr} FR` : '', x.pd ? `${x.pd} PD` : ''].filter(Boolean)
    best = { id, side: x.side, score: Math.round(x.score * 10) / 10, line: bits.join(', '), big: footballDefChips(x) }
  }
  return best
}

// ---------- rough day ----------
export const ROUGH_RULE_HOOPS = 'The roughest shooting night with at least 6 field goal tries and 30% or worse, or the most turnovers when that is 5 or more. Never the player of the game.'
export const ROUGH_RULE_FOOTBALL = 'The roughest passing night with at least 2 interceptions thrown, or 2 or more fumbles lost. Never the player of the game.'

function hoopsRough(rows: HoopsRow[], skip?: string): { id: string; side: Side; line: string; big: BigStat[]; blurb: string; title: string } | null {
  type C = { id: string; side: Side; line: string; big: BigStat[]; blurb: string; title: string; rank: number }
  const cands: C[] = []
  for (const { a, gr, side } of rows) {
    if (a.id === skip) continue
    const s = sOf(gr, a)
    const [fgm, fga] = made(s('FG')), [tpm, tpa] = made(s('3PT')), to = n0(s('TO')), pts = n0(s('PTS'))
    if (fga >= 6 && pct(fgm, fga) <= 30) {
      const fg = `${fgm}/${fga} FG`, three = tpa >= 3 ? `, ${tpm}/${tpa} 3PT` : ''
      cands.push({ id: a.id, side, rank: 200 - pct(fgm, fga) + fga, title: 'Rough night from the floor', blurb: 'The looks were there. The ball was not falling.', line: `${fg}${three}, ${pts} PTS`, big: [{ v: `${fgm}/${fga}`, l: 'FG' }, { v: tpa ? `${tpm}/${tpa}` : String(pts), l: tpa ? '3PT' : 'PTS' }, { v: String(pts), l: 'PTS' }, { v: String(to), l: 'TO' }] })
    }
    if (to >= 5) {
      cands.push({ id: a.id, side, rank: 80 + to * 10, title: 'A heavy turnover night', blurb: 'The ball would not stay put.', line: `${to} TO, ${pts} PTS`, big: [{ v: String(to), l: 'TO' }, { v: String(pts), l: 'PTS' }, { v: s('AST') ?? '0', l: 'AST' }, { v: (s('FG') ?? '0-0').replace('-', '/'), l: 'FG' }] })
    }
  }
  cands.sort((a, b) => b.rank - a.rank)
  return cands[0] ?? null
}

function footballRough(box: BoxTeam[], skip?: string): { id: string; side: Side; line: string; big: BigStat[]; blurb: string; title: string } | null {
  type C = { id: string; side: Side; line: string; big: BigStat[]; blurb: string; title: string; rank: number }
  const cands: C[] = []
  for (const t of box) for (const gr of t.groups) {
    const k = gr.key ?? ''
    for (const a of gr.athletes) {
      if (a.dnp || a.id === skip) continue
      const s = sOf(gr, a)
      if (k === 'passing') {
        const int = n0(s('INT')), y = n0(s('YDS')), td = n0(s('TD')), ca = (s('C/ATT') ?? '0/0').replace('-', '/')
        if (int >= 2) cands.push({ id: a.id, side: t.side, rank: 100 + int * 20 - td * 5, title: 'A tough day throwing it', blurb: 'Too many throws found the other team.', line: `${ca}, ${y} pass yds, ${td} TD, ${int} INT`, big: [{ v: String(int), l: 'INT' }, { v: String(y), l: 'PASS YDS' }, { v: String(td), l: 'TD' }, { v: ca, l: 'C/ATT' }] })
      }
      if (k === 'fumbles') {
        const lost = n0(s('LOST')), fum = n0(s('FUM'))
        if (lost >= 2) cands.push({ id: a.id, side: t.side, rank: 70 + lost * 15, title: 'A heavy fumble night', blurb: 'The ball would not stay put.', line: `${fum} FUM, ${lost} lost`, big: [{ v: String(lost), l: 'LOST' }, { v: String(fum), l: 'FUM' }] })
      }
    }
  }
  cands.sort((a, b) => b.rank - a.rank)
  const top = cands[0]
  if (!top) return null
  const hint: FootballHint = /throws found the other team/.test(top.blurb) ? 'int' : 'fumble'
  const h = footballHeadline(footballLine(box, top.id), hint)
  return { ...top, line: h.line, big: h.big }
}

// ---------- bench ----------
export const BENCH_RULE = 'Highest scorer among players ESPN marks as not starters, shown at 10 or more points. "The bench showed up" when two or more bench players scored in double figures and the bench totaled 25 or more.'

function hoopsBench(rows: HoopsRow[]): { kind: 'mob' | 'scorer'; id: string; side: Side; pts: number; line: string; blurb: string; eyebrow: string; titleName: string; benchPts: number; double: number } | null {
  const bench = rows.filter(r => !r.a.starter)
  if (!bench.length) return null
  const scores = bench.map(r => ({ ...r, pts: n0(sOf(r.gr, r.a)('PTS')) })).filter(r => r.pts > 0)
  if (!scores.length) return null
  const bySide = (s: Side) => scores.filter(x => x.side === s)
  let mob: { side: Side; total: number; double: number } | null = null
  for (const side of ['away', 'home'] as const) {
    const xs = bySide(side), total = xs.reduce((a, x) => a + x.pts, 0), double = xs.filter(x => x.pts >= 10).length
    if (total >= 25 && double >= 2 && (!mob || total > mob.total)) mob = { side, total, double }
  }
  const top = [...scores].sort((a, b) => b.pts - a.pts)[0]
  if (top.pts < 10) return null
  const lineOf = (r: typeof top) => {
    const s = sOf(r.gr, r.a)
    return [`${r.pts} PTS`, s('REB') && `${s('REB')} REB`, s('AST') && `${s('AST')} AST`].filter(Boolean).join(', ')
  }
  if (mob) {
    const lead = bySide(mob.side).sort((a, b) => b.pts - a.pts)[0]
    return { kind: 'mob', id: lead.a.id, side: mob.side, pts: lead.pts, benchPts: mob.total, double: mob.double, line: `Bench ${mob.total} PTS · ${lineOf(lead)}`, blurb: 'The bench showed up.', eyebrow: 'Bench mob', titleName: '' }
  }
  return { kind: 'scorer', id: top.a.id, side: top.side, pts: top.pts, benchPts: top.pts, double: 1, line: lineOf(top), blurb: 'The top scorer off the bench.', eyebrow: 'Top bench scorer', titleName: '' }
}

// ---------- efficiency ----------
export const EFF_RULE_HOOPS = 'Best true shooting percentage (PTS ÷ 2 ÷ (FGA + 0.44 × FTA)) with at least 8 field goal tries (6 in college) and 62% or better. A different player than the player of the game.'
export const EFF_RULE_FOOTBALL = 'Best yards per carry with at least 10 carries and 5.5 yards each, or best yards per catch with at least 4 catches and 15 yards each. A different player than the player of the game.'

function hoopsEff(rows: HoopsRow[], sport: Sport, skip?: string): { id: string; side: Side; ts: number; line: string; big: BigStat[] } | null {
  const minA = sport === 'cbb' ? 6 : 8
  let best: { id: string; side: Side; ts: number; line: string; big: BigStat[] } | null = null
  for (const { a, gr, side } of rows) {
    if (a.id === skip) continue
    const s = sOf(gr, a)
    const [fgm, fga] = made(s('FG')), [ftm, fta] = made(s('FT')), pts = n0(s('PTS'))
    if (fga < minA) continue
    const den = 2 * (fga + 0.44 * fta)
    if (den <= 0) continue
    const ts = pts / den
    if (ts < 0.62) continue
    if (best && ts <= best.ts) continue
    const three = s('3PT')
    best = { id: a.id, side, ts, line: `${Math.round(ts * 100)}% TS, ${fgm}/${fga} FG${three && made(three)[1] >= 2 ? `, ${slash(three)} 3PT` : ''}, ${pts} PTS`, big: [{ v: `${Math.round(ts * 100)}%`, l: 'TS' }, { v: `${fgm}/${fga}`, l: 'FG' }, { v: String(pts), l: 'PTS' }, { v: slash(s('FT')) ?? '0/0', l: 'FT' }] }
  }
  return best
}

function footballEff(box: BoxTeam[], skip?: string): { id: string; side: Side; line: string; big: BigStat[]; blurb: string } | null {
  type C = { id: string; side: Side; line: string; big: BigStat[]; blurb: string; rank: number }
  const cands: C[] = []
  for (const t of box) for (const gr of t.groups) {
    const k = gr.key ?? ''
    for (const a of gr.athletes) {
      if (a.dnp || a.id === skip) continue
      const s = sOf(gr, a)
      if (k === 'rushing') {
        const car = n0(s('CAR')), y = n0(s('YDS')), avg = n0(s('AVG')) || (car ? y / car : 0), td = n0(s('TD'))
        if (car >= 10 && avg >= 5.5) cands.push({ id: a.id, side: t.side, rank: avg * 10 + y / 20, blurb: 'The most efficient runner.', line: `${car} car, ${y} yds, ${avg.toFixed(1)} AVG${td ? `, ${td} TD` : ''}`, big: [{ v: avg.toFixed(1), l: 'AVG' }, { v: String(y), l: 'RUSH YDS' }, { v: String(car), l: 'CAR' }, { v: String(td), l: 'TD' }] })
      }
      if (k === 'receiving') {
        const rec = n0(s('REC')), y = n0(s('YDS')), td = n0(s('TD')), ypr = rec ? y / rec : 0
        if (rec >= 4 && ypr >= 15) cands.push({ id: a.id, side: t.side, rank: ypr * 8 + y / 20, blurb: 'The most explosive catch night.', line: `${rec} rec, ${y} yds, ${ypr.toFixed(1)} yds/rec${td ? `, ${td} TD` : ''}`, big: [{ v: ypr.toFixed(1), l: 'YDS/REC' }, { v: String(y), l: 'REC YDS' }, { v: String(rec), l: 'REC' }, { v: String(td), l: 'TD' }] })
      }
    }
  }
  cands.sort((a, b) => b.rank - a.rank)
  const top = cands[0]
  if (!top) return null
  const hint: FootballHint = /runner/.test(top.blurb) ? 'rush-eff' : 'rec-eff'
  const h = footballHeadline(footballLine(box, top.id), hint)
  return { ...top, line: h.line, big: h.big, blurb: top.blurb }
}

// ---------- biggest run from real play scores ----------
export const RUN_RULE = 'The longest streak of unanswered points, from ESPN\'s running score on each play. Shown at 8 or more points (basketball) or 10 or more (football).'

export interface ScoreRun { side: Side; pts: number; startPeriod: number; endPeriod: number; startClock: string; endClock: string; fromAway: number; fromHome: number; toAway: number; toHome: number }

/** Consecutive unanswered scoring, oldest first plays. A score correction that goes backwards is skipped. */
export function biggestRun(plays: Play[]): ScoreRun | null {
  const chrono = [...plays].filter(p => p.period > 0).sort((a, b) => a.seq - b.seq)
  if (chrono.length < 2) return null
  let lastA = 0, lastH = 0
  let cur: ScoreRun | null = null
  let best: ScoreRun | null = null
  const consider = (r: ScoreRun | null) => { if (r && (!best || r.pts > best.pts)) best = r }
  for (const p of chrono) {
    const da = p.awayScore - lastA, dh = p.homeScore - lastH
    if (da < 0 || dh < 0) { lastA = p.awayScore; lastH = p.homeScore; continue }
    if (da === 0 && dh === 0) continue
    const side: Side | null = da > 0 && dh === 0 ? 'away' : dh > 0 && da === 0 ? 'home' : null
    const gain = da + dh
    if (side && cur && cur.side === side) {
      const prev: ScoreRun = cur
      cur = { ...prev, pts: prev.pts + gain, endPeriod: p.period, endClock: p.clock, toAway: p.awayScore, toHome: p.homeScore }
    } else if (side) {
      consider(cur)
      cur = { side, pts: gain, startPeriod: p.period, endPeriod: p.period, startClock: p.clock, endClock: p.clock, fromAway: lastA, fromHome: lastH, toAway: p.awayScore, toHome: p.homeScore }
    } else {
      consider(cur)
      cur = null
    }
    lastA = p.awayScore; lastH = p.homeScore
  }
  consider(cur)
  return best
}

// ---------- team stat that decided it ----------
export const DECIDER_RULE = 'The team total with the clearest edge for the winner: shooting, rebounds, assists or turnovers (basketball); yards, turnovers, rushing or time of possession (football). Hidden when no edge is clear.'

function deciderOf(box: BoxTeam[], sport: Sport, winner: Side, g: HubGame): { title: string; line: string; blurb: string; side: Side } | null {
  const w = box.find(b => b.side === winner), l = box.find(b => b.side !== winner)
  if (!w || !l) return null
  const wAb = g[winner].abbr, lAb = g[winner === 'home' ? 'away' : 'home'].abbr
  type C = { gap: number; title: string; line: string }
  const cands: C[] = []
  const addPct = (keys: string[], label: string, minGap: number) => {
    const a = n0(teamTotal(w, ...keys)), b = n0(teamTotal(l, ...keys))
    if (!teamTotal(w, ...keys) || !teamTotal(l, ...keys)) return
    const gap = a - b
    if (gap >= minGap) cands.push({ gap: gap * 1.2, title: `${label} told the story`, line: `${wAb} ${a}% to ${lAb}'s ${b}%` })
  }
  const addNum = (keys: string[], label: string, minGap: number, unit: string, invert = false) => {
    const a = numTotal(w, ...keys), b = numTotal(l, ...keys)
    if (teamTotal(w, ...keys) === undefined || teamTotal(l, ...keys) === undefined) return
    const gap = invert ? b - a : a - b
    if (gap >= minGap) { const lab = label[0].toUpperCase() + label.slice(1); cands.push({ gap, title: invert ? `${lab} told the story` : `A ${lab} edge`, line: invert ? `${lAb} ${b} ${unit}, ${wAb} only ${a}` : `${wAb} ${a} ${unit} to ${lAb}'s ${b}` }) }
  }
  if (!isFootball(sport)) {
    addPct(['FG%', 'fieldGoalPct'], 'Shooting', 6)
    addPct(['3P%', 'threePointFieldGoalPct'], 'Three point shooting', 8)
    addNum(['REB', 'totalRebounds'], 'rebounding', 8, 'REB')
    addNum(['AST', 'assists'], 'playmaking', 8, 'AST')
    addNum(['TO', 'ToTO', 'totalTurnovers', 'turnovers'], 'turnovers', 4, 'TO', true)
    addNum(['PIP', 'pointsInPaint'], 'paint scoring', 10, 'pts in the paint')
  } else {
    addNum(['totalYards', 'Total Yards'], 'yardage', 80, 'yds')
    addNum(['rushingYards', 'Rushing Yards'], 'ground game', 40, 'rush yds')
    addNum(['turnovers'], 'turnovers', 2, 'TO', true)
    const wp = teamTotal(w, 'possessionTime', 'Possession', 'possession'), lp = teamTotal(l, 'possessionTime', 'Possession', 'possession')
    if (wp && lp) {
      const gap = clockSec(wp) - clockSec(lp)
      if (Number.isFinite(gap) && gap >= 5 * 60) cands.push({ gap: gap / 30, title: 'Time of possession told the story', line: `${wAb} ${wp} to ${lAb}'s ${lp}` })
    }
    const we = teamTotal(w, 'thirdDownEff', '3rd down efficiency', 'thirdDownEff'), le = teamTotal(l, 'thirdDownEff', '3rd down efficiency', 'thirdDownEff')
    if (we && le) {
      const [wm, wa] = made(we), [lm, la] = made(le)
      if (wa >= 5 && la >= 5 && pct(wm, wa) - pct(lm, la) >= 15) cands.push({ gap: pct(wm, wa) - pct(lm, la), title: 'Third downs told the story', line: `${wAb} ${slash(we)} to ${lAb}'s ${slash(le)}` })
    }
  }
  cands.sort((a, b) => b.gap - a.gap)
  const c = cands[0]
  if (!c) return null
  return { title: c.title, line: c.line, blurb: 'A team number that favored the winner.', side: winner }
}

// ---------- assemble ----------
export function recapCards(d: GameDetail, sport: Sport): FunCard[] {
  const g = d.game
  if (!g || !d.box.length) return []
  const live = g.state === 'in'
  const winner = winnerOf(g)
  const so = live ? ' so far' : ''
  const out: FunCard[] = []
  const used = new Set<string>()

  const potg = playerOfTheGame(d, sport, winner)
  if (potg) {
    used.add(potg.id)
    const w = whoOf(d, potg.id, potg.side)
    out.push({ kind: 'potg', key: 'potg', eyebrow: `Player of the game${so}`, title: w.name || w.short, sub: subOf(d, g, potg.id, potg.side), line: potg.caption, big: potg.big, side: potg.side, id: potg.id, rule: potg.rule })
  }

  const dp = isFootball(sport) ? footballDpog(d.box, undefined) : hoopsDpog(hoopsRows(d.box), undefined)
  // Prefer a different player than POTG when another defender is close (70% of the top mark)
  let dpick = dp
  if (dp && potg && dp.id === potg.id) {
    const alt = isFootball(sport) ? footballDpog(d.box, potg.id) : hoopsDpog(hoopsRows(d.box), potg.id)
    if (alt && alt.score >= dp.score * 0.7) dpick = alt
  }
  if (dpick) {
    used.add(dpick.id)
    const w = whoOf(d, dpick.id, dpick.side)
    out.push({ kind: 'dpog', key: 'dpog', eyebrow: `Defensive player of the game${so}`, title: w.name || w.short, sub: subOf(d, g, dpick.id, dpick.side), line: dpick.line, big: dpick.big, side: dpick.side, id: dpick.id, rule: isFootball(sport) ? DPOG_RULE_FOOTBALL : DPOG_RULE_HOOPS, blurb: 'The defensive standout.' })
  }

  if (!live && winner) {
    const dec = deciderOf(d.box, sport, winner, g)
    if (dec) out.push({ kind: 'decider', key: 'decider', eyebrow: 'What decided it', title: dec.title, line: dec.line, side: dec.side, rule: DECIDER_RULE, blurb: dec.blurb })
  }

  // Largest lead: ESPN's own team total when present, else the running score
  const llHome = numTotal(d.box.find(b => b.side === 'home'), 'LL', 'largestLead')
  const llAway = numTotal(d.box.find(b => b.side === 'away'), 'LL', 'largestLead')
  const hasLl = teamTotal(d.box.find(b => b.side === 'home'), 'LL', 'largestLead') !== undefined || teamTotal(d.box.find(b => b.side === 'away'), 'LL', 'largestLead') !== undefined
  let leadSide: Side | undefined, leadBy = 0
  if (hasLl) {
    if (llHome >= llAway && llHome > 0) { leadSide = 'home'; leadBy = llHome }
    else if (llAway > 0) { leadSide = 'away'; leadBy = llAway }
  } else {
    const flow = gameFlow(d.plays, sport)
    if (flow) {
      if (flow.maxLead.home >= flow.maxLead.away && flow.maxLead.home > 0) { leadSide = 'home'; leadBy = flow.maxLead.home }
      else if (flow.maxLead.away > 0) { leadSide = 'away'; leadBy = flow.maxLead.away }
    }
  }
  const leadMin = isFootball(sport) ? 10 : 8
  if (leadSide && leadBy >= leadMin) {
    out.push({ kind: 'lead', key: 'lead', eyebrow: `Largest lead${so}`, title: `${g[leadSide].abbr} by ${leadBy}`, line: hasLl ? `ESPN's largest lead: ${g[leadSide].abbr} ${leadBy}` : `${g[leadSide].abbr} led by as many as ${leadBy}`, side: leadSide, rule: hasLl ? 'ESPN\'s team total for largest lead.' : 'The biggest gap in ESPN\'s running score on each play.', blurb: leadBy >= 20 ? 'A comfortable cushion.' : 'The high water mark.' })
  }

  const runMin = isFootball(sport) ? 10 : 8
  const run = biggestRun(d.plays)
  if (run && run.pts >= runMin) {
    const when = run.startPeriod === run.endPeriod
      ? `${periodLabel(sport, run.startPeriod)} ${run.startClock}`
      : `${periodLabel(sport, run.startPeriod)} to ${periodLabel(sport, run.endPeriod)}`
    out.push({ kind: 'run', key: 'run', eyebrow: `Biggest run${so}`, title: `${g[run.side].abbr}'s ${run.pts}-0 run`, line: `${run.fromAway}-${run.fromHome} to ${run.toAway}-${run.toHome} · ${when}`, side: run.side, rule: RUN_RULE, blurb: 'Unanswered points, from the play by play.' })
  }

  if (!isFootball(sport)) {
    const bench = hoopsBench(hoopsRows(d.box))
    if (bench) {
      const w = whoOf(d, bench.id, bench.side)
      const title = bench.kind === 'mob' ? `${g[bench.side].abbr} bench, ${bench.benchPts} PTS` : (w.name || w.short)
      out.push({ kind: 'bench', key: 'bench', eyebrow: bench.eyebrow, title, sub: bench.kind === 'scorer' ? subOf(d, g, bench.id, bench.side) : `${bench.double} in double figures`, line: bench.line, side: bench.side, id: bench.id, rule: BENCH_RULE, blurb: bench.blurb })
    }
  }

  const skip = potg?.id
  if (!isFootball(sport)) {
    const eff = hoopsEff(hoopsRows(d.box), sport, skip)
    if (eff) {
      const w = whoOf(d, eff.id, eff.side)
      out.push({ kind: 'efficiency', key: 'eff', eyebrow: `Efficiency king${so}`, title: w.name || w.short, sub: subOf(d, g, eff.id, eff.side), line: eff.line, big: eff.big, side: eff.side, id: eff.id, rule: EFF_RULE_HOOPS, blurb: 'The most efficient night.' })
    }
  } else {
    const eff = footballEff(d.box, skip)
    if (eff) {
      const w = whoOf(d, eff.id, eff.side)
      out.push({ kind: 'efficiency', key: 'eff', eyebrow: `Efficiency king${so}`, title: w.name || w.short, sub: subOf(d, g, eff.id, eff.side), line: eff.line, big: eff.big, side: eff.side, id: eff.id, rule: EFF_RULE_FOOTBALL, blurb: eff.blurb })
    }
  }

  if (!live) {
    const rough = isFootball(sport) ? footballRough(d.box, skip) : hoopsRough(hoopsRows(d.box), skip)
    if (rough) {
      const w = whoOf(d, rough.id, rough.side)
      out.push({ kind: 'rough', key: 'rough', eyebrow: 'Rough day', title: w.name || w.short, sub: subOf(d, g, rough.id, rough.side), line: rough.line, big: rough.big, side: rough.side, id: rough.id, rule: isFootball(sport) ? ROUGH_RULE_FOOTBALL : ROUGH_RULE_HOOPS, blurb: rough.blurb })
    }
  }

  return out
}

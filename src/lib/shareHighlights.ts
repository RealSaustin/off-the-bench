/**
 * Deterministic standout highlights and a short stat line for player share cards.
 * Every value is read from the box-score stats already on the story; nothing is invented.
 */
import type { PlayerStory, StoryStat } from './storyCard'

export type HitKind = 'good' | 'bad'
export interface StatHit { key: string; kind: HitKind }

const groupKey = (g: string) => {
  const u = (g || '').toUpperCase().trim()
  if (!u || u === 'STATS' || u === 'GAME') return 'GAME'
  if (u === 'DEFENSIVE') return 'DEFENSE'
  return u
}
const lab = (l: string, g: string) => {
  const u = l.toUpperCase().trim()
  if (u === 'TOT' || u === 'TACKLES') return 'TKL'
  if (u === 'TGTS') return 'TGT'
  if (u === 'QB HTS' || u === 'QB HITS') return 'QB HITS'
  if (g === 'FUMBLES' && u === 'REC') return 'FR'
  if (u === 'PASS YDS') return 'YDS'
  if (u === 'SACK') return 'SACKS'
  return u
}
/** Lookup key: GROUP::LABEL, plus a bare LABEL so Basic rows (no group) can match. */
export const hitKey = (group: string, l: string) => `${groupKey(group)}::${lab(l, groupKey(group))}`
export const bareKey = (group: string, l: string) => lab(l, groupKey(group))

export function firstNum(v: string): number {
  const m = String(v).trim().replace(/^\+/, '').match(/-?\d+(?:\.\d+)?/)
  return m ? Number(m[0]) : NaN
}
export function madeAtt(v: string): { made: number; att: number } | null {
  const m = /^(\d+)\s*[/\-]\s*(\d+)$/.exec(String(v).trim())
  return m ? { made: Number(m[1]), att: Number(m[2]) } : null
}

interface Cell { group: string; l: string; v: string; n: number; key: string; bare: string }

function cellsOf(p: PlayerStory): Cell[] {
  const out: Cell[] = []
  const seen = new Set<string>()
  const add = (group: string, s: StoryStat) => {
    const g = groupKey(group)
    const key = hitKey(g, s.l)
    if (seen.has(key)) return
    const n = firstNum(s.v)
    if (!Number.isFinite(n)) return
    seen.add(key)
    out.push({ group: g, l: lab(s.l, g), v: s.v, n, key, bare: bareKey(g, s.l) })
  }
  for (const g of p.sheet ?? p.all ?? []) for (const s of g.stats) add(g.label, s)
  for (const s of p.big ?? []) add('', s)
  for (const s of p.secondary ?? []) add('', s)
  return out
}

const hasGroup = (cells: Cell[], g: string) => cells.some(c => c.group === g)
const find = (cells: Cell[], pred: (c: Cell) => boolean) => cells.filter(pred)

function sameStat(a: string, b: string) {
  const parts = (k: string) => k.includes('::') ? k.split('::') as [string, string] : ['GAME', k] as [string, string]
  const alias = (g: string, l: string): [string, string] => {
    if (l === 'REC YDS') return ['RECEIVING', 'YDS']
    if (l === 'RUSH YDS') return ['RUSHING', 'YDS']
    if (l === 'PASS YDS') return ['PASSING', 'YDS']
    return [g, l]
  }
  const [ag0, al0] = parts(a), [bg0, bl0] = parts(b)
  const [ag, al] = alias(ag0, al0), [bg, bl] = alias(bg0, bl0)
  if (al !== bl) return false
  if (ag === bg) return true
  // GAME::TD matches a grouped TD; GAME::YDS does not swallow rush and rec yards
  if (ag0 === 'GAME' || bg0 === 'GAME') return al !== 'YDS'
  return false
}
function take(out: StatHit[], cells: Cell[], kind: HitKind, pred: (c: Cell) => boolean, cap: number) {

  for (const c of find(cells, pred)) {
    if (out.length >= cap) return
    if (out.some(h => sameStat(h.key, c.key))) continue
    out.push({ key: c.key, kind })
  }
}

/**
 * Color flags for share numbers: good standouts (green) and bad stats (red).
 * Bad is applied on every card (not only Rough Day). A stat is never both.
 * Nothing is invented: only cells ESPN already put on the story are flagged.
 */
export function pickHighlights(p: PlayerStory, cap = 4, view: 'basic' | 'detailed' = 'basic'): StatHit[] {
  const cells = cellsOf(p)
  const out: StatHit[] = []
  const hoops = cells.some(c => c.l === 'PTS' || c.l === 'MIN' || c.l === 'FG')
  const passer = hasGroup(cells, 'PASSING') || cells.some(c => c.l === 'C/ATT')
  const defender = hasGroup(cells, 'DEFENSE') || cells.some(c => c.l === 'TKL' || c.l === 'SOLO')
  const skill = hasGroup(cells, 'RUSHING') || hasGroup(cells, 'RECEIVING') || cells.some(c => c.l === 'SCRIM YDS' || c.l === 'RUSH YDS' || c.l === 'REC YDS')

  // ---- bad (red), every card. Defenders: only a clear negative (fumble lost). ----
  if (passer) {
    take(out, cells, 'bad', c => c.l === 'INT' && c.n >= 1 && c.group !== 'DEFENSE', 8)
    take(out, cells, 'bad', c => c.group === 'PASSING' && c.l === 'SACKS' && c.n >= 1, 8)
  }
  take(out, cells, 'bad', c => c.l === 'LOST' && c.n >= 1, 8)
  if (!defender && !out.some(h => h.key.endsWith('::LOST') || h.key === 'LOST')) {
    take(out, cells, 'bad', c => c.l === 'FUM' && c.n >= 1, 8)
  }
  if (hoops) {
    take(out, cells, 'bad', c => c.l === 'TO' && c.n >= 4, 8)
    take(out, cells, 'bad', c => {
      if (c.l !== 'FG') return false
      const s = madeAtt(c.v)
      return !!s && s.att >= 10 && s.made / s.att < 0.35
    }, 8)
    take(out, cells, 'bad', c => c.l === '+/-' && (c.n <= -10 || (String(c.v).trim().startsWith('-') && Math.abs(c.n) >= 10)), 8)
  }

  // ---- good (green): existing standout rules, skipping anything already marked bad. ----
  if (hoops) {
    take(out, cells, 'good', c => c.l === 'PTS', cap)
    take(out, cells, 'good', c => c.l === 'REB' && c.n >= 8, cap)
    take(out, cells, 'good', c => c.l === 'AST' && c.n >= 8, cap)
    take(out, cells, 'good', c => c.l === '3PT' && (madeAtt(c.v)?.made ?? 0) >= 4, cap)
    take(out, cells, 'good', c => c.l === 'STL' && c.n >= 3, cap)
    take(out, cells, 'good', c => c.l === 'BLK' && c.n >= 3, cap)
    take(out, cells, 'good', c => c.l === '+/-' && c.n >= 10 && !String(c.v).trim().startsWith('-'), cap)
    const goods = out.filter(h => h.kind === 'good').length
    if (goods < 2) take(out, cells, 'good', c => c.l === 'FG', cap)
    return out
  }

  if (defender && !passer) {
    take(out, cells, 'good', c => c.l === 'INT' && c.n >= 1 && c.group !== 'PASSING', cap)
    take(out, cells, 'good', c => c.l === 'SACKS' && c.n >= 1, cap)
    take(out, cells, 'good', c => c.l === 'FR' && c.n >= 1, cap)
    take(out, cells, 'good', c => c.l === 'TFL' && c.n >= 1, cap)
    take(out, cells, 'good', c => c.l === 'FF' && c.n >= 1, cap)
    take(out, cells, 'good', c => c.l === 'TKL', cap)
    take(out, cells, 'good', c => c.l === 'QB HITS' && c.n >= 2, cap)
    take(out, cells, 'good', c => c.l === 'PD' && c.n >= 2, cap)
    return out
  }

  if (passer && !hasGroup(cells, 'RECEIVING') && !hasGroup(cells, 'DEFENSE')) {
    const passingBads = out.some(h => h.kind === 'bad')
    // On a turnover-heavy or Rough Day line, yards / C/ATT are not painted green.
    if (!passingBads) {
      take(out, cells, 'good', c => (c.group === 'PASSING' || c.group === 'GAME') && (c.l === 'YDS' || c.l === 'PASS YDS'), cap)
      take(out, cells, 'good', c => (c.group === 'PASSING' || c.group === 'GAME') && c.l === 'TD' && c.n >= 1, cap)
      if (!out.some(h => h.kind === 'good' && (h.key.endsWith('::TD') || h.key === 'TD'))) take(out, cells, 'good', c => c.l === 'C/ATT', cap)
    } else {
      take(out, cells, 'good', c => (c.group === 'PASSING' || c.group === 'GAME') && c.l === 'TD' && c.n >= 1, cap)
    }
    return out
  }

  if (skill) {
    const hasScrim = view !== 'detailed' && cells.some(c => c.l === 'SCRIM YDS')
    if (hasScrim) take(out, cells, 'good', c => c.l === 'SCRIM YDS', cap)
    else {
      take(out, cells, 'good', c => (c.l === 'YDS' || c.l === 'REC YDS') && (c.group === 'RECEIVING' || c.l === 'REC YDS') && c.n > 0, cap)
      take(out, cells, 'good', c => (c.l === 'YDS' || c.l === 'RUSH YDS') && (c.group === 'RUSHING' || c.l === 'RUSH YDS') && c.n > 0, cap)
    }
    take(out, cells, 'good', c => c.l === 'TD' && c.n >= 1, cap)
    const goods = out.filter(h => h.kind === 'good').length
    if (!hasScrim && goods < 2) take(out, cells, 'good', c => c.l === 'REC' && c.n >= 5, cap)
    return out
  }

  return out
}

/** Whether a drawn cell should be highlighted. Grouped cells match only their group; Basic (no group) can match any. */
export function hitFor(hits: StatHit[], group: string, l: string): HitKind | null {
  const g = groupKey(group)
  const key = hitKey(g, l)
  const bare = bareKey(g, l)
  const exact = hits.find(x => x.key === key)
  if (exact) return exact.kind
  if (!group || g === 'GAME') {
    const loose = hits.find(x => x.key === bare || x.key === `GAME::${bare}` || x.key.endsWith(`::${bare}`))
    return loose?.kind ?? null
  }
  return null
}

/** One short line under the game line, built only from box-score numbers. No adjectives. */
export function shareKicker(p: PlayerStory): string {
  const cells = cellsOf(p)
  const parts: string[] = []
  const cell = (pred: (c: Cell) => boolean) => cells.find(pred)

  const pts = cell(c => c.l === 'PTS')
  const fg = cell(c => c.l === 'FG')
  if (pts) {
    const split = fg ? madeAtt(fg.v) : null
    return split ? `${pts.n} PTS on ${split.made} of ${split.att} shooting` : `${pts.n} PTS`
  }

  const defender = hasGroup(cells, 'DEFENSE') || cells.some(c => c.l === 'TKL')
  const passer = hasGroup(cells, 'PASSING') || cells.some(c => c.l === 'C/ATT')
  if (defender && !passer) {
    const tkl = cell(c => c.l === 'TKL')
    if (tkl) parts.push(`${tkl.n} TKL`)
    const sack = cell(c => c.l === 'SACKS' && c.n >= 1)
    if (sack) parts.push(`${sack.n} ${sack.n === 1 ? 'SACK' : 'SACKS'}`)
    const tfl = cell(c => c.l === 'TFL' && c.n >= 1)
    if (tfl) parts.push(`${tfl.n} TFL`)
    const int = cell(c => c.l === 'INT' && c.n >= 1 && c.group !== 'PASSING')
    if (int) parts.push(`${int.n} INT`)
    const fr = cell(c => c.l === 'FR' && c.n >= 1)
    if (fr) parts.push(`${fr.n} FR`)
    return parts.join(', ')
  }

  if (passer) {
    const ca = cell(c => c.l === 'C/ATT')
    const split = ca ? madeAtt(ca.v) : null
    if (split) parts.push(`${split.made} of ${split.att}`)
    const yds = cell(c => (c.group === 'PASSING' || c.group === 'GAME') && (c.l === 'YDS' || c.l === 'PASS YDS'))
    if (yds) parts.push(`${yds.n} YDS`)
    const td = cell(c => (c.group === 'PASSING' || c.group === 'GAME') && c.l === 'TD' && c.n >= 1)
    if (td) parts.push(`${td.n} TD`)
    const rushTd = cell(c => (c.l === 'RUSH TD' || (c.group === 'RUSHING' && c.l === 'TD')) && c.n >= 1)
    if (rushTd) parts.push(`${rushTd.n} rush TD`)
    const recTd = cell(c => (c.l === 'REC TD' || (c.group === 'RECEIVING' && c.l === 'TD')) && c.n >= 1)
    if (recTd) parts.push(`${recTd.n} rec TD`)
    const int = cell(c => (c.group === 'PASSING' || c.group === 'GAME' || c.group === '') && c.l === 'INT' && c.n >= 1)
    // INT on a passer row (Basic has no group; Detailed is PASSING)
    const intCell = int ?? cell(c => c.l === 'INT' && c.n >= 1 && c.group !== 'DEFENSE')
    if (intCell) parts.push(`${intCell.n} INT`)
    return parts.join(', ')
  }

  const scrim = cell(c => c.l === 'SCRIM YDS')
  if (scrim) {
    parts.push(`${scrim.n} scrim YDS`)
  } else {
    const rush = cell(c => (c.group === 'RUSHING' || c.l === 'RUSH YDS') && (c.l === 'YDS' || c.l === 'RUSH YDS'))
    const rec = cell(c => (c.group === 'RECEIVING' || c.l === 'REC YDS') && (c.l === 'YDS' || c.l === 'REC YDS'))
    if (rush && rush.n) parts.push(`${rush.n} rush YDS`)
    if (rec && rec.n) parts.push(`${rec.n} rec YDS`)
  }
  const gameTd = cell(c => c.group === 'GAME' && c.l === 'TD')
  const tdSum = gameTd ? gameTd.n : find(cells, c => c.l === 'TD' && c.group !== 'GAME').reduce((a, c) => a + c.n, 0)
  if (tdSum >= 1) parts.push(`${tdSum} TD`)
  return parts.join(', ')
}

/** Compact box score tables: every column ESPN sends per stat group, ESPN's team totals row, and the leader in each column. */
import type { BoxAthlete, BoxTeam, Sport } from './espn'
import { isFootball } from './espn'

export interface BoxRow { a: BoxAthlete; stats: string[] }
export interface BoxSection { key: string; title: string; groupKey?: string; labels: string[]; descriptions?: string[]; rows: BoxRow[]; totals?: string[]; /** column index -> leading row indexes */ leaders: Map<number, number[]> }

/** Columns where a bigger number is not better: no leader bolding */
const NOT_BETTER = new Set(['TO', 'PF', 'INT@passing', 'SACKS@passing', 'FUM', 'LOST', 'MIN', '+/-', 'AVG@punting', 'TB', 'IN 20@punting', 'LONG@punting'])
export const leadValue = (v: string | undefined): number | null => {
  if (!v || v === '--' || v === '-') return null
  const m = /^(-?\d+(?:\.\d+)?)(?:[-/]\d+)?$/.exec(v.trim())
  return m ? Number(m[1]) : null
}
export function leadersOf(labels: string[], rows: BoxRow[], groupKey = ''): Map<number, number[]> {
  const out = new Map<number, number[]>()
  labels.forEach((l, c) => {
    const L = l.toUpperCase()
    if (NOT_BETTER.has(L) || NOT_BETTER.has(`${L}@${groupKey}`)) return
    let best = 0, who: number[] = []
    rows.forEach((r, i) => { const v = leadValue(r.stats[c]); if (v === null || v <= 0) return; if (v > best) { best = v; who = [i] } else if (v === best) who.push(i) })
    if (who.length && who.length <= 2 && rows.length > 1) out.set(c, who)
  })
  return out
}

const FB_ORDER = ['passing', 'rushing', 'receiving', 'fumbles', 'defensive', 'interceptions', 'kickReturns', 'puntReturns', 'kicking', 'punting']
const FB_NAME: Record<string, string> = { passing: 'Passing', rushing: 'Rushing', receiving: 'Receiving', defensive: 'Defense', interceptions: 'Interceptions', fumbles: 'Fumbles', kicking: 'Kicking', punting: 'Punting', kickReturns: 'Kick returns', puntReturns: 'Punt returns' }

export function boxSections(t: BoxTeam, sport: Sport): { sections: BoxSection[]; dnp: BoxAthlete[] } {
  if (isFootball(sport)) {
    const groups = [...t.groups].sort((a, b) => (FB_ORDER.indexOf(a.key ?? '') + 1 || 99) - (FB_ORDER.indexOf(b.key ?? '') + 1 || 99))
    const sections = groups.map(gr => {
      const rows = gr.athletes.filter(a => !a.dnp).map(a => ({ a, stats: a.stats }))
      return { key: gr.key ?? gr.name, groupKey: gr.key, title: FB_NAME[gr.key ?? ''] ?? gr.name, labels: gr.labels, descriptions: gr.descriptions, rows, totals: gr.totals, leaders: leadersOf(gr.labels, rows, gr.key) }
    }).filter(s => s.rows.length)
    return { sections, dnp: [] }
  }
  const gr = t.groups[0]
  if (!gr) return { sections: [], dnp: [] }
  const all = t.groups.flatMap(x => x.athletes)
  const played = all.filter(a => !a.dnp).map(a => ({ a, stats: a.stats }))
  const lead = leadersOf(gr.labels, played)
  // leaders are across the whole team; map back into each section's row index
  const sec = (title: string, key: string, rows: BoxRow[], totals?: string[]): BoxSection => {
    const leaders = new Map<number, number[]>()
    for (const [c, idx] of lead) { const ids = new Set(idx.map(i => played[i].a.id)); const mine = rows.map((r, i) => (ids.has(r.a.id) ? i : -1)).filter(i => i >= 0); if (mine.length) leaders.set(c, mine) }
    return { key, title, labels: gr.labels, descriptions: gr.descriptions, rows, totals, leaders }
  }
  const starters = played.filter(r => r.a.starter), bench = played.filter(r => !r.a.starter)
  const sections = [sec('Starters', 'starters', starters), sec('Bench', 'bench', bench, gr.totals)].filter(s => s.rows.length)
  if (sections.length && !sections.at(-1)!.totals && gr.totals) sections.at(-1)!.totals = gr.totals
  return { sections, dnp: all.filter(a => a.dnp) }
}

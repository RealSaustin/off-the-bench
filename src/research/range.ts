/**
 * The game ranges every Research chart, hit grid and chip row offers, shared by NBA and NFL so the same choices appear everywhere:
 * last 5, 10 and 20, this season, all logged games, and H2H (every logged game against the opponent, this season and the prior seasons in the logs).
 */
export type RangeId = 'l5' | 'l10' | 'l20' | 'season' | 'all' | 'h2h'
export const RANGE_IDS: RangeId[] = ['l5', 'l10', 'l20', 'season', 'all', 'h2h']

interface Row { season: number; opp: string }

/** Pill options in display order. H2H names the opponent when there is one. */
export function rangeOptions(opp?: string | null): { id: RangeId; label: string }[] {
  return [{ id: 'l5', label: '5' }, { id: 'l10', label: '10' }, { id: 'l20', label: '20' }, { id: 'season', label: 'Season' }, { id: 'all', label: 'All' }, { id: 'h2h', label: opp ? `H2H ${opp}` : 'H2H' }]
}

/** Rows for a range, oldest first. `all` is capped (an NBA season and a bit) so the chart stays readable. H2H is empty without an opponent. */
export function rangeRows<R extends Row>(rows: R[], id: RangeId, ctx: { cur: number; opp?: string | null; allCap?: number }): R[] {
  switch (id) {
    case 'l5': return rows.slice(-5)
    case 'l10': return rows.slice(-10)
    case 'l20': return rows.slice(-20)
    case 'season': return rows.filter(r => r.season === ctx.cur)
    case 'h2h': return ctx.opp ? rows.filter(r => r.opp === ctx.opp) : []
    default: return ctx.allCap ? rows.slice(-ctx.allCap) : rows
  }
}

/** Short label for headers: "L5", "Season", "H2H vs DEN". */
export function rangeShort(id: RangeId, opp?: string | null): string {
  return id === 'l5' ? 'L5' : id === 'l10' ? 'L10' : id === 'l20' ? 'L20' : id === 'season' ? 'Season' : id === 'all' ? 'All' : opp ? `H2H vs ${opp}` : 'H2H'
}

/** Phrase for sentences: "in the last 5 games", "this season", "against DEN". */
export function rangePhrase(id: RangeId, n: number, opp?: string | null): string {
  if (id === 'season') return 'this season'
  if (id === 'h2h') return opp ? `against ${opp}` : 'head to head'
  if (id === 'all') return `in all ${n} logged games`
  return `in the last ${n} games`
}

/** The text under a game by game chart: "3 of 5 games went over 20.5 against DEN." */
export function overSentence(values: number[], line: number, id: RangeId, opp?: string | null, fmt: (v: number) => string = String): string {
  if (!values.length) return ''
  const over = values.filter(v => v > line).length
  return `${over} of ${values.length} game${values.length === 1 ? '' : 's'} went over ${fmt(line)} ${rangePhrase(id, values.length, opp)}.`
}

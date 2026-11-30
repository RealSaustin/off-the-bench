import type { NflSlateGame } from './bundle'
import type { SelectGroup } from '../ui'
import { dayDate, dayKeyOf, dayName } from '../lib/days'

/** Picker ids: "w8" is all of week 8, "d:2026-11-01" one day */
export const weekSel = (w: number) => `w${w}`
export const daySel = (k: string) => `d:${k}`

/** Week and day options for the games picker, from games still to be played. Weeks in order, each with its days. */
export function nflOptions(games: NflSlateGame[], now = Date.now()): SelectGroup[] {
  const weeks = [...new Set(games.map(g => g.week))].sort((a, b) => a - b)
  return weeks.map(w => {
    const gs = games.filter(g => g.week === w)
    const days = [...new Set(gs.map(g => dayKeyOf(g.kickoff)))].sort()
    return {
      label: `Week ${w}`,
      options: [
        { id: weekSel(w), label: `Week ${w} · all ${gs.length} games` },
        ...days.map(k => { const n = gs.filter(g => dayKeyOf(g.kickoff) === k).length; const nm = dayName(k, now); return { id: daySel(k), label: `${nm === 'Today' || nm === 'Tomorrow' ? `${nm} · ` : ''}${dayDate(k)} · ${n} game${n === 1 ? '' : 's'}` } }),
      ],
    }
  })
}
/** The games a picker id stands for */
export function gamesOfSel(games: NflSlateGame[], sel: string | null): NflSlateGame[] {
  if (!sel) return []
  if (sel.startsWith('d:')) { const k = sel.slice(2); return games.filter(g => dayKeyOf(g.kickoff) === k) }
  const w = Number(sel.slice(1))
  return games.filter(g => g.week === w)
}


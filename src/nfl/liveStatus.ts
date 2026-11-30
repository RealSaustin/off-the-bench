/**
 * The NFL availability watcher's statuses folded into a baked game, inputs only: a depth chart row takes ESPN's newer status, and the
 * player moves in or out through the same switches the In/Out panel uses (the next man on the depth chart steps in, role totals kept).
 * Only explicit ESPN entries count: someone ESPN does not list keeps the status the build saw. Injury notes that announce a backup
 * will start (or that this player will not) also sit a Questionable incumbent, so the next healthy name on the chart starts.
 * Nothing about the engine changes.
 */
import type { NflSlateGame } from './bundle'
import type { GameLineup } from './lineup'
import { announcedSits, isOutStatus, type NamedAvailability } from '../lib/status'
import type { StatusMap } from '../live/status'

export interface LiveNfl { game: NflSlateGame; lineup: GameLineup; /** Changes exactly when the live lineup changes */ sig: string; lines: string[] }

export function applyLiveStatuses(g: NflSlateGame, map: StatusMap | null): LiveNfl {
  if (!map) return { game: g, lineup: {}, sig: '', lines: [] }
  const lineup: GameLineup = {}
  const lines: string[] = []
  let touched = false
  const live = (id: string, abbr: string) => { const r = map[id]; return r && r.team === abbr ? r : undefined }
  const side = (s: 'home' | 'away') => {
    const abbr = g[s].abbr
    const people: NamedAvailability[] = g.depth[s].map(r => {
      const l = live(r.id, abbr)
      return { id: r.id, name: l?.name || r.name, pos: l?.pos || r.pos, team: abbr, status: l?.status ?? r.status, comment: l?.comment ?? r.comment }
    })
    for (const r of Object.values(map)) {
      if (r.team !== abbr || (r.pos && r.pos !== 'QB' && r.pos !== 'K' && r.pos !== 'PK')) continue
      if (people.some(p => p.id === r.id)) continue
      people.push({ id: r.id, name: r.name, pos: r.pos, team: abbr, status: r.status, comment: r.comment })
    }
    const sits = announcedSits(people)
    const rows = g.depth[s].map(r => {
      const l = live(r.id, abbr)
      const announcedOut = sits.has(r.id)
      if (!l && !announcedOut) return r
      const newStatus = l?.status ?? r.status
      if (l && l.status !== r.status) touched = true
      if (announcedOut) touched = true
      const was = isOutStatus(r.status)
      const now = isOutStatus(newStatus) || announcedOut
      if (now && !was) {
        lineup[r.id] = 'out'
        lines.push(announcedOut && !isOutStatus(newStatus) ? `${abbr} ${r.name}: ${newStatus} (backup announced as starter)` : `${abbr} ${r.name}: ${newStatus}`)
      }
      if (was && !now) { lineup[r.id] = 'in'; lines.push(`${abbr} ${r.name}: ${newStatus}`) }
      return l ? { ...r, status: l.status, comment: l.comment ?? r.comment } : r
    })
    const sim = s === 'home' ? g.homeSim : g.awaySim
    for (const d of sim.dp ?? []) {
      const l = live(d.id, abbr)
      if (l && isOutStatus(l.status) && !(d.id in lineup)) { lineup[d.id] = 'out'; lines.push(`${abbr} ${l.name}: ${l.status}`) }
    }
    return rows
  }
  const home = side('home'), away = side('away')
  const injuries = g.injuries.map(i => { const l = live(i.id, g[i.team].abbr); return l ? { ...i, status: l.status, comment: l.comment ?? i.comment } : i })
  const sig = Object.keys(lineup).sort().map(id => `${id}${lineup[id] === 'out' ? 'o' : 'i'}`).join('.')
  const game = sig || touched ? { ...g, depth: { home, away }, injuries } : g
  return { game, lineup, sig, lines }
}

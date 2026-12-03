import { marquee, type HubGame, type Sport } from './espn'

/** Home's game lists (home-games-first-2026-12-03). Pure, so the date rules can be tested across midnight. */

/** Local calendar day of an ISO time, as YYYYMMDD in the device's time zone (the same day the game page shows) */
export const localDay = (iso: string | number | Date) => { const d = new Date(iso); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate() }
export const isLocalToday = (iso: string, now = Date.now()) => localDay(iso) === localDay(now)

/** Start time for a row: just the time today, otherwise the day too ("Fri 6:00 PM", "Tomorrow 6:00 PM"), so no game reads as tonight when it is not */
export function startLabel(iso: string, now = Date.now()): string {
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return ''
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const day = localDay(d), today = localDay(now)
  if (day === today) return time
  const tmr = new Date(now); tmr.setDate(tmr.getDate() + 1)
  if (day === localDay(tmr)) return `Tomorrow ${time}`
  const diff = (d.getTime() - now) / 864e5
  if (diff > 0 && diff < 6.5) return `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${time}`
}

export interface HomeLists { live: HubGame[]; upNext: HubGame[]; finals: HubGame[]; todayCount: number; liveCount: number }

/**
 * Live games (closest and biggest first), then games still to start (soonest first, any day, labeled with the day when not today),
 * then today's finals (newest first). `todayCount` counts only games on today's local date. `leagues` filters every list.
 */
export function homeLists(games: HubGame[], leagues: Sport[], skip: Set<string> = new Set(), now = Date.now(), limits = { upNext: 12, finals: 8 }): HomeLists {
  const inLeague = games.filter(g => leagues.includes(g.sport))
  const todayCount = inLeague.filter(g => isLocalToday(g.start, now) || g.state === 'in').length
  const rest = inLeague.filter(g => !skip.has(`${g.sport}:${g.id}`))
  const live = rest.filter(g => g.state === 'in').sort((a, b) => marquee(b) - marquee(a) || a.start.localeCompare(b.start))
  const upNext = rest.filter(g => g.state === 'pre' && Date.parse(g.start) > now - 3 * 3600e3)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || marquee(b) - marquee(a)).slice(0, limits.upNext)
  const finals = rest.filter(g => g.state === 'post' && isLocalToday(g.start, now))
    .sort((a, b) => Date.parse(b.start) - Date.parse(a.start) || marquee(b) - marquee(a)).slice(0, limits.finals)
  return { live, upNext, finals, todayCount, liveCount: inLeague.filter(g => g.state === 'in').length }
}

/** Sports whose sims let you switch players in or out (the NBA and college basketball game pages) */
export const LINEUP_SPORTS: Sport[] = ['nba', 'cbb']

/**
 * One real matchup for the "Try a lineup change" card: a game that has not started, is on ESPN's board, and is in the baked sim slate
 * (`simIds`). NBA first, then college basketball, biggest game first. Undefined when there is none, so the card hides.
 */
export function lineupPick(games: HubGame[], simIds: Partial<Record<Sport, string[]>>, leagues: Sport[], now = Date.now()): HubGame | undefined {
  const order = [...LINEUP_SPORTS].sort((a, b) => Number(!leagues.includes(a)) - Number(!leagues.includes(b)))
  for (const s of order) {
    const ids = new Set(simIds[s] ?? [])
    const ok = games.filter(g => g.sport === s && g.state === 'pre' && ids.has(g.id) && Date.parse(g.start) > now)
      .sort((a, b) => marquee(b) - marquee(a) || Date.parse(a.start) - Date.parse(b.start))
    if (ok.length) return ok[0]
  }
  return undefined
}

import { useEffect, useMemo, useState } from 'react'
import { usePoll } from '../hub/usePoll'
import { hubClient } from '../hub/data'
import { parseSummary, summaryUrl, type Sport } from '../hub/espn'
import { liveGameOf, type LiveGame } from './live'

const SPORTS: Sport[] = ['nba', 'cbb', 'nfl', 'cfb']
export const sportKey = (s: string): Sport | null => { const k = s.toLowerCase() as Sport; return SPORTS.includes(k) ? k : null }
export const isHoops = (s: Sport) => s === 'nba' || s === 'cbb'
/** How long after tip a game can still be on: basketball 4 hours, football 5 */
const WINDOW_H: Record<Sport, number> = { nba: 4, cbb: 4, nfl: 5, cfb: 5 }

function useMinute() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t) }, [])
  return now
}

/**
 * Live box scores for the games on screen that have tipped (or finished in the last few hours), polled every 30 seconds while
 * any is on and the tab is visible. A finished set is read once. Map by game id.
 */
export function useLiveGames(sport: string, games: { id: string; ms: number }[]): Map<string, LiveGame> {
  const sp = sportKey(sport)
  const now = useMinute()
  const ids = useMemo(() => sp ? [...new Set(games.filter(g => g.ms <= now + 60_000 && g.ms >= now - WINDOW_H[sp] * 3600e3).map(g => g.id))].sort() : [], [games, now, sp])
  const key = sp && ids.length ? `${sp}|${ids.join(',')}` : null
  const poll = usePoll<Map<string, LiveGame>>(key, async prev => {
    const out = new Map<string, LiveGame>()
    await Promise.all(ids.map(async id => {
      try {
        const j = await hubClient.getJson(summaryUrl(sp!, id), { fresh: prev?.get(id)?.state === 'in' })
        const g = liveGameOf(parseSummary(j, sp!), isHoops(sp!))
        if (g) out.set(id, g)
      } catch { const old = prev?.get(id); if (old) out.set(id, old) }
    }))
    return out
  }, d => !d || [...d.values()].some(g => g.state === 'in') || d.size < ids.length, d => !!d && d.size === ids.length && [...d.values()].every(g => g.state === 'post'), { liveMs: 30_000 })
  return poll.data ?? EMPTY
}
const EMPTY = new Map<string, LiveGame>()

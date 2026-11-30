import { useEffect, useMemo } from 'react'
import { useStore } from '../store'
import type { Who } from '../markets'

/** Everything one game page needs: teams, the 10,000 sim, and a lookup from profile id to a name. */
export function useGame(gameId: string | undefined) {
  const s = useStore()
  const game = s.allGames.find(g => g.id === gameId)
  // A game on a day other than the one picked is simulated when its page opens
  const want = s.want
  useEffect(() => { if (gameId) want(gameId) }, [gameId, want])
  const home = game && s.teamById(game.homeId), away = game && s.teamById(game.awayId)
  const sim = game ? s.sims[game.id] : undefined
  const who = useMemo(() => {
    const m = new Map<string, Who>()
    ;[home, away].forEach((t, ti) => { for (const p of t?.players ?? []) m.set(p.id, { name: p.name, abbr: t!.abbr, number: p.number, team: ti as 0 | 1 }) })
    return m
  }, [home, away])
  return { s, game, home, away, sim, summary: sim?.summary, who }
}
export type GameCtx = ReturnType<typeof useGame>

import ReplayPlayer from '../../components/ReplayPlayer'
import type { GameCtx } from '../gameCtx'

export default function Replay({ ctx }: { ctx: GameCtx }) {
  const { game, home, away } = ctx
  if (!game || !home || !away) return null
  return <ReplayPlayer game={game} home={home} away={away} />
}

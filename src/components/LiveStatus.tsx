import type { Game } from '../types'
import type { LiveGame } from '../live/espn'

/** In progress or finished status from ESPN. Nothing for a game that has not started. */
export function LiveChip({ info }: { info?: LiveGame }) {
  if (!info || info.state === 'pre') return null
  const live = info.state === 'in'
  const text = (info.shortDetail || (live ? 'Live' : 'Final')).replace(/\s+-\s+/g, ' ')
  return (
    <span data-testid="live-chip" data-state={info.state} className={`chip ${live ? '!border-brand !text-brand' : ''}`} title="Score and clock are live. The sim numbers on this page are the pregame simulation.">
      {live && <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-brand" />}
      {live ? 'LIVE' : ''} {text} · {info.awayAbbr} {info.awayScore ?? 0} {info.homeAbbr} {info.homeScore ?? 0}
    </span>
  )
}

export const dkLabel = (g: Game) => (g.dk ? 'DraftKings' : g.lineSource === 'espn' ? 'Market line' : 'Sim line')

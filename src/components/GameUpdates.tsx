import { clockText, dismissGame, useGameUpdates, type UpdateItem } from '../live/updates'
import { dropOutletCredit } from '../lib/credit'

type Sport = UpdateItem['sport']
const espnClock = (iso?: string) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) ? new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null }

/** A quiet tag on a game's tile when ESPN's availability for it moved recently (until the note on its page is dismissed) */
export function UpdatedTag({ sport, gameId }: { sport: Sport; gameId: string }) {
  const u = useGameUpdates(sport, gameId)
  if (!u.length) return null
  return (
    <span data-testid="updated-tag" className="inline-flex items-center gap-1 text-[11px] font-semibold text-mute" title={u.slice(0, 3).map(x => x.text).join(' · ')}>
      <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden />Updated
    </span>
  )
}

/** Inside a game: a compact, dismissible line per recent change, e.g. "J. Smith ruled Out · ESPN 9:12 AM · sims refreshed" */
export function GameUpdateNote({ sport, gameId, pending = false, className = '' }: { sport: Sport; gameId: string; pending?: boolean; className?: string }) {
  const u = useGameUpdates(sport, gameId)
  if (!u.length) return null
  const shown = u.slice(0, 3)
  return (
    <div data-testid="game-update-note" className={`flex items-start gap-2 rounded-lg border border-line bg-white/[.03] px-3 py-1.5 text-[12px] text-soft ${className}`}>
      <span className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand" aria-hidden />
      <div className="min-w-0 flex-1 space-y-0.5">
        {shown.map(x => {
          const at = espnClock(x.espnAt) ?? clockText(x.at)
          return (
            <div key={x.key} className="leading-snug" title={dropOutletCredit(x.comment)}>
              <span className="font-semibold text-bone">{x.text}</span>
              <span className="text-mute"> · {at}{x.simsAt ? ' · sims refreshed' : pending && x.moves ? ' · re-running sims' : ''}</span>
            </div>
          )
        })}
        {u.length > shown.length && <div className="text-mute">and {u.length - shown.length} more</div>}
      </div>
      <button data-testid="game-update-dismiss" className="-mr-1 px-1 text-[14px] leading-none text-mute hover:text-bone" onClick={() => dismissGame(sport, gameId)} aria-label="Dismiss update">×</button>
    </div>
  )
}

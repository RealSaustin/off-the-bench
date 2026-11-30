import { isCbb } from '../league'
import { GameUpdateNote } from './GameUpdates'
import { useStore } from '../store'
import { Spinner } from '../ui'

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/**
 * Live refresh controls: a button, how often it is checking on its own (always on while the tab is visible), when ESPN was last checked,
 * and any trouble reaching ESPN.
 * ESPN is called from this browser. Nothing is sent anywhere else.
 */
export default function LiveBar({ gameId }: { gameId?: string }) {
  const { live, pendingGames } = useStore()
  if (!live.enabled) return null
  return (
    <div data-testid="live-bar" className="panel mt-3 px-3 py-3 sm:mt-4 sm:px-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <button data-testid="live-refresh" className="btn btn-brand shrink-0" disabled={live.refreshing} onClick={() => void live.refresh()} title="Checks again now, skipping cached copies. It also checks on its own while this tab is open.">
          {live.refreshing ? <Spinner /> : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 3v6h-6" /></svg>}
          Refresh live data
        </button>
        <span data-testid="live-updated" className="num text-[13px] font-bold text-bone">
          {live.updatedAt ? `Updated ${clock(live.updatedAt)}` : live.refreshing ? 'Checking for updates' : 'Daily snapshot, not refreshed yet'}
        </span>
        <span data-testid="live-cadence" className="flex items-center gap-2 text-[12.5px] text-soft">
          <span className={`h-2 w-2 rounded-full ${live.nextAt ? 'bg-good' : 'bg-white/25'}`} aria-hidden />
          Checking injuries and lineups {live.cadence}
        </span>
        <span className="ml-auto hidden text-[11.5px] text-mute sm:inline">Lines, injuries and lineups, read in your browser</span>
      </div>
      {gameId && <GameUpdateNote sport={isCbb() ? 'cbb' : 'nba'} gameId={gameId} pending={pendingGames.includes(gameId)} className="mt-2" />}
      {live.message && <div data-testid="live-message" role="status" className="mt-2 rounded-lg border border-line bg-warn/10 px-3 py-1.5 text-[12.5px] text-warn">{live.message}</div>}
    </div>
  )
}

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { clockText, useUpdates, type UpdateItem } from '../live/updates'
import { refreshWatchers, useWatchInfo, watchOff, type WatchInfo } from '../live/watch'
import { SportTag } from './ui'
import { dropOutletCredit } from '../lib/credit'

const espnTime = (iso?: string) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) ? new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : null }
const tone = (u: UpdateItem) => u.kind === 'lineup' ? 'bg-good/15 text-good' : /Out|Reserve|Suspended|Doubtful|PUP/.test(u.to ?? '') ? 'bg-[#ff6b6b]/15 text-[#ff8a8a]' : u.to === 'Active' || u.to === 'Probable' ? 'bg-good/15 text-good' : 'bg-warn/15 text-warn'
const chip = (u: UpdateItem) => u.kind === 'lineup' ? (u.to === 'Starting' ? 'STARTING' : 'LINEUP') : (u.to === 'Active' ? 'AVAILABLE' : (u.to ?? '').toUpperCase())

/** One logged change: what, who, the source and ESPN's time, and whether the sims have re run with it */
export function UpdateRow({ u }: { u: UpdateItem }) {
  const at = espnTime(u.espnAt)
  return (
    <div className="flex items-start gap-3" data-testid="update-row">
      <span className="tag mt-0.5">{chip(u)}</span>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold leading-snug text-bone">{u.text}</div>
        {u.comment && <div className="mt-0.5 line-clamp-2 text-[12px] text-soft">{dropOutletCredit(u.comment)}</div>}
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-mute">
          <SportTag sport={u.sport} /><span className="font-semibold text-soft">{u.team}</span>
          {u.matchup && (u.gameId ? <Link className="underline hover:text-bone" to={`/scores/${u.sport}/${u.gameId}`}>{u.matchup}</Link> : <span>{u.matchup}</span>)}
          <span>{u.source}{at ? `, updated ${at}` : ''}</span>
          <span>· seen {u.whileAway ? 'on return ' : ''}{clockText(u.at)}</span>
          {u.simsAt && <span className="font-semibold text-brand">· sims refreshed</span>}
        </div>
      </div>
    </div>
  )
}

const every = (i: WatchInfo, sport: 'nba' | 'nfl') => {
  if (!i.nextAt) return 'paused while hidden'
  if (sport === 'nba') return i.window ? 'every 30 s' : i.games ? 'every 60 s' : 'every 5 min'
  return i.window ? 'rosters every 60 s' : i.games ? 'every 3 min' : 'every 15 min'
}
function WatchLine({ sport }: { sport: 'nba' | 'nfl' }) {
  const i = useWatchInfo(sport)
  return (
    <span className="whitespace-nowrap" data-testid={`watch-${sport}`}>
      <span className="font-semibold text-soft">{sport.toUpperCase()}</span> {i.failures ? <span className="text-warn">Not answering, retrying</span> : i.checkedAt ? `checked ${clockText(i.checkedAt)}` : i.checking ? 'checking' : 'starting'}, {every(i, sport)}
    </span>
  )
}

/**
 * Home's "Latest updates", kept small at the bottom of the page: one compact row (count, newest change, how often it checks) that opens
 * into the list. Nothing pops up anywhere; the game tiles carry a quiet "Updated" tag instead.
 */
export default function LatestUpdates({ limit = 6 }: { limit?: number }) {
  const all = useUpdates()
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  if (watchOff()) return null
  const shown = all.slice(0, limit)
  const top = all[0]
  return (
    <section className="panel px-3.5 py-2.5 text-[12.5px]" data-testid="latest-updates">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button data-testid="updates-toggle" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setOpen(o => !o)} aria-expanded={open} disabled={!all.length}>
          <span className="shrink-0 whitespace-nowrap font-bold text-soft">Latest updates</span>
          {top ? <span className="min-w-0 truncate text-mute"><span className="num text-soft">{all.length}</span> · {top.text}{top.matchup ? ` (${top.matchup})` : ''}</span>
            : <span className="truncate text-mute">No availability changes yet</span>}
          {all.length > 0 && <span className="shrink-0 text-mute" aria-hidden>{open ? '▴' : '▾'}</span>}
        </button>
        <span className="flex items-center gap-3">
          <Link to="/feed?kind=injury" className="font-semibold text-mute hover:text-bone">All</Link>
          <button data-testid="updates-refresh" className="font-semibold text-mute hover:text-bone disabled:opacity-60" disabled={busy} onClick={() => { setBusy(true); void refreshWatchers().finally(() => setBusy(false)) }}>{busy ? 'Checking' : 'Check now'}</button>
        </span>
      </div>
      {open && shown.length > 0 && <div className="mt-2.5 space-y-3 border-t border-line pt-2.5">{shown.map(u => <UpdateRow key={u.key} u={u} />)}</div>}
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-mute">
        <WatchLine sport="nba" /><WatchLine sport="nfl" />
        {open && <span>CBB: no college injury report is published, so only lineups at tip</span>}
      </div>
    </section>
  )
}

import { lp } from '../league'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useGame } from './gameCtx'
import { MatchupHead, FutureNote, Spinner, Tabs } from '../ui'
import { isFutureDay } from '../lib/days'
import { fmtSpread } from '../lib/format'
import LiveBar from '../components/LiveBar'
import NbaLineup from '../components/NbaLineup'
import { LiveChip, dkLabel } from '../components/LiveStatus'
import Overview from './game/Overview'
import PlayerProps from './game/PlayerProps'
import GameProps from './game/GameProps'
import Replay from './game/Replay'
import Sgp from './game/Sgp'

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'players', label: 'Player props' },
  { id: 'game', label: 'Game props' },
  { id: 'sgp', label: 'Parlay checker' },
  { id: 'replay', label: '3D replay' },
] as const
type Tab = (typeof TABS)[number]['id']

export default function GamePage() {
  const { id, tab } = useParams()
  const nav = useNavigate()
  const ctx = useGame(id)
  const { s, game, home, away, sim } = ctx
  if (!game || !home || !away) return <div className="panel p-6">That game is not on the slate. <Link className="text-brand underline" to={lp('/')}>Back to the slate</Link></div>
  const cur: Tab = (TABS.find(t => t.id === tab)?.id ?? 'overview') as Tab
  const pending = s.pendingGames.includes(game.id)
  return (
    <div>
      <Link to={lp('/')} className="-mt-1 mb-2 inline-flex min-h-[44px] items-center pr-4 text-[13px] font-medium text-mute hover:text-bone">← All games</Link>
      <MatchupHead away={{ abbr: away.abbr, color: away.color, city: away.city, name: away.name }} home={{ abbr: home.abbr, color: home.color, city: home.city, name: home.name }} />
      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-[13px] text-mute sm:justify-start">
        <span>{new Date(game.tipoff).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}</span>
        {s.live.info[game.id] && <LiveChip info={s.live.info[game.id]} />}
        {s.live.changedGames.includes(game.id) && <span data-testid="lineup-chip" className="chip">Live lineup, re-simmed</span>}
        <span className="chip">{dkLabel(game)}: {home.abbr} {fmtSpread(game.spreadHome)} · O/U {game.total}</span>
        {sim && <span className="chip">{sim.n.toLocaleString()} sims</span>}
        {pending && <span className="flex items-center gap-2 text-brand"><Spinner />Re running with your lineup</span>}
        {isFutureDay(game.tipoff) && <FutureNote />}
      </div>
      {isFutureDay(game.tipoff) && <p data-testid="future-note" className="mt-2 max-w-3xl text-[12.5px] text-soft">A later day. The sim, props, Research hit rates and the replay use the schedule, today's injury report and each team's current projected rotation and minutes{game.lineSource === 'espn' ? ", with the early line" : ', with no posted line yet (spread and total are the sim\'s own)'}. Lines and injuries may change.</p>}
      <LiveBar gameId={game.id} />
      <NbaLineup ctx={ctx} />
      {cur !== 'replay' && <div className="mt-4"><button className="btn w-full" data-testid="watch-sim" onClick={() => nav(lp(`/game/${game.id}/replay`))}>Watch a 3D replay</button><p className="mt-1 text-center text-[11.5px] text-mute">Plays out one simulated game. It does not change the odds; lineup switches above do.</p></div>}
      <div className="mt-5"><Tabs label="Game sections" tabs={TABS.map(t => ({ id: t.id, label: t.label }))} value={cur} onChange={t => nav(lp(`/game/${game.id}/${t}`))} /></div>
      <div className="mt-3">
        {!sim ? <div className="panel flex items-center gap-3 p-6 text-soft"><Spinner />Simulating this game</div> : (
          <>
            {cur === 'overview' && <Overview ctx={ctx} />}
            {cur === 'players' && <PlayerProps ctx={ctx} />}
            {cur === 'game' && <GameProps ctx={ctx} />}
            {cur === 'sgp' && <Sgp ctx={ctx} />}
            {cur === 'replay' && <Replay ctx={ctx} />}
          </>
        )}
      </div>
    </div>
  )
}

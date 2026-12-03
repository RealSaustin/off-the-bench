import { useEffect } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useNfl } from '../store'
import { MatchupHead, FutureNote, Spinner, Tabs } from '../../ui'
import { isFutureDay } from '../../lib/days'
import { fmtLine, fmtMl, tcolor } from '../lib'
import Overview from './game/Overview'
import Matchup from './game/Matchup'
import PlayerProps from './game/PlayerProps'
import GameProps from './game/GameProps'
import Parlay from './game/Parlay'
import FieldReplay from '../components/FieldReplay'
import { GameUpdateNote } from '../../components/GameUpdates'
import NflLineup from '../components/NflLineup'
import { fb } from '../sportCfg'
import { WeatherChip, WeatherNote, slateWeather } from '../../hub/WeatherChip'

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'players', label: 'Player props' },
  { id: 'game', label: 'Game props' },
  { id: 'sgp', label: 'Parlay checker' },
  { id: 'replay', label: 'Field replay' },
  { id: 'matchup', label: 'Coverage matchup' },
] as const
type Tab = (typeof TABS)[number]['id']

export default function GamePage() {
  const { id, tab } = useParams()
  const nav = useNavigate()
  const s = useNfl()
  const game = s.game(id)
  const want = s.want
  useEffect(() => { if (id) want(id) }, [id, want])
  if (!game) return <div className="panel p-6">That game is not on the slate. <Link className="text-brand underline" to={`/${fb().sport}`}>Back to the slate</Link></div>
  const sim = s.sims[game.id]?.summary
  // The old First TD tab now lives under Player props, as the NBA's first basket view does
  const cur: Tab = tab === 'first' ? 'players' : ((TABS.find(t => t.id === tab)?.id ?? 'overview') as Tab)
  const { home, away, odds } = game
  return (
    <div>
      <Link to={`/${fb().sport}`} className="-mt-1 mb-2 inline-flex min-h-[44px] items-center pr-4 text-[13px] font-medium text-mute hover:text-bone">← All games</Link>
      <MatchupHead away={{ abbr: away.abbr, color: tcolor(away), city: away.name.split(' ').slice(0, -1).join(' '), name: away.name.split(' ').slice(-1)[0], logo: away.logo }} home={{ abbr: home.abbr, color: tcolor(home), city: home.name.split(' ').slice(0, -1).join(' '), name: home.name.split(' ').slice(-1)[0], logo: home.logo }} />
      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-[13px] text-mute sm:justify-start">
        <span>{new Date(game.kickoff).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}</span>
        <span className="chip">{game.venue}{game.roof === 'dome' ? ' · dome' : ''}</span>
        {odds && <span className="chip">{odds.provider}: {home.abbr} {fmtLine(odds.spreadHome)} · O/U {odds.total}{odds.mlHome !== undefined ? ` · ML ${fmtMl(odds.mlHome)}/${fmtMl(odds.mlAway)}` : ''}</span>}
        <WeatherChip weather={slateWeather(game)} />
        {sim && <span className="chip">{sim.n.toLocaleString()} sims</span>}
        {s.pending.includes(game.id) && <span className="flex items-center gap-2 text-brand"><Spinner />Re running with your lineup</span>}
        {isFutureDay(game.kickoff) && <FutureNote />}
      </div>
      {isFutureDay(game.kickoff) && <p data-testid="future-note" className="mt-2 max-w-3xl text-[12.5px] text-soft">{s.slate && game.week > s.slate.week ? `A week ${game.week} look ahead. ` : 'A later day. '}The sim, props, Research and the field replay use the schedule, this week's depth charts and injury report and the current player profiles{game.odds ? `, with the ${s.slate && game.week > s.slate.week ? 'early ' : ''}line` : ', with no posted line yet'}{!game.weather && game.roof === 'outdoors' ? '. No forecast yet, so the weather is a mild default' : ''}. Lines and injuries may change.</p>}
      {fb().sport === 'nfl' && <GameUpdateNote sport="nfl" gameId={game.id} pending={s.pending.includes(game.id)} className="mt-3" />}
      <NflLineup gameId={game.id} />
      {cur !== 'replay' && <div className="mt-4"><button className="btn w-full" data-testid="watch-sim" onClick={() => nav(`/${fb().sport}/game/${game.id}/replay`)}>Watch a field replay</button><p className="mt-1 text-center text-[11.5px] text-mute">Plays out one simulated game. It does not change the odds.</p></div>}
      <div className="mt-5"><Tabs label="Game sections" tabs={(fb().sport === 'cfb' ? TABS.filter(x => x.id !== 'matchup') : TABS).map(t => ({ id: t.id, label: t.label }))} value={cur} onChange={t => nav(`/${fb().sport}/game/${game.id}/${t}`)} /></div>
      <div className="mt-3">
        {!sim ? <div className="panel flex items-center gap-3 p-6 text-soft"><Spinner />Simulating this game</div> : (
          <>
            {cur === 'overview' && <Overview game={game} sim={sim} />}
            {cur === 'matchup' && <Matchup game={game} />}
            {cur === 'players' && <><WeatherNote weather={slateWeather(game)} className="mb-3" /><PlayerProps key={tab === 'first' ? 'first' : 'grid'} game={game} sim={sim} initial={tab === 'first' ? 'first' : 'grid'} /></>}
            {cur === 'game' && <><WeatherNote weather={slateWeather(game)} className="mb-3" /><GameProps game={game} sim={sim} /></>}
            {cur === 'sgp' && <Parlay game={game} sim={sim} />}
            {cur === 'replay' && <FieldReplay key={game.id} game={game} />}
          </>
        )}
      </div>
    </div>
  )
}

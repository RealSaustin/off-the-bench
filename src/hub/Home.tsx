import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { SPORT_LABEL, SPORTS, marquee, type HubGame, type Sport, isFootball } from './espn'
import { useBoards } from './data'
import { favList, favLeagues, favNeedsSportTag, gameForFav, isFavLeague, pinFavGames, toggleFavLeague, useFavLeagues, useFavs, type FavTeam } from './favorites'
import { Skeleton, StaleScores, StatusNote, timeOnly } from './ui'
import { Mascot } from '../ui'
import { GameTileView } from './Scores'
import { WeatherChip, useFootballWeather } from './WeatherChip'
import { StarIcon } from './Star'

const dayText = () => new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })

function Sec({ title, to, link, children, testId }: { title: string; to?: string; link?: string; children: React.ReactNode; testId?: string }) {
  return (
    <section className="space-y-3 sm:space-y-2" data-testid={testId}>
      <div className="flex items-baseline justify-between px-0.5">
        <h2 className="text-[16px] font-extrabold tracking-[-0.01em] text-bone">{title}</h2>
        {to && <Link to={to} className="text-[12.5px] font-semibold text-brand">{link ?? 'See all'} ›</Link>}
      </div>
      {children}
    </section>
  )
}

/** One starred team: crest, short name, and what its day looks like on ESPN's board */
function FavChip({ f, games, favs }: { f: FavTeam; games: HubGame[]; favs: FavTeam[] }) {
  const g = gameForFav(f, games)
  const status = !g ? 'No game today' : g.state === 'in' ? 'Live' : g.state === 'post' ? 'Final' : timeOnly(g.start)
  const to = g ? `/scores/${g.sport}/${g.id}` : `/team/${f.sport}/${f.id}`
  const sportTag = favNeedsSportTag(f, favs, g)
  return (
    <Link to={to} className="flex w-[64px] shrink-0 flex-col items-center gap-1 text-center" data-testid="fav-chip">
      <span className={`grid h-[48px] w-[48px] place-items-center rounded-full border bg-white/[.04] ${g?.state === 'in' ? 'border-[#ff4d4d]/70' : 'border-white/[.10]'}`}>
        {f.logo ? <img src={f.logo} alt="" className="h-[30px] w-[30px] object-contain" loading="lazy" /> : <b className="text-[12px]">{f.abbr}</b>}
      </span>
      <span className="w-full truncate text-[11.5px] font-bold text-bone">{f.abbr}</span>
      {sportTag ? <span className="-mt-0.5 text-[9px] font-bold tracking-[.06em] text-mute" data-testid="fav-chip-sport">{SPORT_LABEL[g?.sport ?? f.sport]}</span> : null}
      <span className={`num ${sportTag ? '-mt-0' : '-mt-1'} text-[10.5px] ${g?.state === 'in' ? 'font-bold text-[#ff6b6b]' : 'text-mute'}`}>{status}</span>
    </Link>
  )
}

function LeagueRow() {
  useFavLeagues()
  return (
    <div className="flex flex-wrap gap-2" data-testid="fav-leagues">
      {SPORTS.map(s => {
        const on = isFavLeague(s)
        return (
          <button key={s} type="button" aria-pressed={on} aria-label={`${on ? 'Unstar' : 'Star'} ${SPORT_LABEL[s]}`} data-testid="fav-league" data-sport={s}
            onClick={() => toggleFavLeague(s)}
            className={`home-league ${on ? 'is-on' : ''}`}>
            <StarIcon on={on} size={12} />
            {SPORT_LABEL[s]}
          </button>
        )
      })}
    </div>
  )
}

/** Compact game pill: teams, score or tip time, and a weather icon when we have one */
function GamePill({ g }: { g: HubGame }) {
  const live = g.state === 'in'
  const post = g.state === 'post'
  const score = (s: HubGame['home']) => (s.score == null ? '' : String(s.score))
  const clock = live ? 'Live' : post ? 'Final' : timeOnly(g.start)
  return (
    <Link to={`/scores/${g.sport}/${g.id}`} className={`home-pill${live ? ' is-live' : ''}`} data-testid="home-pill" aria-label={`${g.away.abbr} at ${g.home.abbr}, ${clock}`}>
      <span className="home-pill-sport">{SPORT_LABEL[g.sport]}</span>
      <span className="home-pill-teams">
        <span className="home-pill-side">
          {g.away.logo ? <img src={g.away.logo} alt="" /> : null}
          <b>{g.away.abbr}</b>
          {(live || post) && <span className="num">{score(g.away)}</span>}
        </span>
        <span className="home-pill-at">{live || post ? '' : 'at'}</span>
        <span className="home-pill-side">
          {g.home.logo ? <img src={g.home.logo} alt="" /> : null}
          <b>{g.home.abbr}</b>
          {(live || post) && <span className="num">{score(g.home)}</span>}
        </span>
      </span>
      <span className={`home-pill-meta${live ? ' is-live' : ''}`}>{clock}</span>
      {isFootball(g.sport) && g.weather ? <WeatherChip weather={g.weather} compact /> : null}
    </Link>
  )
}

function topFromLeagues(games: HubGame[], leagues: Sport[], skip: Set<string>, limit = 12) {
  return games
    .filter(g => leagues.includes(g.sport) && !skip.has(`${g.sport}:${g.id}`))
    .sort((a, b) => marquee(b) - marquee(a) || a.start.localeCompare(b.start))
    .slice(0, limit)
}

export default function Home() {
  const boards = useBoards(undefined, undefined, { cfb: { filter: 'fbs' } })
  const favs = useFavs()
  const leagueVer = useFavLeagues()
  const games = boards.data?.games ?? []
  const live = games.filter(g => g.state === 'in')
  const today = games.filter(g => isFootball(g.sport) ? new Date(g.start).toDateString() === new Date().toDateString() : true)
  const favTeams = useMemo(() => favList(), [favs])
  const leagues = useMemo(() => favLeagues(), [leagueVer])
  const mine = useMemo(() => pinFavGames(games), [games, favs])
  const skip = useMemo(() => new Set(mine.map(g => `${g.sport}:${g.id}`)), [mine])
  const top = useMemo(() => topFromLeagues(games, leagues, skip), [games, leagues, skip])
  const wxAll = useFootballWeather([...mine, ...top])
  const wxMine = useMemo(() => wxAll.filter(g => skip.has(`${g.sport}:${g.id}`)), [wxAll, skip])
  const wxTop = useMemo(() => wxAll.filter(g => !skip.has(`${g.sport}:${g.id}`)), [wxAll, skip])

  return (
    <StaleScores stale={boards.stale || boards.failures > 0}>
    <div className="gb-body-pad space-y-8 sm:space-y-6" data-testid="home">
      <div className="page-in flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h1 className="display text-[26px] leading-none sm:text-[30px]">Today</h1>
        <div className="text-[12.5px] font-semibold text-mute" data-testid="home-counts">{dayText()}{boards.data ? <> · <span className="text-bone">{today.length}</span> games{live.length ? <> · <span className={boards.stale || boards.failures ? 'text-mute' : 'text-[#ff6b6b]'}>{live.length} live{boards.stale || boards.failures ? ' · updating' : ''}</span></> : null}</> : null}</div>
      </div>

      <Sec title="Your teams" to="/scores" link={favTeams.length ? 'Scores' : 'Star a team'} testId="home-favs">
        {favTeams.length ? (
          <>
            <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">{favTeams.map(f => <FavChip key={f.sport + f.id} f={f} games={games} favs={favTeams} />)}</div>
            {wxMine.length > 0 && (
              <div className="rt-cards rt-home mt-3" data-testid="home-fav-games">{wxMine.map(g => <GameTileView key={`${g.sport}${g.id}`} g={g} />)}</div>
            )}
          </>
        ) : (
          <Link to="/scores" className="glass flex items-center gap-3 !rounded-[16px] px-3.5 py-3 text-[13px] text-soft" data-testid="fav-empty">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand/[.14] text-[16px] text-brand">★</span>
            Star a team in Scores and its games show up here first.
          </Link>
        )}
      </Sec>

      <Sec title="Your leagues" testId="home-leagues">
        <LeagueRow />
        <p className="px-0.5 text-[12px] text-mute">Star the leagues you want in Top games. With none picked, every league is included.</p>
      </Sec>

      <Sec title="Top games" to="/scores" link="Scores" testId="home-top-games">
        {wxTop.length ? (
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0" data-testid="home-pills">
            {wxTop.map(g => <GamePill key={`${g.sport}${g.id}`} g={g} />)}
          </div>
        ) : boards.loading && !boards.data ? <Skeleton className="h-[72px] !rounded-[16px]" /> : (
          <div className="panel flex items-center gap-3 p-4 text-[13px] text-mute"><Mascot size={48} className="opacity-90" />No games on the board for your leagues.</div>
        )}
        <div className={boards.failures || boards.stale ? 'px-0.5' : 'hidden'}><StatusNote updatedAt={boards.updatedAt} seenAt={boards.seenAt} error={boards.error} failures={boards.failures} onRetry={boards.retry} live={live.length > 0} stale={boards.stale} /></div>
      </Sec>
    </div>
    </StaleScores>
  )
}

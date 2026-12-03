import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { SPORT_LABEL, SPORTS, liveClock, type HubGame, type Side, isFootball } from './espn'
import { useBake, useBoards } from './data'
import { favList, favLeagues, favNeedsSportTag, gameForFav, isFavLeague, pinFavGames, replaceFavLeagues, toggleFavLeague, useFavLeagues, useFavs, type FavTeam } from './favorites'
import { Skeleton, StaleScores, StatusNote } from './ui'
import { Mascot } from '../ui'
import { WeatherChip, useFootballWeather } from './WeatherChip'
import { StarIcon } from './Star'
import { homeLists, lineupPick, startLabel } from './homeModel'

const dayText = () => new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })
const gk = (g: HubGame) => `${g.sport}:${g.id}`

function Sec({ title, to, link, children, testId, live }: { title: string; to?: string; link?: string; children: React.ReactNode; testId?: string; live?: boolean }) {
  return (
    <section className="space-y-2.5" data-testid={testId}>
      <div className="flex items-baseline justify-between px-0.5">
        <h2 className="flex items-center gap-2 text-[16px] font-extrabold tracking-[-0.01em] text-bone">{live && <span className="live-dot" />}{title}</h2>
        {to && <Link to={to} className="text-[12.5px] font-semibold text-brand">{link ?? 'See all'} ›</Link>}
      </div>
      {children}
    </section>
  )
}

/** One starred team: crest, short name, and what its day looks like on ESPN's board */
function FavChip({ f, games, favs }: { f: FavTeam; games: HubGame[]; favs: FavTeam[] }) {
  const g = gameForFav(f, games)
  const status = !g ? 'No game today' : g.state === 'in' ? 'Live' : g.state === 'post' ? 'Final' : startLabel(g.start)
  const to = g ? `/scores/${g.sport}/${g.id}` : `/team/${f.sport}/${f.id}`
  const sportTag = favNeedsSportTag(f, favs, g)
  return (
    <Link to={to} state={g ? { game: g, at: Date.now() } : undefined} className="flex w-[64px] shrink-0 flex-col items-center gap-1 text-center" data-testid="fav-chip">
      <span className={`grid h-[44px] w-[44px] place-items-center rounded-full border bg-white/[.04] ${g?.state === 'in' ? 'border-[#ff4d4d]/70' : 'border-white/[.10]'}`}>
        {f.logo ? <img src={f.logo} alt="" className="h-[28px] w-[28px] object-contain" loading="lazy" /> : <b className="text-[12px]">{f.abbr}</b>}
      </span>
      <span className="w-full truncate text-[11.5px] font-bold text-bone">{f.abbr}</span>
      {sportTag ? <span className="-mt-0.5 text-[9px] font-bold tracking-[.06em] text-mute" data-testid="fav-chip-sport">{SPORT_LABEL[g?.sport ?? f.sport]}</span> : null}
      <span className={`num -mt-1 text-[10.5px] ${g?.state === 'in' ? 'font-bold text-[#ff6b6b]' : 'text-mute'}`}>{status}</span>
    </Link>
  )
}

/** Compact league filter: one button that opens the league stars. Saved in otb:fav-leagues:v1 as before. */
function LeagueFilter() {
  useFavLeagues()
  const on = favLeagues()
  const all = on.length === SPORTS.length
  return (
    <details className="home-filter relative" data-testid="home-leagues">
      <summary className="flex min-h-[34px] cursor-pointer list-none items-center gap-1.5 rounded-full border border-white/[.10] bg-white/[.05] px-3 text-[12.5px] font-semibold text-soft [&::-webkit-details-marker]:hidden" data-testid="league-filter-btn">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M4 6h16M7 12h10M10 18h4" /></svg>
        {all ? 'All leagues' : on.map(s => SPORT_LABEL[s]).join(', ')}
      </summary>
      <div className="glass absolute right-0 z-30 mt-2 w-[220px] space-y-1 !rounded-[14px] p-2 shadow-[0_18px_40px_-18px_rgba(0,0,0,.8)]" data-testid="fav-leagues">
        <div className="px-1.5 pb-1 text-[11.5px] text-mute">Star the leagues to show. None starred shows all.</div>
        {SPORTS.map(s => {
          const st = isFavLeague(s) && !all
          return (
            <button key={s} type="button" aria-pressed={st} aria-label={`${st ? 'Unstar' : 'Star'} ${SPORT_LABEL[s]}`} data-testid="fav-league" data-sport={s}
              onClick={() => (all ? replaceFavLeagues([s]) : toggleFavLeague(s))}
              className={`flex min-h-[40px] w-full items-center gap-2 rounded-[10px] px-2 text-left text-[13.5px] font-semibold ${st ? 'bg-brand/[.14] text-bone' : 'text-soft hover:bg-white/[.05]'}`}>
              <StarIcon on={st} size={13} />{SPORT_LABEL[s]}
            </button>
          )
        })}
      </div>
    </details>
  )
}

function TeamLine({ s, show, dim }: { s: Side; show: boolean; dim: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      {s.logo ? <img src={s.logo} alt="" className="h-[22px] w-[22px] shrink-0 object-contain" loading="lazy" decoding="async" /> : <span className="h-[22px] w-[22px] shrink-0 rounded-full bg-white/[.08]" />}
      {s.rank ? <span className="num shrink-0 text-[10.5px] font-bold text-mute">{s.rank}</span> : null}
      <b className={`min-w-0 flex-1 truncate text-[14.5px] ${dim ? 'font-semibold text-mute' : 'text-bone'}`}>{s.short || s.name || s.abbr}</b>
      {show && <span className={`num shrink-0 text-[16px] font-extrabold ${dim ? 'text-mute' : 'text-bone'}`} data-testid="row-score">{s.score ?? ''}</span>}
    </span>
  )
}

/** A full-width game row: league, both teams stacked with scores, and the clock or start time on the right */
function GameRow({ g }: { g: HubGame }) {
  const live = g.state === 'in', post = g.state === 'post', scored = live || post
  const hs = g.home.score ?? 0, as = g.away.score ?? 0
  const lose = (home: boolean) => post && (home ? hs < as : as < hs)
  const status = live ? liveClock(g) : post ? (g.shortDetail || 'Final') : startLabel(g.start)
  return (
    <Link to={`/scores/${g.sport}/${g.id}`} state={{ game: g, at: Date.now() }} data-testid="home-row" data-state={g.state} data-sport={g.sport}
      aria-label={`${g.away.short || g.away.abbr} at ${g.home.short || g.home.abbr}, ${status}`}
      className={`home-row glass flex min-h-[72px] items-center gap-3 !rounded-[14px] px-3 py-2.5 ${live ? 'is-live' : ''}`}>
      <span className="min-w-0 flex-1 space-y-1.5">
        <TeamLine s={g.away} show={scored} dim={lose(false)} />
        <TeamLine s={g.home} show={scored} dim={lose(true)} />
      </span>
      <span className="flex w-[84px] shrink-0 flex-col items-end gap-1 border-l border-white/[.08] pl-3 text-right">
        <span className="text-[10px] font-bold tracking-[.08em] text-mute">{SPORT_LABEL[g.sport]}</span>
        <span className={`num text-[12.5px] font-bold leading-tight ${live ? 'text-[#ff6b6b]' : post ? 'text-mute' : 'text-bone'}`} data-testid="row-status">{status}</span>
        {isFootball(g.sport) && g.weather ? <WeatherChip weather={g.weather} compact /> : null}
      </span>
    </Link>
  )
}

const Grid = ({ games, testId }: { games: HubGame[]; testId: string }) => (
  <div className="grid gap-2 md:grid-cols-2" data-testid={testId}>{games.map(g => <GameRow key={gk(g)} g={g} />)}</div>
)

/** One small card into the existing sim with a real, upcoming matchup. Hidden when no sim game fits. */
function LineupCard({ g }: { g: HubGame }) {
  return (
    <Link to={`/${g.sport}/game/${g.id}?lineup=1`} className="glass flex items-center gap-3 !rounded-[14px] px-3.5 py-3" data-testid="lineup-card">
      <Mascot size={36} />
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-bold text-bone">Try a lineup change</span>
        <span className="block truncate text-[12.5px] text-mute">Sit or start a player in {g.away.abbr} at {g.home.abbr} and see the win chance move</span>
      </span>
      <span className="shrink-0 text-[13px] font-semibold text-brand">Open ›</span>
    </Link>
  )
}

export default function Home() {
  const boards = useBoards(undefined, undefined, { cfb: { filter: 'fbs' } })
  const favs = useFavs()
  const leagueVer = useFavLeagues()
  const bake = useBake()
  const games = boards.data?.games ?? []
  const favTeams = useMemo(() => favList(), [favs])
  const leagues = useMemo(() => favLeagues(), [leagueVer])
  const mine = useMemo(() => pinFavGames(games), [games, favs])
  const skip = useMemo(() => new Set(mine.map(gk)), [mine])
  const lists = useMemo(() => homeLists(games, leagues, skip), [games, leagues, skip])
  const pick = useMemo(() => {
    if (!bake) return undefined
    const ids = { nba: bake.sports.nba?.ids ?? [], cbb: bake.sports.cbb?.ids ?? [] }
    return lineupPick(games, ids, leagues)
  }, [games, bake, leagues])
  const wx = useFootballWeather(useMemo(() => [...mine, ...lists.live, ...lists.upNext], [mine, lists]))
  const byKey = useMemo(() => new Map(wx.map(g => [gk(g), g])), [wx])
  const withWx = (gs: HubGame[]) => gs.map(g => byKey.get(gk(g)) ?? g)
  const loading = boards.loading && !boards.data
  const updating = boards.stale || boards.failures > 0
  const lead = lists.live.length ? 'live' : 'next'
  const card = pick ? <LineupCard g={pick} /> : null
  const nothing = !loading && !lists.live.length && !lists.upNext.length && !lists.finals.length

  return (
    <StaleScores stale={updating}>
    <div className="gb-body-pad space-y-7 sm:space-y-6" data-testid="home">
      <div className="page-in flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="display text-[26px] leading-none sm:text-[30px]">Today</h1>
          <div className="mt-1 text-[12.5px] font-semibold text-mute" data-testid="home-counts">{dayText()}{boards.data ? <> · <span className="text-bone">{lists.todayCount}</span> games{lists.liveCount ? <> · <span className={updating ? 'text-mute' : 'text-[#ff6b6b]'}>{lists.liveCount} live{updating ? ' · updating' : ''}</span></> : null}</> : null}</div>
        </div>
        <LeagueFilter />
      </div>

      {favTeams.length > 0 && (
        <Sec title="Your teams" to="/scores" link="Scores" testId="home-favs">
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">{favTeams.map(f => <FavChip key={f.sport + f.id} f={f} games={games} favs={favTeams} />)}</div>
          {mine.length > 0 && <Grid games={withWx(mine)} testId="home-fav-games" />}
        </Sec>
      )}

      {loading ? (
        <Sec title="Up next" testId="home-loading"><div className="grid gap-2 md:grid-cols-2">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-[72px] !rounded-[14px]" />)}</div></Sec>
      ) : lead === 'live' ? (
        <Sec title="Live now" to="/scores" link="Scores" testId="home-live" live><Grid games={withWx(lists.live)} testId="home-live-games" /></Sec>
      ) : lists.upNext.length ? (
        <Sec title="Up next" to="/scores" link="Scores" testId="home-next"><Grid games={withWx(lists.upNext)} testId="home-next-games" /></Sec>
      ) : null}

      {card}

      {lead === 'live' && lists.upNext.length > 0 && <Sec title="Up next" to="/scores" link="Scores" testId="home-next"><Grid games={withWx(lists.upNext)} testId="home-next-games" /></Sec>}
      {lists.finals.length > 0 && <Sec title="Final" to="/scores" link="Scores" testId="home-finals"><Grid games={lists.finals} testId="home-final-games" /></Sec>}

      {nothing && <div className="panel flex items-center gap-3 p-4 text-[13px] text-mute" data-testid="home-empty"><Mascot size={48} className="opacity-90" />No games on the board for your leagues.</div>}
      <div className={boards.failures || boards.stale ? 'px-0.5' : 'hidden'}><StatusNote updatedAt={boards.updatedAt} seenAt={boards.seenAt} error={boards.error} failures={boards.failures} onRetry={boards.retry} live={lists.liveCount > 0} stale={boards.stale} /></div>

      {favTeams.length === 0 && (
        <Link to="/scores" className="flex items-center gap-3 rounded-[14px] border border-white/[.06] px-3.5 py-2.5 text-[12.5px] text-mute" data-testid="fav-empty">
          <span className="text-[14px] text-brand">★</span>
          Star a team in Scores to pin its games here.
        </Link>
      )}
    </div>
    </StaleScores>
  )
}

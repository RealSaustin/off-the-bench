import { memo, type ReactNode, useEffect, useMemo, useState } from 'react'
import { moveSport, resetSportOrder, useSportOrder } from './sportOrder'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { teamHref } from './teamData'
import { isFootball, marquee, splitDownDistance, SPORT_LABEL, SPORTS, ymdOf, type CfbFilter, type HubGame, type Sport } from './espn'
import { hubClient, useBoards, useLiveDetails } from './data'
import { clockIsRed, groupScoreSections, liveContextInfo, teamInk, tileClock, tileTints, tileSpread } from './scoreTile'
import { useEspn } from './teamData'
import { PATH, SITE } from './espn'
import { DatePicker, WeekPicker } from './DatePicker'
import { CfbFilterBar, GameDayStrip, WeekStrip, autoGameDay, chip, dayWord, isFcsFilter, useCenter } from './scoreChrome'
import { lookupAndMatch, sportOf } from './teamSearch'
import { cfbWeekLabel, cfbWeeks, dateOfYmd, dateParam, daysBetween, HISTORY, hoopsSeasonYear, weeksFromCalendar, type CalWeek, nflSeasonYear, nflWeekLabel, nflWeeks, parseDateParam, parseWeekParam, sameWeek, shiftYmd, weekOrder, weekParam, type NflWeek } from './scoreParams'
import { StarIcon } from './Star'
import { favGame, isFav, pinFavGames, toggleFav, useFavs } from './favorites'
import { UpdatedTag } from '../components/GameUpdates'
import { Crest, ScoreCard, Skeleton, StaleScores, StatusNote, timeOnly, useStaleScores } from './ui'
import { WeatherChip, useFootballWeather } from './WeatherChip'
import { Mascot } from '../ui'
import { isLiveRedZone } from './redZone'
import { RedZonePill } from './RedZonePill'
import { Sheet } from '../components/Sheet'
import { shortLabel, stoppageOf, timeoutPips } from './stoppage'
import { StopPill, TimeoutPips } from './StopParts'

/** The day strip runs a month back and two weeks ahead of its anchor */
const BACK = 30, AHEAD = 14
/** ESPN's current NFL week, remembered so week labels work after you move to another week */
let nflNow: NflWeek | null = null
let cfbNow: NflWeek | null = null
/** Card name: ESPN short name (Morehead St, North Alabama), then the abbreviation. CSS clamps to two lines. */
const cardName = (s: HubGame['home']) => (s.short || s.abbr || '').trim()

/** Isolated glossy score card: crest and name above each side, large scores, status chip, footer. */
export function GameTileView({ g, context, contextSide }: { g: HubGame; context?: string; contextSide?: 'home' | 'away'; edges?: Array<'n' | 's' | 'e' | 'w'> }) {
  useFavs()
  const staleScores = useStaleScores()
  const pre = g.state === 'pre', live = g.state === 'in', post = g.state === 'post'
  const hs = g.home.score ?? 0, as = g.away.score ?? 0
  const leading = (home: boolean) => !pre && (home ? hs > as : as > hs)
  const trailing = (home: boolean) => !pre && (home ? hs < as : as < hs)
  const spread = tileSpread(g.line)
  const poss = g.situation?.possession
  const rz = isLiveRedZone(g)
  // ESPN's down, distance and ball spot ("1st & Goal at UTAH 3"), only while live with a situation
  const sd = g.state === 'in' && isFootball(g.sport) ? splitDownDistance(g.situation?.downDistance, g.situation?.shortDownDistance) : null
  const tv = g.broadcast?.split(' · ')[0]
  const fav = favGame(g)
  const delayed = /delay|postpon|cancel|suspend/i.test(`${g.detail} ${g.shortDetail}`)
  const red = clockIsRed(g)
  const stop = live && !delayed ? stoppageOf(g) : null
  const brk = stop && (stop.kind === 'half' || stop.kind === 'end') ? stop : null
  // pips on tiles for football only: three dots fit under the score; the NBA's seven do not
  const pips = isFootball(g.sport) ? timeoutPips(g) : null
  const headStatus = delayed ? (g.shortDetail || g.detail || 'Upcoming')
    : brk ? shortLabel(brk)
    : live ? tileClock(g)
    : post ? (g.shortDetail || 'Final')
    : 'Upcoming'
  const footStatus = delayed ? (g.shortDetail || g.detail)
    : pre ? timeOnly(g.start)
    : post ? 'Final'
    : 'Live game'
  const label = `${g.away.name} at ${g.home.name}, ${brk ? brk.label : headStatus}${stop && !brk ? `, ${stop.label}` : ''}, game details`
  return (
    <article data-testid="game-tile" data-state={g.state} data-fav={fav ? '1' : undefined} data-red-zone={rz ? '1' : undefined} className={`rt rt-card${fav ? ' rt-fav' : ''}${live ? ' is-live' : ''}${rz ? ' is-red-zone' : ''}`} style={tileTints(g)}>
      <Link to={`/scores/${g.sport}/${g.id}`} state={{ game: g, at: Date.now() }} className="rt-hit" aria-label={label} />
      <header className={`rt-card-hd${stop ? ' has-stop' : ''}`}>
        <span className={`rt-chip${live ? ' rt-live' : ''}${red ? ' is-red' : ''}${brk ? ' is-stop' : ''}`} {...(brk ? { 'data-testid': 'stop-pill', 'data-kind': brk.kind } : {})}>
          {live && !staleScores && <span className="live-dot !h-[5px] !w-[5px]" />}
          {headStatus}
        </span>
        {stop && !brk ? <StopPill s={stop} className="rt-stop" text={shortLabel(stop)} /> : tv && <span className="rt-net">{tv}</span>}
      </header>
      <div className="rt-face">
        {([[g.away, false], [g.home, true]] as const).map(([s, home]) => {
          const dim = trailing(home) || (post && !s.winner && !leading(home))
          const lead = leading(home)
          const win = s.winner === true
          const nameColor = lead ? teamInk(s.color, s.altColor) : undefined
          return (
            <div key={s.id || s.abbr} className={`rt-side-team${win ? ' is-winner' : ''}${lead ? ' is-lead' : ''}${live && poss === (home ? 'home' : 'away') && rz ? ' is-red-zone' : ''}`}>
              <TeamTap sport={g.sport} id={s.id} name={s.name}>
                <Crest side={s} size={30} />
              </TeamTap>
              {live && poss === (home ? 'home' : 'away') && <span className="rt-poss" title="Has the ball" />}
              <b data-testid="tile-name" className={lead ? 'rt-lead' : undefined} style={nameColor ? { color: nameColor } : undefined}>
                {s.rank != null && s.rank > 0 && <span className="rt-rank">{s.rank}</span>}
                <span className="rt-team-name">{cardName(s)}</span>
                {isFav(g.sport, s) && <span className="rt-fav-mark" data-testid="fav-mark" aria-hidden><StarIcon on size={10} /></span>}
              </b>
              {pre
                ? <small className="rt-rec num" data-testid="tile-record">{s.record ?? ''}</small>
                : <strong className={`rt-score num${dim ? ' rt-lose' : ''}`} data-testid="score">{s.score ?? ''}</strong>}
              {pips && <TimeoutPips side={s} {...pips[home ? 'home' : 'away']} size={4} />}
              {live && poss === (home ? 'home' : 'away') && rz && <RedZonePill className="rt-rz" />}
              {win && <span className="rt-win">WIN</span>}
            </div>
          )
        })}
        <span className="rt-div" aria-hidden>{pre ? 'VS' : '–'}</span>
      </div>
      {live && (sd || context) && (
        <p className={`rt-live-ctx${sd ? ' rt-dd' : ''}${sd && rz ? ' is-rz' : ''}`} data-testid="tile-context">
          {sd ? poss && <Crest side={g[poss]} size={12} /> : contextSide && <Crest side={g[contextSide]} size={11} />}
          {sd ? <span data-testid="tile-down"><b>{sd.down}</b>{sd.spot && <> at {sd.spot}</>}</span> : <span>{context}</span>}
        </p>
      )}
      <footer className="rt-card-ft">
        <button type="button" className="rt-star" data-testid="star" aria-label={`${isFav(g.sport, g.away) ? 'Unstar' : 'Star'} ${g.away.name}`} aria-pressed={isFav(g.sport, g.away)} onClick={e => { e.preventDefault(); e.stopPropagation(); toggleFav(g.sport, g.away) }}>
          <StarIcon on={isFav(g.sport, g.away)} size={13} />
          <span>{g.away.abbr}</span>
        </button>
        <span className="rt-foot-mid">
          <span>{footStatus}</span>
          {isFootball(g.sport) && <WeatherChip weather={g.weather} compact />}
          {pre && spread && <span className="rt-spread">{spread}</span>}
          {pre && g.sport !== 'cfb' && <UpdatedTag sport={g.sport} gameId={g.id} />}
        </span>
        <button type="button" className="rt-star rt-star-home" data-testid="star" aria-label={`${isFav(g.sport, g.home) ? 'Unstar' : 'Star'} ${g.home.name}`} aria-pressed={isFav(g.sport, g.home)} onClick={e => { e.preventDefault(); e.stopPropagation(); toggleFav(g.sport, g.home) }}>
          <span>{g.home.abbr}</span>
          <StarIcon on={isFav(g.sport, g.home)} size={13} />
        </button>
      </footer>
    </article>
  )
}
/** Memoized: an unchanged game keeps its object between polls (shareBoards), so its tile skips the re-render */
/** The logo inside a tile opens the team page; tiles are links already, so this is a button that stops the tile's own tap */
function TeamTap({ sport, id, name, children }: { sport: Sport; id?: string; name?: string; children: ReactNode }) {
  const nav = useNavigate()
  if (!id) return <>{children}</>
  return <span role="link" tabIndex={0} aria-label={name ? `${name} team page` : 'Team page'} data-testid="tile-team" className="rt-crest shrink-0 cursor-pointer" onClick={e => { e.preventDefault(); e.stopPropagation(); nav(teamHref(sport, id)) }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); nav(teamHref(sport, id)) } }}>{children}</span>
}

export const GameTile = memo(GameTileView)

function Grid({ games, details }: { games: HubGame[]; details?: Record<string, { plays?: Parameters<typeof liveContextInfo>[0] }> }) {
  return (
    <div className="rt-cards rt-wide" data-testid="game-grid">
      {games.map(g => {
        const ctx = g.state === 'in' ? liveContextInfo(details?.[`${g.sport}:${g.id}`]?.plays, g.sport) : undefined
        return <GameTile key={g.sport + g.id} g={g} context={ctx?.text} contextSide={ctx?.side} />
      })}
    </div>
  )
}

function Section({ title, games, testId, standings, details }: { title: ReactNode; games: HubGame[]; testId?: string; standings?: string; details?: Record<string, { plays?: Parameters<typeof liveContextInfo>[0] }> }) {
  if (!games.length) return null
  return (
    <section className="rt-section space-y-2" data-testid={testId}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-bone">{title}</h2>
        {standings && <Link to={standings} className="text-[13px] font-semibold text-brand" data-testid="standings-link">Standings ›</Link>}
      </div>
      <Grid games={games} details={details} />
    </section>
  )
}

/** One sport's board: Live, then Upcoming, then Final. Favorites lead each section only. */
function SportBoard({ title, games, standings, details }: { title?: ReactNode; games: HubGame[]; standings?: string; details?: Record<string, { plays?: Parameters<typeof liveContextInfo>[0] }> }) {
  const favs = useFavs()
  const parts = useMemo(() => groupScoreSections(games, favGame), [games, favs])
  const first = parts.live.length ? 'live' : parts.pre.length ? 'pre' : 'post'
  if (!games.length) return null
  return (
    <div className="space-y-5" data-testid="sport-board">
      {title && (
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-bone">{title}</h2>
          {standings && <Link to={standings} className="text-[13px] font-semibold text-brand" data-testid="standings-link">Standings ›</Link>}
        </div>
      )}
      <Section title="Live" testId="section-live" games={parts.live} standings={!title && first === 'live' ? standings : undefined} details={details} />
      <Section title="Upcoming" testId="section-pre" games={parts.pre} standings={!title && first === 'pre' ? standings : undefined} details={details} />
      <Section title="Final" testId="section-post" games={parts.post} standings={!title && first === 'post' ? standings : undefined} details={details} />
    </div>
  )
}

const CalIcon = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
const longDay = (ymd: string) => dateOfYmd(ymd).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })

export default function Scores() {
  const [sp, setSp] = useSearchParams()
  const sport = (SPORTS as string[]).includes(sp.get('sport') ?? '') ? (sp.get('sport') as Sport) : 'all'
  const today = ymdOf(new Date())
  const ymd = parseDateParam(sp.get('date'), today)
  const nfl = sport === 'nfl', cfb = sport === 'cfb', wk = nfl || cfb
  const cur = cfb ? cfbNow : nflNow
  const wl0 = cfb ? cfbWeekLabel : nflWeekLabel
  const cfbFilter: CfbFilter = sp.get('cfb') || 'top25'
  const season = cur?.year ?? nflSeasonYear(today)
  const pickedWeek = wk ? parseWeekParam(sp.get('week'), season) : null
  const [, bump] = useState(0)
  // Past and future views are fetched once; only today's board (or the NFL's current week) keeps polling
  const once = wk ? !!pickedWeek && !sameWeek(pickedWeek, cur) : ymd !== today
  const sports = sport === 'all' ? SPORTS : [sport]
  const b = useBoards(sports, ymd, { nfl: nfl ? (pickedWeek ?? 'week') : 'date', once, cfb: cfb ? { week: pickedWeek ?? undefined, filter: cfbFilter } : undefined })
  const all = b.data?.games ?? []
  useEffect(() => {
    if (!wk || pickedWeek) return
    const g = all.find(x => x.week && x.sport === sport)
    if (g?.week && g.seasonYear) { const w: NflWeek = { year: g.seasonYear, type: g.seasonType ?? 2, week: g.week }; if (!sameWeek(w, cur)) { if (cfb) cfbNow = w; else nflNow = w; bump(n => n + 1) } }
  }, [all, wk, cfb, cur, sport, pickedWeek])
  const week = pickedWeek ?? cur
  // The season's weeks from ESPN's own scoreboard calendar (week counts and bowl or playoff rounds change by year); fixed lists until it answers
  const calYear = week?.year ?? season
  const cal = useEspn<CalWeek[]>(wk ? `cal:${sport}:${calYear}` : null, () => hubClient.getJson(`${SITE}/${PATH[sport as Sport]}/scoreboard?dates=${calYear}&seasontype=2&week=1&limit=1`).then((j: any) => weeksFromCalendar(j?.leagues?.[0]?.calendar, calYear)))
  const calWeeks = cal.data?.length ? cal.data : null
  const wl = (w: NflWeek) => calWeeks?.find(c => sameWeek(c.w, w))?.label ?? wl0(w)
  // Football days: the game days inside the loaded week (only days that have games), ?day= picks one, 'all' shows the whole week
  const gameDays = useMemo(() => (wk ? [...new Set(all.filter(g => g.sport === sport).map(g => ymdOf(new Date(g.start))))].sort() : []), [all, wk, sport])
  const dayQ = sp.get('day')
  const pickedDay = dayQ === 'all' ? 'all' : dayQ ? parseDateParam(dayQ, '') : ''
  const autoDay = autoGameDay(gameDays, today, cfb && isFcsFilter(cfbFilter))
  const day = wk ? (pickedDay && (pickedDay === 'all' || gameDays.includes(pickedDay)) ? pickedDay : autoDay) : ''
  // NFL on the All tab follows the chosen day
  const gamesRaw = useMemo(() => all.filter(g => (wk ? day === 'all' || ymdOf(new Date(g.start)) === day : sport !== 'all' || !isFootball(g.sport) || g.state === 'in' || ymdOf(new Date(g.start)) === ymd)), [all, sport, ymd, wk, day])
  const games = useFootballWeather(gamesRaw)
  const [q, setQ] = useState('')
  const [findOpen, setFindOpen] = useState(false)
  const [orderOpen, setOrderOpen] = useState(false)
  const sportOrder = useSportOrder()
  const shown = useMemo(() => { const n = q.trim(); return n ? games.filter(g => [g.home, g.away].some(s => lookupAndMatch(n, s.abbr, sportOf(g.sport), { abbr: s.abbr, name: s.name, short: s.short }))) : games }, [games, q])
  // Your teams sit in their own row at the top of the panel (live, then upcoming, then final). The sport boards below omit those games so they are not listed twice. Favorites still lead each Live / Upcoming / Final section if any remain.
  const favs = useFavs()
  const mine = useMemo(() => pinFavGames(shown), [shown, favs])
  const rest = useMemo(() => (mine.length ? shown.filter(g => !favGame(g)) : shown), [shown, mine, favs])
  const liveDetails = useLiveDetails(shown)
  const details = liveDetails.data
  const featured = useMemo(() => rest.filter(g => g.state === 'in').sort((a, c) => marquee(c) - marquee(a))[0], [rest])

  /** URL is the state: ?sport=, ?date= (basketball and All), ?week= (NFL). Day and week changes push history so Back walks through them. */
  const go = (ch: { sport?: Sport | 'all'; date?: string; week?: NflWeek | null; cfb?: CfbFilter; day?: string | null }, replace = false) => {
    const n = new URLSearchParams(sp)
    if (ch.sport !== undefined) { if (ch.sport === 'all') n.delete('sport'); else n.set('sport', ch.sport); if (ch.sport !== sport) { n.delete('week'); n.delete('day') } if (ch.sport !== 'cfb') n.delete('cfb') }
    if (ch.cfb !== undefined) { if (ch.cfb === 'top25') n.delete('cfb'); else n.set('cfb', ch.cfb); n.delete('day') }
    if (ch.date !== undefined) { const v = dateParam(ch.date, today); if (v) n.set('date', v); else n.delete('date') }
    if (ch.week !== undefined) { n.delete('day'); if (ch.week && !sameWeek(ch.week, cur)) n.set('week', weekParam(ch.week, season)); else n.delete('week') }
    if (ch.day !== undefined) { if (ch.day === null) n.delete('day'); else n.set('day', ch.day === 'all' ? 'all' : `${ch.day.slice(0, 4)}-${ch.day.slice(4, 6)}-${ch.day.slice(6, 8)}`) }
    setSp(n, { replace })
  }
  const [picker, setPicker] = useState(false)
  useEffect(() => setPicker(false), [sport])

  // Day strip anchored on today; a day picked from the calendar outside it re-anchors on that day (with a Today chip to come back)
  const near = daysBetween(today, ymd) >= -BACK && daysBetween(today, ymd) <= AHEAD
  const anchor = near ? today : ymd
  const days = useMemo(() => Array.from({ length: BACK + AHEAD + 1 }, (_, i) => shiftYmd(anchor, i - BACK)), [anchor])
  const weeks = calWeeks?.map(c => c.w) ?? (cfb ? cfbWeeks : nflWeeks)(calYear)
  const minYear = cfb ? HISTORY.cfbYear : HISTORY.nflYear
  const strip = useCenter(`${ymd}${sport}`)
  const minDay = sport === 'cbb' ? HISTORY.cbb : HISTORY.nba
  const maxDay = `${hoopsSeasonYear(today) + 1}0630`

  const past = wk ? !!week && !!cur && weekOrder(week) < weekOrder(cur) : ymd < today
  const when = wk ? (week ? `${week.year !== season ? `${week.year} · ` : ''}${wl(week)}${day && day !== 'all' ? ` · ${dateOfYmd(day).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}` : ''}` : '') : ymd === today ? '' : longDay(ymd)
  return (
    <StaleScores stale={b.stale || b.failures > 0}>
    <div className="gb-body-pad space-y-4" data-testid="scores-page" data-day={wk ? undefined : ymd}>
      <div className="flex items-center justify-between gap-3 sm:items-end">
        <div className="flex min-w-0 items-baseline gap-2"><h1 className="display text-[22px] leading-none sm:text-[30px]">Scores</h1></div>
        <input className="field hidden w-[220px] sm:block" type="search" placeholder="Find a team" aria-label="Find a team" value={q} onChange={e => setQ(e.target.value)} />
        <button type="button" onClick={() => setFindOpen(o => !o)} aria-label="Find a team" aria-expanded={findOpen || !!q} data-testid="scores-find-btn"
          className={`grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full border sm:hidden ${findOpen || q ? 'border-brand/50 text-bone' : 'border-white/[.08] text-soft'}`}>
          <svg viewBox="0 0 24 24" className="h-[16px] w-[16px]" aria-hidden><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.2" /><path d="m16 16 4.5 4.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
        </button>
      </div>
      <div className="glass-bar solid-bar sticky top-[var(--appbar-top)] z-20 under-appbar -mx-3 border-b border-white/[.06] px-3 sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-8 lg:px-8">
        <div className="flex items-end gap-1 border-b border-white/[.06]">
          <div role="group" aria-label="Sport" className="no-scrollbar flex min-w-0 flex-1 gap-5 overflow-x-auto">
            {(['all', ...sportOrder] as const).map(s => (
              <button key={s} aria-pressed={sport === s} onClick={() => go({ sport: s }, true)} className={`relative min-h-[40px] shrink-0 pb-2.5 pt-2 text-[16px] font-extrabold tracking-[-0.01em] transition-colors ${sport === s ? 'text-bone' : 'text-mute hover:text-soft'}`}>
                {s === 'all' ? 'All' : SPORT_LABEL[s]}
                {sport === s && <span className="absolute inset-x-0 bottom-0 h-[2.5px] rounded-full bg-brand" />}
              </button>
            ))}
          </div>
          <button type="button" aria-label="Edit sport order" data-testid="sport-order-btn" onClick={() => setOrderOpen(true)}
            className="mb-1.5 grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full text-mute hover:text-bone">
            <svg viewBox="0 0 24 24" className="h-[16px] w-[16px]" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 7h10M4 12h16M4 17h10" />
              <path d="M18 5v4M16 7h4M18 15v4M16 17h4" />
            </svg>
          </button>
        </div>
        <div className="flex items-center gap-1">
          {!wk && !near && <button className={chip(false) + ' !px-3'} onClick={() => go({ date: today })}><span className="text-[10.5px] font-medium opacity-80">Back to</span><span className="text-[14px] font-bold">Today</span></button>}
          {wk && !!pickedWeek && !sameWeek(pickedWeek, cur) && cur && week?.year !== cur.year && <button className={chip(false) + ' !px-3'} onClick={() => go({ week: null })}><span className="text-[10.5px] font-medium opacity-80">Back to</span><span className="text-[14px] font-bold">This week</span></button>}
          {wk ? (
            <WeekStrip
              dep={`${sport}${week ? weekOrder(week) : 0}${cur ? weekOrder(cur) : 0}`}
              items={weeks.map(w => {
                const now = sameWeek(w, cur)
                return {
                  key: `${w.year}-${w.type}-${w.week}`,
                  on: sameWeek(w, week),
                  sub: now ? 'This week' : w.type === 3 ? (cfb ? 'Postseason' : 'Playoffs') : cur && weekOrder(w) < weekOrder(cur) ? 'Final' : cur ? 'Upcoming' : `${w.year}`,
                  label: wl(w),
                }
              })}
              onPick={key => { const w = weeks.find(x => `${x.year}-${x.type}-${x.week}` === key); if (w) go({ week: w }) }}
            />
          ) : (
            <div ref={strip} role="group" aria-label="Day" className="score-hstrip no-scrollbar relative flex min-w-0 flex-1 gap-1 overflow-x-auto py-2" data-testid="day-strip">
              {days.map(d => {
                const dt = dateOfYmd(d), on = d === ymd
                return (
                  <button key={d} aria-pressed={on} onClick={() => go({ date: d })} className={`${chip(on)} min-w-[54px]`}>
                    <span className="whitespace-nowrap text-[10.5px] font-medium opacity-80">{dt.toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>
                    <span className="text-[14px] font-bold">{dayWord(d, today) ?? dt.toLocaleDateString([], { weekday: 'short' })}</span>
                  </button>
                )
              })}
            </div>
          )}
          <div className="score-hcontrols">
          {wk && <select aria-label="Season" data-testid="season-select" className="shrink-0 rounded-[8px] bg-white/[.05] px-1.5 py-2 text-[13px] font-bold text-soft" value={calYear} onChange={e => go({ week: { year: +e.target.value, type: 2, week: 1 } })}>
            {Array.from({ length: season - minYear + 1 }, (_, i) => season - i).map(y => <option key={y} value={y}>{y}</option>)}
          </select>}
          {!cfb && <div className="relative shrink-0 border-l border-white/[.06] pl-1">
            <button aria-label={nfl ? 'Pick a week' : 'Pick a date'} aria-haspopup="dialog" aria-expanded={picker} onClick={() => setPicker(true)} className="grid h-11 w-11 place-items-center rounded-[10px] text-soft hover:bg-white/[.05] hover:text-bone" data-testid="open-picker"><CalIcon /></button>
            {nfl
              ? <WeekPicker open={picker} onClose={() => setPicker(false)} value={week} current={nflNow} season={season} onPick={w => go({ week: w })} />
              : <DatePicker open={picker} onClose={() => setPicker(false)} value={ymd} today={today} min={minDay} max={maxDay} onPick={d => go({ date: d })} />}
          </div>}
          </div>
        </div>
      </div>
      {wk && <GameDayStrip gameDays={gameDays} day={day} today={today} onPick={d => go({ day: d }, true)} dep={`${sport}${calYear}${day}${gameDays.length}`} />}
      {cfb && <CfbFilterBar value={cfbFilter} onChange={v => go({ cfb: v }, true)} />}
      {(findOpen || q) && <input className="field w-full sm:hidden" type="search" placeholder="Find a team" aria-label="Find a team" value={q} onChange={e => setQ(e.target.value)} autoFocus={findOpen && !q} />}
      {when && <div className="flex items-baseline justify-between gap-3"><h2 className="text-[20px] font-extrabold tracking-[-0.015em] text-bone" data-testid="scores-when">{when}</h2>{past && <span className="hidden text-[12px] text-mute sm:inline">Tap a game for the box score and plays</span>}</div>}
      {once && !featured ? ((b.failures || b.stale) ? <StatusNote updatedAt={b.updatedAt} seenAt={b.seenAt} error={b.error} failures={b.failures} onRetry={b.retry} live={false} stale={b.stale} /> : null) : <StatusNote updatedAt={b.updatedAt} seenAt={b.seenAt} error={b.error} failures={b.failures} onRetry={b.retry} live={!!featured} stale={b.stale} />}
      {b.data?.failed.length ? <div className="text-[11.5px] text-mute">{once ? `Could not load ${b.data.failed.map(s => SPORT_LABEL[s]).join(' and ')}.` : `Showing last update for ${b.data.failed.map(s => SPORT_LABEL[s]).join(' and ')}.` } <button type="button" className="font-semibold text-soft underline decoration-white/25 underline-offset-2 hover:text-bone" onClick={b.retry}>Retry</button></div> : null}
      {!b.data && b.loading ? <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">{[0, 1, 2, 3, 4, 5, 6, 7].map(i => <Skeleton key={i} className="h-[165px] !rounded-[12px]" />)}</div> : (
        <div className="space-y-6">
          <Section testId="your-teams" title={<span className="inline-flex items-center gap-1.5"><span className="text-brand"><StarIcon on size={15} /></span>Your teams</span>} games={mine} details={details} />
          {sport === 'all'
            ? sportOrder.map(s => <SportBoard key={s} title={SPORT_LABEL[s]} games={rest.filter(g => g.sport === s)} standings={`/standings?sport=${s}`} details={details} />)
            : <SportBoard games={rest} standings={`/standings?sport=${sport}`} details={details} />}
          {!shown.length && b.data && <div className="panel p-6 text-center text-[13px] text-mute"><Mascot size={72} className="mx-auto mb-3 opacity-90" />{q ? 'No team matches that.' : wk ? `No ${SPORT_LABEL[sport as Sport]}${cfb && cfbFilter === 'top25' ? ' Top 25' : ''} games for ${week ? wl(week) : 'this week'}.` : `No games for ${ymd === today ? 'today' : longDay(ymd)}.`}</div>}
        </div>
      )}
      <Sheet open={orderOpen} onClose={() => setOrderOpen(false)} title="Sport order">
        <p className="mb-3 text-[13px] text-mute">This is the order of the tabs on Scores.</p>
        <ul className="divide-y divide-white/[.06]" data-testid="sport-order-list">
          {sportOrder.map((s, i) => (
            <li key={s} className="flex items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1 text-[15px] font-bold text-bone">{SPORT_LABEL[s]}</span>
              <button type="button" className="grid h-10 w-10 place-items-center rounded-full border border-white/[.1] text-soft disabled:opacity-30" aria-label={`Move ${SPORT_LABEL[s]} up`} disabled={i === 0} onClick={() => moveSport(s, -1)}>
                <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 14l6-6 6 6" /></svg>
              </button>
              <button type="button" className="grid h-10 w-10 place-items-center rounded-full border border-white/[.1] text-soft disabled:opacity-30" aria-label={`Move ${SPORT_LABEL[s]} down`} disabled={i === sportOrder.length - 1} onClick={() => moveSport(s, 1)}>
                <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 10l6 6 6-6" /></svg>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn mt-4 w-full" data-testid="sport-order-reset" onClick={() => resetSportOrder()}>Reset to default</button>
      </Sheet>
    </div>
    </StaleScores>
  )
}

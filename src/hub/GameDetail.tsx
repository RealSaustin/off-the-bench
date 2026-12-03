import { lazy, memo, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Tabs } from '../ui'
import { StarButton } from './Star'
import { liveClock, newIds, splitDownDistance, ymdOf, periodLabel, SPORT_LABEL, SPORTS, type BoxAthlete, type BoxGroup, type BoxTeam, type GameDetail as Detail, type HubGame, type Play, type Side, type Sport, isFootball } from './espn'
import { rememberSeed, seedGame, simPath, useBake, useBoards, useDetail, usePregame, withBoardTimeouts } from './data'
import { Crest, Score, Skeleton, StaleScores, StatusNote, WinBar } from './ui'
import { playerHref, teamHref } from './teamData'
import { ModelWinNote, PlayerShareSheet, RecapCard, SimVsActualPanel, WinProbChart } from './Recap'
import { pregameFor, wpSeries, type PregameFile } from './recap'
import { LiveVisual, PlayScrub } from './LiveViz'
import { GameUpdateNote } from '../components/GameUpdates'
import { dateParam, type NflWeek } from './scoreParams'
import { buildPlayFeed, type FeedEntry, type PlayCard } from './playFeed'
import { ShotChart, periodScores } from './GameParts'
import { GameBox, TeamTabEmpty } from './GameBox'
import { GameTabBody } from './GameStats'
import { GameChrome, WinDock, type GameTabId } from './GameChrome'
import { chipText } from './weather'
import { Sheet } from '../components/Sheet'
import { BoxTable } from './BoxTable'
import { RecapTab } from './RecapTab'
import { driveLive, FeedModes, GameFlowChart, MiniCourt, OnCourtStrip, PeriodJumps, ReplayBar, Segmented, WpDeltaChip } from './LivePlayParts'
import { driveGroups, driveLine, inMode, periodsOf, wpMove, type FeedMode, type WpMoveT } from './espnStyle'
import { pairTints } from './recap'
import { hoopsKind } from './viz'
import { linkedTab, openingTab, statusTab } from './gameTab'
const GameProps = lazy(() => import('../props/GameProps'))

type T = GameTabId

/** ESPN headshot, round, with the team logo as a badge; initials when there is no photo */
export function Face({ src, name, size = 40, team }: { src?: string; name: string; size?: number; team?: Pick<Side, 'abbr' | 'logo'> }) {
  const [bad, setBad] = useState(false)
  const m = src ? /^https:\/\/a\.espncdn\.com(\/i\/[^?]+)$/.exec(src) : null
  const url = m ? `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${Math.round(size * 2.6)}&h=${Math.round(size * 1.9)}` : src
  const ini = name.replace(/\./g, ' ').split(/\s+/).filter(Boolean).map(w => w[0]).filter(c => /[A-Za-z]/.test(c)).slice(0, 2).join('').toUpperCase()
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      <span className="block h-full w-full overflow-hidden rounded-full bg-white/[.07]">
        {url && !bad ? <img src={url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover object-top" onError={() => setBad(true)} /> : <span className="flex h-full w-full items-center justify-center text-[12px] font-bold text-soft">{ini}</span>}
      </span>
      {team && <span className="absolute -bottom-0.5 -right-1 rounded-full bg-[#161616] p-[2px]"><Crest side={team} size={Math.round(size * 0.38)} /></span>}
    </span>
  )
}

const StarterTag = () => <span className="tag">Starter</span>

function statusLine(g: HubGame, stale = false): { top: ReactNode; sub?: string } {
  if (g.state === 'in') return { top: <span className="flex items-center justify-center gap-1.5">{stale ? <span className="text-[11px] font-semibold uppercase tracking-wide text-mute" data-testid="header-updating">Updating…</span> : <span className="live-dot" />}{liveClock(g)}</span>, sub: g.broadcast?.split(' · ')[0] }
  const date = new Date(g.start).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
  if (g.state === 'post') return { top: g.shortDetail || 'Final', sub: date }
  return { top: new Date(g.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), sub: `${date}${g.broadcast ? ` · ${g.broadcast.split(' · ')[0]}` : ''}` }
}

/** Gametime possession mark: an outline football by the score of the team with the ball */
const Football = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Has the ball" role="img" className="shrink-0 text-bone" data-testid="possession-ball" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
    <ellipse cx="12" cy="12" rx="9.4" ry="5.6" transform="rotate(-40 12 12)" />
    <path d="M9.4 14.6l5.2-5.2M10.6 11.4l2 2M12 10l2 2" />
  </svg>
)

/** Timeouts left, three short bars under the score */
const Timeouts = ({ n }: { n?: number }) => n === undefined ? null : (
  <div className="mt-1.5 flex justify-center gap-1" aria-label={`${n} timeouts left`} data-testid="timeouts">{[0, 1, 2].map(i => <span key={i} className={`h-[3px] w-3 rounded-full ${i < n ? 'bg-bone' : 'bg-white/20'}`} />)}</div>
)

const chipRank = (g: HubGame) => (g.state === 'in' ? 0 : g.state === 'pre' ? 1 : 2)
/** Game switcher: the other games of the same sport from the scoreboard the app already polls, live first */
function GameSwitcher({ g, sport, fallback }: { g: HubGame; sport: Sport; fallback: ReactNode }) {
  const ymd = ymdOf(new Date(g.start))
  const today = ymdOf(new Date())
  const week: NflWeek | undefined = g.week && g.seasonYear ? { year: g.seasonYear, type: g.seasonType ?? 2, week: g.week } : undefined
  const opts = isFootball(sport)
    ? sport === 'nfl' ? { nfl: week ?? 'week' as const } : { cfb: { week, filter: 'fbs' as const } }
    : { once: ymd !== today }
  const b = useBoards([sport], ymd, opts)
  const list = useMemo(() => {
    const all = (b.data?.bySport[sport] ?? []).slice()
    if (!all.some(x => x.id === g.id)) all.unshift(g)
    return all.map(x => (x.id === g.id ? g : x)).sort((x, y) => chipRank(x) - chipRank(y) || Date.parse(x.start) - Date.parse(y.start))
  }, [b.data, sport, g])
  const cur = useRef<HTMLAnchorElement>(null), bar = useRef<HTMLElement>(null)
  useEffect(() => { const c = cur.current, n = bar.current; if (c && n) n.scrollLeft = Math.max(0, c.offsetLeft - n.clientWidth / 2 + c.clientWidth / 2) }, [g.id, list.length])
  if (list.length < 2) return <>{fallback}<span className="w-9 shrink-0" /></>
  const status = (x: HubGame) => x.state === 'in' ? <span className="text-bone">{x.away.score ?? 0}-{x.home.score ?? 0}</span> : x.state === 'post' ? <span>Final</span> : <span>{new Date(x.start).toLocaleDateString([], { weekday: 'short' })} {new Date(x.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
  return (
    <nav ref={bar} aria-label="Other games" className="gt-chips hscroll no-scrollbar relative flex min-w-0 flex-1 gap-2 overflow-x-auto px-3 py-1" data-testid="game-switcher">
      {list.map(x => (
        <Link key={x.id} ref={x.id === g.id ? cur : undefined} to={`/scores/${sport}/${x.id}`} state={{ game: x, at: Date.now() }} replace aria-current={x.id === g.id ? 'page' : undefined}
          className={`flex h-[34px] shrink-0 items-center gap-2 rounded-full px-3.5 text-[13px] font-medium ${x.id === g.id ? 'bg-white/[.14] text-bone' : 'bg-white/[.07] text-[#8b9096] hover:text-bone'}`} data-testid="switch-chip">
          {x.id === g.id
            ? <><Crest side={x.away} size={20} /><span className="text-[#c9cdd1]">@</span><Crest side={x.home} size={20} /></>
            : <><Crest side={x.away} size={18} /><span className="num whitespace-nowrap">{status(x)}</span><Crest side={x.home} size={18} /></>}
        </Link>
      ))}
    </nav>
  )
}

/** Sticky score header: back, league and matchup, big scores either side, status in the middle, then the section tabs */
function Head({ g, sport, tab, setTab, plays = [], wp }: { g: HubGame; sport: Sport; tab: T; setTab(t: T): void; plays?: Play[]; wp?: number }) {
  const st = statusLine(g)
  const ps = useMemo(() => (g.state === 'pre' ? null : periodScores(plays)), [plays, g.state])
  const nav = useNavigate(), loc = useLocation()
  // Back returns to wherever you came from (that day's or week's scores); a shared link goes to the scores for the game's day
  const day = dateParam(ymdOf(new Date(g.start)), ymdOf(new Date()))
  const backTo = `/scores?sport=${sport}${day && !isFootball(sport) ? `&date=${day}` : ''}`
  const hs = g.home.score ?? 0, as = g.away.score ?? 0
  const live = g.state === 'in' && isFootball(sport)
  const ball = live ? g.situation?.possession : undefined
  // "3rd & 7 at DET 39": down and distance, then the ball spot
  const sd = live ? splitDownDistance(g.situation?.downDistance, g.situation?.shortDownDistance) : null
  const down = sd?.down ?? '', spot = sd?.spot ?? ''
  const bright = (home: boolean) => g.state === 'pre' || (g.state === 'post' ? (g.home.winner || g.away.winner ? (home ? !!g.home.winner : !!g.away.winner) : home ? hs >= as : as >= hs) : home ? hs >= as : as >= hs)
  const hoops = !isFootball(sport) && g.state === 'in'
  const sit = g.situation
  const tos = (home: boolean) => (live ? (home ? g.situation?.homeTimeouts : g.situation?.awayTimeouts) : undefined)
  // Balanced Gametime-style board: logo + abbr + record on each edge, big scores inside, status centered
  const side = (s: Side, home: boolean) => (
    <div className={`flex min-w-0 items-center gap-2.5 sm:gap-5 ${home ? 'flex-row-reverse' : ''}`}>
      <div className="flex w-[52px] shrink-0 flex-col items-center sm:w-[64px]">
        {s.id ? <Link to={teamHref(sport, s.id)} aria-label={`${s.short || s.abbr} team page`} data-testid="head-team"><Crest side={s} size={34} /></Link> : <Crest side={s} size={34} />}
        <div className="mt-1 flex max-w-full items-center gap-0.5">{s.rank ? <span className="shrink-0 text-[11px] font-bold text-mute" data-testid="head-rank">{s.rank}</span> : null}{s.id ? <Link to={teamHref(sport, s.id)} className="min-w-0 truncate text-[13.5px] font-semibold text-bone hover:text-brand sm:text-[15px]">{s.abbr}</Link> : <span className="min-w-0 truncate text-[13.5px] font-semibold text-bone sm:text-[15px]">{s.abbr}</span>}<StarButton sport={sport} side={s} size={12} className="-mr-1.5 shrink-0 p-0.5" /></div>
        {s.record && <div className="num mt-0.5 max-w-full truncate text-[11px] leading-none text-[#71767b]" data-testid="head-record">{s.record}</div>}
      </div>
      <div className="min-w-0 leading-none">
        {g.state === 'pre'
          ? <div className="num text-[22px] font-semibold text-[#55595e] sm:text-[28px]" aria-hidden>—</div>
          : <div className={`flex items-center gap-1.5 sm:gap-2 ${home ? 'flex-row-reverse' : ''}`}><Score v={s.score} className={`num text-[40px] font-extrabold leading-none tracking-[-0.03em] sm:text-[52px] ${bright(home) ? 'text-bone' : 'text-[#71767b]'}`} />{ball === (home ? 'home' : 'away') && <Football />}</div>}
        <Timeouts n={tos(home)} />
        {hoops && (home ? sit?.homeBonus : sit?.awayBonus) && <div className={`mt-1 flex ${home ? 'justify-end' : ''}`}><span className="gh-bonus" data-testid="head-bonus">BONUS</span></div>}
      </div>
    </div>
  )
  return (
    <div className="glass-bar solid-bar sticky top-[var(--appbar-top)] z-20 under-appbar -mx-3 border-b border-white/[.06] px-3 sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-8 lg:px-8" data-testid="game-head" data-gh="1">
      <div className="mx-auto max-w-[1120px]">
        <div className="flex h-[48px] items-center gap-1">
          <Link to={backTo} onClick={e => { if (loc.key !== 'default') { e.preventDefault(); nav(-1) } }} aria-label="Back to scores" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[.08] text-bone hover:bg-white/[.14]">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 5l-7 7 7 7" /></svg>
          </Link>
          <GameSwitcher g={g} sport={sport} fallback={<div className="min-w-0 flex-1 truncate text-center text-[13px] font-semibold text-soft"><span className="text-brand">{SPORT_LABEL[sport]}</span><span className="mx-1.5 text-mute">/</span>{g.away.abbr} <span className="text-mute">@</span> {g.home.abbr}</div>} />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 pb-3 pt-1 sm:gap-6">
          {side(g.away, false)}
          <div className="text-center leading-tight">
            <div className="num whitespace-nowrap text-[15px] font-semibold text-bone sm:text-[16px]">{g.state === 'in' ? liveClock(g) : st.top}</div>
            {hoops && sit?.shotClock && <div className="mt-1.5 flex justify-center"><span className="gh-shot num" data-testid="head-shot-clock" aria-label={`Shot clock ${sit.shotClock}`}>{sit.shotClock}</span></div>}
            {live && down ? <div className="mt-0.5" data-testid="head-situation"><div className="num whitespace-nowrap text-[13px] text-[#8b9096]">{down}</div>{spot && <div className="num whitespace-nowrap text-[13px] text-[#8b9096]">{spot}</div>}</div>
              : st.sub && <div className="mt-0.5 whitespace-nowrap text-[12.5px] text-[#8b9096]">{st.sub}</div>}
            {g.state === 'in' && tab === 'feed' && wp !== undefined && (() => { const fav = wp >= .5 ? g.home : g.away, pct = Math.round((wp >= .5 ? wp : 1 - wp) * 100); return <button type="button" onClick={() => setTab('game')} className="mx-auto mt-1 flex items-center gap-1 rounded-full bg-white/[.07] px-2 py-[3px] text-[11.5px] font-bold text-bone" data-testid="win-pill" aria-label={`${fav.abbr} ${pct}% live win chance`}><Crest side={fav} size={13} /><span className="num">{pct}%</span></button> })()}
          </div>
          {side(g.home, true)}
        </div>
        {ps && ps.length > 0 && <div className="no-scrollbar -mt-1 flex justify-center gap-1 overflow-x-auto pb-2.5" data-testid="head-periods">{ps.map(x => <div key={x.period} className="num shrink-0 rounded-[8px] bg-white/[.05] px-2 py-1 text-center leading-tight"><div className="text-[9.5px] font-bold uppercase tracking-[.06em] text-[#71767b]">{periodLabel(sport, x.period)}</div><div className="text-[12px] font-semibold text-soft"><span className={x.away > x.home ? 'text-bone' : ''}>{x.away}</span><span className="mx-0.5 text-[#55595e]">-</span><span className={x.home > x.away ? 'text-bone' : ''}>{x.home}</span></div></div>)}</div>}
        <Tabs<T> label="Game sections" value={tab} onChange={setTab} tabs={[{ id: 'feed', label: 'Feed' }, { id: 'game', label: 'Game' }, { id: 'away', label: g.away.abbr }, { id: 'home', label: g.home.abbr }]} />
      </div>
    </div>
  )
}

// ---------- Feed ----------

function Chip({ children }: { children: ReactNode }) {
  return <span className="tag">{children}</span>
}

/** Real-style feed row: headshot, bold action, running line, grey secondary. Score+clock sit in the marker above. */
function CardView({ c, g, sport, selected, onSelect, minor, face, team, wp, court }: { c: PlayCard; g: HubGame; sport: Sport; fresh?: boolean; selected?: boolean; onSelect?: (id: string) => void; minor?: boolean; face?: { headshot?: string; short: string }; team?: Side; wp?: WpMoveT | null; court?: string }) {
  const p = c.play
  // situation at the snap with the spot ("1st & 10 at DET 29"); real downs only, so no stray "& Goal" on tries and timeouts
  const sit = isFootball(sport) ? (p.spotText ?? p.down) : undefined
  // the headline line hides ESPN's words: a tap shows them as ESPN wrote them
  const hidesText = !!c.player
  return (
    <div className="gf-row" data-testid={minor ? 'feed-row' : p.scoring ? 'feed-card-scoring' : 'feed-card'} data-selected={selected ? '1' : undefined} onClick={onSelect ? () => onSelect(p.id) : undefined} onKeyDown={onSelect ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(p.id) } } : undefined} role={onSelect ? 'button' : undefined} tabIndex={onSelect ? 0 : undefined} aria-pressed={onSelect ? selected : undefined}>
      {face ? <Face src={face.headshot} name={face.short} size={44} team={team} /> : team ? <span className="gf-crest" data-testid="feed-row-crest"><Crest side={team} size={26} /></span> : null}
      <div className="gf-body">
        <div className="gf-hd">{c.headline}</div>
        {c.player ? <div className="gf-line">{c.player.short}{c.line && <span className="mute"> · {c.line}</span>}</div> : <div className={`gf-sub ${selected ? '' : 'line-clamp-2'}`}>{p.text}</div>}
        {c.assist && <div className="gf-sub">{c.assist}</div>}
        {!!c.chips.length && <div className="gf-sub">{c.chips.join(' · ')}</div>}
        {sit && <div className="gf-sub num" data-testid="feed-sit">{sit}</div>}
        {wp?.delta && (
          <div className="gf-chips">
            <WpDeltaChip g={g} move={wp ?? null} />
          </div>
        )}
        {selected && hidesText && <div className="gf-raw" data-testid="feed-raw">{p.text}</div>}
      </div>
      {court && p.spot && <MiniCourt p={p} color={court} />}
    </div>
  )
}

/** Timeline icon for a play: ball for shots, whistle for fouls and flags, pause bars for timeouts, a football for football plays */
function EventIcon({ p, sport, face, team }: { p: Play; sport: Sport; face?: { headshot?: string; short: string }; team?: Side }) {
  if (face) return <span className={`tl-ic tl-face ${p.scoring ? 'tl-score' : ''}`} aria-hidden><Face src={face.headshot} name={face.short} size={30} team={team} /></span>
  const t = `${p.type} ${p.text}`.toLowerCase()
  const kind = /timeout/.test(t) ? 'pause' : /foul|penalty|flag/.test(t) ? 'whistle' : isFootball(sport) ? 'football' : p.shooting || /free throw|shot|jumper|layup|dunk|makes|misses/.test(t) ? 'ball' : /rebound/.test(t) ? 'ball' : 'dot'
  const ic = {
    ball: <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3v18M5.5 5.5c3.5 3 3.5 10 0 13M18.5 5.5c-3.5 3-3.5 10 0 13" /></svg>,
    whistle: <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><circle cx="9" cy="14" r="5" /><path d="M12 10l9-3v4l-7 2" /><circle cx="9" cy="14" r="1" fill="currentColor" /></svg>,
    pause: <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="4" width="5" height="16" rx="1" /><rect x="14" y="4" width="5" height="16" rx="1" /></svg>,
    football: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><ellipse cx="12" cy="12" rx="10" ry="6" transform="rotate(-35 12 12)" /><path d="M9 15l6-6M10.5 11.5l2 2M12.5 9.5l2 2" /></svg>,
    dot: <span className="h-[6px] w-[6px] rounded-full bg-current" />,
  }[kind]
  return <span className={`tl-ic ${p.scoring ? 'tl-score' : ''}`} data-icon={kind} aria-hidden>{ic}</span>
}

/** Rows re-render only when what they show changes (onSelect only sets focus state, so its identity is ignored) */
const Card = memo(CardView, (a, b) => {
  const x = a.c, y = b.c, p = x.play, q = y.play
  return a.sport === b.sport && a.selected === b.selected && a.minor === b.minor && a.wp?.delta === b.wp?.delta && a.wp?.side === b.wp?.side && a.court === b.court && a.face?.headshot === b.face?.headshot && a.face?.short === b.face?.short && a.team?.abbr === b.team?.abbr && a.team?.color === b.team?.color
    && x.key === y.key && x.headline === y.headline && x.line === y.line && x.assist === y.assist && x.chips.join('|') === y.chips.join('|') && x.player?.short === y.player?.short
    && (p === q || (p.id === q.id && p.text === q.text && p.awayScore === q.awayScore && p.homeScore === q.homeScore && p.clock === q.clock && p.period === q.period && p.scoring === q.scoring && p.down === q.down && p.spotText === q.spotText && p.spot === q.spot))
})

function Divider({ e, g }: { e: Extract<FeedEntry, { kind: 'divider' }>; g: HubGame }) {
  return (
    <li className="gf-div" data-testid="feed-divider" aria-label={`${e.label}, ${g.away.abbr} ${e.away}, ${g.home.abbr} ${e.home}`}>
      {e.label} · <span className="num">{g.away.abbr} {e.away}, {g.home.abbr} {e.home}</span>
    </li>
  )
}

function FeedTab({ d, g, sport, fresh, focusId, onSelect }: { d: Detail; g: HubGame; sport: Sport; fresh: Set<string>; focusId?: string | null; onSelect?: (id: string) => void }) {
  const [mode, setMode] = useState<FeedMode>('key')
  const all = mode === 'all'
  const [n, setN] = useState(g.state === 'in' ? 40 : 60)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  // rebuilt only when the plays, box score, roster or final score move (polls reuse unchanged parts, see shareDetail)
  const g0 = d.game
  const entries = useMemo(() => buildPlayFeed(d, sport), [d.plays, d.box, d.roster, g0?.state, g0?.home.abbr, g0?.away.abbr, g0?.home.score, g0?.away.score, sport])
  const shown = useMemo(() => {
    const list = entries.filter(e => e.kind === 'divider' || inMode(e, mode))
    // drop dividers that would sit next to each other or at the top with nothing under them
    return list.filter((e, i) => e.kind !== 'divider' || (list[i + 1] && list[i + 1].kind !== 'divider') || e.key === 'final')
  }, [entries, mode])
  // football full play by play: ESPN's drives, newest first, the drive in progress open
  const groups = useMemo(() => (isFootball(sport) && all ? driveGroups(d.plays, d.drives) : []), [sport, all, d.plays, d.drives])
  const byId = useMemo(() => new Map(entries.flatMap(e => (e.kind === 'play' ? [[e.play.id, e] as const] : []))), [entries])
  // win chance swing on the big plays, from ESPN's per play numbers
  const moves = useMemo(() => { const m = new Map<string, WpMoveT>(); d.plays.forEach((p, i) => { const w = wpMove(d.plays, i); if (w && w.delta != null && Math.abs(w.delta) >= 4) m.set(p.id, w) }); return m }, [d.plays])
  const periods = useMemo(() => (isFootball(sport) ? [] : periodsOf(d.plays)), [sport, d.plays])
  const tints = pairTints(g)
  const jump = (k: number) => { setN(100000); requestAnimationFrame(() => requestAnimationFrame(() => { const el = listRef.current?.querySelector<HTMLElement>(`[data-period="${k}"]`); if (el) window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - 190, behavior: 'smooth' }) })) }
  const row = (e: PlayCard) => {
    const p = e.play, minor = !(e.major || !all)
    const t = (e.player?.side ?? p.team) === 'home' ? g.home : (e.player?.side ?? p.team) === 'away' ? g.away : undefined
    const court = !isFootball(sport) && !minor && p.spot && p.team && hoopsKind(p) === 'shot' ? tints[p.team] : undefined
    return (
      <li key={e.key} data-k={e.key} data-period={p.period} className={`gf-item ${fresh.has(p.id) ? 'tl-new' : ''}`}>
        <div className="gf-mark">
          <span className="num" data-testid="feed-score">{g.away.abbr} {p.awayScore}, {g.home.abbr} {p.homeScore} · {periodLabel(sport, p.period)} {p.clock}</span>
        </div>
        <Card c={e} g={g} sport={sport} minor={minor} selected={focusId === p.id} onSelect={onSelect} face={e.player} team={t}
          wp={e.major ? moves.get(p.id) ?? null : null} court={court} />
      </li>
    )
  }
  // Older plays slide down when a new one lands on top (FLIP); skipped for reduced motion
  const listRef = useRef<HTMLOListElement>(null)
  const tops = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    const ol = listRef.current
    if (!ol) return
    // Reader is further down the feed: the anchoring effect below keeps their place, so no slide (it would jump)
    const quiet = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || ol.getBoundingClientRect().top < 0
    const next = new Map<string, number>()
    ol.querySelectorAll<HTMLElement>('[data-k]').forEach(el => {
      const k = el.dataset.k!, top = el.offsetTop
      next.set(k, top)
      const was = tops.current.get(k)
      if (!quiet && was !== undefined && was !== top && fresh.size) {
        el.style.transition = 'none'; el.style.transform = `translateY(${was - top}px)`
        requestAnimationFrame(() => { el.style.transition = 'transform .45s cubic-bezier(.2,.7,.2,1)'; el.style.transform = '' })
      }
    })
    tops.current = next
  }, [shown, fresh])
  // Scroll anchoring (iOS Safari has no overflow-anchor): while the reader is past the top of the feed, remember the first
  // row on screen; after any render or resize in the feed tab (new plays on top, focus, the court card) keep that row put.
  const anchorRef = useRef<{ el: HTMLElement; at: number } | null>(null)
  const keepAnchor = () => {
    const a = anchorRef.current
    if (!a?.el.isConnected) return
    const d = a.el.getBoundingClientRect().top - a.at
    if (Math.abs(d) >= 1) window.scrollTo(0, window.scrollY + d)
  }
  useLayoutEffect(keepAnchor)
  useEffect(() => {
    const ol = listRef.current
    if (!ol) return
    let raf = 0
    const pick = () => {
      raf = 0; anchorRef.current = null
      if (ol.getBoundingClientRect().top >= 0) return
      for (const el of ol.querySelectorAll<HTMLElement>('[data-k]')) { const t = el.getBoundingClientRect().top; if (t >= 0) { anchorRef.current = { el, at: t }; break } }
    }
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(pick) }
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(keepAnchor) : null
    ro?.observe(ol)
    const host = ol.closest('[data-testid=game-tab]') ?? ol.parentElement
    if (host) ro?.observe(host)
    pick()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { window.removeEventListener('scroll', onScroll); ro?.disconnect(); if (raf) cancelAnimationFrame(raf) }
  }, [shown.length > 0])
  return (
    <div className="space-y-4" data-testid="feed-panel">
      <div className="flex items-center gap-2 px-1">
        <span className="min-w-0 truncate text-[13px] text-mute" data-testid="feed-mode-note">{all ? (groups.length ? 'Every play, by drive' : 'Every play') : mode === 'scoring' ? (isFootball(sport) ? 'Every score' : 'Every basket') : isFootball(sport) ? 'Scores and big plays' : 'Baskets and big plays'}</span>
        <span className="ml-auto shrink-0"><FeedModes mode={mode} onMode={m => { setMode(m); setN(60) }} sport={sport} /></span>
      </div>
      {!isFootball(sport) && all && <PeriodJumps periods={periods} sport={sport} onJump={jump} />}
      {groups.length ? (
        <ol ref={listRef} className="gf gf-drives" data-testid="game-feed" data-grouped="1">
          {groups.map(gr => {
            const isOpen = open[gr.key] ?? gr.current
            const t = gr.side ? (gr.side === 'home' ? g.home : g.away) : undefined
            const cards = gr.plays.map(p => byId.get(p.id)).filter((x): x is PlayCard => !!x)
            const dl = driveLine(gr.drive)
            return (
              <li key={`d-${gr.key}`} className={`gd ${gr.current ? 'is-cur' : ''}`} data-testid="feed-drive" data-open={isOpen ? '1' : '0'} data-drive={gr.key}>
                <button type="button" className="gd-hd" aria-expanded={isOpen} onClick={() => setOpen(o => ({ ...o, [gr.key]: !isOpen }))} data-testid="feed-drive-toggle">
                  {t ? <Crest side={t} size={22} /> : <span className="h-[22px] w-[22px]" />}
                  <span className="gd-main">
                    <span className="gd-res">{gr.pending ? 'Updating' : gr.current && driveLive(g) ? <span className="gd-live" data-testid="drive-in-progress">In progress</span> : (gr.drive?.result ?? (gr.current ? 'Latest drive' : 'Drive'))}{t && <span className="gd-team"> · {t.abbr}</span>}</span>
                    <span className="gd-line num">{gr.pending ? `${cards.length} new play${cards.length === 1 ? '' : 's'}` : dl}</span>
                  </span>
                  <span className="gd-score num" data-testid="feed-drive-score">{g.away.abbr} {gr.away}, {g.home.abbr} {gr.home}</span>
                  <svg className="gd-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d={isOpen ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} /></svg>
                </button>
                {isOpen && <ol className="gf gd-plays">{cards.map(row)}</ol>}
              </li>
            )
          })}
        </ol>
      ) : shown.length ? (
        <ol ref={listRef} className="gf" data-testid="game-feed">
          {shown.slice(0, g.state === 'in' ? Math.min(n, 80) : n).map(e => e.kind === 'divider' ? <Divider key={e.key} e={e} g={g} /> : row(e))}
        </ol>
      ) : <div className="panel px-4 py-10 text-center text-[13px] text-mute">{g.state === 'pre' ? `The feed starts at ${isFootball(sport) ? 'kickoff' : 'tip off'}.` : g.state === 'post' ? 'No play by play for this game yet. Open the team tabs for the box score.' : 'No plays yet.'}</div>}
      {!groups.length && shown.length > n && (g.state !== 'in' || n < 80) && <button className="btn w-full" onClick={() => setN(x => g.state === 'in' ? Math.min(x + 40, 80) : x + 80)}>Show more</button>}
    </div>
  )
}

// ---------- Team ----------

const HOOPS_ORDER = ['MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', '+/-', 'FG%', 'FG', '3PT', 'FT', 'TO', 'PF']
const pctOf = (made: string | undefined) => { const m = /^(\d+)-(\d+)$/.exec(made ?? ''); return m && +m[2] > 0 ? `${Math.round((100 * +m[1]) / +m[2])}` : '–' }

function Cell({ v, l, tone, w = 46 }: { v: ReactNode; l: string; tone?: string; w?: number }) {
  return (
    <div className="shrink-0 text-center lg:flex-1" style={{ minWidth: w }}>
      <div className={`display-num whitespace-nowrap text-[20px] leading-none ${tone ?? 'text-bone'}`}>{v}</div>
      <div className="mt-1 whitespace-nowrap text-[9.5px] font-semibold tracking-[.02em] text-mute">{l}</div>
    </div>
  )
}
const pmTone = (v: string) => (/^\+?[1-9]/.test(v) && !v.startsWith('-') ? 'text-good' : v.startsWith('-') && v !== '-0' ? 'text-bad' : 'text-soft')

function PlayerRow({ a, cells, side }: { a: BoxAthlete; cells: { v: string; l: string; tone?: string; w?: number }[]; side?: Side }) {
  const { sport = 'nba' } = useParams()
  return (
    <div className="border-b border-white/[.05] last:border-b-0 lg:flex lg:items-center" data-testid="team-player">
      <div className="flex min-w-0 items-center gap-3 px-4 pt-3 lg:w-[260px] lg:shrink-0 lg:pb-3">
        <Face src={a.headshot} name={a.short || a.name} size={38} team={side} />
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-tight">
          {a.id ? <Link to={playerHref(sport as Sport, a.id)} data-testid="box-player" className="truncate text-[14.5px] font-semibold text-bone hover:text-brand">{a.short || a.name}</Link> : <span className="truncate text-[14.5px] font-semibold text-bone">{a.short || a.name}</span>}
          {a.pos && <span className="text-[12px] text-mute">· {a.pos}</span>}
          {a.starter && <StarterTag />}
        </div>
      </div>
      <div className="no-scrollbar overflow-x-auto px-4 pb-3 pt-2.5 lg:flex-1 lg:pt-3">
        <div className="flex min-w-max gap-1.5 lg:min-w-0">{cells.map(c => <Cell key={c.l} {...c} />)}</div>
      </div>
    </div>
  )
}

const NFL_GROUPS: Record<string, string> = { passing: 'Passing', rushing: 'Rushing', receiving: 'Receiving', defensive: 'Defense', interceptions: 'Interceptions', fumbles: 'Fumbles', kicking: 'Kicking', punting: 'Punting', kickReturns: 'Kick returns', puntReturns: 'Punt returns' }
const NFL_KEY: Record<string, string> = { passing: 'YDS', rushing: 'YDS', receiving: 'YDS', defensive: 'TOT', interceptions: 'INT', kicking: 'PTS', punting: 'AVG', fumbles: 'FUM', kickReturns: 'YDS', puntReturns: 'YDS' }

function totalsCells(t: BoxTeam, sport: Sport): { v: string; l: string; sub?: string }[] {
  const get = (k: string) => t.totals.find(x => x.abbr === k || x.label === k)?.value
  if (!isFootball(sport)) {
    const pair = (k: string, pct: string, l: string) => (get(k) ? [{ v: get(k)!.replace('-', '/'), l, sub: get(pct) ? `${get(pct)}%` : undefined }] : [])
    return [...pair('FG', 'FG%', 'FG'), ...pair('3PT', '3P%', '3PT'), ...pair('FT', 'FT%', 'FT'), ...['REB', 'AST', 'TO', 'STL', 'BLK'].flatMap(k => (get(k) ? [{ v: get(k)!, l: k }] : []))]
  }
  const map: [string, string][] = [['Total Yards', 'Yards'], ['Passing', 'Pass yds'], ['Rushing', 'Rush yds'], ['1st Downs', '1st downs'], ['3rd down efficiency', '3rd down'], ['Turnovers', 'Turnovers'], ['Sacks-Yards Lost', 'Sacked'], ['Penalties', 'Penalties'], ['Possession', 'Possession']]
  return map.flatMap(([k, l]) => (get(k) ? [{ v: get(k)!, l }] : []))
}

const VIEW = 'otb-box-view'
function TeamTab({ d, side, sport, onShare, onSide }: { d: Detail; side: 'away' | 'home'; sport: Sport; onShare?: (id: string, group?: string) => void; onSide(s: 'away' | 'home'): void }) {
  const s = side === 'home' ? d.game!.home : d.game!.away
  const [view, setView] = useState<'compact' | 'cards'>(() => { try { return localStorage.getItem(VIEW) === 'cards' ? 'cards' : 'compact' } catch { return 'compact' } })
  const pick = (v: 'compact' | 'cards') => { setView(v); try { localStorage.setItem(VIEW, v) } catch { /* private mode */ } }
  const share = d.game?.state === 'pre' ? undefined : onShare
  const empty = <TeamTabEmpty s={s} sport={sport}>{s.short}'s box score fills in once the game starts.</TeamTabEmpty>
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <div className="inline-flex rounded-full bg-white/[.06] p-0.5 text-[11.5px] font-bold" role="radiogroup" aria-label="Box score view">
          {(['compact', 'cards'] as const).map(v => <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => pick(v)} data-testid={`box-view-${v}`} className={`rounded-full px-2.5 py-0.5 ${view === v ? 'bg-white/[.14] text-bone' : 'text-mute'}`}>{v === 'compact' ? 'Table' : 'Cards'}</button>)}
        </div>
      </div>
      {view === 'compact' ? <BoxTable d={d} side={side} sport={sport} onSide={onSide} onShare={share} empty={empty} /> : <GameBox d={d} side={side} sport={sport} onShare={share} empty={empty} />}
    </div>
  )
}

// ---------- Game ----------

/** Mount the 3D court/field after the first paint so a heavy final cannot freeze the screen at opacity 0. */
function DeferredVisual(props: Parameters<typeof LiveVisual>[0]) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    // After the route-in fade (180ms) so a 3D field hang cannot leave the page at opacity 0.
    const t = window.setTimeout(() => setOn(true), 250)
    return () => clearTimeout(t)
  }, [])
  // Phones: hold the space the court or field will take, so nothing below jumps when it mounts (measured at 360 to 430 wide)
  const st = props.d?.game?.state
  const wait = !st ? '' : st === 'pre' ? (isFootball(props.sport) ? '' : ' vis-wait-pre') : isFootball(props.sport) ? ' vis-wait-field' : ' vis-wait-court'
  if (!on) return (
    <div className={`gt-field overflow-hidden${wait}`} data-testid="live-visual-pending" aria-hidden>
      <div className="relative gt-stage-pad"><div className="fs" style={{ minHeight: 128 }} /></div>
    </div>
  )
  return <LiveVisual {...props} />
}

/** Feed tab: the X style stage (court or field with the last play card) on top, then the Real style play timeline */
function FeedView({ d, g, sport, fresh, focusId, animKey, celebrate, onSelect, onLive, onHold }: { d: Detail; g: HubGame; sport: Sport; fresh: Set<string>; focusId: string | null; animKey: number; celebrate: boolean; onSelect(id: string, replay?: boolean): void; onLive?: () => void; onOpen?: (id: string) => void; onHold?: (on: boolean) => void }) {
  const hasPlays = d.plays.length > 0
  const [rp, setRp] = useState(false)
  const liveBehind = !rp && g.state === 'in' && !!focusId && focusId !== d.plays[0]?.id
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start" data-testid="game-tab">
      <div className="min-w-0 space-y-3 lg:sticky lg:top-[220px]">
        <div className="gh-glow -mx-3 px-3 sm:mx-0 sm:px-0"><DeferredVisual d={d} sport={sport} focusId={focusId} animKey={animKey} celebrate={celebrate} /></div>
        {hasPlays && (g.state === 'post' || g.state === 'in') && (
          <div className="flex flex-col gap-2 px-1">
            {!isFootball(sport) && !rp && <OnCourtStrip d={d} />}
            <div className="flex items-center gap-2">
              {onLive && !rp && (
                <button type="button" className="pill" data-testid={liveBehind ? 'back-to-live' : undefined} onClick={onLive} aria-hidden={!liveBehind} tabIndex={liveBehind ? 0 : -1} style={liveBehind ? undefined : { visibility: 'hidden' }}>Back to live</button>
              )}
              {!rp && <span className="ml-auto" />}
              <div className={rp ? 'w-full' : ''}>
                <ReplayBar d={d} sport={sport} focusId={focusId} onSelect={id => onSelect(id)} onExit={() => onLive?.()} onActive={on => { setRp(on); onHold?.(on) }} />
              </div>
            </div>
            {!rp && <PlayScrub plays={d.plays} focusId={focusId} onSelect={onSelect} sport={sport} />}
          </div>
        )}
      </div>
      <div className="min-w-0"><FeedTab d={d} g={g} sport={sport} fresh={fresh} focusId={focusId} onSelect={onSelect} /></div>
    </div>
  )
}

/** ESPN style switch next to the win chance chart: Game flow, the running score of both teams with lead changes and ties */
function WinFlowPanel({ d, g, sport, series, fallback }: { d: Detail; g: HubGame; sport: Sport; series: ReturnType<typeof wpSeries>; fallback: ReactNode }) {
  const hasWp = series.length >= 4
  const [view, setView] = useState<'win' | 'flow'>(hasWp ? 'win' : 'flow')
  const v = hasWp ? view : 'flow'
  return (
    <div className="space-y-2" data-testid="win-flow">
      <div className="flex px-1"><Segmented<'win' | 'flow'> value={v} onChange={setView} label="Chart" testId="win-flow-switch" items={[...(hasWp ? [{ id: 'win' as const, label: 'Win probability' }] : []), { id: 'flow' as const, label: 'Game flow' }]} /></div>
      {v === 'win' ? <WinProbChart series={series} g={g} sport={sport} /> : (
        <section className="panel p-4" data-testid="flow-panel" aria-label="Game flow">
          <div className="mb-2 flex items-center gap-2"><h3 className="text-[15px] font-extrabold text-bone">Game flow</h3></div>
          <GameFlowChart plays={d.plays} g={g} sport={sport} />
        </section>
      )}
      {!hasWp && fallback}
    </div>
  )
}

/** Game tab: win chance, period box, lead tracker, team stat bars, sim link and info, leaders */
function GameTab({ d, g, sport, sim, pre }: { d: Detail; g: HubGame; sport: Sport; sim: { to: string; onSlate: boolean }; pre: PregameFile | null | undefined }) {
  const series = useMemo(() => wpSeries(d), [d.plays, d.winProb])
  const e = pregameFor(pre, g)
  const both = g.state === 'post' && !!e && (series.length >= 4 || !!e)
  const simOk = sim.onSlate || g.state !== 'post' || Date.now() - new Date(g.start).getTime() < 3 * 864e5
  const lead = g.state === 'pre' ? (simOk ? (
    <div className="panel !rounded-[14px] flex flex-col gap-3 p-4 sm:flex-row sm:items-center" data-testid="sim-cta">
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-extrabold text-bone">{sim.onSlate ? 'Simulate this game' : `${SPORT_LABEL[sport]} sims`}</div>
        <div className="text-[12.5px] text-mute">{sim.onSlate ? (isFootball(sport) ? '10,000 sims of this matchup with win chances, scores and player props.' : '10,000 sims with win chances and props. Switch players in or out and see the odds move.') : 'This game is not in today\'s sim slate. Open the sims for the games that are.'}</div>
      </div>
      <Link to={sim.to} className="btn btn-brand shrink-0 sm:w-auto" data-testid="sim-link">{sim.onSlate ? 'Simulate this game' : `Open ${SPORT_LABEL[sport]} sims`}</Link>
    </div>
  ) : null) : (
    <div className={`grid gap-4 lg:items-start ${both ? 'lg:grid-cols-2' : ''}`} data-testid="game-insights">
      {series.length >= 4 || d.plays.length > 2 ? <WinFlowPanel d={d} g={g} sport={sport} series={series} fallback={e ? <ModelWinNote e={e} g={g} /> : null} /> : e ? <ModelWinNote e={e} g={g} /> : null}
      {g.state === 'post' && e && <SimVsActualPanel e={e} g={g} />}
    </div>
  )
  const info = [g.broadcast && ['TV', g.broadcast], g.venue && ['Venue', g.venue], g.weather && ['Weather', chipText(g.weather)], (g.line || g.overUnder) && ['Line', `${g.line ?? ''}${g.overUnder ? ` · O/U ${g.overUnder}` : ''} (DraftKings)`]].filter(Boolean) as [string, string][]
  const extras = (
    <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
      <div className="min-w-0 space-y-5">
        {((simOk && g.state !== 'pre') || !!info.length) && (
          <div className="panel !rounded-[12px] space-y-3 p-4">
            {simOk && g.state !== 'pre' && <Link to={sim.to} className="btn btn-brand w-full" data-testid="sim-link">{sim.onSlate ? 'Open our pregame sim' : `Open ${SPORT_LABEL[sport]} sims`}</Link>}
            {!!info.length && <dl className="space-y-2 text-[13.5px]">{info.filter(([k]) => k !== 'TV').map(([k, v]) => <div key={k} className="flex gap-3"><dt className="w-[56px] shrink-0 text-mute">{k}</dt><dd className="min-w-0 text-soft">{v}</dd></div>)}</dl>}
          </div>
        )}
      </div>
      <div className="min-w-0 space-y-5"><Suspense fallback={null}><GameProps d={d} sport={sport} /></Suspense><Leaders d={d} compact /></div>
    </div>
  )
  return <GameTabBody d={d} g={g} sport={sport} sim={sim} lead={lead} extras={extras} />
}

/** Detail sheet for a tapped play: what happened, the score, and a shot chart for hoops */
function PlaySheet({ d, g, sport, id, onClose, onWatch }: { d: Detail; g: HubGame; sport: Sport; id: string | null; onClose(): void; onWatch(): void }) {
  const p = id ? d.plays.find(x => x.id === id) : undefined
  const entries = useMemo(() => buildPlayFeed(d, sport), [d, sport])
  const c = entries.find(e => e.kind === 'play' && e.play.id === id) as PlayCard | undefined
  if (!p) return null
  const team = (c?.player?.side ?? p.team) === 'home' ? g.home : (c?.player?.side ?? p.team) === 'away' ? g.away : undefined
  const made = p.scoring
  const shots = !isFootball(sport) && p.spot && p.shooting
  const others = shots ? d.plays.filter(x => x.id !== p.id && x.athleteId && x.athleteId === p.athleteId && x.shooting && x.spot && !/free throw/i.test(x.type + ' ' + x.text)).map(x => ({ spot: x.spot!, made: x.scoring })) : []
  return (
    <Sheet open={!!p} onClose={onClose} title={c?.headline ?? 'Play'}>
      <div className="play-sheet space-y-3 px-2 pb-3" data-testid="play-sheet">
        <div className="flex items-center gap-3">
          {c?.player ? <Face src={c.player.headshot} name={c.player.short} size={44} team={team} /> : team && <Crest side={team} size={36} />}
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-[15px] font-bold text-bone">{c?.player?.short ?? team?.name ?? ''}</div>
            {c?.line && <div className="text-[12.5px] text-soft">{c.line}</div>}
          </div>
          <div className="num text-right leading-tight"><div className="text-[15px] font-extrabold text-bone">{g.away.abbr} {p.awayScore}-{p.homeScore} {g.home.abbr}</div><div className="text-[11.5px] text-mute">{periodLabel(sport, p.period)} {p.clock}</div></div>
        </div>
        <p className="text-[13px] leading-snug text-soft">{p.text}</p>
        {shots && <div><ShotChart spot={p.spot!} made={made} others={others} /><div className="mt-1 flex justify-between text-[11px] text-mute"><span>{Math.round(Math.hypot(p.spot!.out, p.spot!.across))} ft · {made ? 'Made' : 'Missed'}</span>{!!others.length && <span>{c?.player?.short ?? 'His'} other shots this game</span>}</div></div>}
        {c?.assist && <div className="text-[12.5px] text-mute">{c.assist}</div>}
        <button className="btn w-full" onClick={onWatch} data-testid="sheet-watch">Watch it on the {isFootball(sport) ? 'field' : 'court'}</button>
      </div>
    </Sheet>
  )
}

export default function GameDetail() {
  const { sport: sp = 'nba', id } = useParams()
  const loc = useLocation()
  const sport: Sport = (SPORTS as string[]).includes(sp) ? (sp as Sport) : 'nba'
  const d = useDetail(sport, id)
  const tile = (() => {
    const st = loc.state as { game?: HubGame; at?: number } | null
    const row = st?.game
    return row && row.sport === sport && row.id === id ? { g: row, at: st?.at ?? Date.now() } : undefined
  })()
  useEffect(() => { if (tile) rememberSeed(tile.g, tile.at) }, [tile])
  const bake = useBake()
  const pre = usePregame(sport)
  const [shareP, setShareP] = useState<{ id: string; group?: string } | null>(null)
  // Opening tab: one named in the link wins; otherwise pregame opens on the preview, live on Feed, final on Recap
  const linked = linkedTab(loc.search)
  const guess = () => (tile?.g ?? seedGame(sport, id) ?? seedGame(sport, id, { allowStale: true }))?.state
  const [tab, setTab] = useState<T>(() => openingTab(guess(), linked))
  // the tab a reader picked (or linked to) is never overridden by a status change
  const picked = useRef(!!linked)
  const [sheetId, setSheetId] = useState<string | null>(null)
  const prev = useRef<Play[] | undefined>(undefined)
  const plays = d.data?.plays ?? []
  const fresh = useMemo(() => newIds(prev.current, plays), [plays])
  useEffect(() => { prev.current = plays }, [plays])
  const [focusId, setFocusId] = useState<string | null>(null)
  const [animKey, setAnimKey] = useState(0)
  // Celebrations (TD / game winner): live always; finals only after a tap/scrub (no spoiler on open)
  const [celebrate, setCelebrate] = useState(false)
  const pinned = useRef(false)
  // a drive or shot replay is running: new live plays do not pull the stage away
  const hold = useRef(false)
  // New game route: clear the focused play so the next effect picks the newest
  useEffect(() => { pinned.current = false; setFocusId(null); setAnimKey(0); setCelebrate(false); setTab(openingTab(guess(), linked)); picked.current = !!linked; setSheetId(null); setShareP(null) }, [sport, id])
  // Auto-animate new live plays; finals open on the newest play. Skip while the user has pinned a feed card.
  useEffect(() => {
    const newest = plays[0]?.id
    if (!newest) return
    if (fresh.size && hold.current) return
    if (fresh.size) { pinned.current = false; setFocusId(newest); setAnimKey(k => k + 1); setCelebrate(true); return }
    setFocusId(cur => (pinned.current ? cur : (cur ?? newest)))
  }, [plays, fresh])
  const onSelect = (pid: string, _replay?: boolean) => { pinned.current = true; setFocusId(pid); setAnimKey(k => k + 1); setCelebrate(true) }
  const onLive = () => { pinned.current = false; const n = plays[0]?.id; if (n) { setFocusId(n); setAnimKey(k => k + 1) } }
  const g0 = d.data?.game
  // Keep the big score in step with the newest play: the play feed can land a poll ahead of the header
  const top = plays[0]
  const g1 = g0 && g0.state === 'in' && top && (top.homeScore + top.awayScore) > ((g0.home.score ?? 0) + (g0.away.score ?? 0))
    ? { ...g0, home: { ...g0.home, score: top.homeScore }, away: { ...g0.away, score: top.awayScore } } : g0
  // Football timeouts come only on the scoreboard row: borrow them from the board the game switcher keeps polling
  const g = withBoardTimeouts(g1)
  const st = g?.state
  useEffect(() => { if (st && !picked.current) setTab(statusTab(st)) }, [st, sport, id])
  const navTab = useNavigate()
  const pickTab = (t: T) => { picked.current = true; setTab(t); navTab({ search: `?tab=${t}` }, { replace: true, state: loc.state }) }
  // Before the summary lands: the header from the scoreboard tile the user just tapped (real ESPN data), then a recent
  // in-memory row, then the last saved row on this device. Same layout as the loaded page so the header does not flash.
  const fromMem = seedGame(sport, id)
  const fromStore = !tile && !fromMem ? seedGame(sport, id, { allowStale: true }) : undefined
  const seed = !d.data ? (tile?.g ?? fromMem ?? fromStore) : undefined
  const seedStale = !!(seed && !tile && !fromMem && (fromStore || d.stale || d.failures > 0))
  if (seed) return (
    <StaleScores stale={seedStale}>
    <div className="-mt-4 sm:-mt-6 lg:-mt-8 gb-body-pad" data-testid="game-detail" data-seeded="1">
      <GameChrome g={seed} sport={sport} tab={tab} setTab={pickTab} plays={[]} wp={seed.situation?.homeWinPct} switcher={<GameSwitcher g={seed} sport={sport} fallback={<div className="min-w-0 flex-1 truncate text-center text-[13px] font-semibold text-soft"><span className="text-brand">{SPORT_LABEL[sport]}</span><span className="mx-1.5 text-mute">/</span>{seed.away.abbr} <span className="text-mute">@</span> {seed.home.abbr}</div>} />} />
      <div className="game-in mx-auto max-w-[1120px] space-y-6 px-0 pt-5" aria-busy={d.loading ? 'true' : undefined}>
        {(seedStale || d.failures > 0 || d.error) && <div className="px-3 sm:px-0"><StatusNote updatedAt={d.updatedAt} seenAt={d.seenAt} error={d.error} failures={d.failures} onRetry={d.retry} live={seed.state === 'in'} stale={seedStale} /></div>}
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start" data-testid="game-loading">
          <div className="min-w-0 space-y-3"><div className="gh-glow -mx-3 px-3 sm:mx-0 sm:px-0"><div className={`gt-field overflow-hidden${seed.state === 'pre' ? (isFootball(sport) ? '' : ' vis-wait-pre') : isFootball(sport) ? ' vis-wait-field' : ' vis-wait-court'}`}><div className="relative gt-stage-pad"><div className="fs" style={{ minHeight: 128 }} /></div></div></div></div>
          <div className="min-w-0 space-y-3"><Skeleton className="h-[72px]" /><Skeleton className="h-[72px]" /><Skeleton className="h-[72px]" /></div>
        </div>
      </div>
    </div>
    </StaleScores>
  )
  if (!d.data && d.loading) return <div className="min-h-[100svh] space-y-3" aria-busy="true"><Skeleton className="h-[150px]" /><Skeleton className="h-10" /><Skeleton className="h-[320px]" /></div>
  if (!g) return (
    <div className="px-1 py-5 text-soft" data-testid="game-missing"><StatusNote updatedAt={d.updatedAt} seenAt={d.seenAt} failures={d.failures || 1} onRetry={d.retry} live={false} /><Link className="mt-3 inline-block text-[12.5px] font-semibold text-brand" to="/scores">Back to scores</Link></div>
  )
  const sim = simPath(sport, g.id, bake)
  return (
    <StaleScores stale={d.stale || d.failures > 0}>
    <div className="-mt-4 sm:-mt-6 lg:-mt-8 gb-body-pad" data-testid="game-detail">
      <GameChrome g={g} sport={sport} tab={tab} setTab={pickTab} plays={plays} wp={d.data?.winProb.at(-1) ?? g.situation?.homeWinPct} switcher={<GameSwitcher g={g} sport={sport} fallback={<div className="min-w-0 flex-1 truncate text-center text-[13px] font-semibold text-soft"><span className="text-brand">{SPORT_LABEL[sport]}</span><span className="mx-1.5 text-mute">/</span>{g.away.abbr} <span className="text-mute">@</span> {g.home.abbr}</div>} />} />
      <div className="game-in mx-auto max-w-[1120px] space-y-6 px-0 pt-5">
        {g.state === 'post' && (tab === 'feed' || tab === 'game') && <RecapCard d={d.data!} g={g} sport={sport} pre={pre} onPlayer={pid => setShareP({ id: pid })} />}
        {tab === 'recap' && g.state !== 'pre' && <RecapTab d={d.data!} g={g} sport={sport} pre={pre} onPlayer={pid => setShareP({ id: pid })} />}
        {tab === 'feed' && g.state !== 'post' && sport !== 'cfb' && <GameUpdateNote sport={sport} gameId={g.id} />}
        {(tab === 'feed' || d.failures > 0 || d.error || d.stale) && (g.state !== 'post' || d.failures > 0 || d.stale) && <StatusNote updatedAt={d.updatedAt} seenAt={d.seenAt} error={d.error} failures={d.failures} onRetry={d.retry} live={g.state === 'in'} stale={d.stale} />}
        {tab === 'feed' && <FeedView d={d.data!} g={g} sport={sport} fresh={fresh} focusId={focusId} animKey={animKey} celebrate={g.state === 'in' || celebrate} onSelect={onSelect} onLive={onLive} onHold={on => { hold.current = on }} />}
        {tab === 'game' && <GameTab d={d.data!} g={g} sport={sport} sim={sim} pre={pre} />}
        <PlayerShareSheet d={d.data!} g={g} sport={sport} id={shareP?.id ?? null} group={shareP?.group} onClose={() => setShareP(null)} />
        <PlaySheet d={d.data!} g={g} sport={sport} id={sheetId} onClose={() => setSheetId(null)} onWatch={() => { setSheetId(null); window.scrollTo({ top: 0, behavior: 'smooth' }) }} />
        {(tab === 'away' || tab === 'home') && <TeamTab d={d.data!} side={tab} sport={sport} onSide={setTab} onShare={(pid, group) => setShareP({ id: pid, group })} />}
      </div>
    </div>
    <WinDock g={g} wp={d.data?.winProb.at(-1) ?? g.situation?.homeWinPct} />
    </StaleScores>
  )
}

function Leaders({ d, compact }: { d: NonNullable<ReturnType<typeof useDetail>['data']>; compact?: boolean }) {
  const g = d.game!
  if (!d.leaders.length) return compact ? null : <div className="panel p-6 text-center text-[13px] text-mute">Leaders show once the game starts.</div>
  return (
    <div className={`grid gap-3 ${compact ? '' : 'sm:grid-cols-2'}`} data-testid="leaders">
      {(['away', 'home'] as const).map(side => (
        <div key={side} className="panel p-3">
          <div className="mb-2 flex items-center gap-2"><Crest side={side === 'home' ? g.home : g.away} size={22} /><span className="display-sm text-[14px]">{(side === 'home' ? g.home : g.away).short}</span></div>
          <div className="space-y-2">
            {d.leaders.filter(l => l.side === side).map(l => (
              <div key={l.category + l.name} className="flex items-center gap-2.5">
                {l.headshot ? <img src={`https://a.espncdn.com/combiner/i?img=${new URL(l.headshot).pathname}&w=80&h=58`} alt="" className="h-9 w-12 shrink-0 rounded-md bg-white/5 object-cover object-top" loading="lazy" /> : <span className="h-9 w-12 rounded-md bg-white/5" />}
                <div className="min-w-0"><div className="label !text-[9.5px]">{l.category}</div><div className="truncate text-[13px] font-semibold text-bone">{l.short}</div></div>
                <div className="num ml-auto text-right text-[12px] font-semibold text-soft">{l.value}</div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}


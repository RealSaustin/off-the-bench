import { createContext, memo, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { liveClock, SPORT_LABEL, type HubGame, type Side, type Sport, isFootball } from './espn'
import { espnImg } from './data'
import { isDarkTeamColor } from './scoreTile'
import { FavBadge, StarButton } from './Star'
import { favGame, useFavs } from './favorites'
import { UpdatedTag } from '../components/GameUpdates'
import { WeatherChip } from './WeatherChip'

/** True when the scores on screen came from a device cache and have not been confirmed this open. */
export const StaleScoresCtx = createContext(false)
export const useStaleScores = () => useContext(StaleScoresCtx)
export function StaleScores({ stale, children }: { stale?: boolean; children: ReactNode }) {
  return <StaleScoresCtx.Provider value={!!stale}>{children}</StaleScoresCtx.Provider>
}

export const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Counts up to a number with an ease out, once per change. Reduced motion shows the number straight away. */
export function CountUp({ value, decimals = 0, ms = 700, suffix = '' }: { value: number; decimals?: number; ms?: number; suffix?: string }) {
  const [v, setV] = useState(reducedMotion() ? value : 0)
  const from = useRef(reducedMotion() ? value : 0)
  useEffect(() => {
    if (reducedMotion()) { setV(value); return }
    const a = from.current, t0 = performance.now()
    let raf = 0
    const step = (t: number) => { const k = Math.min(1, (t - t0) / ms), e = 1 - (1 - k) ** 3; setV(a + (value - a) * e); if (k < 1) raf = requestAnimationFrame(step); else from.current = value }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value, ms])
  return <span className="num">{v.toFixed(decimals)}{suffix}</span>
}

/** A score that flashes orange when it changes between polls */
export function Score({ v, className = '' }: { v: number | null; className?: string }) {
  const prev = useRef(v)
  const [k, setK] = useState(0)
  useEffect(() => { if (prev.current !== null && v !== null && v !== prev.current) setK(x => x + 1); prev.current = v }, [v])
  return <span key={k} className={`num ${k ? 'score-flash' : ''} ${className}`} data-testid="score">{v ?? ''}</span>
}

export function LiveBadge({ label = 'LIVE' }: { label?: string }) {
  const stale = useStaleScores()
  if (stale) return <span className="live-badge live-badge-updating" data-testid="live-badge" data-updating="1">Updating…</span>
  return <span className="live-badge" data-testid="live-badge"><span className="live-dot" />{label}</span>
}

/** ESPN team logo at a sensible size; falls back to the abbreviation */
export function Crest({ side, size = 36 }: { side: Pick<Side, 'abbr' | 'logo'> & { color?: string }; size?: number }) {
  const [fails, setFails] = useState(0)
  // A dark-mode logo that fails to load falls back to ESPN's light one once.
  const light = side.logo?.includes('/500-dark/') ? side.logo.replace('/500-dark/', '/500/') : undefined
  const logo = fails === 1 && light ? light : side.logo
  const src = espnImg(logo, size * 2)
  if (!src || fails > (light ? 1 : 0)) return <span className="num inline-flex shrink-0 items-center justify-center rounded-lg bg-white/5 text-[11px] font-bold text-soft" style={{ width: size, height: size }}>{side.abbr.slice(0, 4)}</span>
  // No dark-mode logo for a black / navy team: a faint light outline keeps dark marks readable.
  const ink = !logo?.includes('-dark/') && isDarkTeamColor(side.color)
  return <img src={src} alt={side.abbr} width={size} height={size} loading="lazy" decoding="async" className={`block shrink-0 object-contain${ink ? ' crest-ink' : ''}`} style={{ width: size, height: size }} onError={() => setFails(f => f + 1)} />
}

export function Skeleton({ className = '' }: { className?: string }) { return <div className={`skeleton ${className}`} aria-hidden /> }

export function SportTag({ sport }: { sport: Sport }) {
  return <span className="rounded-[5px] bg-white/[.06] px-1.5 py-px text-[10px] font-bold tracking-[.06em] text-mute">{SPORT_LABEL[sport]}</span>
}

/** Home win chance bar: away on the left in its color, home on the right */
export function WinBar({ g, pct }: { g: HubGame; pct: number }) {
  const away = 1 - pct
  return (
    <div className="space-y-1" data-testid="win-bar">
      <div className="flex justify-between text-[10.5px] font-semibold text-mute"><span>{g.away.abbr} <b className="num text-bone">{Math.round(away * 100)}%</b></span><span className="label !text-[9.5px]">Live win chance</span><span><b className="num text-bone">{Math.round(pct * 100)}%</b> {g.home.abbr}</span></div>
      <div className="gl-track relative h-1.5 overflow-hidden rounded-full" style={{ background: g.home.color ?? '#0090e8' }}>
        <span className="gl-fill wp-fill absolute inset-0 origin-left" style={{ transform: `scaleX(${away})`, background: g.away.color ?? '#888' }} />
      </div>
    </div>
  )
}

const tipTime = (iso: string) => new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
export const timeOnly = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

function Row({ s, g, lead }: { s: Side; g: HubGame; lead: boolean }) {
  const dim = g.state === 'post' && !s.winner
  const poss = g.state === 'in' && ((g.situation?.possession === 'home' && s === g.home) || (g.situation?.possession === 'away' && s === g.away))
  return (
    <div className="flex items-center gap-2.5">
      <Crest side={s} size={28} />
      <div className={`flex min-w-0 flex-1 items-baseline text-[15px] font-semibold tracking-[-0.01em] ${dim ? 'text-mute' : 'text-bone'}`}>
        {s.rank ? <span className="mr-1 shrink-0 text-[11px] font-bold text-mute">{s.rank}</span> : null}
        <span className="min-w-0 truncate">{s.short || s.abbr}</span>
        {poss && <span className="ml-1.5 inline-block h-2 w-2 shrink-0 rounded-full bg-brand align-middle " title="Has the ball" data-testid="possession" />}
        {s.record && <span className="ml-1.5 shrink-0 text-[11px] font-medium text-mute">{s.record}</span>}
      </div>
      <StarButton sport={g.sport} side={s} size={13} className="-mx-1" />
      {g.state !== 'pre' && <Score v={s.score} className={`display-num text-[30px] leading-none ${dim ? 'text-mute' : lead ? 'text-bone' : 'text-soft'}`} />}
    </div>
  )
}

/** One game: logos, scores, clock or tip time, down and distance, win chance, last play */
function ScoreCardView({ g, to, compact = false, bleed = false }: { g: HubGame; to: string; compact?: boolean; bleed?: boolean }) {
  useFavs()
  const hs = g.home.score ?? 0, as = g.away.score ?? 0
  const wp = g.situation?.homeWinPct
  return (
    <Link to={to} state={{ game: g, at: Date.now() }} className={`panel lift block p-4 ${bleed ? 'bleed' : ''}`} data-testid="score-card" data-state={g.state}>
      <div className="mb-3 flex items-center gap-2 text-[12px] text-mute">
        <SportTag sport={g.sport} />
        {favGame(g) && <FavBadge />}
        {g.state === 'in' ? <><LiveBadge /><span className="num shrink-0 whitespace-nowrap font-semibold text-bone">{liveClock(g)}</span></> : g.state === 'post' ? <span className="font-semibold text-soft">{g.shortDetail || 'Final'}</span> : <span className="font-semibold text-soft">{tipTime(g.start)}</span>}
        {g.state === 'pre' && g.sport !== 'cfb' && <UpdatedTag sport={g.sport} gameId={g.id} />}
        {isFootball(g.sport) && <WeatherChip weather={g.weather} compact className="ml-auto" />}
        <span className={`${isFootball(g.sport) && g.weather ? '' : 'ml-auto '}truncate`}>{g.broadcast}</span>
      </div>
      <div className="space-y-2">
        <Row s={g.away} g={g} lead={as > hs} />
        <Row s={g.home} g={g} lead={hs > as} />
      </div>
      {/* No court or field on cards: those live on the game page only. A compact card keeps one line of what is happening. */}
      {compact && g.state === 'in' && (isFootball(g.sport) ? g.situation?.downDistance : g.situation?.lastPlay) && (
        <p className={`mt-2 truncate text-[11.5px] leading-snug ${isFootball(g.sport) && g.situation?.redZone ? 'font-semibold text-[#ff8c8c]' : 'text-mute'}`} data-testid="card-situation">{isFootball(g.sport) ? `${g.situation!.downDistance}${g.situation!.redZone ? ' · Red zone' : ''}` : g.situation!.lastPlay}</p>
      )}
      {!compact && g.state === 'in' && g.situation?.downDistance && (
        <div className={`mt-2.5 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold ${g.situation.redZone ? 'bg-bad/15 text-[#ff8c8c]' : 'bg-white/[.04] text-soft'}`} data-testid="down-distance">{g.situation.downDistance}{g.situation.redZone ? ' · Red zone' : ''}</div>
      )}
      {!compact && g.state === 'in' && wp !== undefined && <div className="mt-2.5"><WinBar g={g} pct={wp} /></div>}
      {!compact && g.state === 'in' && g.situation?.lastPlay && <p className="mt-2 line-clamp-2 text-[12px] leading-snug text-mute">{g.situation.lastPlay}</p>}
      {!compact && g.state === 'pre' && (g.line || g.overUnder) && <div className="mt-2.5 text-[11.5px] text-mute">DraftKings · {g.line}{g.overUnder ? ` · O/U ${g.overUnder}` : ''}</div>}
    </Link>
  )
}

/** "Xs ago" for the live line: seconds under a minute, then minutes */
export const agoText = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return s < 60 ? `${s}s ago` : `${Math.floor(s / 60)}m ago` }
/** Local clock time for a saved-data notice, e.g. "4:12 PM" */
export const clockTime = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false

/** Re-renders itself once a `ms` (only this small line, never the page) */
function useTick(ms: number) {
  const [, set] = useState(0)
  useEffect(() => {
    let t: ReturnType<typeof setInterval> | undefined
    const start = () => { clearInterval(t); t = setInterval(() => set(n => n + 1), ms) }
    const onVis = () => { if (document.hidden) clearInterval(t); else start() }
    if (!document.hidden) start()
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis) }
  }, [ms])
}
function Freshness({ at, live, stale }: { at: () => number | undefined; live: boolean; stale?: boolean }) {
  useTick(live || stale ? 1000 : 10_000)
  const t = at()
  if (stale) return <span data-testid="updating-note">Updating…{t ? ` · last update from ${clockTime(t)}` : ''}</span>
  if (!t) return <>Connecting</>
  return live ? <span data-testid="live-fresh">Live · updated {agoText(Date.now() - t)}</span> : <>Updated {new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}</>
}

/** Memoized: a poll that reuses an unchanged game object (shareBoards) skips the tile */
export const ScoreCard = memo(ScoreCardView)

/** The poll's state: a quiet "Live · updated 3s ago" that ticks each second while live, or a one-line saved-data notice when ESPN is not answering. Never prints raw error text. */
export function StatusNote({ updatedAt, seenAt, error: _error, failures, onRetry, live, stale }: { updatedAt?: number; seenAt?: () => number | undefined; error?: string; failures: number; onRetry(): void; live: boolean; stale?: boolean }) {
  void _error
  if (failures > 0) {
    const when = updatedAt ? clockTime(updatedAt) : ''
    const off = !isOnline()
    const line = updatedAt
      ? (off ? `Offline · showing last update from ${when}` : `Showing last update from ${when}`)
      : (off ? 'Offline · could not load this' : 'Could not load scores')
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] leading-snug tabular-nums text-mute" data-testid="retry-note">
        <span>{line}</span>
        <button type="button" className="shrink-0 font-semibold text-soft underline decoration-white/25 underline-offset-2 hover:text-bone" onClick={onRetry}>Retry</button>
      </div>
    )
  }
  return (
    <div className="flex items-center gap-2 text-[11.5px] tabular-nums text-mute" data-testid={stale ? 'updating-note' : 'poll-status'}>
      {stale ? null : live ? <span className="live-dot" /> : <span className="inline-block h-1.5 w-1.5 rounded-full bg-good" />}
      <Freshness at={() => seenAt?.() ?? updatedAt} live={live} stale={stale} />
    </div>
  )
}

export function PageTitle({ kicker, title, children }: { kicker?: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-in">
      {kicker && <div className="eyebrow !text-brand">{kicker}</div>}
      <h1 className="display mt-1.5 text-[36px] sm:text-[48px]">{title}</h1>
      {children && <div className="max-w-2xl [&_p]:text-[14px] [&_p]:leading-relaxed [&_p]:text-mute">{children}</div>}
    </div>
  )
}

/** Simple line icons for the tiles and the tab bar */
export function Icon({ name, size = 20 }: { name: 'home' | 'live' | 'sims' | 'props' | 'more' | 'trends' | 'parlay' | 'report' | 'about' | 'feed' | 'ball' | 'football'; size?: number }) {
  const p: Record<string, ReactNode> = {
    home: <path d="M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10" />,
    live: <><circle cx="12" cy="12" r="2.5" /><path d="M7.5 7.5a6.4 6.4 0 0 0 0 9M16.5 7.5a6.4 6.4 0 0 1 0 9M4.6 4.6a10.5 10.5 0 0 0 0 14.8M19.4 4.6a10.5 10.5 0 0 1 0 14.8" /></>,
    sims: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M7 15l3-4 3 2.5 4-5.5" /></>,
    props: <><path d="M4 19.5V9M10 19.5V4.5M16 19.5v-7M21 19.5H3" /></>,
    more: <><circle cx="5.5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="18.5" cy="12" r="1.6" /></>,
    trends: <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />,
    parlay: <><rect x="4" y="3.5" width="16" height="17" rx="2.5" /><path d="M8 8.5h8M8 12h8M8 15.5h5" /></>,
    report: <><path d="M5 20V10M10 20V4M15 20v-7M20 20v-4" /></>,
    about: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.6v.4" /></>,
    feed: <><rect x="3.5" y="4" width="17" height="6" rx="2" /><rect x="3.5" y="14" width="17" height="6" rx="2" /></>,
    ball: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5v17M6 6c3 3 3 9 0 12M18 6c-3 3-3 9 0 12" /></>,
    football: <><ellipse cx="12" cy="12" rx="9" ry="5.5" transform="rotate(-35 12 12)" /><path d="M9.5 14.5l5-5M10.5 11.5l2 2M12.5 9.5l2 2" /></>,
  }
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{p[name]}</svg>
}

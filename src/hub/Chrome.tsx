import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { Logo } from '../ui'
import { Icon } from './ui'
import type { Sport } from './espn'
import { useFavLiveCount } from './data'
import { AccountSideRow } from '../account/AccountEntry'
import { LegalLinks } from '../account/LegalLinks'

const KEY = 'otb-sport'
/** The sport on screen, from the route. Hub pages (Home, Live, Feed, More) have none. */
export function sportOfPath(p: string): Sport | null {
  if (p === '/nfl' || p.startsWith('/nfl/')) return 'nfl'
  if (p === '/cfb' || p.startsWith('/cfb/')) return 'cfb'
  if (p === '/cbb' || p.startsWith('/cbb/')) return 'cbb'
  if (p === '/nba' || p.startsWith('/nba/')) return 'nba'
  return null
}
/** The sport a page is about: sim routes, a game page (#/scores/nba/…) or a sport-filtered Scores board. Null on sport-agnostic pages. */
export function routeSport(p: string, search = ''): Sport | null {
  const own = sportOfPath(p)
  if (own) return own
  const m = /^\/(?:scores|live|team|player)\/(nba|cbb|nfl|cfb)(\/|$)/.exec(p)
  if (m) return m[1] as Sport
  if (p === '/scores' || p === '/live') { const q = new URLSearchParams(search).get('sport'); if (q === 'nba' || q === 'cbb' || q === 'nfl' || q === 'cfb') return q }
  if (p === '/standings') { const q = new URLSearchParams(search).get('sport'); if (q === 'nba' || q === 'cbb' || q === 'nfl' || q === 'cfb') return q }
  return null
}
/** Last sport opened, so Sims and Props from the hub land where the user was */
export function lastSport(): Sport {
  try { const v = localStorage.getItem(KEY); return v === 'nfl' || v === 'cbb' || v === 'cfb' ? v : 'nba' } catch { return 'nba' }
}
export function rememberSport(s: Sport) { try { localStorage.setItem(KEY, s) } catch { /* private mode */ } }
export const sportBase = (s: Sport) => `/${s}`

type Tab = 'home' | 'scores' | 'feed' | 'standings' | 'sims' | 'props' | 'research' | 'more'
function activeTab(p: string, search: string): Tab {
  if (p === '/') return 'home'
  if (p.startsWith('/scores') || p.startsWith('/live')) return 'scores'
  if (p === '/feed') return 'feed'
  if (p === '/standings' || p.startsWith('/team/')) return 'standings'
  if (p.startsWith('/player/')) return 'more'
  if (p === '/more' || /\/(model|about)$/.test(p)) return 'more'
  // Research folded into Props: every research view and player page lights the Props tab
  if (/^\/(nba|cbb|nfl|cfb)\/research/.test(p)) return 'props'
  return sportOfPath(p) ? 'sims' : 'home'
}
/** Pulsing dot on the Scores icon while any game is live */
const LivePip = () => <span className="live-dot absolute right-[9px] top-0 !h-[7px] !w-[7px] ring-2 ring-[#111]" role="img" aria-label="Your teams are live" data-testid="live-pip" />
type IconName = Parameters<typeof Icon>[0]['name']
function useNav() {
  const { pathname: p, search } = useLocation()
  const rs = routeSport(p, search)
  const base = sportBase(rs ?? lastSport())
  return { p, t: activeTab(p, search), base }
}

/** Desktop: a left sidebar with the logo and every section. Phones: no top bar (the page starts under the status bar) and the bottom tab bar.
 *  No global sport switch: each section picks its own sport in the page (Scores and Standings tabs, SimSportTabs on Sims and Props).
 *  The page root adds `with-side` so content clears the sidebar. */
export function AppHeader({ right, children }: { right?: ReactNode; children?: ReactNode }) {
  const { p, t, base } = useNav()
  const live = useFavLiveCount()
  useScrolledFlag()
  const items: { id: Tab; to: string; label: string; icon: IconName; end?: boolean }[] = [
    { id: 'home', to: '/', label: 'Home', icon: 'home', end: true }, { id: 'scores', to: '/scores', label: 'Scores', icon: 'live' }, { id: 'feed', to: '/feed', label: 'Feed', icon: 'feed' }, { id: 'standings', to: '/standings', label: 'Standings', icon: 'report' },
    { id: 'sims', to: base, label: 'Sims', icon: 'sims', end: true }, { id: 'props', to: `${base}/research`, label: 'Props', icon: 'props' },
    { id: 'more', to: '/more', label: 'More', icon: 'more' },
  ]
  const sub = [{ to: `${base}/about`, label: 'About', on: p.endsWith('/about') }]
  return (
    <>
      <aside className="side-nav fixed inset-y-0 left-0 z-30 hidden w-[var(--side)] flex-col border-r border-white/[.06] bg-[#0f0f0f] px-4 pb-4 pt-5 lg:flex" aria-label="Sidebar">
        <NavLink to="/" aria-label="Off the Bench home" className="side-brand mb-5 block self-start px-2"><Logo height={40} /></NavLink>
        <nav className="flex flex-col gap-0.5" aria-label="Main">
          {items.map(x => (
            <NavLink key={x.id} to={x.to} end={x.end} aria-current={t === x.id ? 'page' : undefined} className={`flex min-h-[40px] items-center gap-3 rounded-[10px] px-3 text-[14px] font-semibold transition-colors ${t === x.id ? 'on' : 'text-soft hover:bg-white/[.04] hover:text-bone'}`}>
              <span className="side-ic relative text-mute"><Icon name={x.icon} size={19} />{x.id === 'scores' && live > 0 && <LivePip />}</span>{x.label}{x.id === 'scores' && live > 0 && <span className="ml-auto rounded-full bg-brand/15 px-1.5 text-[10px] font-bold leading-[16px] text-brand" data-testid="nav-live">{live} LIVE</span>}
            </NavLink>
          ))}
        </nav>
        <div className="mt-4 flex flex-col gap-0.5 border-t border-white/[.06] pt-4">
          {sub.map(x => <NavLink key={x.to} to={x.to} className={`rounded-[8px] px-3 py-1.5 text-[13px] font-medium ${x.on ? 'text-bone' : 'text-mute hover:text-bone'}`}>{x.label}</NavLink>)}
        </div>
        <AccountSideRow />
        <div className="mt-auto px-3 text-[11.5px] leading-snug text-mute [&_br]:hidden">{right}</div>
      </aside>
      {/* Phones: branded strip over the iOS status bar plus a small gap (headerblur-2026-11-28-v2) so titles and headers sit below the Dynamic Island. */}
      <div className="status-strip lg:hidden" aria-hidden="true" />
      {children}
    </>
  )
}

/** Filled glyphs for the selected tab (the outline set lives in ui.tsx Icon) */
const FILLED: Partial<Record<IconName, ReactNode>> = {
  home: <path d="M12 3.2 2.6 11a1 1 0 0 0 .64 1.77H5V20a1 1 0 0 0 1 1h4.5v-5.5h3V21H18a1 1 0 0 0 1-1v-7.23h1.76A1 1 0 0 0 21.4 11Z" fill="currentColor" />,
  live: <><circle cx="12" cy="12" r="3.4" fill="currentColor" /><path d="M7.5 7.5a6.4 6.4 0 0 0 0 9M16.5 7.5a6.4 6.4 0 0 1 0 9M4.6 4.6a10.5 10.5 0 0 0 0 14.8M19.4 4.6a10.5 10.5 0 0 1 0 14.8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></>,
  sims: <><rect x="3" y="4" width="18" height="16" rx="3.5" fill="currentColor" /><path d="M7 15l3-4 3 2.5 4-5.5" fill="none" stroke="#111" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></>,
  props: <><rect x="3" y="9" width="3.6" height="11" rx="1.2" fill="currentColor" /><rect x="8.6" y="4" width="3.6" height="16" rx="1.2" fill="currentColor" /><rect x="14.2" y="12" width="3.6" height="8" rx="1.2" fill="currentColor" /></>,
  more: <><circle cx="5.5" cy="12" r="2.2" fill="currentColor" /><circle cx="12" cy="12" r="2.2" fill="currentColor" /><circle cx="18.5" cy="12" r="2.2" fill="currentColor" /></>,
}
/** Sets html.is-scrolled while the page is scrolled off the top (one class flip per change, passive listener). */
function useScrolledFlag() {
  useEffect(() => {
    const de = document.documentElement
    let on = false, raf = 0
    const apply = () => { raf = 0; const v = (window.scrollY || 0) > 2; if (v !== on) { on = v; de.classList.toggle('is-scrolled', v) } }
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(apply) }
    apply()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); de.classList.remove('is-scrolled') }
  }, [])
}

/** Collapses the bar while the page scrolls down, expands at the top or on a clear scroll up */
function useCompact() {
  const [c, setC] = useState(false)
  useEffect(() => {
    let last = Math.max(0, window.scrollY), up = 0, cur = false, raf = 0
    const put = (v: boolean) => { if (v !== cur) { cur = v; setC(v) } }
    const tick = () => {
      raf = 0
      const y = window.scrollY
      if (y < 0 || y > document.documentElement.scrollHeight - window.innerHeight) return // rubber band
      const d = y - last
      last = y
      if (y < 24) { up = 0; put(false); return }
      if (d > 0) { up = 0; if (y > 60) put(true) } else { up -= d; if (up > 40) put(false) }
    }
    const on = () => { if (!raf) raf = requestAnimationFrame(tick) }
    window.addEventListener('scroll', on, { passive: true })
    return () => { window.removeEventListener('scroll', on); if (raf) cancelAnimationFrame(raf) }
  }, [])
  return c
}

/** Phone tab bar: a floating translucent pill with five tabs. Selected = filled white icon plus an orange dot. Detail pages (a game, a team, a player) show no selected tab. */
export function BottomTabs() {
  const { p, t, base } = useNav()
  const live = useFavLiveCount()
  const compact = useCompact()
  const tabs: { id: Tab; to: string; label: string; icon: IconName }[] = [
    { id: 'home', to: '/', label: 'Home', icon: 'home' }, { id: 'scores', to: '/scores', label: 'Scores', icon: 'live' }, { id: 'props', to: `${base}/research`, label: 'Props', icon: 'props' },
    { id: 'sims', to: base, label: 'Sims', icon: 'sims' }, { id: 'more', to: '/more', label: 'More', icon: 'more' },
  ]
  const detail = /^\/(scores|live|team|player)\/./.test(p)
  const on = (id: Tab) => !detail && (t === id || (id === 'more' && (t === 'feed' || t === 'research' || t === 'standings')))
  return (
    <nav className={`ud-bar grid lg:hidden ${compact ? 'ud-compact' : ''}`} aria-label="Primary" data-testid="bottom-nav" data-compact={compact ? '1' : '0'}>
      {tabs.map(x => (
        <NavLink key={x.id} to={x.to} end={x.id === 'home' || x.id === 'sims'} aria-current={on(x.id) ? 'page' : undefined} aria-label={x.label} className={`ud-tab ${on(x.id) ? 'ud-on' : ''}`}>
          <span className="relative grid h-6 w-6 place-items-center">
            {on(x.id) && FILLED[x.icon] ? <svg width={22} height={22} viewBox="0 0 24 24" aria-hidden>{FILLED[x.icon]}</svg> : <Icon name={x.icon} size={22} />}
            {x.id === 'scores' && live > 0 && <span className="ud-live num" data-testid="live-pip" role="img" aria-label={`${live} of your teams live`}>{live > 9 ? '9+' : live}</span>}
          </span>
          <span className="ud-dot" aria-hidden />
          <span className="ud-label">{x.label}</span>
        </NavLink>
      ))}
    </nav>
  )
}

export function Footer({ children }: { children?: ReactNode }) {
  return (
    <footer className="mx-auto w-full max-w-[1240px] 2xl:max-w-[1600px] border-t border-white/[.05] px-5 pb-28 pt-6 text-center text-[11.5px] leading-relaxed text-mute lg:px-8 lg:pb-8 lg:text-left">
      {children ?? <>Off the Bench is a free NBA, college basketball, NFL and college football scores, simulation and research app. Scores, plays, box scores and news are read live in your browser. Probabilities are model estimates, not betting advice. Not affiliated with any league, team or sportsbook. Must be 21+ where betting is legal.</>}
      <LegalLinks className="mt-2" />
    </footer>
  )
}

/** The page column: max width with roomy gutters on desktop, 12px on phones */
export const MAIN = 'page-in mx-auto w-full max-w-[1240px] 2xl:max-w-[1600px] flex-1 px-3 pt-4 pb-6 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8'

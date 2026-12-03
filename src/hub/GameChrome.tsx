/** Collapsing game header, sliding tabs, and the pinned live win-chance bar. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import type { HubGame, Play, Side, Sport } from './espn'
import { isFootball, liveClock, periodLabel, splitDownDistance, SPORT_LABEL, ymdOf } from './espn'
import { Crest, reducedMotion, Score, useStaleScores } from './ui'
import { StarButton } from './Star'
import { clockIsRed, fitTeamName, liveCover, parseHomeSpread, tileClock, scoreColor, teamInk, tileTints } from './scoreTile'
import { dateParam } from './scoreParams'
import { teamHref } from './teamData'
import { isLiveRedZone } from './redZone'
import { RedZonePill } from './RedZonePill'
import { shortLabel, stoppageOf, timeoutPips } from './stoppage'
import { StopPill, TimeoutPips } from './StopParts'
import { WeatherChip } from './WeatherChip'

export type GameTabId = 'feed' | 'recap' | 'game' | 'away' | 'home'

function FootballIcon({ size = 16, sizer = false }: { size?: number; sizer?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Has the ball" role="img" className="shrink-0 text-bone" {...(sizer ? {} : { 'data-testid': 'possession-ball' })} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <ellipse cx="12" cy="12" rx="9.4" ry="5.6" transform="rotate(-40 12 12)" />
      <path d="M9.4 14.6l5.2-5.2M10.6 11.4l2 2M12 10l2 2" />
    </svg>
  )
}


/** Render the short nickname, then fall back to the abbreviation if the row would clip a word. */
function useFitName(short: string, abbr: string) {
  const ref = useRef<HTMLElement>(null)
  const [name, setName] = useState(fitTeamName(short, abbr))
  useLayoutEffect(() => { setName(fitTeamName(short, abbr)) }, [short, abbr])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (el.scrollWidth > el.clientWidth + 1 && name !== abbr) setName(abbr)
  }, [short, abbr, name, abbr])
  return { ref, name }
}

function CoverBar({ g }: { g: HubGame }) {
  if (g.state !== 'in') return null
  const info = liveCover(g)
  if (!info) return null
  const label = info.status === 'push' ? 'Push' : `${(info.covering === 'home' ? g.home : g.away).abbr} covering`
  return (
    <div className="ghx-cover" data-testid="cover-bar" aria-label={`${info.text} · ${label}`}>
      <span className="ghx-cover-line num">{info.text}</span>
      <span className="ghx-cover-status">{label}</span>
    </div>
  )
}

export function GameTabs({ tabs, value, onChange }: { tabs: { id: GameTabId; label: string; color?: string }[]; value: GameTabId; onChange(t: GameTabId): void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [u, setU] = useState({ left: 0, width: 0, color: '#0090e8' })
  const measure = () => {
    const box = ref.current
    const el = box?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!box || !el) return
    setU({ left: el.offsetLeft, width: el.offsetWidth, color: tabs.find(t => t.id === value)?.color || '#0090e8' })
    if (box.scrollWidth > box.clientWidth) box.scrollTo({ left: el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2, behavior: 'smooth' })
  }
  useLayoutEffect(measure, [value, tabs])
  useEffect(() => { window.addEventListener('resize', measure); return () => window.removeEventListener('resize', measure) }, [value, tabs])
  return (
    <div ref={ref} role="tablist" aria-label="Game sections" className="gtabs no-scrollbar" data-testid="game-tabs">
      {tabs.map(t => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className="gtab-btn" onClick={() => onChange(t.id)}>{t.label}</button>
      ))}
      <span className="gtab-line" style={{ transform: `translateX(${u.left}px) scaleX(${Math.max(1, u.width)})`, background: u.color }} aria-hidden />
    </div>
  )
}

export function WinDock({ g, wp }: { g: HubGame; wp?: number }) {
  if (g.state !== 'in' || wp == null || Number.isNaN(wp)) return null
  const home = Math.round(wp * 100), away = 100 - home
  const aLead = away >= home
  const aCol = scoreColor(g.away.color) || '#c4c0b6'
  const hCol = scoreColor(g.home.color) || '#0090e8'
  return (
    <div className="wp-dock" data-testid="win-pill" aria-label={`${g.away.abbr} ${away}% · ${g.home.abbr} ${home}% live win chance`}>
      <div className="wp-seg">
        <span className="wp-side" style={{ flexGrow: Math.max(away, 18), background: aLead ? aCol : '#2a2a2a', color: aLead ? '#fff' : '#c8c8c4' }}>
          <span className="wp-abbr">{g.away.abbr}</span> {away}%
        </span>
        <span className="wp-side" style={{ flexGrow: Math.max(home, 18), background: !aLead ? hCol : '#2a2a2a', color: !aLead ? '#fff' : '#c8c8c4' }}>
          <span className="wp-abbr">{g.home.abbr}</span> {home}%
        </span>
      </div>
    </div>
  )
}

export function GameChrome({ g, sport, tab, setTab, plays = [], wp, switcher }: {
  g: HubGame; sport: Sport; tab: GameTabId; setTab(t: GameTabId): void; plays?: Play[]; wp?: number; switcher?: ReactNode
}) {
  const staleScores = useStaleScores()
  const nav = useNavigate(), loc = useLocation()
  const day = dateParam(ymdOf(new Date(g.start)), ymdOf(new Date()))
  const backTo = `/scores?sport=${sport}${day && !isFootball(sport) ? `&date=${day}` : ''}`
  const hs = g.home.score ?? 0, as = g.away.score ?? 0
  const live = g.state === 'in'
  const fb = live && isFootball(sport)
  const ball = fb ? g.situation?.possession : undefined
  const rz = fb && isLiveRedZone(g)
  const sd = fb ? splitDownDistance(g.situation?.downDistance, g.situation?.shortDownDistance) : null
  const down = sd?.down ?? '', spot = sd?.spot ?? ''
  // stickyhdr-2026-11-27: Final, Final OT, Final 2OT (any other post status keeps ESPN's own short text)
  const finalText = (t: string) => { const m = /^final\b/i.test(t) ? /(\d?OT)/i.exec(t) : null; return /^final\b/i.test(t) ? (m ? `Final ${m[1].toUpperCase()}` : 'Final') : t }
  const clock = live ? tileClock(g) : (g.state === 'post' ? finalText(g.shortDetail || 'Final') : new Date(g.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))
  const sub = g.state === 'pre' ? new Date(g.start).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : (g.state === 'post' ? new Date(g.start).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : '')
  const aCol = teamInk(g.away.color, g.away.altColor, '#10151d')
  const hCol = teamInk(g.home.color, g.home.altColor, '#10151d')
  const awayFit = useFitName(g.away.short || g.away.abbr, g.away.abbr)
  const homeFit = useFitName(g.home.short || g.home.abbr, g.home.abbr)
  const redClock = live && clockIsRed(g)
  // a period break shows in the clock's place; a timeout shows under the running clock line
  const stop = live ? stoppageOf(g, plays) : null
  const brk = stop && (stop.kind === 'half' || stop.kind === 'end') ? stop : null
  const pips = timeoutPips(g)
  // scorebug second line (collapsed header): football down and spot, else a live stoppage or shot clock, pregame DK spread, else the date
  const spreadTxt = g.state === 'pre' ? parseHomeSpread(g.line, g.home, g.away)?.text : undefined
  const cLine = fb && down ? `${down}${spot ? ` · ${spot}` : ''}`
    : live ? (stop && !brk ? shortLabel(stop) : (!fb && g.situation?.shotClock ? `Shot ${g.situation.shotClock}` : ''))
    : (spreadTxt || sub)

  // Collapse progress is driven only by scrollY. The outer .ghx height is reserved by
  // a hidden sizer at the fully expanded size, so shrinking the visual header cannot
  // change document flow height or feed back into scrollY (desktop jitter).
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    let collapsed = false
    const measure = () => {
      const sizer = el.querySelector('.ghx-sizer') as HTMLElement | null
      const tabs = el.querySelector('.ghx-visual .gtabs') as HTMLElement | null
      if (!sizer) return
      const full = sizer.offsetHeight
      const tabH = tabs?.offsetHeight ?? 44
      // phones: the header's background runs up behind the status bar, so the collapsed bar keeps that safe area on top
      const padTop = parseFloat(getComputedStyle(sizer).paddingTop) || 0
      const mini = COMPACT_H + tabH + padTop
      el.style.setProperty('--gtabs-h', `${tabH}px`)
      el.style.setProperty('--gh-rise', `${Math.max(0, full - mini)}px`)
      morphTargets(el)
    }
    const apply = () => {
      const p = Math.min(1, Math.max(0, (window.scrollY || 0) / COLLAPSE_PX))
      el.style.setProperty('--gh-p', String(p))
      // hysteresis on the boolean collapsed flag so it cannot flicker at the threshold
      if (collapsed && p < 0.75) collapsed = false
      else if (!collapsed && p > 0.85) collapsed = true
      const c = collapsed ? '1' : '0'
      if (el.dataset.collapsed !== c) el.dataset.collapsed = c
    }
    measure()
    let raf = 0, idle = 0, touching = false
    // Gentle snap: when scrolling settles part-way through the collapse, finish it (open or closed).
    const settle = () => {
      idle = 0
      if (touching || document.hidden || reducedMotion()) return
      const y = window.scrollY || 0
      if (y <= 1 || y >= COLLAPSE_PX - 1) return
      if (document.documentElement.scrollHeight - window.innerHeight < COLLAPSE_PX) return // too short to close fully
      window.scrollTo({ top: y / COLLAPSE_PX < 0.5 ? 0 : COLLAPSE_PX, behavior: 'smooth' })
    }
    const arm = () => { if (idle) clearTimeout(idle); idle = window.setTimeout(settle, 140) }
    const onScroll = () => {
      if (document.hidden) return
      arm()
      if (raf) return
      raf = requestAnimationFrame(() => { raf = 0; apply() })
    }
    const onTouchStart = () => { touching = true; if (idle) { clearTimeout(idle); idle = 0 } }
    const onTouchEnd = () => { touching = false; arm() }
    apply()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', measure, { passive: true })
    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    window.addEventListener('touchcancel', onTouchEnd, { passive: true })
    // Scores, clocks and fonts change widths: re-aim the morph when either layout resizes.
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure()) : null
    el.querySelectorAll('.ghx-sizer .ghx-inner, .ghx-visual .ghx-expanded, .ghx-compact, .ghx-cmid, .ghx-ccol').forEach(n => ro?.observe(n))
    document.fonts?.ready.then(measure).catch(() => {})
    return () => {
      window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', measure)
      window.removeEventListener('touchstart', onTouchStart); window.removeEventListener('touchend', onTouchEnd); window.removeEventListener('touchcancel', onTouchEnd)
      ro?.disconnect(); if (raf) cancelAnimationFrame(raf); if (idle) clearTimeout(idle)
    }
  }, [g.id])

  const tabs: { id: GameTabId; label: string; color?: string }[] = [
    { id: 'feed', label: 'Feed', color: '#0090e8' },
    ...(g.state !== 'pre' ? [{ id: 'recap' as const, label: 'Recap', color: '#0090e8' }] : []),
    { id: 'game', label: g.state === 'pre' ? 'Preview' : 'Game', color: '#0090e8' },
    { id: 'away', label: g.away.abbr, color: aCol && aCol !== '#f4f4ee' ? aCol : '#0090e8' },
    { id: 'home', label: g.home.abbr, color: hCol && hCol !== '#f4f4ee' ? hCol : '#0090e8' },
  ]

  const side = (s: Side, home: boolean, sizer = false) => {
    const score = s.score
    const trailing = g.state !== 'pre' && (home ? hs < as : as < hs)
    const crest = <Crest side={s} size={32} />
    const rank = s.rank ? <span className="ghx-rank" {...(sizer ? {} : { 'data-testid': 'head-rank' })}>{s.rank}</span> : null
    return (
      <div className={`ghx-side ${home ? 'is-home' : 'is-away'}`}>
        <span className="ghx-m ghx-crest" data-m={home ? 'hc' : 'ac'}>{sizer || !s.id ? crest : <Link to={teamHref(sport, s.id)} aria-label={`${s.short || s.abbr} team page`} data-testid="head-team">{crest}</Link>}</span>
        <div className="ghx-score-block">
          <div className={`ghx-score-row ghx-m ${home ? 'is-home' : ''}`} data-m={home ? 'hs' : 'as'}>
            {g.state === 'pre'
              ? <div className="ghx-score is-pre" aria-hidden>—</div>
              : <Score v={score} className={`ghx-score num ${trailing ? 'is-trail' : ''}`} />}
            {ball === (home ? 'home' : 'away') && <span className="ghx-ballw"><FootballIcon sizer={sizer} /></span>}
          </div>
          {rz && ball === (home ? 'home' : 'away') && <div className="ghx-rz"><RedZonePill sizer={sizer} /></div>}
          <div className="ghx-name-row">
            {(() => {
              const fit = home ? homeFit : awayFit
              const inner = <span ref={sizer ? undefined : fit.ref} className="ghx-name">{fit.name}</span>
              const name = sizer || !s.id ? inner : <Link to={teamHref(sport, s.id)} className="ghx-name-link min-w-0">{inner}</Link>
              return <span className="ghx-name-fit">{rank}{name}</span>
            })()}
            {!sizer && <StarButton sport={sport} side={s} size={12} className="ghx-star" />}
          </div>
          {s.record && <div className="ghx-rec num" {...(sizer ? {} : { 'data-testid': 'head-record' })}>{s.record}</div>}
          {pips && <div className="ghx-tos"><TimeoutPips side={s} {...pips[home ? 'home' : 'away']} align={home ? 'end' : 'start'} sizer={sizer} /></div>}
        </div>
      </div>
    )
  }

  // collapsed scorebug side: crest, abbreviation with the ball and timeouts, and the score (the crest and score are morph slots)
  const cside = (s: Side, home: boolean) => {
    const sp = pips?.[home ? 'home' : 'away']
    // headerblur-2026-11-28: compact scores stay visible (not hidden morph slots) and trailing teams stay muted
    const trailing = g.state !== 'pre' && (home ? hs < as : as < hs)
    return (
      <div className={`ghx-cside ${home ? 'is-home' : ''}`}>
        <span data-m={home ? 'hc' : 'ac'} className="ghx-ccrest"><Crest side={s} size={32} /></span>
        <div className="ghx-ccol">
          <div className="ghx-cabrow">
            {ball === (home ? 'home' : 'away') && <FootballIcon size={11} sizer />}
            <span className="ghx-cab">{s.abbr}</span>
            {sp && <TimeoutPips side={s} {...sp} align={home ? 'end' : 'start'} size={4} sizer />}
          </div>
          {g.state !== 'pre'
            ? <span className={`ghx-cs num${trailing ? ' is-trail' : ''}`} data-m={home ? 'hs' : 'as'}>{s.score ?? ''}</span>
            : (s.record ? <span className="ghx-crec num">{s.record}</span> : null)}
        </div>
      </div>
    )
  }

  const mid = (sizer: boolean) => (
    <div className="ghx-mid">
      <div className={`ghx-clock ghx-m${redClock ? ' is-red' : ''}${brk ? ' is-stop' : ''}`} data-m="ck" {...(brk && !sizer ? { 'data-testid': 'stop-pill', 'data-kind': brk.kind } : {})}>
        {live && !staleScores && <span className="live-dot ghx-dot" />}
        {live && staleScores && <span className="ghx-updating text-[10px] font-semibold uppercase tracking-wide text-mute" data-testid="header-updating">Updating…</span>}
        <span className="num">{brk ? brk.label : clock}</span>
      </div>
      {stop && !brk && <div className="ghx-stop"><StopPill s={stop} sizer={sizer} /></div>}
      {fb && down && <div className={`ghx-sit ghx-dd${rz ? ' is-rz' : ''}`} {...(sizer ? {} : { 'data-testid': 'head-situation' })}><div className="ghx-down">{down}</div>{spot && <div>at {spot}</div>}</div>}
      {!fb && sub && <div className="ghx-sit">{sub}</div>}
      {!fb && g.state === 'in' && g.situation?.shotClock && <div className="gh-shot num" {...(sizer ? {} : { 'data-testid': 'head-shot-clock' })} aria-label={`Shot clock ${g.situation.shotClock}`}>{g.situation.shotClock}</div>}
      {live && <CoverBar g={g} />}
    </div>
  )
  const back = (sm?: boolean) => (
    <Link to={backTo} onClick={e => { if (loc.key !== 'default') { e.preventDefault(); nav(-1) } }} aria-label="Back to scores" className={sm ? 'ghx-back ghx-back-sm' : 'ghx-back'}>
      <svg width={sm ? 18 : 20} height={sm ? 18 : 20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 5l-7 7 7 7" /></svg>
    </Link>
  )

  return (
    <div ref={root} className="ghx solid-bar glass-bar" data-testid="game-head" data-gh="1" data-collapsed="0" data-red-zone={rz ? '1' : undefined} data-rz-side={rz && ball ? ball : undefined} style={{ ['--gh-p' as string]: '0', ...tileTints(g) }}>
      {/* In-flow sizer: always the fully expanded height. Visual collapse is absolute and cannot change document height. */}
      <div className="ghx-sizer" aria-hidden>
        <div className="ghx-inner">
          <div className="ghx-top"><span className="ghx-back" /><div className="ghx-switcher"><span className="block h-5" /></div></div>
          <div className="ghx-expanded">
            {side(g.away, false, true)}
            {mid(true)}
            {side(g.home, true, true)}
          </div>
          <div className="gtabs">{tabs.map(t => <span key={t.id} className="gtab-btn">{t.label}</span>)}</div>
        </div>
      </div>
      <div className="ghx-visual">
        <div className="ghx-inner">
          <div className="ghx-top">
            {back()}
            {isFootball(sport) && g.weather && <div className="ghx-wx"><WeatherChip weather={g.weather} compact /></div>}
            <div className="ghx-switcher">{switcher}</div>
          </div>
          <div className="ghx-expanded">
            {side(g.away, false)}
            {mid(false)}
            {side(g.home, true)}
          </div>
          {/* Layout targets for the collapse morph (hidden): the expanded crests, scores and clock
              transform into these slots, so there is one header, not two cross-fading. */}
          <div className="ghx-compact" aria-hidden>
            {cside(g.away, false)}
            <div className="ghx-cmid">
              <span className={`ghx-cdot${redClock ? ' is-red' : ''}${brk ? ' is-stop' : ''}`} data-m="ck">{live ? <><span className="live-dot ghx-dot" /><span className="num">{brk ? brk.label : clock}</span></> : <span className="num">{clock}</span>}</span>
              {cLine && <span className={`ghx-cline num${rz && fb && down ? ' is-rz' : ''}`}>{cLine}</span>}
            </div>
            {cside(g.home, true)}
          </div>
          <GameTabs tabs={tabs} value={tab} onChange={setTab} />
        </div>
      </div>
    </div>
  )
}

/** Scroll distance (px) over which the game header collapses. */
const COLLAPSE_PX = 110
/** Height of the collapsed scorebug row (stickyhdr-2026-11-27); the tabs sit under it. */
const COMPACT_H = 64

/**
 * Aims each expanded piece (crests, score rows, clock) at its slot in the hidden compact
 * bar: sets --mx/--my (centre delta) and --ms (scale) so CSS can interpolate with --gh-p.
 * Measured once per layout change (not per scroll) with --gh-p briefly forced to 0, so the
 * rects are the untransformed layout; both are relative to the same .ghx-inner. Pieces with
 * no compact slot (the pregame dash) are marked to fade with the secondary text.
 */
function morphTargets(el: HTMLElement) {
  const vin = el.querySelector<HTMLElement>('.ghx-visual .ghx-inner')
  if (!vin) return
  const prev = el.style.getPropertyValue('--gh-p')
  el.style.setProperty('--gh-p', '0')
  try {
    const vb0 = vin.getBoundingClientRect()
    // Back button stays put: centre the compact row on it.
    const bk = vin.querySelector('.ghx-top .ghx-back')?.getBoundingClientRect()
    void bk; void vb0 // stickyhdr-2026-11-27: the scorebug row starts at the bar top, so there is no --gh-ctop offset any more
    const fs = (n: Element | null) => n ? parseFloat(getComputedStyle(n).fontSize) || 0 : 0
    vin.querySelectorAll<HTMLElement>('.ghx-expanded [data-m]').forEach(node => {
      const k = node.dataset.m!
      const tgtEl = vin.querySelector<HTMLElement>(`.ghx-compact [data-m="${k}"]`)
      const src = node.getBoundingClientRect()
      if (!tgtEl || !src.height) { node.dataset.fade = '1'; return }
      delete node.dataset.fade
      const t = tgtEl.getBoundingClientRect()
      const dx = (t.left + t.width / 2) - (src.left + src.width / 2)
      const dy = (t.top + t.height / 2) - (src.top + src.height / 2)
      const text = k !== 'ac' && k !== 'hc'
      const sc = text ? fs(tgtEl.querySelector('.num') ?? tgtEl) / (fs(node.querySelector(k === 'ck' ? '.num' : '.ghx-score')) || 1) : t.height / src.height
      node.style.setProperty('--mx', `${dx.toFixed(1)}px`)
      node.style.setProperty('--my', `${dy.toFixed(1)}px`)
      node.style.setProperty('--ms', `${Math.max(0.3, Math.min(1.2, sc || 1)).toFixed(3)}`)
    })
  } finally {
    el.style.setProperty('--gh-p', prev || '0')
  }
}

export function gameBackTo(g: HubGame, sport: Sport) {
  const day = dateParam(ymdOf(new Date(g.start)), ymdOf(new Date()))
  return `/scores?sport=${sport}${day && !isFootball(sport) ? `&date=${day}` : ''}`
}

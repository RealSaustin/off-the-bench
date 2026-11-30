import { useEffect, useMemo, useRef, useState } from 'react'
import { ReminderButton, TeamAlertNote } from './Alerts'
import Court, { COURT_H, COURT_VB, COURT_W, HOOP_L, HOOP_R } from '../components/Court'
import Field, { FIELD_VB, MID_Y } from '../nfl/components/Field'
import type { GameDetail, HubGame, Play, Side, Sport } from './espn'
import { periodLabel, isFootball } from './espn'
import { applyFieldSituation, courtXY, displayCourtXY, driveAtPlay, flightKind, FT_SPOT, hoopsKind, incompleteAim, incompleteTarget, kickYardsFromText, statedThrowX, penaltyLabel, possessionOf, recentLocatedShots, type SideKey } from './viz'
import { Crest, reducedMotion } from './ui'
import { DownReadout, LastPlayCard, Segmented } from './LivePlayParts'
import { chartShots, driveOf, driveLine, filterShots, NO_SHOT_FILTER, periodsOf, shooters, type ShotFilter } from './espnStyle'
import { espnImg } from './data'
import { FieldStage, Billboard, PinFace, pct, pinPhoto, preloadPhotos, useTilt } from '../nfl/components/FieldStage'
import { FieldTurfWeather, FieldWeather } from './FieldWeather'
import { fieldEffectOf } from './weather'
import { nflBallPeople, nflFinalText, nflHeadline, type FieldPerson } from './playFeed'
import {
  celebrateKindOf, endzoneFlashX, gameWinnerPlayId, isFieldGoal, isSafety, isTouchdown,
  scoringSideOf, type CelebrateKind,
} from './celebrate'
import { CourtFly, CourtPlayOverlay, FieldFly, FieldPlayOverlay, type FieldMotion, type FieldStageName } from './Play3D'
import { FLY_EASE, flyMs } from './play3d'

const col = (c: string | undefined, d: string) => (c && c !== '#000000' && c !== '#ffffff' ? c : d)
/** Team colors that stay visible on the dark UI and on the court */
function colors(g: HubGame) { return { home: col(g.home.color, '#0090e8'), away: col(g.away.color, '#c4c0b6') } }

const KIND_LABEL: Record<ReturnType<typeof hoopsKind>, string> = { shot: 'Shot', ft: 'Free throw', rebound: 'Rebound', turnover: 'Turnover', foul: 'Foul', timeout: 'Timeout', sub: 'Substitution', other: 'Play' }
const COURT_ASPECT = `${COURT_VB.w} / ${COURT_VB.h}`
/** The live page puts the away team on the left, as the header does, so court x is mirrored */
const mx = (x: number) => COURT_W - x

/** Made shots are a team color dot in a white ring, misses a white cross */
function Mark({ x, y, made, color, big }: { x: number; y: number; made: boolean; color: string; big?: boolean }) {
  const r = big ? 17 : 8
  return made ? (
    <g data-mark="made">
      {big && <circle cx={x} cy={y} r={r} fill="none" stroke="#fff" strokeWidth={3} className="shot-ring" style={{ transformOrigin: `${x}px ${y}px` }} />}
      <circle cx={x} cy={y} r={r} fill={color} stroke="#fff" strokeWidth={big ? 3.6 : 2.2} className={big ? 'shot-pop' : ''} style={{ transformOrigin: `${x}px ${y}px` }} />
    </g>
  ) : (
    <g data-mark="miss" stroke="#fff" strokeWidth={big ? 5 : 3.2} strokeLinecap="round" className={big ? 'shot-pop' : ''} style={{ transformOrigin: `${x}px ${y}px` }} opacity={big ? 1 : 0.9}>
      <path d={`M${x - r} ${y - r} L${x + r} ${y + r} M${x + r} ${y - r} L${x - r} ${y + r}`} stroke="#1a1208" strokeWidth={big ? 8 : 5.4} strokeOpacity={0.35} />
      <path d={`M${x - r} ${y - r} L${x + r} ${y + r} M${x + r} ${y - r} L${x - r} ${y + r}`} />
    </g>
  )
}

/** A few words for the last basketball play, as Gametime does for football */
function hoopsHeadline(p: Play): string {
  const k = hoopsKind(p), t = p.text.toLowerCase()
  if (k === 'shot') {
    const what = p.value === 3 || /three point/.test(t) ? '3-pointer' : /dunk/.test(t) ? 'dunk' : /layup/.test(t) ? 'layup' : /hook/.test(t) ? 'hook shot' : 'jumper'
    const ft = /(\d+)-foot/.exec(t)
    return `${p.scoring ? 'Made' : 'Missed'} ${ft && what !== 'dunk' && what !== 'layup' ? `${ft[1]}-ft ` : ''}${what}`
  }
  if (k === 'ft') return p.scoring ? 'Free throw made' : 'Free throw missed'
  if (k === 'rebound') return /offensive/.test(t) ? 'Offensive rebound' : 'Rebound'
  return KIND_LABEL[k]
}

type FocusProps = { focusId?: string | null; animKey?: number; /** Play celebration (TD/GW); off on final open to avoid spoilers */ celebrate?: boolean }

function ConfettiBurst({ colors }: { colors: string[] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const parent = canvas.parentElement
    if (!parent) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    let w = 0, h = 0, raf = 0, alive = true
    const resize = () => {
      w = parent.clientWidth; h = parent.clientHeight
      canvas.width = Math.max(1, Math.floor(w * dpr))
      canvas.height = Math.max(1, Math.floor(h * dpr))
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`
    }
    resize()
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const palette = colors.filter(Boolean)
    type Bit = { x: number; y: number; vx: number; vy: number; rot: number; vr: number; w: number; h: number; color: string; shape: 0 | 1 }
    const bits: Bit[] = Array.from({ length: 56 }, () => {
      const angle = (Math.random() - 0.5) * Math.PI * 1.15
      const speed = 2.2 + Math.random() * 4.4
      return {
        x: w * (0.28 + Math.random() * 0.44),
        y: h * (0.22 + Math.random() * 0.2),
        vx: Math.sin(angle) * speed,
        vy: -Math.cos(angle) * speed * 0.55 - 1.2 - Math.random() * 2.2,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.35,
        w: 4 + Math.random() * 5,
        h: 6 + Math.random() * 8,
        color: palette[Math.floor(Math.random() * palette.length)] ?? '#0090e8',
        shape: Math.random() > 0.55 ? 1 : 0,
      }
    })
    const t0 = performance.now()
    let last = t0
    const tick = (now: number) => {
      if (!alive) return
      if (document.hidden) { last = now; raf = requestAnimationFrame(tick); return }
      const t = (now - t0) / 1000
      const k = Math.min(48, now - last) / (1000 / 60) // tuned at 60Hz; scale by real dt
      last = now
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const fade = t < 1.6 ? 1 : Math.max(0, 1 - (t - 1.6) / 0.7)
      for (const b of bits) {
        b.vy += 0.18 * k
        b.vx *= 0.995 ** k
        b.x += b.vx * k
        b.y += b.vy * k
        b.rot += b.vr * k
        ctx.save()
        ctx.translate(b.x, b.y)
        ctx.rotate(b.rot)
        ctx.globalAlpha = fade
        ctx.fillStyle = b.color
        if (b.shape) {
          ctx.beginPath()
          ctx.ellipse(0, 0, b.w * 0.55, b.h * 0.35, 0, 0, Math.PI * 2)
          ctx.fill()
        } else {
          ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h)
        }
        ctx.restore()
      }
      if (t < 2.3 && fade > 0) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    const onResize = () => resize()
    window.addEventListener('resize', onResize)
    return () => { alive = false; cancelAnimationFrame(raf); window.removeEventListener('resize', onResize) }
  }, [colors])
  return <canvas ref={ref} className="celebrate-confetti-canvas" data-testid="celebrate-confetti" aria-hidden />
}

/** Short, non-blocking celebration over the court/field (TD, game winner, buzzer). White wordmark + confetti. */
function CelebrateOverlay({ kind, colors, label, quiet, delay = 0, place = 'bottom' }: { kind: CelebrateKind; colors: string[]; label?: string; quiet: boolean
  /** Wait for the ball to land before the word and confetti */
  delay?: number
  /** Which band of the stage holds the word: away from the pin's headshot */
  place?: 'top' | 'bottom' }) {
  const palette = useMemo(() => {
    const out = [...colors, '#0090e8', '#ffffff']
    return Array.from(new Set(out.map(c => c.toLowerCase())))
  }, [colors])
  const [on, setOn] = useState(delay <= 0)
  useEffect(() => {
    if (delay <= 0) { setOn(true); return }
    setOn(false)
    const t = setTimeout(() => setOn(true), delay)
    return () => clearTimeout(t)
  }, [delay])
  if (quiet || !on) return null
  const word = kind === 'td' ? 'TOUCHDOWN' : kind === 'pick6' ? 'PICK SIX' : kind === 'gw' ? 'GAME WINNER' : kind === 'buzzer' ? 'BUZZER' : kind === 'fg' ? 'FIELD GOAL' : ''
  return (
    <div className={`celebrate celebrate-${kind} celebrate-at-${place}`} data-testid="celebrate" data-kind={kind} data-place={place} aria-hidden>
      <ConfettiBurst colors={palette} />
      <div className="celebrate-word">{word}</div>
      {label && <div className="celebrate-sub">{label}</div>}
    </div>
  )
}

/** Live court for NBA and college, Gametime style, with per-play animation when the focused play changes */
export function LiveCourt({ d, sport, compact = false, focusId, animKey = 0, celebrate = false }: { d: GameDetail; sport: Sport; compact?: boolean } & FocusProps) {
  const g = d.game!
  const c = colors(g)
  const tilt = useTilt()
  const quiet = reducedMotion()
  const [view, setView] = useState<'last' | 'chart'>('last')
  const [sf, setSf] = useState<ShotFilter>(NO_SHOT_FILTER)
  const team = sf.team
  const setTeam = (t: 'both' | SideKey) => setSf(f => ({ ...f, team: t, player: 'all' }))
  // Shot chart lays the court flat (top-down) so markers read true; the swap animates only after the first toggle
  const [swapped, setSwapped] = useState(false)
  const [replay, setReplay] = useState(0)
  const pickView = (v: 'last' | 'chart') => { if (v !== view) { setSwapped(true); setView(v) } }
  // The page auto-focuses the newest play; only a tap on an older play counts as a pinned focus
  const pinFocus = focusId && focusId !== d.plays[0]?.id ? focusId : null
  const focus = useMemo(() => (focusId ? d.plays.find(p => p.id === focusId) : undefined) ?? d.plays[0], [d.plays, focusId])
  const last = focus ?? d.plays[0]
  const lastShot = useMemo(() => {
    if (!last) return undefined
    if (last.shooting && last.team && (last.spot || hoopsKind(last) === 'ft')) return last
    return d.plays.find(p => p.shooting && p.team && (p.spot || hoopsKind(p) === 'ft') && (!pinFocus || p.id === pinFocus))
  }, [last, d.plays, pinFocus])
  const shots = useMemo(() => chartShots(d.plays), [d.plays])
  const shown = useMemo(() => filterShots(shots, sf), [shots, sf])
  const shotPeriods = useMemo(() => periodsOf(shots), [shots])
  const shotPlayers = useMemo(() => shooters(shots, d.roster, sf.team), [shots, d.roster, sf.team])
  const trail = useMemo(() => recentLocatedShots(d.plays, 8), [d.plays])
  const gwId = useMemo(() => g.state === 'post' ? gameWinnerPlayId(d.plays, sport, g.home.score ?? 0, g.away.score ?? 0) : null, [d.plays, sport, g.home.score, g.away.score, g.state])
  const [phase, setPhase] = useState<'pre' | 'pass' | 'shot' | 'done'>('done')
  // warm the headshots of the latest shooters so a new pin opens on the photo, not a blank circle
  useEffect(() => {
    // after the new play has painted, off the animation's first frames
    const t = setTimeout(() => preloadPhotos(d.plays.slice(0, 16).map(p => (p.athleteId ? d.roster[p.athleteId]?.headshot : undefined)).map(h => (h ? pinPhoto(h) : undefined))), 1600)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.plays[0]?.id, d.roster])
  const lastKind = last ? hoopsKind(last) : undefined
  // flight time from the shot distance (ESPN's shot spot, in feet); the ball and the points tag share it
  const shotMs = lastKind === 'ft' ? flyMs('ft', 0) : flyMs('shot', last?.spot ? Math.hypot(last.spot.out, last.spot.across) : 15)
  const hasAssist = !!last && lastKind === 'shot' && last.scoring && !!last.assistId
  useEffect(() => {
    if (!last || quiet || view === 'chart') { setPhase('done'); return }
    const k = hoopsKind(last)
    if (!(k === 'shot' || k === 'ft' || k === 'rebound' || k === 'turnover')) { setPhase('done'); return }
    let dead = false
    const timers: ReturnType<typeof setTimeout>[] = [], rafs: number[] = []
    const later = (ms: number, f: () => void) => { timers.push(setTimeout(() => { if (!dead) f() }, ms)) }
    setPhase(hasAssist ? 'pass' : 'pre')
    // start on a quiet frame after the new play paints
    rafs.push(requestAnimationFrame(() => { rafs.push(requestAnimationFrame(() => {
      if (dead) return
      later(hasAssist ? 400 : 0, () => { setPhase('shot'); later(shotMs + 60, () => setPhase('done')) })
    })) }))
    return () => { dead = true; timers.forEach(clearTimeout); rafs.forEach(cancelAnimationFrame) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last?.id, animKey, replay, quiet, view, shotMs, hasAssist])
  if (!last) {
    return (
      <div className="gt-field overflow-hidden" data-testid="live-court" data-view="last">
        {!compact && (
          <div className="gt-toggles flex items-center gap-1.5 px-2 pb-1 sm:px-4">
            <div role="group" aria-label="Court view" className="ml-auto flex gap-1">
              <button aria-pressed="true" className="pill" disabled>Last shot</button>
              <button aria-pressed="false" className="pill" disabled data-testid="shot-chart-toggle">Shot chart</button>
            </div>
          </div>
        )}
        <div className="relative gt-stage-pad">
          <FieldStage tilt={tilt} aspect={COURT_ASPECT} kind="wood" vb={COURT_VB} ends={[HOOP_L.x, HOOP_R.x]} endY={250} testId="court-stage" posts>
            <Court homeAbbr={g.home.abbr} awayAbbr={g.away.abbr} homeColor={c.home} awayColor={c.away} homeLogo={espnImg(g.home.logo, 80)} awayLogo={espnImg(g.away.logo, 80)} swap stretch={tilt ? STRETCH : 1} />
          </FieldStage>
        </div>
      </div>
    )
  }
  const show = lastShot
  const kind = hoopsKind(last)
  const shownXY = show && show.team ? displayCourtXY(show.spot ?? FT_SPOT, show.team) : kind === 'rebound' && last.team ? displayCourtXY(last.spot ?? { out: 8, across: (Math.abs(last.seq * 7) % 17) - 8 }, last.team) : null
  const spot = shownXY ? { x: shownXY.x, y: shownXY.y } : null
  const isFocusShot = !!show && show.id === last.id
  const hoop = shownXY?.hoop ?? (last.team ? displayCourtXY(FT_SPOT, last.team).hoop : null)
  const shooter = show?.athleteId ? d.roster[show.athleteId] : last.athleteId ? d.roster[last.athleteId] : undefined
  const tally = (s: SideKey) => { const x = filterShots(shots, { ...sf, team: s, player: 'all', result: 'all' }); return `${x.filter(p => p.scoring).length}/${x.length}` }
  const chart = view === 'chart' && !compact
  const lastTeam = last.team ? g[last.team] : undefined
  const poss = possessionOf(g.situation, last)
  const flash = last.scoring && (last.value === 3 || /touchdown|dunk/i.test(last.text))
  const celeKind = celebrate ? celebrateKindOf(last, sport, gwId) : null
  const celeColor = (last.team ? c[last.team] : undefined) ?? '#0090e8'
  const pinAt = spot && !chart ? pct(spot.x, spot.y, COURT_VB) : undefined
  // assist: a spot a bit toward half court from the shooter
  const passFrom = spot && hoop ? { x: spot.x + (COURT_W / 2 - spot.x) * 0.35, y: spot.y + (spot.y < 250 ? 40 : -40) } : null
  const animId = `${last.id}-${animKey}-${replay}`
  return (
    <div className="gt-field overflow-hidden" data-testid="live-court" data-view={chart ? 'chart' : 'last'} data-anim={phase} data-play={last.id}>
      {!compact && (
        <div className="gt-toggles flex items-center gap-1.5 px-2 pb-1 sm:px-4">
          <div role="group" aria-label="Court view" className="ml-auto flex gap-1">
            <button aria-pressed={view === 'last'} className="pill" onClick={() => pickView('last')}>Last shot</button>
            <button aria-pressed={view === 'chart'} className="pill" onClick={() => pickView('chart')} data-testid="shot-chart-toggle">Shot chart</button>
          </div>
        </div>
      )}
      <div className={`relative gt-stage-pad ${swapped && !quiet && tilt ? (chart ? 'court-flatten' : 'court-retilt') : ''}`} key={chart ? 'flat' : 'tilt'}>
        <FieldStage tilt={tilt && !chart} aspect={COURT_ASPECT} kind="wood" vb={COURT_VB} ends={[HOOP_L.x, HOOP_R.x]} endY={250} testId="court-stage" posts={!chart}
          stand={pinAt && shooter && <Billboard at={pinAt} glide="none" testId="pin-anchor"><PinFace key={show?.id ?? last.id} name={shooter.short} photo={pinPhoto(shooter.headshot)} jersey={shooter.headshot ? undefined : shooter.jersey} color={c[show?.team ?? last.team!]} /></Billboard>}
          overlay={!chart && spot && hoop && show && isFocusShot ? cam => (
            <CourtPlayOverlay
              key={animId}
              cam={cam}
              from={spot}
              hoop={hoop}
              made={show.scoring}
              kind={kind}
              pinAt={pinAt && shooter ? spot : undefined}
              trails={trail.filter(p => p.id !== show?.id && p.team && p.spot).map(p => {
                const s = displayCourtXY(p.spot!, p.team!)
                return { x: s.x, y: s.y, made: !!p.scoring, color: c[p.team!], id: p.id }
              })}
            />
          ) : undefined}
          fly={!chart && spot && hoop && show && isFocusShot ? cam => (
            <CourtFly cam={cam} from={spot} hoop={hoop} made={show.scoring} kind={kind} flying={phase === 'shot'} done={phase === 'done'} quiet={quiet} ms={shotMs}
              runKey={animId} pinAt={pinAt && shooter ? spot : undefined}
              label={show.scoring ? (kind === 'ft' ? '+1' : /\b(3-pt|3 pt|three)/i.test(show.text) ? '+3' : '+2') : undefined} />
          ) : undefined}>
          <Court homeAbbr={g.home.abbr} awayAbbr={g.away.abbr} homeColor={c.home} awayColor={c.away} homeLogo={espnImg(g.home.logo, 80)} awayLogo={espnImg(g.away.logo, 80)} swap stretch={tilt && !chart ? STRETCH : 1}>
            {!chart && poss && (
              <rect x={poss === 'home' ? COURT_W / 2 : 0} y={0} width={COURT_W / 2} height={COURT_H} fill={c[poss]} className="poss-glow" data-testid="poss-glow" data-side={poss} />
            )}
            {chart && shown.map(p => { const s = courtXY(p.spot!, p.team!); return <Mark key={p.id} x={mx(s.x)} y={s.y} made={p.scoring} color={c[p.team!]} /> })}
          </Court>
        </FieldStage>
        {celeKind && <CelebrateOverlay key={`c-${animId}`} kind={celeKind} colors={[c.home, c.away]} quiet={quiet} delay={quiet ? 0 : 32 + (hasAssist ? 400 : 0) + shotMs} place={spot && spot.y > COURT_H / 2 ? 'top' : 'bottom'} />}
      </div>
      {chart ? (
        <div className="flex flex-wrap items-center gap-2 px-2 py-2.5 text-[12px] sm:px-4" data-testid="shot-chart">
          {(['both', 'away', 'home'] as const).map(t => <button key={t} aria-pressed={team === t} className="pill flex items-center gap-1.5" onClick={() => setTeam(t)}>{t === 'both' ? 'Both' : <><Crest side={g[t]} size={16} />{g[t].abbr} <span className="num text-mute">{tally(t)}</span></>}</button>)}
          <span className="ml-auto text-[11px] text-mute">● made · ✕ missed</span>
          <div className="flex w-full flex-wrap items-center gap-1.5" data-testid="shot-filters">
            <select className="sel" value={String(sf.period)} onChange={e => setSf(f => ({ ...f, period: e.target.value === 'all' ? 'all' : Number(e.target.value) }))} aria-label="Period" data-testid="shot-filter-period">
              <option value="all">All periods</option>{shotPeriods.map(k => <option key={k} value={k}>{periodLabel(sport, k)}</option>)}
            </select>
            <Segmented value={sf.result} onChange={r => setSf(f => ({ ...f, result: r }))} label="Made or missed" testId="shot-filter-result" items={[{ id: 'all', label: 'All' }, { id: 'made', label: 'Made' }, { id: 'missed', label: 'Missed' }]} />
            <select className="sel min-w-0 max-w-[150px]" value={sf.player} onChange={e => setSf(f => ({ ...f, player: e.target.value }))} aria-label="Player" data-testid="shot-filter-player">
              <option value="all">All players</option>{shotPlayers.map(p => <option key={p.id} value={p.id}>{p.short} ({p.n})</option>)}
            </select>
            <span className="num ml-auto text-[11px] text-mute" data-testid="shot-filter-count">{sf.result === 'all' ? `${shown.filter(p => p.scoring).length}/${shown.length} made` : `${shown.length} ${sf.result}`}</span>
          </div>
        </div>
      ) : (<>
        <div className="px-2 pb-1 sm:px-4" data-testid="court-caption">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
          {(() => { const cap = !pinFocus && show && !isFocusShot ? show : last; const ct = cap.team ? g[cap.team] : undefined; return <LastPlayCard d={d} sport={sport} play={cap} team={ct} label={hoopsType(cap)} clock={`${periodLabel(sport, cap.period)} ${cap.clock}`} flash={cap === last && flash} tag={cap === last ? (pinFocus ? 'Replay' : 'Last play') : 'Last shot'} winHome={!pinFocus && g.state === 'in' ? (d.winProb.at(-1) ?? g.situation?.homeWinPct) : undefined} /> })()}
            </div>
            <button type="button" className="pill shrink-0 mt-1" data-testid="replay-last" onClick={() => setReplay(n => n + 1)} aria-label="Replay last play">Replay</button>
          </div>
        </div>
        <div className="px-2 sm:px-4 gt-court-extra">
          {!pinFocus && show && !isFocusShot && <div className="mx-1 mb-1 flex items-start gap-2 rounded-[10px] bg-white/[.04] px-2.5 py-1.5 text-[12.5px] leading-snug text-[#9aa0a6]" data-testid="court-minor"><span className="shrink-0 font-bold uppercase tracking-[.06em] text-[#71767b]">Now</span><span className="line-clamp-2 min-w-0">{lastTeam && <span className="font-semibold text-soft">{lastTeam.abbr} </span>}<span className="num">({periodLabel(sport, last.period)} {last.clock})</span> {last.text}</span></div>}
          {pinFocus && !isFocusShot && show && show.id !== last.id && <div className="px-1 pb-1 text-[12.5px] text-[#71767b]" data-testid="court-note">Pin shows the last shot: {shooter?.short ?? 'shot'} {show.scoring ? 'made' : 'missed'}</div>}
        </div>
      </>)}
    </div>
  )
}

/** Before tip off: the empty court, then the arena and the start time */
export function PreCourt({ d }: { d: GameDetail }) {
  const g = d.game!
  const c = colors(g)
  const tilt = useTilt()
  return (
    <div className="gt-field overflow-hidden" data-testid="pre-court">
      <div className="relative gt-stage-pad">
        <FieldStage tilt={tilt} aspect={COURT_ASPECT} kind="wood" vb={COURT_VB} ends={[HOOP_L.x, HOOP_R.x]} endY={250}>
          <Court homeAbbr={g.home.abbr} awayAbbr={g.away.abbr} homeColor={c.home} awayColor={c.away} homeLogo={espnImg(g.home.logo, 80)} awayLogo={espnImg(g.away.logo, 80)} swap stretch={tilt ? STRETCH : 1} />
        </FieldStage>
      </div>
      <div className="px-1 pb-1 pt-1 sm:px-3"><VenueCard g={g} /></div>
    </div>
  )
}

// ---------------- football ----------------

const NO_SNAP = /timeout|end (of )?(period|quarter|half|game)|two-minute|end quarter/i
const FIELD_ASPECT = `${FIELD_VB.w} / ${FIELD_VB.h}`
/** Gametime colors: blue line of scrimmage, yellow line to gain */
export const LOS_BLUE = '#f4f4ee'
export const LTG_YELLOW = '#f2cd2f'
/** Numbers and the midfield mark are drawn taller so they read upright on the tilted stage */
export const STRETCH = 2.2

/** The newest snap (skips timeouts and period ends) */
export function lastSnap(plays: Play[]): Play | undefined { return plays.find(p => !NO_SNAP.test(`${p.type} ${p.text}`)) }
const isTurnover = (p: Pick<Play, 'type' | 'text'>) => /intercept/i.test(`${p.type} ${p.text}`) || (/fumble/i.test(`${p.type} ${p.text}`) && /recovered by/i.test(p.text) && /fumble/i.test(p.type))

/** Compact highlighted latest-play card: team crest (when known), short label + LAST PLAY tag, one-line description */
export function LastPlayStrip({ team, label, text, clock, flash, tag = 'Last play', id }: { team?: Side; label: string; text: string; clock?: string; flash?: boolean; tag?: string; id?: string }) {
  return (
    <div key={id} className={`lp-in flex min-w-0 items-center gap-2.5 rounded-[12px] bg-white/[.04] px-2.5 py-2 ${flash ? 'lp-flash' : ''}`} data-testid="last-play" data-flash={flash ? '1' : '0'}>
      {team ? <Crest side={team} size={26} /> : <span className="h-[26px] w-[26px] shrink-0" />}
      <div className="min-w-0 flex-1 leading-tight">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate text-[14px] font-extrabold uppercase tracking-[.01em] text-white sm:text-[15px]" data-testid="last-play-label">{label}</span>
          <span className="shrink-0 text-[10.5px] font-semibold uppercase tracking-[.08em] text-[#71767b]" data-testid="last-play-tag">{tag}</span>
        </div>
        <div className="mt-0.5 line-clamp-1 text-[12.5px] text-[#9aa0a6] sm:text-[13px]" data-testid="last-play-text">{clock && <span className="num">({clock}) </span>}{text}</div>
      </div>
    </div>
  )
}

/** Gametime style play type for the hoops caption: 2-POINTER, 3-POINTER, FREE THROW, else the short headline */
function hoopsType(p: Play): string {
  const k = hoopsKind(p)
  const miss = / misses /i.test(p.text)
  if (k === 'ft') return `${miss ? 'Missed ' : ''}Free throw`
  if (k === 'shot') return `${miss ? 'Missed ' : ''}${/three point/i.test(`${p.type} ${p.text}`) || p.value === 3 ? '3-pointer' : '2-pointer'}`
  return hoopsHeadline(p)
}

/** A pin for one player: headshot when the roster has one, else the jersey number or initials in team color */
function pinOf(p: FieldPerson | undefined, color: string) {
  if (!p) return null
  return <PinFace name={p.short} photo={pinPhoto(p.headshot)} jersey={p.headshot ? undefined : p.jersey} color={color} />
}


/** Broadcast-style strip of the current drive, built only from ESPN start/end yards. */
function driveLabel(abbr: string, v: NonNullable<GameDetail['drive']>): string {
  const n = v.segs.length
  const yds = Math.round((v.ballX - v.startX) * (v.offense === 'home' ? 1 : -1))
  if (n === 0) return `${abbr} drive`
  const y = `${yds} yd${Math.abs(yds) === 1 ? '' : 's'}`
  return `${abbr} drive · ${n} play${n === 1 ? '' : 's'}, ${y}`
}

/** Thin 0–100 yard bar, same orientation as the field (away left, home right). One color: the current offense. */
function DriveChart({ v, swap, color, abbr, down, espn }: { v: NonNullable<GameDetail['drive']>; swap: boolean; color: string; abbr: string; down?: string; espn?: NonNullable<GameDetail['drives']>[number] }) {
  const fx = (x: number) => (swap ? 100 - x : x)
  const start = fx(v.startX)
  const ball = fx(v.ballX)
  const first = v.hideFirst || v.firstX == null ? undefined : fx(v.firstX)
  const fillX = Math.min(start, ball)
  const fillW = Math.max(0.6, Math.abs(ball - start))
  // ESPN's drive line when the summary has it (plays, yards and time elapsed), else the count from the spots
  const label = espn && driveLine(espn) ? `${abbr} drive · ${driveLine(espn)}` : driveLabel(abbr, v)
  return (
    <div className="drive-chart" data-testid="drive-chart" data-red-zone={v.redZone ? '1' : '0'} data-offense={v.offense} aria-label={label}>
      <div className="drive-chart-label" data-testid="drive-chart-label"><span>{label}</span>{down && <span className={`drive-chart-down num${v.redZone ? ' is-rz' : ''}`} data-testid="field-down">{down}</span>}</div>
      <svg viewBox="0 0 100 12" preserveAspectRatio="none" className="drive-chart-svg" aria-hidden>
        <rect x="0" y="5" width="100" height="2" rx="1" fill="rgba(255,255,255,.10)" />
        <rect x={fillX} y="5" width={fillW} height="2" rx="1" fill={color} fillOpacity={0.9} data-testid="drive-chart-span" />
        {Math.abs(start - ball) > 1.2 && <line x1={start} y1="3.1" x2={start} y2="8.9" stroke="#f4f4ee" strokeWidth="0.7" strokeLinecap="round" data-testid="drive-chart-start" />}
        {v.segs.map((s, i) => {
          const x = fx(s.to)
          return <circle key={i} cx={x} cy="6" r="0.7" fill="rgba(255,255,255,.7)" data-testid="drive-chart-tick" data-kind={s.kind} />
        })}
        {first != null && <line x1={first} y1="2.2" x2={first} y2="9.8" stroke="#f2e14c" strokeWidth="0.85" strokeLinecap="round" data-testid="drive-chart-first" />}
        <circle cx={ball} cy="6" r="1.35" fill="#f4f4ee" stroke="#1a1208" strokeWidth="0.35" data-testid="drive-chart-ball" />
      </svg>
    </div>
  )
}

/**
 * Live field for NFL/CFB, Gametime style, with pass/run/kick animation for the focused play.
 */
export function LiveField({ d, focusId, animKey = 0, celebrate = false }: { d: GameDetail; compact?: boolean } & FocusProps) {
  const g = d.game!
  const c = colors(g)
  const tilt = useTilt()
  const quiet = reducedMotion()
  const focus = useMemo(() => {
    const f = focusId ? d.plays.find(p => p.id === focusId) : undefined
    // A final opened on its END GAME row: show the last scoring play on the field instead of an empty field
    if (f && NO_SNAP.test(`${f.type} ${f.text}`)) return (g.state === 'post' ? d.plays.find(p => p.scoring) : undefined) ?? lastSnap(d.plays)
    return f ?? lastSnap(d.plays)
  }, [d.plays, focusId, g.state])
  const finalRecap = g.state === 'post' && !!focusId && focusId === d.plays[0]?.id && !!focus && focus.id !== focusId
  const last = focus
  const people = useMemo(() => (last ? nflBallPeople(last, d.roster) : {}), [last, d.roster])
  const field = last?.field
  const live = g.state === 'in'
  const scrubbing = !!focusId && focusId !== d.plays[0]?.id
  const latest = lastSnap(d.plays)
  const v = (scrubbing && last
    ? driveAtPlay(d.plays, last.id)
    : applyFieldSituation(
      d.drive,
      live ? g.situation : undefined,
      latest && { type: latest.type, text: latest.text, team: latest.team, field: latest.field },
      g.home.abbr,
      g.away.abbr,
    )) ?? d.drive
  const lastSeg = field ?? v?.segs.at(-1)
  // ESPN's own drive line ("7 plays, 79 yards, 3:11") for the drive on the field
  const dinfo = scrubbing && last ? driveOf(d.drives, last.id) : (d.drives?.find(x => x.current) ?? (latest ? driveOf(d.drives, latest.id) : undefined))
  const passFirst = !!(people.passer && people.carrier && lastSeg && lastSeg.kind !== 'kick' && (lastSeg.kind === 'pass' || lastSeg.kind === 'score'))
  const gwId = useMemo(() => g.state === 'post' ? gameWinnerPlayId(d.plays, g.sport, g.home.score ?? 0, g.away.score ?? 0) : null, [d.plays, g.sport, g.home.score, g.away.score, g.state])
  // where the play starts and ends (field x, home goal line = 0)
  const fromX = field?.from ?? (lastSeg && 'from' in lastSeg ? lastSeg.from : v?.ballX ?? 50)
  const toX = field?.to ?? (lastSeg && 'to' in lastSeg ? lastSeg.to : v?.ballX ?? 50)
  const fKind = field?.kind ?? lastSeg?.kind
  const motion: FieldMotion = last
    ? (flightKind(last.type, last.text) === 'kick' || field?.fieldGoal ? 'kick' : flightKind(last.type, last.text) === 'pass' ? 'pass' : 'run')
    : (fKind === 'kick' || field?.fieldGoal ? 'kick' : fKind === 'pass' || fKind === 'incomplete' ? 'pass' : 'run')
  const catchX = motion === 'pass' && field?.catchX != null && Math.abs(field.catchX - toX) > 1.25 ? field.catchX : undefined
  // one timing for the ball and the pin, from the distance covered
  const airMs = motion === 'run' ? 0 : flyMs(motion === 'kick' ? 'kick' : 'pass', (catchX ?? toX) - fromX)
  const runMs = motion === 'run' ? flyMs('run', toX - fromX) : catchX != null ? flyMs('yac', toX - catchX) : 0
  const [stage, setStage] = useState<FieldStageName>('done')
  // warm the headshots of the latest ball carriers and passers so a new pin opens on the photo
  useEffect(() => {
    const t = setTimeout(() => preloadPhotos(d.plays.slice(0, 10).flatMap(p => { const pp = nflBallPeople(p, d.roster); return [pp.passer, pp.carrier] }).map(x => (x?.headshot ? pinPhoto(x.headshot) : undefined))), 1600)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.plays[0]?.id, d.roster])
  const [replay, setReplay] = useState(0)
  useEffect(() => {
    if (!last || quiet) { setStage('done'); return }
    let dead = false
    const timers: ReturnType<typeof setTimeout>[] = []
    const rafs: number[] = []
    const later = (ms: number, f: () => void) => { timers.push(setTimeout(() => { if (!dead) f() }, ms)) }
    // two frames: the new play paints at its start spot first, then the flight starts on a quiet frame
    const nextFrames = (f: () => void) => { rafs.push(requestAnimationFrame(() => { rafs.push(requestAnimationFrame(() => { if (!dead) f() })) })) }
    const runThenDone = () => { setStage('run'); later(runMs, () => setStage('done')) }
    setStage('pre')
    nextFrames(() => {
      if (motion === 'run') { runThenDone(); return }
      // a pass holds a beat on the passer before the throw
      later(motion === 'pass' ? 140 : 0, () => {
        setStage('flight')
        later(airMs, () => {
          if (runMs > 0) { setStage('catch'); nextFrames(runThenDone) } else setStage('done')
        })
      })
    })
    return () => { dead = true; timers.forEach(clearTimeout); rafs.forEach(cancelAnimationFrame) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last?.id, last?.type, last?.text, animKey, replay, quiet, motion, airMs, runMs])
  if (!v && !field) {
    // Reserve the field box before a drive or snap exists so the feed does not jump.
    return (
      <div className="gt-field overflow-hidden" data-testid="live-field">
        <div className="relative gt-stage-pad">
          <FieldStage tilt={tilt} aspect={FIELD_ASPECT} testId="field-stage" weather={<FieldWeather effect={fieldEffectOf(g.weather)} />} turfWeather={<FieldTurfWeather effect={fieldEffectOf(g.weather)} />}>
            <Field homeAbbr={g.home.abbr} awayAbbr={g.away.abbr} homeColor={c.home} awayColor={c.away} homeLogo={espnImg(g.home.logo, 80)} awayLogo={espnImg(g.away.logo, 80)} homeName={g.home.short} awayName={g.away.short} swap stretch={tilt ? STRETCH : 1} flatPosts={!tilt} />
          </FieldStage>
        </div>
      </div>
    )
  }
  // field x is 0 at the home goal line; the page draws away on the left, so flip
  const fx = (x: number) => 100 - x
  const off = (v?.offense === 'home' ? g.home : g.away) ?? (last?.team ? g[last.team] : g.home)
  // the pin ends where the play ended (ESPN's end spot), not where a lagging situation or drive still puts the ball
  const restX = toX
  // The pin (placement unchanged: the passer at the snap, the ball carrier where the ball is): during a throw the passer stays put,
  // the receiver shows at the catch, and on runs, yards after the catch and kicks the pin glides with the ball on the same timing.
  const st: FieldStageName = quiet ? 'done' : stage
  const throwing = motion === 'pass' && (st === 'pre' || st === 'flight')
  const who = throwing ? people.passer : st === 'pre' && motion !== 'pass' ? people.carrier : people.carrier
  const pinField = st === 'pre' || throwing ? fromX : st === 'catch' ? (catchX ?? toX) : st === 'done' ? restX : toX
  const ballX = fx(pinField)
  const glide: 'none' | { ms: number; easing: string } | undefined =
    st === 'pre' || st === 'catch' || throwing ? 'none'
      : st === 'run' ? { ms: runMs, easing: catchX != null ? FLY_EASE.yac : FLY_EASE.run }
        : st === 'flight' && motion === 'kick' ? { ms: airMs, easing: FLY_EASE.kick }
          : motion === 'pass' && st === 'done' && restX === toX ? 'none' : undefined
  const whoColor = who?.side ? c[who.side] : c[v?.offense ?? last?.team ?? 'home']
  const scoredSide = last ? scoringSideOf(last, d.plays) : undefined
  const lastTeam = (scoredSide ? g[scoredSide] : undefined) ?? (last?.team ? g[last.team] : off)
  const flash = !!last && ((last.scoring && /touchdown/i.test(`${last.type} ${last.text}`)) || isTurnover(last))
  const celeKind = celebrate && last ? celebrateKindOf(last, g.sport, gwId) : null
  const celeColor = (scoredSide ? c[scoredSide] : undefined) ?? c[v?.offense ?? last?.team ?? 'home']
  // Endzone the scoring team attacks (swap: away left / home right). Safety lights their own.
  const ezKind = last && isSafety(last) ? 'own' as const : 'attack' as const
  const ezX = scoredSide && last && (isTouchdown(last) || isFieldGoal(last) || isSafety(last)) ? endzoneFlashX(scoredSide, ezKind) : null
  const pinAt = pct(Math.max(-11, Math.min(111, ballX)), MID_Y)
  const kind = fKind
  const path = last?.field
  const showPath = lastSeg != null || field != null
  const animId = `${last?.id ?? 'x'}-${animKey}-${replay}`
  const midY = MID_Y
  // an incomplete pass with ESPN's direction words gets a rough dashed aim; a flag on the play keeps the penalty look
  const incT = last && path?.kind === 'incomplete' && !last.penalty ? incompleteTarget(last.type, last.text) : null
  const incSpot = incT ? statedThrowX(last!.text, g.home.abbr, g.away.abbr, { home: [g.home.short, g.home.name].filter((x): x is string => !!x), away: [g.away.short, g.away.name].filter((x): x is string => !!x) }) : null
  const inc = incT && path ? { ...incompleteAim(path.from, path.attackGoal, incT, midY, incSpot), label: incT.receiver ? `Inc. to ${incT.receiver}` : 'Inc.' } : undefined
  // the celebration waits for the ball to land
  const landMs = quiet ? 0 : 32 + (motion === 'pass' ? 140 : 0) + airMs + (runMs ? runMs + 32 : 0)
  const yardsLabel = (() => {
    if (!path) return null
    if (path.touchdown) return { text: 'TD', tone: 'td' as const }
    if (path.fieldGoal) return { text: last?.scoring ? 'FG' : 'NO GOOD', tone: last?.scoring ? 'td' as const : 'loss' as const }
    if (path.kind === 'incomplete') return { text: 'INC', tone: 'loss' as const }
    if (path.kind === 'kick') {
      const yds = last ? kickYardsFromText(last.type, last.text) : null
      if (yds == null) return null
      return { text: `${yds} yd`, tone: 'gain' as const }
    }
    // the number and its sign are ESPN's (statYardage or the play text), never worked out from the screen direction
    const y = Math.round(path.gain !== undefined && path.kind !== 'turnover' ? path.gain : path.yards)
    const signed = y > 0 ? `+${y}` : `${y}`
    if (path.firstDown) return { text: `1ST ${signed}`, tone: 'fd' as const }
    return { text: signed, tone: y < 0 ? 'loss' as const : 'gain' as const }
  })()
  const showEz = ezX !== null && !quiet && (celebrate || live) && (isTouchdown(last!) || isFieldGoal(last!) || isSafety(last!))
  return (
    <div className="gt-field overflow-hidden" data-testid="live-field" data-ball={(scrubbing ? (v?.snapX ?? fromX) : (live ? (v?.ballX ?? toX) : toX)).toFixed(0)} data-red-zone={v?.redZone ? '1' : '0'} data-snap={v?.snapX != null ? v.snapX.toFixed(0) : undefined} data-anim={stage} data-play={last?.id} data-ez={ezX === null ? undefined : ezX < 50 ? 'left' : 'right'} data-scored={scoredSide ?? ''}>
      <div className="relative gt-stage-pad">
        <FieldStage tilt={tilt} aspect={FIELD_ASPECT} testId="field-stage"
          weather={<FieldWeather effect={fieldEffectOf(g.weather)} />} turfWeather={<FieldTurfWeather effect={fieldEffectOf(g.weather)} />}
          stand={who && <Billboard at={pinAt} className="fs-glide" glide={glide} testId="pin-anchor"><span key={`${who.short}-${st === 'catch' ? 'c' : ''}`} className={st === 'catch' || (motion === 'pass' && st === 'done') ? 'fs-pin-pop' : undefined}>{pinOf(who, whoColor)}</span></Billboard>}
          fly={cam => (
            <FieldFly cam={cam} fx={fx} fromX={fromX} toX={toX} catchX={catchX} midY={midY} motion={motion} stage={st} airMs={airMs} runMs={runMs}
              quiet={quiet} animId={animId} pinX={who ? ballX : undefined} tag={yardsLabel} showPath={showPath}
              tagDelay={!quiet && glide === undefined && Math.abs(restX - toX) > 0.5 ? 900 : 0}
              flag={last?.penalty ? { x: last.penalty.spotX ?? fromX, label: penaltyLabel(last.penalty), declined: last.penalty.status === 'declined' } : undefined} inc={inc} />
          )}
          overlay={cam => (
            <FieldPlayOverlay
              cam={cam}
              fx={fx}
              fromX={fromX}
              toX={toX}
              midY={midY}
              kind={kind}
              motion={motion}
              showPath={showPath}
              pinX={who ? ballX : undefined}
              touchdown={path?.touchdown}
              segs={v?.segs}
              firstX={v && !v.hideFirst ? v.firstX : undefined}
              losX={v && !v.hideFirst ? (scrubbing ? (v.snapX ?? fromX) : (v.ballX ?? toX)) : (scrubbing ? fromX : undefined)}
              redZone={v?.redZone ? (v.offense === 'home' ? { x0: 80, x1: 100 } : { x0: 0, x1: 20 }) : undefined}
              ez={showEz && ezX !== null ? { x: ezX, color: celeColor, side: scoredSide } : undefined}
              color={c[v?.offense ?? last?.team ?? 'home']}
              animId={animId}
              dir={path?.dir ?? (toX === fromX ? 0 : toX > fromX ? 1 : -1)}
              catchX={catchX}
              inc={inc}
            />
          )}>
          <Field homeAbbr={g.home.abbr} awayAbbr={g.away.abbr} homeColor={c.home} awayColor={c.away} homeLogo={espnImg(g.home.logo, 80)} awayLogo={espnImg(g.away.logo, 80)} homeName={g.home.short} awayName={g.away.short} swap stretch={tilt ? STRETCH : 1} flatPosts={!tilt} />
        </FieldStage>
        {celeKind && <CelebrateOverlay key={`c-${animId}`} kind={celeKind} colors={[c.home, c.away]} quiet={quiet} delay={landMs} place="bottom" />}
      </div>
      {v && (
        <DriveChart v={v} swap color={c[v.offense]} abbr={(v.offense === 'home' ? g.home.abbr : g.away.abbr)}
          espn={dinfo && dinfo.side === v.offense ? dinfo : undefined} />
      )}
      {(scrubbing ? last?.spotText : live ? g.situation?.downDistance : undefined) && (
        <div className="px-2 sm:px-4"><DownReadout text={scrubbing ? last?.spotText : g.situation?.downDistance} redZone={scrubbing ? !!v?.redZone : !!(g.situation?.redZone ?? v?.redZone)} /></div>
      )}
      {last && (
        <div className="px-2 pb-1 sm:px-4 gt-caption">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <LastPlayCard d={d} sport={g.sport} play={last} team={lastTeam} label={nflHeadline(last)} clock={`${periodLabel(g.sport, last.period)} ${last.clock}`} flash={flash} tag={finalRecap ? 'Final score' : scrubbing ? 'Replay' : 'Last play'}
                winHome={!scrubbing && live ? (d.winProb.at(-1) ?? g.situation?.homeWinPct) : undefined} />
            </div>
            <button type="button" className="pill shrink-0 mt-1" data-testid="replay-last" onClick={() => setReplay(n => n + 1)} aria-label="Replay last play">Replay</button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Gametime venue card: bell, the stadium, the day and time, and a reminder */
function VenueCard({ g }: { g: HubGame }) {
  const when = new Date(g.start)
  const day = when.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
  const time = when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-2xl bg-white/[.06] px-4 py-3" data-testid="venue-card">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden className="shrink-0 text-bone"><path d="M12 2.5a6.5 6.5 0 0 0-6.5 6.5v4.2L3.6 16.4c-.4.7.1 1.6.9 1.6h15c.8 0 1.3-.9.9-1.6l-1.9-3.2V9A6.5 6.5 0 0 0 12 2.5zM9.4 19.5a2.7 2.7 0 0 0 5.2 0z" /></svg>
      <div className="min-w-0 flex-1 leading-tight">
        <div className="truncate text-[15.5px] font-semibold text-bone" data-testid="pre-venue">{g.venue ?? 'Venue to be announced'}</div>
        <div className="num mt-0.5 truncate text-[13.5px] text-[#8b9096]" data-testid="pre-kick-time">{day} · {time}</div>
        <TeamAlertNote g={g} />
      </div>
      <ReminderButton g={g} />
    </div>
  )
}

/** Before kickoff: the empty field, then the stadium and the start time */
export function PreField({ d }: { d: GameDetail }) {
  const g = d.game!
  const c = colors(g)
  const tilt = useTilt()
  return (
    <div className="gt-field overflow-hidden" data-testid="pre-field">
      <div className="relative gt-stage-pad">
        <FieldStage tilt={tilt} aspect={FIELD_ASPECT}>
          <Field homeAbbr={g.home.abbr} awayAbbr={g.away.abbr} homeColor={c.home} awayColor={c.away} homeLogo={espnImg(g.home.logo, 80)} awayLogo={espnImg(g.away.logo, 80)} homeName={g.home.short} awayName={g.away.short} swap stretch={tilt ? STRETCH : 1} flatPosts={!tilt} />
        </FieldStage>
      </div>
      <div className="px-1 pb-1 pt-1 sm:px-3"><VenueCard g={g} /></div>
    </div>
  )
}

/** The right live visual for a game detail; focusId picks which play to animate (feed tap or auto on new plays) */
export function LiveVisual({ d, sport, compact, focusId, animKey, celebrate }: { d: GameDetail | undefined; sport: Sport; compact?: boolean; focusId?: string | null; animKey?: number; celebrate?: boolean }) {
  if (!d?.game) {
    return (
      <div className="gt-field overflow-hidden" data-testid="live-court" aria-hidden>
        <div className="gt-toggles" />
        <div className="relative gt-stage-pad"><div className="fs fs-wood fs-3d" style={{ minHeight: 128 }} /></div>
      </div>
    )
  }
  if (d.game.state === 'pre') return compact ? null : isFootball(sport) ? <PreField d={d} /> : <PreCourt d={d} />
  return isFootball(sport) ? <LiveField d={d} compact={compact} focusId={focusId} animKey={animKey} celebrate={celebrate} /> : <LiveCourt d={d} sport={sport} compact={compact} focusId={focusId} animKey={animKey} celebrate={celebrate} />
}

/** Scrub / replay controls for finals: play through major plays without spoilers beyond the selected one */
export function PlayScrub({ plays, focusId, onSelect, sport }: { plays: Play[]; focusId?: string | null; onSelect(id: string, replay?: boolean): void; sport: Sport }) {
  const snaps = useMemo(() => {
    const list = plays.filter(p => isFootball(sport) ? !NO_SNAP.test(`${p.type} ${p.text}`) : (p.scoring || p.shooting || /rebound|turnover/i.test(`${p.type} ${p.text}`)))
    return list
  }, [plays, sport])
  if (snaps.length < 2) return null
  const found = snaps.findIndex(p => p.id === focusId)
  // End-of-game / clock plays sit outside the scrub list; treat them as "after" the newest snap
  const cur = found < 0 ? -1 : found
  return (
    <div className="flex items-center gap-2 px-1" data-testid="play-scrub" data-focus={focusId ?? ''}>
      <button className="pill" disabled={cur >= snaps.length - 1} onClick={() => onSelect(snaps[Math.min(snaps.length - 1, Math.max(0, cur) + 1)].id)} aria-label="Earlier play">Earlier</button>
      <button className="pill" data-testid="replay-play" onClick={() => onSelect((found >= 0 ? snaps[found].id : snaps[0].id), true)} aria-label="Replay this play">Replay</button>
      <button className="pill" disabled={cur <= 0 && found >= 0} onClick={() => onSelect(snaps[Math.max(0, cur < 0 ? 0 : cur - 1)].id)} aria-label="Later play">Later</button>
      <span className="ml-auto text-[11px] text-mute">{found < 0 ? snaps.length : snaps.length - cur}/{snaps.length}</span>
    </div>
  )
}


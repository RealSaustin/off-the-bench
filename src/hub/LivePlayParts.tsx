/**
 * Gamecast-style live parts (Nov 26 2026): last play card v2, Down and Ball on readout,
 * Game Flow, the drive and shot replay bar, the on court strip, feed filters and chips.
 * Everything drawn here is an ESPN value (text, spots, scores, win chance, box score). No player positions are drawn.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { isFootball, periodLabel, splitDownDistance, type GameDetail, type HubGame, type Play, type Side, type Sport } from './espn'
import { Crest } from './ui'
import { hoopsKind } from './viz'
import { elapsed, hoopsHeadline, nflFinalText, nflHeadline } from './playFeed'
import { pairTints } from './recap'
import { onCourtOf } from './onCourt'
import {
  driveLine, feedModeLabel, FEED_MODES, gameFlow, hoopsReplaySteps, involvedPlayers, periodsOf, replayDrives, replaySteps, stepMs, wpFor,
  type FeedMode, type InvolvedPlayer, type WpMoveT,
} from './espnStyle'

type SideKey = 'home' | 'away'
const sideOf = (g: HubGame, s: SideKey): Side => (s === 'home' ? g.home : g.away)

/** Small round ESPN headshot (combiner thumb), initials when there is no photo */
export function Head({ src, name, size = 18 }: { src?: string; name: string; size?: number }) {
  const [bad, setBad] = useState(false)
  const m = src ? /^https:\/\/a\.espncdn\.com(\/i\/[^?]+)$/.exec(src) : null
  const url = m ? `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${size * 3}&h=${Math.round(size * 2.2)}` : src
  return (
    <span className="lp2-head" style={{ width: size, height: size }}>
      {url && !bad ? <img src={url} alt="" loading="lazy" onError={() => setBad(true)} /> : <span className="lp2-ini">{name.split(/[ .]/).filter(Boolean).map(x => x[0]).slice(0, 2).join('')}</span>}
    </span>
  )
}

/** Win chance chip: the favored side and its chance, from ESPN's in-game number */
export function WinChip({ g, home, testId = 'win-chip' }: { g: HubGame; home?: number; testId?: string }) {
  const w = wpFor(home)
  if (!w) return null
  const s = sideOf(g, w.side)
  return <span className="lp2-win num" data-testid={testId} aria-label={`${s.abbr} ${w.pct} percent to win`}><Crest side={s} size={11} />{s.abbr} {w.pct}%</span>
}

/** Win chance move on one play, for the side it helped: "DET +12%" */
export function WpDeltaChip({ g, move }: { g: HubGame; move: WpMoveT | null }) {
  if (!move || move.delta == null || Math.abs(move.delta) < 1) return null
  const up = move.delta > 0
  const s = sideOf(g, up ? move.side : move.side === 'home' ? 'away' : 'home')
  return <span className="gf-wp num" data-testid="feed-wp-delta">{s.abbr} +{Math.abs(move.delta)}% win</span>
}

/** The spot line under a play: ESPN's down, distance and ball spot at the snap (football), or the shot distance (basketball) */
export function spotLine(p: Play, sport: Sport): string {
  if (isFootball(sport)) return p.spotText ?? p.down ?? ''
  if (p.spot && hoopsKind(p) === 'shot') return `${Math.round(Math.hypot(p.spot.out, p.spot.across))} ft`
  return ''
}

/** Players ESPN ties to the play, with a short box score line each */
export function PlayerChips({ list }: { list: InvolvedPlayer[] }) {
  if (!list.length) return null
  return (
    <div className="lp2-players" data-testid="last-play-players">
      {list.map(p => (
        <span key={p.id} className="lp2-player" data-testid="last-play-player">
          <Head src={p.headshot} name={p.short} />
          <span className="lp2-pn">{p.short}</span>
          {p.line && <span className="lp2-pl num">{p.line}</span>}
        </span>
      ))}
    </div>
  )
}

/** Last play card v2: headline, the full ESPN text (never cut), the spot line, win chance after the play, and who was involved */
export function LastPlayCard({ d, sport, play, team, label, tag, flash, clock, winHome, right }: {
  d: GameDetail; sport: Sport; play: Play; team?: Side; label: string; tag: string; flash?: boolean; clock?: string; winHome?: number; right?: ReactNode
}) {
  const g = d.game!
  const players = useMemo(() => involvedPlayers(d, play, sport), [d.roster, d.box, d.game?.situation?.lastPlayId, play])
  const text = isFootball(sport) ? nflFinalText(play.text) : play.text
  const spot = spotLine(play, sport)
  const win = play.homeWinPct ?? winHome
  return (
    <div key={play.id} className={`lp-in lp2 ${flash ? 'lp-flash' : ''}`} data-testid="last-play" data-flash={flash ? '1' : '0'} data-play={play.id}>
      <div className="lp2-top">
        {team ? <Crest side={team} size={20} /> : null}
        <div className="min-w-0 flex-1 leading-tight">
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className="lp2-label truncate font-extrabold uppercase tracking-[.01em] text-white" data-testid="last-play-label">{label}</span>
            <span className="lp2-tag shrink-0 font-semibold uppercase tracking-[.08em] text-[#71767b]" data-testid="last-play-tag">{tag}</span>
          </div>
        </div>
        {right}
      </div>
      <div className="lp2-text" data-testid="last-play-text">{clock && <span className="num text-[#71767b]">({clock}) </span>}{text}</div>
      {(spot || wpFor(win)) && (
        <div className="lp2-meta">
          {spot ? <span className="lp2-spot num" data-testid="last-play-spot">{spot}{isFootball(sport) && typeof play.yards === 'number' && play.field && play.field.kind !== 'kick' ? <span className="text-[#71767b]"> · {play.yards > 0 ? '+' : ''}{play.yards} yds</span> : null}</span> : <span />}
          <WinChip g={g} home={win} />
        </div>
      )}
      <PlayerChips list={players} />
    </div>
  )
}

/** ESPN's Down and Ball on readout, red when the offense is inside the 20 */
export function DownReadout({ text, redZone, testId = 'down-readout' }: { text?: string; redZone?: boolean; testId?: string }) {
  const sd = splitDownDistance(text)
  if (!sd?.down) return null
  return (
    <div className={`dr ${redZone ? 'is-rz' : ''}`} data-testid={testId} data-red-zone={redZone ? '1' : '0'}>
      <span className="dr-k">Down</span><b className="num" data-testid="field-down">{sd.down}</b>
      {sd.spot && <><span className="dr-k">Ball on</span><b className="num">{sd.spot}</b></>}
      {redZone && <span className="dr-rz">Red zone</span>}
    </div>
  )
}

// ---------- game flow ----------

export function GameFlowChart({ plays, g, sport }: { plays: Play[]; g: HubGame; sport: Sport }) {
  const f = useMemo(() => gameFlow(plays, sport), [plays, sport])
  const [at, setAt] = useState<number | null>(null)
  const box = useRef<SVGSVGElement>(null)
  if (!f || f.pts.length < 3) return <div className="px-1 py-8 text-center text-[12.5px] text-mute" data-testid="flow-empty">Game flow fills in after the first score.</div>
  const W = 1000, H = 220
  const top = Math.max(1, ...f.pts.map(p => Math.max(p.home, p.away)))
  const X = (t: number) => (t / Math.max(1, f.total)) * W, Y = (v: number) => H - (v / top) * (H - 8)
  const stepPath = (k: 'home' | 'away') => f.pts.map((p, i) => i === 0 ? `M0,${Y(0)}` : `H${X(p.t).toFixed(1)}V${Y(p[k]).toFixed(1)}`).join('') + `H${X(f.total).toFixed(1)}`
  const { home: hc, away: ac } = pairTints(g)
  const cur = at !== null ? f.pts[at] : f.pts.at(-1)!
  // each period starts where the one before it ends on the game clock
  const marks = periodsOf(plays).slice(1).map(k => ({ k, t: elapsed(sport, k - 1, '0:00') })).filter(m => m.t < f.total).map(m => ({ k: m.k, x: X(m.t) }))
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const r = box.current?.getBoundingClientRect()
    if (!r?.width) return
    const t = ((e.clientX - r.left) / r.width) * f.total
    let i = 0
    for (let k = 0; k < f.pts.length; k++) if (f.pts[k].t <= t) i = k
    setAt(i)
  }
  return (
    <div data-testid="flow-chart">
      <div className="mb-1.5 flex items-center gap-3 text-[11.5px] text-mute num" data-testid="flow-readout">
        <span>{at !== null ? `${periodLabel(sport, cur.period)} · ` : ''}{g.away.abbr} <b className="text-bone">{cur.away}</b>, {g.home.abbr} <b className="text-bone">{cur.home}</b></span>
        <span className="ml-auto" data-testid="flow-lead-changes">{f.leadChanges} lead change{f.leadChanges === 1 ? '' : 's'} · {f.ties} tie{f.ties === 1 ? '' : 's'}</span>
      </div>
      <svg ref={box} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-[150px] w-full touch-none sm:h-[180px]" role="img" aria-label="Score through the game"
        onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
        {marks.map(m => <line key={m.k} x1={m.x} x2={m.x} y1="0" y2={H} stroke="rgba(255,255,255,.07)" vectorEffect="non-scaling-stroke" />)}
        <path d={stepPath('away')} fill="none" stroke={ac} strokeWidth="2.4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        <path d={stepPath('home')} fill="none" stroke={hc} strokeWidth="2.4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {at !== null && <line x1={X(cur.t)} x2={X(cur.t)} y1="0" y2={H} stroke="rgba(255,255,255,.5)" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="relative mt-1 h-[14px] text-[10px] font-bold text-[#6f7378]">
        {marks.map(m => <span key={m.k} className="absolute -translate-x-1/2" style={{ left: `${(m.x / W) * 100}%` }}>{periodLabel(sport, m.k)}</span>)}
      </div>
      <div className="mt-1 flex justify-between text-[11px] font-bold">
        <span style={{ color: ac }}>{g.away.abbr} biggest lead {f.maxLead.away}</span><span style={{ color: hc }}>{g.home.abbr} biggest lead {f.maxLead.home}</span>
      </div>
    </div>
  )
}

/** Two way switch, ESPN style: Win probability | Game flow */
export function Segmented<T extends string>({ value, onChange, items, label, testId }: { value: T; onChange(v: T): void; items: { id: T; label: string }[]; label: string; testId?: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label} data-testid={testId}>
      {items.map(i => <button key={i.id} type="button" role="radio" aria-checked={value === i.id} className="seg-btn" onClick={() => onChange(i.id)} data-testid={`${testId ?? 'seg'}-${i.id}`}>{i.label}</button>)}
    </div>
  )
}

// ---------- replay ----------

/**
 * Replay a drive (football) or the shots of a period (basketball) on the field or court, one real ESPN play at a time.
 * Each step focuses that play, so the stage animates the ball from ESPN's start spot to its end spot; nothing else moves.
 */
/** ESPN keeps the last drive as "current" through a break; call it in progress only while play is on */
export const driveLive = (g: HubGame) => g.state === 'in' && !/halftime|end of|final/i.test(`${g.shortDetail ?? ''} ${g.detail ?? ''}`)

export function ReplayBar({ d, sport, focusId, onSelect, onExit, onActive }: {
  d: GameDetail; sport: Sport; focusId: string | null; onSelect(id: string): void; onExit(): void; onActive?(on: boolean): void
}) {
  const g = d.game!
  const fb = isFootball(sport)
  const [on, setOn] = useState(false)
  const drives = useMemo(() => (fb ? replayDrives(d.plays, d.drives) : []), [fb, d.plays, d.drives])
  const periods = useMemo(() => (fb ? [] : periodsOf(hoopsReplaySteps(d.plays, undefined, sport))), [fb, d.plays, sport])
  const defDrive = drives.find(x => x.current)?.id ?? drives[0]?.id ?? ''
  const [pick, setPick] = useState<string>('')
  const key = pick || (fb ? defDrive : String(periods.at(-1) ?? ''))
  const drive = fb ? drives.find(x => x.id === key) : undefined
  const steps = useMemo(() => (fb ? replaySteps(d.plays, drive) : hoopsReplaySteps(d.plays, key ? Number(key) : undefined, sport)), [fb, d.plays, drive, key, sport])
  const [i, setI] = useState(0)
  const [playing, setPlaying] = useState(false)
  const step = steps[Math.min(i, steps.length - 1)]
  useEffect(() => { onActive?.(on) }, [on])
  // start a new drive at its first snap
  useEffect(() => { setI(0) }, [key])
  // show the step on the stage
  useEffect(() => { if (on && step) onSelect(step.id) }, [on, step?.id])
  // auto advance after the ball lands and a beat to read
  useEffect(() => {
    if (!on || !playing || !step) return
    if (i >= steps.length - 1) { const t = setTimeout(() => setPlaying(false), stepMs(step)); return () => clearTimeout(t) }
    const t = setTimeout(() => setI(x => Math.min(steps.length - 1, x + 1)), stepMs(step))
    return () => clearTimeout(t)
  }, [on, playing, i, steps, step])
  // the page moved focus elsewhere (a feed tap, back to live): stop the replay
  useEffect(() => { if (on && focusId && step && focusId !== step.id && !steps.some(s => s.id === focusId)) { setPlaying(false); setOn(false) } }, [focusId])
  if (!(fb ? drives.length : periods.length)) return null
  if (!on) {
    return (
      <button type="button" className="pill rp-open self-start" data-testid="replay-mode" onClick={() => { setOn(true); setPlaying(true) }}>
        <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M7 4v16l13-8z" /></svg>{fb ? 'Replay a drive' : 'Replay the shots'}
      </button>
    )
  }
  const exit = () => { setPlaying(false); setOn(false); setPick(''); onExit() }
  const teamOf = (s?: SideKey) => (s ? sideOf(g, s) : undefined)
  const dTeam = teamOf(drive?.side)
  const optLabel = (x: typeof drives[number]) => `${periodLabel(sport, d.plays.find(p => p.id === x.playIds[0])?.period ?? 0)} · ${teamOf(x.side)?.abbr ?? ''} ${x.current && driveLive(g) ? 'In progress' : x.result ?? (x.current ? 'Latest drive' : '')}${x.description ? `, ${x.description}` : ''}`
  return (
    <div className="rp" data-testid="replay-bar" data-step={step?.id ?? ''} data-i={i} data-n={steps.length} data-playing={playing ? '1' : '0'}>
      <div className="rp-top">
        <span className="rp-tag">Replay</span>
        <select className="rp-pick" value={key} onChange={e => { setPick(e.target.value); setPlaying(true) }} aria-label={fb ? 'Pick a drive' : 'Pick a period'} data-testid="replay-pick">
          {fb ? drives.map(x => <option key={x.id} value={x.id}>{optLabel(x)}</option>) : periods.map(k => <option key={k} value={k}>{periodLabel(sport, k)} shots</option>)}
        </select>
        <button type="button" className="rp-x" onClick={exit} aria-label="Leave replay" data-testid="replay-exit">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      {fb && drive && (
        <div className="rp-sum" data-testid="replay-drive">
          {dTeam && <Crest side={dTeam} size={14} />}<b>{dTeam?.abbr}</b> {drive.current && driveLive(g) ? 'In progress' : drive.result ?? (drive.current ? 'Latest drive' : '')}
          {driveLine(drive) && <span className="text-mute"> · {driveLine(drive)}</span>}
          {drive.startText && <span className="text-mute"> · from {drive.startText}</span>}
        </div>
      )}
      {step && (
        <div className="rp-step" data-testid="replay-step">
          <div className="rp-dd num">
            {fb ? <span data-testid="replay-down">{step.spotText ?? step.down ?? (/kickoff/i.test(step.type) ? 'Kickoff' : /extra point|two point|2pt/i.test(`${step.type} ${step.text}`) ? 'Try' : '')}</span>
              : <span>{periodLabel(sport, step.period)} {step.clock}</span>}
            <span className="ml-auto text-mute">{g.away.abbr} {step.awayScore}, {g.home.abbr} {step.homeScore}</span>
          </div>
          <div className="rp-hd">{fb ? nflHeadline(step) : hoopsHeadline(step)}</div>
          <div className="rp-text">{fb ? nflFinalText(step.text) : step.text}</div>
        </div>
      )}
      <div className="rp-ctl">
        <button type="button" className="rp-b" disabled={i <= 0} onClick={() => { setPlaying(false); setI(x => Math.max(0, x - 1)) }} aria-label="Previous play" data-testid="replay-prev">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M6 5h2v14H6zM20 5v14L9 12z" /></svg>
        </button>
        <button type="button" className="rp-b rp-main" onClick={() => { if (i >= steps.length - 1 && !playing) setI(0); setPlaying(x => !x) }} aria-label={playing ? 'Pause' : 'Play'} data-testid="replay-play">
          {playing ? <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
            : <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M7 4v16l13-8z" /></svg>}
        </button>
        <button type="button" className="rp-b" disabled={i >= steps.length - 1} onClick={() => { setPlaying(false); setI(x => Math.min(steps.length - 1, x + 1)) }} aria-label="Next play" data-testid="replay-next">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M16 5h2v14h-2zM4 5v14l11-7z" /></svg>
        </button>
        <input type="range" className="rp-scrub" min={0} max={Math.max(0, steps.length - 1)} step={1} value={Math.min(i, steps.length - 1)} onChange={e => { setPlaying(false); setI(Number(e.target.value)) }} aria-label="Scrub through the plays" data-testid="replay-scrub" />
        <span className="rp-n num">{Math.min(i + 1, steps.length)}/{steps.length}</span>
      </div>
    </div>
  )
}

// ---------- basketball: on the court ----------

/** ESPN's live five per team, shown only when ESPN flags exactly five active players on both sides */
export function OnCourtStrip({ d }: { d: GameDetail }) {
  const g = d.game!
  const oc = useMemo(() => (g.state === 'in' ? onCourtOf(d) : null), [d.box, d.plays, d.roster, g.state])
  if (!oc || oc.awaySource !== 'active' || oc.homeSource !== 'active' || oc.away.length !== 5 || oc.home.length !== 5) return null
  const row = (s: SideKey) => (
    <div className="oc-row" key={s}>
      <Crest side={sideOf(g, s)} size={16} />
      {oc[s].map(p => <span key={p.id} className="oc-p" title={`${p.short} ${p.pts} PTS`}><Head src={p.headshot} name={p.short} size={26} /><span className="oc-n">{p.short.replace(/^\w\.\s?/, '')}</span><span className="oc-s num">{p.pts}</span></span>)}
    </div>
  )
  return <div className="oc" data-testid="on-court-strip"><div className="oc-label">On the court</div>{row('away')}{row('home')}</div>
}

// ---------- feed bits ----------

export function FeedModes({ mode, onMode, sport }: { mode: FeedMode; onMode(m: FeedMode): void; sport: Sport }) {
  return (
    <div className="seg" role="radiogroup" aria-label="Which plays" data-testid="feed-modes">
      {FEED_MODES.map(m => <button key={m} type="button" role="radio" aria-checked={mode === m} className="seg-btn" onClick={() => onMode(m)} data-testid={m === 'all' ? 'feed-all' : `feed-${m}`}>{feedModeLabel(m, sport)}</button>)}
    </div>
  )
}

/** Small half court with one ESPN shot spot (feed rows; only shots ESPN placed) */
export function MiniCourt({ p, color }: { p: Play; color: string }) {
  if (!p.spot) return null
  const x = 25 + p.spot.across, y = 5.25 + p.spot.out
  return (
    <svg viewBox="0 0 50 34" className="gf-court" data-testid="feed-mini-court" aria-label={`${Math.round(Math.hypot(p.spot.out, p.spot.across))} foot ${p.scoring ? 'make' : 'miss'}`}>
      <g fill="none" stroke="rgba(255,255,255,.22)" strokeWidth=".6">
        <rect x=".5" y=".5" width="49" height="33" rx="1" />
        <rect x="17" y=".5" width="16" height="18.5" />
        <path d="M3 .5 V14 A23.75 23.75 0 0 0 47 14 V.5" />
        <circle cx="25" cy="5.25" r=".9" stroke="#0090e8" />
      </g>
      {p.scoring ? <circle cx={x} cy={Math.min(32.5, y)} r="2.2" fill={color} stroke="#fff" strokeWidth=".6" />
        : <path d={`M${x - 1.8} ${Math.min(32.5, y) - 1.8} l3.6 3.6 m0 -3.6 l-3.6 3.6`} stroke="#fff" strokeWidth=".9" strokeLinecap="round" />}
    </svg>
  )
}

/** Jump to a period in a long basketball feed */
export function PeriodJumps({ periods, sport, onJump }: { periods: number[]; sport: Sport; onJump(k: number): void }) {
  if (periods.length < 2) return null
  return <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-1" data-testid="period-jumps">{periods.map(k => <button key={k} type="button" className="pill shrink-0" onClick={() => onJump(k)} data-testid={`jump-${k}`}>{periodLabel(sport, k)}</button>)}</div>
}

/** Game tab: broadcasts, Real-style head-to-head tug-of-war, flat shot chart, runs from real plays. */
import { useMemo, useState } from 'react'
import type { BoxTeam, GameDetail, HubGame, Play, Side, Sport } from './espn'
import { isFootball, periodLabel } from './espn'
import { Crest } from './ui'
import { scoreColor } from './scoreTile'
import Court, { COURT_VB, COURT_W } from '../components/Court'
import { FieldStage } from '../nfl/components/FieldStage'
import { courtXY, hoopsKind, type SideKey } from './viz'
import { LeadGraph, PeriodBox } from './GameParts'
import { espnImg } from './data'

// Re-export WpChart? It's in GameDetail currently. I'll keep period/lead/wp usage from GameParts
// WpChart is in GameDetail - don't import. Game tab in GameDetail will still render those.

const num = (v?: string) => {
  if (!v) return NaN
  const m = /^(\d+)[-/](\d+)$/.exec(v)
  if (m) return +m[1]
  if (/^\d+:\d+$/.test(v)) { const [a, b] = v.split(':'); return +a * 60 + +b }
  return Number.parseFloat(v)
}

function tot(t: BoxTeam, keys: string[]) {
  for (const k of keys) {
    const x = t.totals.find(s => s.abbr === k || s.label === k || s.label.toUpperCase() === k.toUpperCase())
    if (x?.value) return x.value
  }
}

/** Real-style rows we can fill from ESPN team totals. Skip any row we do not actually have. */
const HOOPS_H2H: { keys: string[]; label: string; low?: boolean }[] = [
  // Real video order first, then extra rows we actually have a source for
  { keys: ['BLK'], label: 'Blocks' },
  { keys: ['DR'], label: 'Defensive rebounds' },
  { keys: ['OR'], label: 'Offensive rebounds' },
  { keys: ['PIP'], label: 'Points-in-paint' },
  { keys: ['FBPs', 'FBP'], label: 'Fastbreak points' },
  { keys: ['STL'], label: 'Steals' },
  { keys: ['PF'], label: 'Personal fouls', low: true },
  { keys: ['FG%'], label: 'Field goal %' },
  { keys: ['3P%'], label: 'Three point %' },
  { keys: ['FT%'], label: 'Free throw %' },
  { keys: ['REB'], label: 'Rebounds' },
  { keys: ['AST'], label: 'Assists' },
  { keys: ['TO', 'ToTO'], label: 'Turnovers', low: true },
]
const FB_H2H: { keys: string[]; label: string; low?: boolean }[] = [
  { keys: ['Total Yards', 'Yards'], label: 'Total yards' },
  { keys: ['Passing'], label: 'Passing' },
  { keys: ['Rushing'], label: 'Rushing' },
  { keys: ['1st Downs', 'First Downs'], label: 'First downs' },
  { keys: ['Turnovers'], label: 'Turnovers', low: true },
  { keys: ['Possession', 'Time of Possession'], label: 'Possession' },
  { keys: ['3rd down efficiency', '3rd Down Conv.'], label: '3rd down' },
]

export function HeadToHeadReal({ g, box, sport }: { g: HubGame; box: BoxTeam[]; sport: Sport }) {
  const a = box.find(b => b.side === 'away'), h = box.find(b => b.side === 'home')
  if (!a || !h) return null
  const rows = (isFootball(sport) ? FB_H2H : HOOPS_H2H)
    .map(r => ({ ...r, av: tot(a, r.keys), hv: tot(h, r.keys) }))
    .filter(r => r.av != null && r.hv != null)
  if (!rows.length) return null
  const aCol = scoreColor(g.away.color) || '#c4c0b6'
  const hCol = scoreColor(g.home.color) || '#0090e8'
  return (
    <section className="h2r" data-testid="h2h">
      <div className="h2r-list">
        {rows.map(r => {
          const x = num(r.av), y = num(r.hv)
          const mx = Math.max(Math.abs(x), Math.abs(y), 1)
          const aWin = r.low ? x < y : x > y, hWin = r.low ? y < x : y > x
          const aW = Number.isFinite(x) ? (Math.abs(x) / mx) * 100 : 0
          const hW = Number.isFinite(y) ? (Math.abs(y) / mx) * 100 : 0
          return (
            <div key={r.label} className="h2r-row">
              <div className="h2r-nums">
                <span className={`h2r-v ${aWin ? 'is-lead' : ''}`}>{r.av}</span>
                <span className="h2r-l">{r.label}</span>
                <span className={`h2r-v ${hWin ? 'is-lead' : ''}`}>{r.hv}</span>
              </div>
              <div className="h2r-tug" aria-hidden>
                <div className="h2r-half h2r-left"><span className="gl-fill" style={{ width: `${aW}%`, background: aCol }} /></div>
                <div className="h2r-half h2r-right"><span className="gl-fill" style={{ width: `${hW}%`, background: hCol }} /></div>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

export function Broadcasts({ g }: { g: HubGame }) {
  if (!g.broadcast) return null
  const nets = g.broadcast.split(' · ').filter(Boolean)
  if (!nets.length) return null
  return (
    <section className="gb-cast" data-testid="broadcasts">
      <div className="gb-cast-h">Broadcasts</div>
      <div className="gb-cast-list">{nets.map(n => <span key={n} className="gb-cast-net">{n}</span>)}</div>
    </section>
  )
}

function ShotMark({ x, y, made, color }: { x: number; y: number; made: boolean; color: string }) {
  const r = 9
  return made ? (
    <g data-mark="made"><circle cx={x} cy={y} r={r} fill={color} stroke="#fff" strokeWidth={2.2} /></g>
  ) : (
    <g data-mark="miss" stroke="#fff" strokeWidth={3} strokeLinecap="round" opacity={0.92}>
      <rect x={x - r} y={y - r} width={r * 2} height={r * 2} fill="none" stroke={color} strokeWidth={2.4} />
    </g>
  )
}

/** Flat top-down full court with period and make/miss filters. Uses real shot spots only. */
export function GameShotChart({ d, g, sport }: { d: GameDetail; g: HubGame; sport: Sport }) {
  const reg = sport === 'cbb' ? 2 : 4
  const shots = useMemo(() => d.plays.filter(p => p.shooting && p.spot && p.team && hoopsKind(p) === 'shot'), [d.plays])
  const periods = useMemo(() => {
    const ps = [...new Set(shots.map(p => p.period))].sort((a, b) => a - b)
    return ps
  }, [shots])
  const [period, setPeriod] = useState<'all' | number>('all')
  const [show, setShow] = useState<{ makes: boolean; misses: boolean }>({ makes: true, misses: true })
  if (!shots.length || isFootball(sport)) return null
  const aCol = scoreColor(g.away.color) || '#c4c0b6'
  const hCol = scoreColor(g.home.color) || '#0090e8'
  const mx = (x: number) => COURT_W - x
  const shown = shots.filter(p => {
    if (period !== 'all' && p.period !== period) return false
    if (p.scoring && !show.makes) return false
    if (!p.scoring && !show.misses) return false
    return true
  })
  const pills: { id: 'all' | number; label: string }[] = [{ id: 'all', label: 'All' }, ...periods.map(p => ({
    id: p, label: p > reg ? (p - reg === 1 ? 'OT' : `${p - reg}OT`) : (sport === 'cbb' ? (p === 1 ? '1st' : '2nd') : `Q${p}`),
  }))]
  return (
    <section className="gsc" data-testid="game-shot-chart">
      <div className="gsc-h">Shot chart</div>
      <div className="gsc-court">
        <FieldStage tilt={false} aspect={`${COURT_VB.w} / ${COURT_VB.h}`} kind="wood" vb={COURT_VB} ends={[52, 888]} endY={250} testId="game-chart-stage" posts={false}>
          <Court homeAbbr={g.home.abbr} awayAbbr={g.away.abbr} homeColor={hCol} awayColor={aCol} homeLogo={espnImg(g.home.logo, 80)} awayLogo={espnImg(g.away.logo, 80)} swap stretch={1}>
            {shown.map(p => {
              const s = courtXY(p.spot!, p.team as SideKey)
              return <ShotMark key={p.id} x={mx(s.x)} y={s.y} made={p.scoring} color={p.team === 'home' ? hCol : aCol} />
            })}
          </Court>
        </FieldStage>
      </div>
      <div className="gsc-pills" role="group" aria-label="Period">
        {pills.map(p => (
          <button key={String(p.id)} className="gsc-pill" aria-pressed={period === p.id} onClick={() => setPeriod(p.id)}>{p.label}</button>
        ))}
      </div>
      <div className="gsc-pills" role="group" aria-label="Makes or misses">
        <button className="gsc-pill" aria-pressed={show.makes} onClick={() => setShow(s => ({ ...s, makes: s.makes && s.misses ? false : true }))}>Makes</button>
        <button className="gsc-pill" aria-pressed={show.misses} onClick={() => setShow(s => ({ ...s, misses: s.misses && s.makes ? false : true }))}>Misses</button>
      </div>
    </section>
  )
}

/** Scoring runs from real plays only: a stretch where one team outscores the other by a meaningful margin. */
export function RunsList({ plays, g, sport }: { plays: Play[]; g: HubGame; sport: Sport }) {
  const runs = useMemo(() => scoringRuns(plays, g, sport), [plays, g, sport])
  if (!runs.length) return null
  return (
    <section className="gruns" data-testid="runs">
      <div className="gruns-h">Runs</div>
      <ol className="gruns-list">
        {runs.map((r, i) => (
          <li key={i} className="gruns-row">
            <Crest side={r.team} size={22} />
            <div className="gruns-body">
              <div className="gruns-t">{r.team.abbr} {r.for}-{r.against} run</div>
              <div className="gruns-s">{r.when}</div>
            </div>
            <div className="gruns-score num">{r.away}-{r.home}</div>
          </li>
        ))}
      </ol>
    </section>
  )
}

function scoringRuns(plays: Play[], g: HubGame, sport: Sport) {
  const seq = [...plays].filter(p => p.scoring && p.team).sort((a, b) => a.seq - b.seq)
  if (seq.length < 3) return [] as { team: Side; for: number; against: number; when: string; away: number; home: number }[]
  const out: { team: Side; for: number; against: number; when: string; away: number; home: number }[] = []
  // Walk with a window: start a run when one side scores, extend while that side is outscoring, close when the other answers enough.
  let i = 0
  while (i < seq.length) {
    const start = i
    let a = 0, h = 0
    let j = i
    while (j < seq.length) {
      const p = seq[j]
      const v = p.value ?? 0
      if (p.team === 'away') a += v; else h += v
      j++
      const lead = a > h ? 'away' : h > a ? 'home' : null
      const margin = Math.abs(a - h)
      const pts = a + h
      // Close if the trailing side has just scored and the window is already a run, and extending would shrink a finished run
      if (j - start >= 2 && lead && margin >= 6 && pts >= 6) {
        // peek: if next score is by the trailer, close after this
        const next = seq[j]
        if (!next || next.team !== lead) {
          const team = lead === 'home' ? g.home : g.away
          const first = seq[start], last = seq[j - 1]
          const when = `${periodLabel(sport, first.period)} ${first.clock} – ${periodLabel(sport, last.period)} ${last.clock}`
          out.push({ team, for: lead === 'away' ? a : h, against: lead === 'away' ? h : a, when, away: last.awayScore, home: last.homeScore })
          i = j
          break
        }
      }
      if (j - start > 16) { i = start + 1; break }
      if (j === seq.length) {
        if (lead && Math.abs(a - h) >= 6 && a + h >= 6) {
          const team = lead === 'home' ? g.home : g.away
          const first = seq[start], last = seq[j - 1]
          const when = `${periodLabel(sport, first.period)} ${first.clock} – ${periodLabel(sport, last.period)} ${last.clock}`
          out.push({ team, for: lead === 'away' ? a : h, against: lead === 'away' ? h : a, when, away: last.awayScore, home: last.homeScore })
        }
        i = j
        break
      }
    }
    if (j === i && i === start) i++
  }
  // Keep the most meaningful, newest last, drop overlapping weaker ones
  const uniq: typeof out = []
  for (const r of out) {
    if (r.for - r.against < 6 && r.for < 8) continue
    if (uniq.some(u => u.when === r.when && u.team.abbr === r.team.abbr)) continue
    uniq.push(r)
  }
  return uniq.slice(-8)
}

export function GameTabBody({ d, g, sport, sim, extras, lead }: {
  d: GameDetail; g: HubGame; sport: Sport
  sim: { to: string; onSlate: boolean }
  extras?: React.ReactNode
  /** Shown first: win probability and our sim vs the final */
  lead?: React.ReactNode
}) {
  return (
    <div className="gtab space-y-8" data-testid="game-stats">
      {lead}
      <Broadcasts g={g} />
      <HeadToHeadReal g={g} box={d.box} sport={sport} />
      {!isFootball(sport) && <GameShotChart d={d} g={g} sport={sport} />}
      <RunsList plays={d.plays} g={g} sport={sport} />
      {g.state !== 'pre' && <PeriodBox g={g} plays={d.plays} sport={sport} />}
      {!isFootball(sport) && d.plays.length >= 6 && <LeadGraph g={g} plays={d.plays} />}
      {extras}
    </div>
  )
}

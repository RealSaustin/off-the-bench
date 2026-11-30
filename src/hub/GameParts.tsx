import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { periodLabel, isFootball, type BoxAthlete, type BoxGroup, type BoxTeam, type GameDetail as Detail, type HubGame, type Play, type Side, type Sport } from './espn'
import { Crest } from './ui'
import { StarButton } from './Star'
import { playerHref } from './teamData'
import type { ShotSpot } from './viz'
import { onCourtOf } from './onCourt'

/** Points per period, worked out from the play by play (score at the last play of each period). Null when there are no plays. */
export function periodScores(plays: Play[]): { period: number; away: number; home: number }[] | null {
  if (!plays.length) return null
  const end = new Map<number, Play>()
  for (const p of plays) { if (!p.period) continue; const c = end.get(p.period); if (!c || p.seq > c.seq) end.set(p.period, p) }
  const ps = [...end.keys()].sort((a, b) => a - b)
  let a0 = 0, h0 = 0
  return ps.map(k => { const p = end.get(k)!; const r = { period: k, away: p.awayScore - a0, home: p.homeScore - h0 }; a0 = p.awayScore; h0 = p.homeScore; return r })
}

/** Period box score: a row per team, a column per period, the total last */
export function PeriodBox({ g, plays, sport }: { g: HubGame; plays: Play[]; sport: Sport }) {
  const ps = useMemo(() => periodScores(plays), [plays])
  if (!ps || !ps.length) return null
  const reg = sport === 'cbb' ? 2 : 4
  const cols = ps.length < reg ? [...ps, ...Array.from({ length: reg - ps.length }, (_, i) => ({ period: ps.length + i + 1, away: NaN, home: NaN }))] : ps
  const row = (s: Side, k: 'away' | 'home') => (
    <tr>
      <td><span className="inline-flex items-center gap-2"><Crest side={s} size={20} /><span className="font-bold text-bone">{s.abbr}</span></span></td>
      {cols.map(c => <td key={c.period}>{Number.isFinite(c[k]) ? c[k] : '–'}</td>)}
      <td className="st-hi">{s.score ?? '–'}</td>
    </tr>
  )
  return (
    <section data-testid="period-box">
      <div className="sec-h">Scoring</div>
      <div className="st-wrap panel !rounded-[12px]">
        <table className="st w-full">
          <thead><tr><th />{cols.map(c => <th key={c.period}>{periodLabel(sport, c.period).replace(/ Quarter| Half/, '')}</th>)}<th>T</th></tr></thead>
          <tbody>{row(g.away, 'away')}{row(g.home, 'home')}</tbody>
        </table>
      </div>
    </section>
  )
}

/** Lead through the game: home lead above the line, away below, from the play by play */
export function LeadGraph({ g, plays }: { g: HubGame; plays: Play[] }) {
  const pts = useMemo(() => [...plays].sort((a, b) => a.seq - b.seq).map(p => p.homeScore - p.awayScore), [plays])
  if (pts.length < 6) return null
  const W = 600, H = 120, m = Math.max(5, ...pts.map(Math.abs))
  const step = Math.max(1, Math.floor(pts.length / 300))
  const s = pts.filter((_, i) => i % step === 0 || i === pts.length - 1)
  const y = (v: number) => H / 2 - (v / m) * (H / 2 - 4)
  const line = s.map((v, i) => `${((i / (s.length - 1)) * W).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const big = (side: 'home' | 'away') => Math.max(0, ...pts.map(v => (side === 'home' ? v : -v)))
  return (
    <section data-testid="lead-graph">
      <div className="sec-h">Lead tracker <small>Biggest lead {g.away.abbr} {big('away')} · {g.home.abbr} {big('home')}</small></div>
      <div className="panel !rounded-[12px] p-3">
        <div className="flex justify-between text-[11px] font-bold text-mute"><span>{g.home.abbr} ahead</span></div>
        <svg viewBox={`0 0 ${W} ${H}`} className="my-1 h-[120px] w-full" preserveAspectRatio="none" aria-label="Lead through the game">
          <defs>
            <clipPath id="lg-top"><rect x="0" y="0" width={W} height={H / 2} /></clipPath>
            <clipPath id="lg-bot"><rect x="0" y={H / 2} width={W} height={H / 2} /></clipPath>
          </defs>
          <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="rgba(255,255,255,.14)" />
          <path d={`M0,${H / 2} L${line} L${W},${H / 2} Z`} fill="rgba(0,144,232,.42)" clipPath="url(#lg-top)" />
          <path d={`M0,${H / 2} L${line} L${W},${H / 2} Z`} fill="rgba(244,244,238,.14)" clipPath="url(#lg-bot)" />
          <polyline points={line} fill="none" stroke="#f4f4ee" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="flex justify-between text-[11px] font-bold text-mute"><span>{g.away.abbr} ahead</span></div>
      </div>
    </section>
  )
}

const num = (v?: string) => { if (!v) return NaN; const m = /^(\d+)[-/](\d+)$/.exec(v); return m ? +m[1] : Number.parseFloat(v) }
/** Head to head: the two teams' totals as mirrored bars, the leader in white, the other dimmed */
export function HeadToHead({ g, box, sport }: { g: HubGame; box: BoxTeam[]; sport: Sport }) {
  const a = box.find(b => b.side === 'away'), h = box.find(b => b.side === 'home')
  if (!a || !h) return null
  const get = (t: BoxTeam, k: string) => t.totals.find(x => x.abbr === k || x.label === k)?.value
  const rows: [string, string, boolean?][] = isFootball(sport)
    ? [['Total Yards', 'Total yards'], ['Passing', 'Passing'], ['Rushing', 'Rushing'], ['1st Downs', 'First downs'], ['Turnovers', 'Turnovers', true], ['Possession', 'Possession']]
    : [['FG%', 'Field goal %'], ['3P%', '3 point %'], ['FT%', 'Free throw %'], ['REB', 'Rebounds'], ['AST', 'Assists'], ['TO', 'Turnovers', true], ['PIP', 'Points in paint'], ['FBPs', 'Fast break pts']]
  const shown = rows.map(([k, l, low]) => ({ l, av: get(a, k), hv: get(h, k), low })).filter(r => r.av && r.hv)
  if (!shown.length) return null
  const val = (v: string) => /^\d+:\d+$/.test(v) ? +v.split(':')[0] * 60 + +v.split(':')[1] : num(v)
  return (
    <section data-testid="h2h">
      <div className="sec-h"><span className="inline-flex items-center gap-2"><Crest side={g.away} size={18} />Team stats<Crest side={g.home} size={18} /></span></div>
      <div className="panel !rounded-[12px] space-y-3 p-3.5">
        {shown.map(r => {
          const x = val(r.av!), y = val(r.hv!), tot = x + y || 1
          const aWin = r.low ? x < y : x > y, hWin = r.low ? y < x : y > x
          return (
            <div key={r.l}>
              <div className="mb-1.5 flex items-baseline justify-between text-[13px]"><b className={`num ${aWin ? 'text-bone' : 'text-mute'}`}>{r.av}</b><span className="text-[11.5px] font-semibold text-mute">{r.l}</span><b className={`num ${hWin ? 'text-bone' : 'text-mute'}`}>{r.hv}</b></div>
              <div className="h2h-bar"><span style={{ width: `${(x / tot) * 100}%`, background: aWin ? '#f4f4ee' : 'rgba(255,255,255,.18)' }} /><span style={{ width: `${(y / tot) * 100}%`, background: hWin ? '#0090e8' : 'rgba(255,255,255,.18)' }} /></div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** A small half court (50 by 47 ft) with this shot and the shooter's other shots this game */
export function ShotChart({ spot, made, others }: { spot: ShotSpot; made: boolean; others: { spot: ShotSpot; made: boolean }[] }) {
  const X = (s: ShotSpot) => 25 + s.across, Y = (s: ShotSpot) => 5.25 + s.out
  return (
    <svg viewBox="-1 -1 52 40" className="w-full rounded-[10px] bg-[#0e0e0e]" data-testid="shot-chart" aria-label={`Shot from ${Math.round(Math.hypot(spot.out, spot.across))} feet`}>
      <g fill="none" stroke="rgba(255,255,255,.22)" strokeWidth=".3">
        <rect x="0" y="0" width="50" height="47" />
        <rect x="17" y="0" width="16" height="19" />
        <circle cx="25" cy="19" r="6" />
        <path d="M3 0 V14 A23.75 23.75 0 0 0 47 14 V0" />
        <circle cx="25" cy="5.25" r=".75" stroke="#0090e8" strokeWidth=".4" />
        <line x1="22" x2="28" y1="4" y2="4" stroke="rgba(255,255,255,.5)" />
      </g>
      {others.map((o, i) => o.made
        ? <circle key={i} cx={X(o.spot)} cy={Y(o.spot)} r=".75" fill="rgba(255,255,255,.35)" />
        : <path key={i} d={`M${X(o.spot) - .6} ${Y(o.spot) - .6} l1.2 1.2 m0 -1.2 l-1.2 1.2`} stroke="rgba(255,255,255,.3)" strokeWidth=".3" />)}
      <line x1="25" y1="5.25" x2={X(spot)} y2={Y(spot)} stroke="rgba(0,144,232,.5)" strokeWidth=".3" strokeDasharray=".8 .6" />
      {made ? <circle className="shot-dot" cx={X(spot)} cy={Y(spot)} r="1.4" fill="#0090e8" stroke="#fff" strokeWidth=".3" />
        : <path className="shot-dot" d={`M${X(spot) - 1.1} ${Y(spot) - 1.1} l2.2 2.2 m0 -2.2 l-2.2 2.2`} stroke="#0090e8" strokeWidth=".55" />}
    </svg>
  )
}

const HOOPS_COLS = ['MIN', 'PTS', 'REB', 'AST', 'FG', '3PT', 'FT', 'STL', 'BLK', 'TO', 'PF', '+/-']
const NFL_KEY: Record<string, string> = { passing: 'YDS', rushing: 'YDS', receiving: 'YDS', defensive: 'TOT', interceptions: 'INT', kicking: 'PTS', punting: 'AVG', fumbles: 'FUM', kickReturns: 'YDS', puntReturns: 'YDS' }

function Head({ a, sport, side, onCourt }: { a: BoxAthlete; sport: Sport; side: Side; onCourt?: boolean }) {
  const m = a.headshot ? /^https:\/\/a\.espncdn\.com(\/i\/[^?]+)$/.exec(a.headshot) : null
  const src = m ? `https://a.espncdn.com/combiner/i?img=${m[1]}&w=72&h=52` : a.headshot
  return (
    <span className="flex min-w-0 items-center gap-2" data-testid="team-player">
      <span className="h-7 w-7 shrink-0 overflow-hidden rounded-full bg-white/[.07]">{src ? <img src={src} alt="" loading="lazy" className="h-full w-full object-cover object-top" /> : <Crest side={side} size={28} />}</span>
      <span className="min-w-0 leading-tight">
        <span className="flex min-w-0 items-center gap-1">
          {a.id ? <Link to={playerHref(sport, a.id)} data-testid="box-player" className="truncate text-[13px] font-bold leading-tight text-bone hover:text-brand">{a.short || a.name}</Link> : <span className="truncate text-[13px] font-bold leading-tight text-bone">{a.short || a.name}</span>}
          {onCourt && <span className="inline-block h-[7px] w-[7px] shrink-0 rounded-full bg-brand" data-testid="on-court-dot" title="On court" aria-label="On court" />}
        </span>
        {a.pos && <span className="text-[10.5px] text-mute">{a.pos}</span>}
      </span>
    </span>
  )
}

/** Sticky stat table: player column pinned, stats scroll sideways. Sections (Starters, Bench) as sub headers. */
function StatTable({ cols, sections, keyCol, sport, side, onCourt }: { cols: string[]; sections: { title: string; rows: { a: BoxAthlete; v: string[] }[] }[]; keyCol: string; sport: Sport; side: Side; onCourt?: Set<string> }) {
  return (
    <div className="st-wrap" data-testid="stat-table">
      <table className="st">
        {sections.filter(s => s.rows.length).map((sec, si) => (
          <tbody key={sec.title}>
            <tr className={si ? 'st-sub' : 'st-sub !pt-0'}><th>{sec.title}</th>{cols.map(c => <th key={c}>{si ? '' : c}</th>)}</tr>
            {sec.rows.map(r => <tr key={r.a.id}><td><Head a={r.a} sport={sport} side={side} onCourt={!!onCourt?.has(r.a.id)} /></td>{r.v.map((v, i) => <td key={cols[i]} className={cols[i] === keyCol ? 'st-hi' : ''}>{v}</td>)}</tr>)}
          </tbody>
        ))}
      </table>
    </div>
  )
}

/** Team tab: shooting splits (hoops) or team totals (football), then Starters and Bench in one sticky stat table */
export function TeamSheet({ d, side, sport, empty }: { d: Detail; side: 'away' | 'home'; sport: Sport; empty: ReactNode }) {
  const g = d.game!
  const s = side === 'home' ? g.home : g.away
  const t = d.box.find(b => b.side === side)
  if (!t || !t.groups.length) return <>{empty}</>
  const get = (k: string) => t.totals.find(x => x.abbr === k || x.label === k)?.value
  const head = (
    <div className="flex items-center gap-2.5 pb-1"><Crest side={s} size={26} /><h3 className="text-[16px] font-extrabold text-bone">{s.name || s.short}</h3><StarButton sport={sport} side={s} /></div>
  )
  if (!isFootball(sport)) {
    const splits = ([['FG', 'FG%', 'Field goals'], ['3PT', '3P%', '3 pointers'], ['FT', 'FT%', 'Free throws']] as const).filter(([k]) => get(k))
    const gr = t.groups[0] as BoxGroup
    const L = gr.labels.map(l => l.toUpperCase())
    const cols = HOOPS_COLS.filter(c => L.includes(c))
    const rows = (xs: BoxAthlete[]) => xs.map(a => ({ a, v: cols.map(c => a.stats[L.indexOf(c)] ?? '–') }))
    const played = t.groups.flatMap(x => x.athletes).filter(a => !a.dnp), out = t.groups.flatMap(x => x.athletes).filter(a => a.dnp)
    const liveOn = g.state === 'in' ? onCourtOf(d) : null
    const courtIds = new Set((liveOn?.[side] ?? []).map(p => p.id))
    return (
      <div className="space-y-4" data-testid="team-tab">
        {head}
        {!!splits.length && (
          <div className="grid grid-cols-3 gap-2" data-testid="team-totals">
            {splits.map(([k, pk, l]) => {
              const pct = Number(get(pk) ?? NaN)
              return (
                <div key={k} className="panel !rounded-[12px] p-3">
                  <div className="text-[11px] font-semibold text-mute">{l}</div>
                  <div className="display-num mt-1 text-[26px] text-bone">{Number.isFinite(pct) ? `${pct}%` : '–'}</div>
                  <div className="num text-[12px] text-soft">{get(k)}</div>
                  <div className="mt-2 h-[4px] rounded-full bg-white/[.08]"><div className="h-full rounded-full bg-brand" style={{ width: `${Number.isFinite(pct) ? pct : 0}%` }} /></div>
                </div>
              )
            })}
          </div>
        )}
        <div className="panel !rounded-[12px] overflow-hidden">
          {liveOn && <div className="flex items-center gap-1.5 px-3 pt-2.5 text-[10.5px] font-semibold text-mute" data-testid="on-court-legend"><span className="inline-block h-[7px] w-[7px] rounded-full bg-brand" aria-hidden />On court</div>}
          <StatTable cols={cols} keyCol="PTS" sport={sport} side={s} onCourt={courtIds} sections={[{ title: 'Starters', rows: rows(played.filter(a => a.starter)) }, { title: 'Bench', rows: rows(played.filter(a => !a.starter)) }]} />
          {!!out.length && <div className="border-t border-white/[.07] px-3 py-2.5 text-[12px] leading-snug text-mute"><span className="font-semibold text-soft">Did not play:</span> {out.map(a => a.short).join(', ')}</div>}
        </div>
      </div>
    )
  }
  const tot = ([['Total Yards', 'Yards'], ['Passing', 'Pass'], ['Rushing', 'Rush'], ['1st Downs', '1st downs'], ['3rd down efficiency', '3rd down'], ['Turnovers', 'Turnovers'], ['Possession', 'Possession']] as const).filter(([k]) => get(k))
  const order = Object.keys(NFL_KEY)
  const groups = [...t.groups].sort((a, b) => order.indexOf(a.key ?? '') - order.indexOf(b.key ?? ''))
  return (
    <div className="space-y-4" data-testid="team-tab">
      {head}
      {!!tot.length && <div className="st-wrap panel !rounded-[12px]" data-testid="team-totals"><div className="flex min-w-max gap-5 px-3.5 py-3">{tot.map(([k, l]) => <div key={k} className="text-center"><div className="display-num text-[22px] text-bone">{get(k)}</div><div className="mt-0.5 text-[10.5px] font-semibold text-mute">{l}</div></div>)}</div></div>}
      {groups.map(gr => {
        const name = ({ passing: 'Passing', rushing: 'Rushing', receiving: 'Receiving', defensive: 'Defense', interceptions: 'Interceptions', fumbles: 'Fumbles', kicking: 'Kicking', punting: 'Punting', kickReturns: 'Kick returns', puntReturns: 'Punt returns' } as Record<string, string>)[gr.key ?? ''] ?? gr.name
        const cols = gr.labels.map(l => l.toUpperCase())
        return (
          <div key={gr.key ?? gr.name} className="panel !rounded-[12px] overflow-hidden" data-testid="team-group">
            <StatTable cols={cols} keyCol={NFL_KEY[gr.key ?? ''] ?? cols[0]} sport={sport} side={s} sections={[{ title: name, rows: gr.athletes.filter(a => !a.dnp).map(a => ({ a, v: cols.map((_, i) => a.stats[i] ?? '–') })) }]} />
          </div>
        )
      })}
    </div>
  )
}

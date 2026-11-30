import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { SPORT_LABEL, SPORTS, type Sport } from './espn'
import { useBake } from './data'
import { Face } from './GameDetail'
import { loadPlayer, teamHref, useEspn, type GameLog } from './teamData'
import { Crest, Skeleton } from './ui'

const num = (v?: string) => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : NaN }
/** Stats worth charting: hoops PTS, REB, AST, 3PT made; football yards and catches */
const CHART: Record<Sport, string[]> = { nba: ['PTS', 'REB', 'AST', '3PT'], cbb: ['PTS', 'REB', 'AST', '3PT'], nfl: ['YDS', 'REC', 'TD', 'CAR'], cfb: ['YDS', 'REC', 'TD', 'CAR'] }
const made = (v: string) => (/^\d+-\d+$/.test(v) ? v.split('-')[0] : v)

function Trend({ log, sport }: { log: GameLog; sport: Sport }) {
  const opts = CHART[sport].map(l => ({ l, i: log.labels.indexOf(l) })).filter(o => o.i >= 0)
  const [pick, setPick] = useState(opts[0]?.l)
  const o = opts.find(x => x.l === pick) ?? opts[0]
  if (!o) return null
  const rows = log.rows.slice(0, 15).reverse()
  const vals = rows.map(r => num(made(r.stats[o.i] ?? '')))
  const ok = vals.filter(v => Number.isFinite(v))
  if (!ok.length) return null
  const max = Math.max(1, ...ok), avg = ok.reduce((a, b) => a + b, 0) / ok.length
  const W = 320, H = 120, bw = W / Math.max(rows.length, 1)
  return (
    <section className="panel p-3.5" data-testid="player-trend">
      <div className="mb-2 flex flex-wrap items-center gap-2"><h3 className="whitespace-nowrap text-[14px] font-bold text-bone">Last {rows.length} games</h3><span className="text-[12px] text-mute">avg <span className="num font-semibold text-bone">{avg.toFixed(1)}</span></span>
        <div className="ml-auto flex gap-1">{opts.map(x => <button key={x.l} type="button" aria-pressed={x.l === o.l} onClick={() => setPick(x.l)} className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${x.l === o.l ? 'bg-brand/[.14] text-brand' : 'text-mute'}`}>{x.l}</button>)}</div></div>
      <svg viewBox={`0 0 ${W} ${H + 16}`} className="block w-full" role="img" aria-label={`${o.l} by game`}>
        <line x1="0" x2={W} y1={H - (avg / max) * (H - 14)} y2={H - (avg / max) * (H - 14)} stroke="#0090e8" strokeDasharray="3 3" strokeOpacity=".6" />
        {rows.map((r, i) => { const v = vals[i]; const h = Number.isFinite(v) ? (v / max) * (H - 14) : 0; return (
          <g key={r.id}><rect x={i * bw + bw * 0.18} y={H - h} width={bw * 0.64} height={Math.max(h, 1)} rx="2" fill={v >= avg ? '#0090e8' : 'rgba(255,255,255,.28)'} className="gl-b" />
            <text x={i * bw + bw / 2} y={H - h - 3} textAnchor="middle" fontSize="9" fill="#cfcfcf">{Number.isFinite(v) ? v : ''}</text>
            <text x={i * bw + bw / 2} y={H + 12} textAnchor="middle" fontSize="7.5" fill="#8b9096">{r.opp}</text></g>) })}
      </svg>
    </section>
  )
}

/** #/player/:sport/:id: headshot, team, position, season averages, trend chart, game log, splits, and the next game with our sims when we have them */
export default function Player() {
  const { sport: sp = 'nba', id = '' } = useParams()
  const sport = ((SPORTS as string[]).includes(sp) ? sp : 'nba') as Sport
  const nav = useNavigate()
  const d = useEspn(`player:${sport}:${id}`, () => loadPlayer(sport, id))
  const bake = useBake()
  const [all, setAll] = useState(false)
  const a = d.data?.athlete, log = d.data?.log, season = d.data?.season, next = d.data?.next
  const hasSim = !!bake?.sports[sport]?.players?.includes(id)
  const reg = season?.rows.find(r => /regular/i.test(r.label)) ?? season?.rows[0]
  const cols = useMemo(() => (log?.labels ?? []).map((l, i) => ({ l, i })), [log])
  return (
    <div className="space-y-4" data-testid="player-page">
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))} aria-label="Back" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[.08] text-bone hover:bg-white/[.14]"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 5l-7 7 7 7" /></svg></button>
        <span className="text-[12px] font-semibold text-brand">{SPORT_LABEL[sport]}</span>
      </div>
      {d.error && !d.data ? <div className="panel p-5 text-center text-[13px] text-mute">Could not load this player. <button className="text-brand underline" onClick={d.retry}>Try again</button></div> : !a ? <Skeleton className="h-[140px]" /> : (
        <>
          <header className="panel flex items-center gap-4 p-4" data-testid="player-head" style={a.team?.color ? { background: `linear-gradient(120deg, ${a.team.color}33, transparent 70%)` } : undefined}>
            <Face src={a.headshot} name={a.name} size={84} />
            <div className="min-w-0 flex-1">
              <h1 className="display text-[26px] leading-tight text-bone sm:text-[32px]">{a.name}</h1>
              <div className="mt-0.5 text-[13px] text-soft">{[a.jersey ? `#${a.jersey}` : '', a.posName ?? a.pos].filter(Boolean).join(' · ')}</div>
              {a.team && <Link to={teamHref(sport, a.team.id)} className="mt-1 inline-flex items-center gap-1.5 text-[13px] font-semibold text-bone hover:text-brand"><Crest side={a.team} size={18} />{a.team.name}</Link>}
              <div className="mt-0.5 text-[11.5px] text-mute">{[a.height, a.weight, a.age ? `${a.age} yrs` : '', a.college].filter(Boolean).join(' · ')}</div>
            </div>
          </header>
          {next && (
            <section className="panel space-y-3 p-3.5" data-testid="player-next">
              <div className="min-w-0"><div className="text-[11px] font-semibold uppercase tracking-[.06em] text-mute">Next game</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[14px] font-semibold text-bone">{next.home === false ? '@' : 'vs'} {next.opp && <Crest side={next.opp} size={18} />}{next.opp?.short ?? next.opp?.abbr}<span className="text-[12.5px] font-normal text-mute">· {new Date(next.date).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span></div></div>
              <div className="flex flex-wrap gap-2"><Link to={`/scores/${sport}/${next.id}`} className="rounded-full bg-white/[.07] px-3 py-1.5 text-[12.5px] font-semibold text-bone">Game</Link>
              {hasSim && <Link to={`/${sport}/research/${id}`} data-testid="player-sim-link" className="rounded-full bg-brand px-3 py-1.5 text-[12.5px] font-bold text-black">Sim projections and props</Link>}</div>
            </section>
          )}
          {season && reg && (
            <section className="panel p-3.5" data-testid="player-season"><h3 className="mb-2 text-[14px] font-bold text-bone">{reg.label}</h3>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">{season.labels.map((l, i) => <div key={l + i} className="rounded-lg bg-white/[.03] px-1 py-1.5 text-center"><div className="display-num text-[19px] leading-none text-bone">{reg.values[i] ?? '-'}</div><div className="mt-1 text-[10px] font-semibold text-mute">{l}</div></div>)}</div>
            </section>
          )}
          {log && log.rows.length > 0 && <Trend log={log} sport={sport} />}
          {log && log.rows.length > 0 && (
            <section className="panel overflow-hidden" data-testid="player-log">
              <div className="flex items-center justify-between px-3.5 pt-3"><h3 className="text-[14px] font-bold text-bone">Game log</h3><span className="text-[11.5px] text-mute">{log.season}</span></div>
              <div className="no-scrollbar mt-2 overflow-x-auto">
                <table className="w-full min-w-max text-[12.5px]">
                  <thead><tr className="text-[10.5px] font-semibold text-mute"><th className="sticky left-0 bg-[#161616] px-3 py-1.5 text-left">Game</th>{cols.map(c => <th key={c.i} className="px-2 py-1.5 text-right">{c.l}</th>)}</tr></thead>
                  <tbody>{(all ? log.rows : log.rows.slice(0, 10)).map(r => (
                    <tr key={r.id} className="border-t border-white/[.04]" data-testid="log-row">
                      <td className="sticky left-0 bg-[#161616] px-3 py-1.5"><Link to={`/scores/${sport}/${r.id}`} className="flex items-center gap-1.5 whitespace-nowrap"><span className="num w-[34px] text-mute">{new Date(r.date).toLocaleDateString([], { month: 'numeric', day: 'numeric' })}</span><span className="text-mute">{r.home ? 'vs' : '@'}</span><span className="font-semibold text-bone">{r.opp}</span><span className={`ml-1 font-semibold ${r.result === 'W' ? 'text-good' : 'text-[#ff8c8c]'}`}>{r.result}</span></Link></td>
                      {cols.map(c => <td key={c.i} className={`num px-2 py-1.5 text-right ${/PTS|YDS/.test(c.l) ? 'font-semibold text-bone' : 'text-soft'}`}>{r.stats[c.i]}</td>)}
                    </tr>))}</tbody>
                </table>
              </div>
              {log.rows.length > 10 && <button className="w-full border-t border-white/[.05] py-2 text-[12.5px] font-semibold text-brand" onClick={() => setAll(x => !x)}>{all ? 'Show last 10' : `Show all ${log.rows.length}`}</button>}
            </section>
          )}
          {d.data?.splits && d.data.splits.rows.length > 0 && (
            <section className="panel overflow-hidden" data-testid="player-splits"><h3 className="px-3.5 pt-3 text-[14px] font-bold text-bone">Splits</h3>
              <div className="no-scrollbar mt-2 overflow-x-auto"><table className="w-full min-w-max text-[12.5px]">
                <thead><tr className="text-[10.5px] font-semibold text-mute"><th className="sticky left-0 bg-[#161616] px-3 py-1.5 text-left">Split</th>{d.data.splits.labels.map((l, i) => <th key={i} className="px-2 py-1.5 text-right">{l}</th>)}</tr></thead>
                <tbody>{d.data.splits.rows.map(r => <tr key={r.label} className="border-t border-white/[.04]"><td className="sticky left-0 whitespace-nowrap bg-[#161616] px-3 py-1.5 font-semibold text-bone">{r.label}</td>{r.values.map((v, i) => <td key={i} className="num px-2 py-1.5 text-right text-soft">{v}</td>)}</tr>)}</tbody>
              </table></div>
            </section>
          )}
          {!log?.rows.length && !season && <div className="panel p-5 text-center text-[13px] text-mute">No stats for this season yet.</div>}
        </>
      )}
    </div>
  )
}

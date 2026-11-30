import { useEffect } from 'react'
import { isCbb, lp } from '../league'
import { Link, useSearchParams } from 'react-router-dom'
import { useSimProgress, useStore } from '../store'
import { fmtSpread } from '../lib/format'
import { devig } from '../lib/odds'
import { fair, pctText } from '../markets'
import { pmfMean } from '../sim/pmf'
import { PageHead, Bar, EdgeBadge, Empty, EvText, FutureNote, Spinner, TeamDot } from '../ui'
import { cardDay, dayKeyOf, isFutureDay, todayKey } from '../lib/days'
import { CbbFilterBar, GameDayStrip, cbbFilterLabel, compactDay, dashDay } from '../hub/scoreChrome'
import type { CbbFilter } from '../hub/scoreChrome'
import { InjuryChip } from '../components/Availability'
import LiveBar from '../components/LiveBar'
import { UpdatedTag } from '../components/GameUpdates'
import { LiveChip } from '../components/LiveStatus'
import { dkEdges } from '../live/merge'
import type { Game, TeamProfile } from '../types'

const tipText = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })

function flags(t: TeamProfile) {
  const order = { Out: 0, Doubtful: 1, Questionable: 2, Probable: 3 } as const
  return [...(t.injuries ?? [])].filter(i => i.level !== 'Probable').sort((a, b) => order[a.level] - order[b.level]).slice(0, 3)
}

export default function Slate() {
  const s = useStore()
  const cbb = isCbb()
  const [sp, setSp] = useSearchParams()
  const cbbFilter: CbbFilter = (sp.get('cbb') || (cbb ? 'top25' : 'd1')) as CbbFilter
  useEffect(() => { if (cbb && s.cbbFilter !== cbbFilter) s.setCbbFilter(cbbFilter) }, [cbb, cbbFilter, s])
  const setCbbFilter = (v: CbbFilter) => {
    const n = new URLSearchParams(sp)
    if (v === 'top25') n.delete('cbb')
    else n.set('cbb', v)
    setSp(n, { replace: true })
    s.setCbbFilter(v)
  }
  const list = s.dayGames
  const cur = s.days.find(d => d.key === s.day)
  const future = !!s.day && isFutureDay(`${s.day}T18:00:00Z`)
  const today = compactDay(todayKey())
  const gameDays = s.days.map(d => compactDay(d.key))
  const day = s.day ? compactDay(s.day) : ''
  return (
    <div>
      <PageHead kicker={"The slate"} title={<>Every game, <span className="text-brand">10,000 times</span></>}>
        <p>Each matchup is simulated possession by possession in your browser. Open a game for fair odds on every player prop, first basket, game props and a 3D replay.</p>
      </PageHead>
      <div className="mt-5 space-y-4">
        <GameDayStrip gameDays={gameDays} day={day} today={today} onPick={d => s.setDay(dashDay(d))} showAll={false} dep={`${cbb ? 'cbb' : 'nba'}${day}${gameDays.length}${cbbFilter}`} />
        {cbb && <CbbFilterBar value={cbbFilter} onChange={setCbbFilter} />}
      </div>
      <LiveBar />
      {future && (
        <div data-testid="future-note" className="panel mt-5 flex flex-col gap-1.5 px-4 py-3 text-[13px] text-soft sm:flex-row sm:items-center sm:gap-3">
          <FutureNote className="self-start sm:self-auto" />
          <span>{cur?.name ?? 'This day'} is simulated with today's injury report and each team's current projected rotation and minutes. Lines, injuries and lineups can change before tip off.</span>
        </div>
      )}
      {s.phase !== 'error' && s.phase !== 'init' && list.length > 0 && s.dayProgress < 1 && !list.some(g => s.sims[g.id]) && (
        <div data-testid="sim-progress" className="panel mt-5 flex items-center gap-3 px-4 py-3 text-[13px]"><Spinner /> Simulating {cur ? (cur.name === 'Today' ? "today's" : `${cur.name === 'Tomorrow' ? "tomorrow's" : `${cur.date}`}`) : 'the'} games <DayPct /></div>
      )}
      {s.phase !== 'init' && s.phase !== 'error' && !list.length && (
        <div className="panel mt-6">
          <Empty>{cbb && s.games.length
            ? `No ${cbbFilterLabel(cbbFilter)} games left to play ${day ? 'on that day' : 'on the baked schedule'}.`
            : `No games left to play on the baked schedule${s.live.enabled ? ' or in the live schedule for the next week' : ''}. Run the daily data build to refresh it.`}</Empty>
        </div>
      )}
      {s.rolledForward > 0 && <p className="mt-3 text-[12px] text-mute">The daily build is behind, so {s.rolledForward} games were added from the live schedule. Their lines are added when posted.</p>}
      <div className="bleed-list mt-6 grid grid-cols-[minmax(0,1fr)] sm:gap-4 md:grid-cols-2 xl:grid-cols-3">
        {list.map((g, i) => <Card key={g.id} g={g} first={i === 0 || dayKeyOf(list[i - 1].tipoff) !== dayKeyOf(g.tipoff)} />)}
      </div>
    </div>
  )
}

function Card({ g }: { g: Game; first: boolean }) {
  const s = useStore()
  const home = s.teamById(g.homeId), away = s.teamById(g.awayId), sim = s.sims[g.id]
  if (!home || !away) return null
  const hw = sim?.summary.homeWin
  const espn = g.lineSource === 'espn' && g.mlHome && g.mlAway ? devig(g.mlHome, g.mlAway)[0] : null
  const simTotal = sim ? pmfMean(sim.summary.total.G) : null
  const simSpread = sim ? -pmfMean(sim.summary.margin.G) : null
  const ov = s.activeOverrides.some(o => o.gameId === g.id)
  const info = s.live.info[g.id]
  const started = !!info && info.state !== 'pre'
  const edges = sim && g.dk ? dkEdges(sim.summary, g.dk, [home.abbr, away.abbr]) : []
  const edgeRows = [edges.find(e => e.label === `${home.abbr} moneyline`), edges.find(e => e.label === `${home.abbr} spread`), edges.find(e => e.label.startsWith('Over'))].filter(e => e && e.edge !== null)
  const bHome = s.baseTeamById(home.id) ?? home, bAway = s.baseTeamById(away.id) ?? away
  const changed = s.live.changedGames.includes(g.id)
  return (
    <Link to={lp(`/game/${g.id}`)} className="panel lift bleed block p-4" data-testid="game-card">
      <div className="flex items-center justify-between text-[12px] font-semibold text-mute">
        <span>{cardDay(g.tipoff)} · {tipText(g.tipoff)}</span>
        <span className="flex items-center gap-1.5">
          {!started && <UpdatedTag sport={isCbb() ? 'cbb' : 'nba'} gameId={g.id} />}
          {changed && <span data-testid="lineup-chip" className="chip" title="A player moved in or out since the daily build. This game was re-simulated with the current injury report.">Lineup changed</span>}
          {ov && <span className="chip !text-brand">Override</span>}
          {isFutureDay(g.tipoff) && <span data-testid="future-chip" className="chip" title="A later day: lines, injuries and lineups may change">Future</span>}
          {g.restHome === 0 && <span className="chip" title={`${home.abbr} on a back to back`}>{home.abbr} B2B</span>}
          {g.restAway === 0 && <span className="chip" title={`${away.abbr} on a back to back`}>{away.abbr} B2B</span>}
        </span>
      </div>
      {started && <div className="mt-2 flex flex-wrap items-center gap-2"><LiveChip info={info} /><span className="tag" data-testid="pregame-tag">Odds below are pregame</span></div>}
      {started && info.homeWinPct !== undefined && (
        <div className="mt-2 flex items-center justify-between rounded-[10px] bg-white/[.05] px-3 py-2 text-[13px]" data-testid="espn-live-wp">
          <span className="text-[10.5px] font-bold uppercase tracking-[.06em] text-mute">{info.state === 'post' ? 'Final' : 'Live win chance'}</span>
          <span className="num font-bold text-bone">{away.abbr} {Math.round((1 - info.homeWinPct) * 100)}% · {home.abbr} {Math.round(info.homeWinPct * 100)}%</span>
        </div>
      )}
      {[away, home].map((t, k) => {
        const p = hw === undefined ? null : k === 1 ? hw : 1 - hw
        return (
          <div key={t.id} className="mt-3 flex items-center gap-3">
            <TeamDot abbr={t.abbr} color={t.color} size={40} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="display-sm truncate text-[18px]">{t.rank ? <span className="rt-rank num">{t.rank}</span> : null}{t.city} {t.name}</span>
                <span className={`display-num num ${started ? 'text-[20px] text-mute' : 'text-[28px] text-bone'}`}>{p === null ? <span className="inline-block h-6 w-12 animate-pulse rounded bg-white/[.07] align-middle" data-testid="sim-pending" /> : <>{started && <span className="mr-1 text-[10px] font-bold uppercase tracking-[.06em]">Pregame</span>}{pctText(p, 0)}</>}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <div className="min-w-[72px] flex-1"><Bar p={p ?? 0} color={t.color} height={6} /></div>
                <span className="num ml-auto text-right text-[11px] text-mute">{p === null ? '' : `fair ${fair(p)}`}{espn !== null && ` · mkt ${pctText(k === 1 ? espn : 1 - espn, 0)}`}</span>
              </div>
            </div>
          </div>
        )
      })}
      <div className="mt-4 grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2 text-center">
        <Mini label={g.dk ? 'DK spread' : g.lineSource === 'espn' ? 'Market spread' : 'Sim spread'} value={`${home.abbr} ${fmtSpread(g.spreadHome)}`} sub={simSpread === null ? undefined : `sim ${fmtSpread(Math.round(simSpread * 10) / 10)}`} />
        <Mini label={g.dk ? 'DK total' : g.lineSource === 'espn' ? 'Market total' : 'Sim total'} value={`${g.total}`} sub={simTotal === null ? undefined : `sim ${simTotal.toFixed(1)}`} />
        <Mini label="Tip off" value={new Date(g.tipoff).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} sub={sim ? `${home.abbr} wins ${pctText(sim.summary.tipHome, 0)}` : undefined} />
      </div>
      {g.dk && (
        <div data-testid="dk-line" className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-mute">
          <span className="font-bold text-soft">DraftKings</span>
          {g.dk.mlHome !== undefined && g.dk.mlAway !== undefined && <span className="num">ML {away.abbr} {fmtMl(g.dk.mlAway)} · {home.abbr} {fmtMl(g.dk.mlHome)}</span>}
          {edgeRows.map(e => <span key={e!.label} className="flex items-center gap-1">{e!.label.startsWith('Over') ? 'Over' : e!.label.endsWith('spread') ? 'Spread' : 'ML'} sim vs mkt <EdgeBadge edge={e!.edge!} title="Sim chance minus the DraftKings chance with the vig removed. Market disagreement, not a return or a proven edge." />{e!.ev !== null && <>EV <EvText ev={e!.ev} title={`Model EV at DraftKings' actual ${fmtMl(e!.price!)}: the average return per $1 if the sim chance were right (that price needs ${pctText(e!.breakEven!)}). Not a proven edge.`} /></>}</span>)}
        </div>
      )}
      <div className="mt-3 flex min-h-[22px] flex-wrap gap-x-3 gap-y-1">
        {[bAway, bHome].flatMap(t => flags(t).map(i => (
          <span key={t.abbr + i.id} className="flex items-center gap-1.5 text-[11.5px] text-soft"><span className="font-bold text-bone">{t.abbr}</span>{i.name}<InjuryChip report={i} /></span>
        )))}
        {!flags(bHome).length && !flags(bAway).length && <span className="text-[11.5px] text-mute">No injury flags on the injury report</span>}
      </div>
    </Link>
  )
}

const fmtMl = (o: number) => (o > 0 ? `+${o}` : `${o}`)

function Mini({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0 rounded-[10px] bg-white/[.04] px-1 py-2">
      <div className="label truncate !text-[11px]">{label}</div>
      <div className="display-num num truncate text-[18px] min-[400px]:text-[20px]">{value}</div>
      {sub && <div className="num text-[10.5px] text-mute">{sub}</div>}
    </div>
  )
}

/** The live percentage: the only part of the page that re-renders on each sim progress tick */
function DayPct() {
  const p = useSimProgress()
  return <>{Math.round(p.dayProgress * 100)}%</>
}

import { useEffect, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useNfl } from '../store'
import { marketCheck } from '../marketCheck'
import { fair, pctText } from '../../markets'
import { pmfMean } from '../../sim/pmf'
import { PageHead, Bar, EdgeBadge, Empty, FutureNote, Spinner, TeamDot } from '../../ui'
import { cardDay, dayKeyOf, isFutureDay, todayKey } from '../../lib/days'
import { isOutStatus, statusChip } from '../../lib/status'
import { fmtLine, fmtMl, sgn1, tcolor, timeText } from '../lib'
import type { NflSlateGame } from '../bundle'
import { UpdatedTag } from '../../components/GameUpdates'
import { fb } from '../sportCfg'
import { daySel, weekSel } from '../picker'
import type { CfbFilter } from '../../hub/espn'
import { CfbFilterBar, GameDayStrip, WeekStrip, autoGameDay, cfbSimEmptyText, compactDay, dashDay, isFcsFilter, matchCfbFilter } from '../../hub/scoreChrome'
import { WeatherChip, slateWeather } from '../../hub/WeatherChip'

const IMPORTANT = new Set(['QB', 'RB', 'WR', 'TE', 'K'])
function flags(g: NflSlateGame, side: 'home' | 'away') {
  const rank = (s: string) => (s === 'Questionable' ? 2 : s === 'Doubtful' ? 1 : isOutStatus(s) ? 0 : -1)
  return g.injuries.filter(i => i.team === side && rank(i.status) >= 0 && IMPORTANT.has(i.pos)).sort((a, b) => rank(a.status) - rank(b.status)).slice(0, 2)
}
const short = (s: string) => (s === 'Questionable' ? 'Q' : s === 'Doubtful' ? 'D' : statusChip(s))

export default function Slate() {
  const s = useNfl()
  const cfb = fb().sport === 'cfb'
  const [sp, setSp] = useSearchParams()
  const cfbFilter: CfbFilter = (sp.get('cfb') || 'top25') as CfbFilter
  const setCfbFilter = (v: CfbFilter) => {
    const n = new URLSearchParams(sp)
    if (v === 'top25') n.delete('cfb')
    else n.set('cfb', v)
    setSp(n, { replace: true })
  }

  const weeks = useMemo(() => {
    const fromOpen = [...new Set(s.open.map(g => g.week))].sort((a, b) => a - b)
    return fromOpen.length ? fromOpen : (s.slate?.weeks?.length ? s.slate.weeks : s.slate ? [s.slate.week] : [])
  }, [s.open, s.slate])
  const currentWeek = s.slate?.week ?? weeks[0]
  const inferredWeek = (() => {
    if (s.sel?.startsWith('w')) return Number(s.sel.slice(1))
    if (s.sel?.startsWith('d:')) {
      const k = s.sel.slice(2)
      return s.open.find(g => dayKeyOf(g.kickoff) === k)?.week ?? currentWeek
    }
    return currentWeek
  })()
  const selWeek = weeks.includes(inferredWeek) ? inferredWeek : (weeks[0] ?? currentWeek)

  const filteredWeek = useMemo(() => {
    const weekGames = s.open.filter(g => g.week === selWeek)
    return cfb ? weekGames.filter(g => matchCfbFilter(g.home, g.away, cfbFilter)) : weekGames
  }, [s.open, selWeek, cfb, cfbFilter])

  const today = compactDay(todayKey())
  const gameDays = useMemo(() => [...new Set(filteredWeek.map(g => compactDay(dayKeyOf(g.kickoff))))].sort(), [filteredWeek])
  const pickedDay = s.sel?.startsWith('w') ? 'all' : s.sel?.startsWith('d:') ? compactDay(s.sel.slice(2)) : ''
  const autoDay = autoGameDay(gameDays, today, cfb && isFcsFilter(cfbFilter))
  const day = pickedDay && (pickedDay === 'all' || gameDays.includes(pickedDay)) ? pickedDay : autoDay

  useEffect(() => {
    if (!selWeek) return
    const want = day === 'all' ? weekSel(selWeek) : day ? daySel(dashDay(day)) : null
    if (want && s.sel !== want) s.setSel(want)
  }, [day, selWeek, s.sel, s.setSel])

  const list = day === 'all' ? filteredWeek : filteredWeek.filter(g => compactDay(dayKeyOf(g.kickoff)) === day)
  const future = list.some(g => isFutureDay(g.kickoff))
  const lookAhead = !!s.slate && list.some(g => g.week > s.slate!.week)
  const done = list.filter(g => s.sims[g.id]).length

  const pickWeek = (key: string) => {
    const w = Number(key)
    const days = [...new Set(s.open.filter(g => g.week === w && (!cfb || matchCfbFilter(g.home, g.away, cfbFilter))).map(g => compactDay(dayKeyOf(g.kickoff))))].sort()
    const next = autoGameDay(days, today, cfb && isFcsFilter(cfbFilter))
    s.setSel(next === 'all' ? weekSel(w) : daySel(dashDay(next)))
  }
  const pickDay = (d: string) => { s.setSel(d === 'all' ? weekSel(selWeek) : daySel(dashDay(d))) }

  return (
    <div>
      <PageHead kicker={`${fb().label} week ${selWeek} · ${s.slate?.season}`} title={<>Every snap, <span className="text-brand">{fb().sims.toLocaleString()} times</span></>}>
        <p>Each game is played play by play in your browser: down, distance, coverage, blitz and pressure on every dropback. Open a game for fair odds on player props, first and anytime touchdown scorers, and a parlay checker.</p>
      </PageHead>
      <div className="mt-5 space-y-4">
        {weeks.length > 0 && (
          <WeekStrip
            dep={`${fb().sport}${selWeek}${currentWeek ?? 0}`}
            items={weeks.map(w => ({
              key: String(w),
              on: w === selWeek,
              sub: w === currentWeek ? 'This week' : currentWeek && w < currentWeek ? 'Final' : 'Upcoming',
              label: `Week ${w}`,
            }))}
            onPick={pickWeek}
          />
        )}
        <GameDayStrip gameDays={gameDays} day={day} today={today} onPick={pickDay} dep={`${fb().sport}${selWeek}${day}${gameDays.length}${cfbFilter}`} />
        {cfb && <CfbFilterBar value={cfbFilter} onChange={setCfbFilter} />}
      </div>
      {future && (
        <div data-testid="future-note" className="panel mt-5 flex flex-col gap-1.5 px-4 py-3 text-[13px] text-soft sm:flex-row sm:items-center sm:gap-3">
          <FutureNote className="self-start sm:self-auto" />
          <span>{lookAhead ? `Week ${selWeek} is a look ahead: ` : 'Later games: '}simulated with this week's depth charts, injury report and player profiles{lookAhead ? '. Outdoor games with no forecast yet use a mild weather default' : ''}. Lines, injuries and depth charts can change before kickoff.</span>
        </div>
      )}
      {list.length > 0 && done < list.length && s.phase !== 'error' && <div data-testid="sim-progress" className="panel mt-5 flex items-center gap-3 px-4 py-3 text-[13px]"><Spinner /> Simulating {list.length} games {Math.round((done / list.length) * 100)}%</div>}
      {s.phase !== 'init' && !list.length && (
        <div className="panel mt-6">
          <Empty>{s.open.length && cfb
            ? cfbSimEmptyText({
              filter: cfbFilter,
              day,
              otherWeeks: isFcsFilter(cfbFilter)
                ? [...new Set(s.open.filter(g => matchCfbFilter(g.home, g.away, cfbFilter)).map(g => g.week))].filter(w => w !== selWeek)
                : [],
            })
            : `No games left to play on the baked schedule. Run npm run data -- ${fb().sport} to refresh it.`}</Empty>
        </div>
      )}
      <div className="bleed-list mt-6 grid grid-cols-[minmax(0,1fr)] sm:gap-4 md:grid-cols-2 xl:grid-cols-3">
        {list.map(g => <Card key={g.id} g={g} />)}
      </div>
      {(s.slate?.warnings.length ?? 0) > 0 && <p className="mt-5 text-[12px] text-mute">Build notes: {s.slate!.warnings.join(' · ')}</p>}
    </div>
  )
}

function Card({ g }: { g: NflSlateGame }) {
  const s = useNfl()
  const sim = s.sims[g.id]?.summary
  const hw = sim?.homeWin
  const simTotal = sim ? pmfMean(sim.total.G) : null
  const simSpread = sim ? -pmfMean(sim.margin.G) : null
  const mc = marketCheck(hw, simSpread, g.odds)
  const mkt = mc ? mc.mkt : null
  const edge = mc && !mc.far ? mc.gap : null
  const w = g.weather
  const windy = !!w && g.roof === 'outdoors' && w.wind >= 15
  return (
    <Link to={`/${fb().sport}/game/${g.id}`} className="panel lift bleed block p-4" data-testid="game-card">
      <div className="flex items-center justify-between gap-2 text-[12px] font-semibold text-mute">
        <span>{cardDay(g.kickoff)} · {timeText(g.kickoff)}</span>
        <span className="flex items-center gap-1.5">
          {fb().sport === 'nfl' && <UpdatedTag sport="nfl" gameId={g.id} />}
          {s.slate && g.week > s.slate.week && <span data-testid="future-chip" className="chip" title="Next week: lines, injuries and depth charts may change">Wk {g.week}</span>}
          <WeatherChip weather={slateWeather(g)} className={windy ? '!text-brand' : ''} />
        </span>
      </div>
      {[g.away, g.home].map((t, k) => {
        const p = hw === undefined ? null : k === 1 ? hw : 1 - hw
        const pf = mc?.far ? (k === 1 ? mc.shown : 1 - mc.shown) : p
        const tend = (k === 1 ? g.homeSim : g.awaySim)
        return (
          <div key={t.id} className="mt-3 flex items-center gap-3">
            <TeamDot abbr={t.abbr} color={tcolor(t)} size={40} logo={t.logo} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="display-sm truncate text-[18px]">{t.rank ? <span className="rt-rank num">{t.rank}</span> : null}{t.name}</span>
                <span className="display-num num text-[28px] text-bone">{p === null ? '' : pctText(p, 0)}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <div className="min-w-[72px] flex-1"><Bar p={p ?? 0} color={tcolor(t)} height={6} /></div>
                <span className="num ml-auto text-right text-[11px] text-mute">{pf === null ? '' : `${mc?.far ? 'blend' : 'fair'} ${fair(pf)}`}{mkt !== null && ` · DK ${pctText(k === 1 ? mkt : 1 - mkt, 0)}`}</span>
              </div>
              <div className="mt-1 text-[11px] text-mute">QB {tend.qb.name}{t.record ? ` · ${t.record}` : ''}</div>
            </div>
          </div>
        )
      })}
      <div className="mt-4 grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2 text-center">
        <Mini label={g.odds ? (/draftkings/i.test(g.odds.provider) ? 'DK spread' : 'Market spread') : 'Spread'} value={g.odds ? `${g.home.abbr} ${fmtLine(g.odds.spreadHome)}` : '—'} sub={simSpread === null ? undefined : `sim ${fmtLine(Math.round(simSpread * 10) / 10)}`} />
        <Mini label={g.odds ? (/draftkings/i.test(g.odds.provider) ? 'DK total' : 'Market total') : 'Total'} value={g.odds ? `${g.odds.total}` : '—'} sub={simTotal === null ? undefined : `sim ${simTotal.toFixed(1)}`} />
        <Mini label="Kickoff" value={new Date(g.kickoff).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} sub={g.venue.length > 18 ? g.venue.slice(0, 17) + '…' : g.venue} />
      </div>
      {g.odds && (
        <div data-testid="dk-line" className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-mute">
          <span className="font-bold text-soft">{g.odds.provider} </span>
          {g.odds.mlHome !== undefined && g.odds.mlAway !== undefined && <span className="num">ML {g.away.abbr} {fmtMl(g.odds.mlAway)} · {g.home.abbr} {fmtMl(g.odds.mlHome)}</span>}
          {edge !== null && <span className="flex items-center gap-1">{g.home.abbr} edge <EdgeBadge edge={edge} title="Sim win probability minus the moneyline with the vig removed. A model estimate, not a guarantee." /></span>}
          {mc?.far && <span data-testid="far-market" className="chip !text-soft" title={`The sim is ${Math.abs(mc.gap * 100).toFixed(0)} points ${mc.gap > 0 ? 'above' : 'below'} the line on ${g.home.abbr}. In the backtest the line was usually right in games like this, so it is not an edge. The blend price mixes the sim and the line 50/50.`}>Sim far from market · check injuries/news</span>}
        </div>
      )}
      <div className="mt-3 flex min-h-[22px] flex-wrap gap-x-3 gap-y-1">
        {(['away', 'home'] as const).flatMap(side => flags(g, side).map(i => (
          <span key={side + i.id} className="flex items-center gap-1.5 text-[11.5px] text-soft"><span className="font-bold text-bone">{(side === 'home' ? g.home : g.away).abbr}</span>{i.name}<span className={`chip !px-1.5 ${i.status === 'Questionable' || i.status === 'Doubtful' ? '!text-brand' : '!text-bad'}`}>{short(i.status)}</span></span>
        )))}
        {!flags(g, 'home').length && !flags(g, 'away').length && <span className="text-[11.5px] text-mute">No skill position injury flags on the injury report</span>}
      </div>
      {sim && g.odds && <span className="sr-only">Sim margin {sgn1(-(simSpread ?? 0))}</span>}
    </Link>
  )
}

function Mini({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0 rounded-[10px] bg-white/[.04] px-1 py-2">
      <div className="label truncate !text-[11px]">{label}</div>
      <div className="display-num num truncate text-[18px] min-[400px]:text-[20px]">{value}</div>
      {sub && <div className="num truncate text-[10.5px] text-mute">{sub}</div>}
    </div>
  )
}

import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { SPORT_LABEL, SPORTS, type Sport } from './espn'
import { Face } from './GameDetail'
import { StarButton } from './Star'
import { loadLeaders, loadRoster, loadTeam, loadTeamStats, playerHref, useEspn, type RosterPlayer, type SchedGame, type TeamInfo } from './teamData'
import { Crest, Skeleton } from './ui'
import { Mascot, Tabs } from '../ui'

type T = 'schedule' | 'roster' | 'stats'
const day = (iso: string) => new Date(iso).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

function GameRow({ g, sport }: { g: SchedGame; sport: Sport }) {
  const res = g.state === 'post' && g.us !== undefined && g.them !== undefined
  return (
    <Link to={`/scores/${sport}/${g.id}`} data-testid="sched-row" className="flex min-h-[48px] items-center gap-2.5 border-b border-white/[.04] px-3 py-2 last:border-0 hover:bg-white/[.03]">
      <span className="num w-[86px] shrink-0 text-[12px] text-mute">{day(g.date)}</span>
      <span className="w-[16px] shrink-0 text-[12px] text-mute">{g.home ? 'vs' : '@'}</span>
      <Crest side={g.opp} size={22} />
      <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-bone">{g.opp.short || g.opp.abbr}</span>
      {res ? <span className="num shrink-0 text-[13px] font-semibold"><span className={g.won ? 'text-good' : 'text-[#ff8c8c]'}>{g.won ? 'W' : 'L'}</span> <span className="text-bone">{g.us}-{g.them}</span></span>
        : g.state === 'in' ? <span className="flex shrink-0 items-center gap-1.5 text-[12.5px] font-semibold text-bone"><span className="live-dot" />{g.detail}</span>
        : <span className="num shrink-0 text-[12.5px] text-soft">{time(g.date)}</span>}
    </Link>
  )
}

function Schedule({ t, sport }: { t: TeamInfo; sport: Sport }) {
  const [all, setAll] = useState(false)
  const up = t.games.filter(g => g.state !== 'post'), past = t.games.filter(g => g.state === 'post').reverse()
  return (
    <div className="space-y-4">
      {!!up.length && <section className="space-y-2"><h2 className="text-[16px] font-bold text-bone">Upcoming</h2><div className="panel overflow-hidden">{(all ? up : up.slice(0, 8)).map(g => <GameRow key={g.id} g={g} sport={sport} />)}</div>
        {up.length > 8 && <button className="text-[13px] font-semibold text-brand" onClick={() => setAll(a => !a)}>{all ? 'Show fewer' : `Show all ${up.length}`}</button>}</section>}
      {!!past.length && <section className="space-y-2"><h2 className="text-[16px] font-bold text-bone">Results</h2><div className="panel overflow-hidden">{past.map(g => <GameRow key={g.id} g={g} sport={sport} />)}</div></section>}
      {!t.games.length && <div className="panel p-5 text-center text-[13px] text-mute"><Mascot size={64} className="mx-auto mb-3 opacity-90" />No games on the schedule yet.</div>}
    </div>
  )
}

function PlayerRow({ p, sport }: { p: RosterPlayer; sport: Sport }) {
  return (
    <Link to={playerHref(sport, p.id)} data-testid="roster-row" className="flex min-h-[52px] items-center gap-3 border-b border-white/[.04] px-3 py-2 last:border-0 hover:bg-white/[.03]">
      <Face src={p.headshot} name={p.name} size={36} />
      <div className="min-w-0 flex-1"><div className="truncate text-[14px] font-semibold text-bone">{p.name}</div><div className="truncate text-[11.5px] text-mute">{[p.pos, p.height, p.age ? `${p.age} yrs` : ''].filter(Boolean).join(' · ')}</div></div>
      {p.injury && <span className="tag">{p.injury}</span>}
      <span className="num w-[30px] shrink-0 text-right text-[13px] font-semibold text-soft">{p.jersey ? `#${p.jersey}` : ''}</span>
    </Link>
  )
}

function Roster({ sport, id }: { sport: Sport; id: string }) {
  const r = useEspn(`roster:${sport}:${id}`, () => loadRoster(sport, id))
  if (r.loading) return <Skeleton className="h-[400px]" />
  if (!r.data?.length) return <div className="panel p-5 text-center text-[13px] text-mute">{r.error ? 'Could not load the roster.' : 'No roster yet.'}</div>
  const groups = [...new Set(r.data.map(p => p.group ?? ''))]
  return <div className="space-y-4">{groups.map(gp => <section key={gp} className="space-y-2">{gp && <h2 className="text-[16px] font-bold capitalize text-bone">{gp.replace(/([a-z])([A-Z])/g, '$1 $2')}</h2>}<div className="panel overflow-hidden">{r.data!.filter(p => (p.group ?? '') === gp).map(p => <PlayerRow key={p.id} p={p} sport={sport} />)}</div></section>)}</div>
}

function Stats({ sport, id, season }: { sport: Sport; id: string; season?: number }) {
  const st = useEspn(`tstats:${sport}:${id}`, () => loadTeamStats(sport, id))
  const ld = useEspn(season ? `lead:${sport}:${id}:${season}` : null, () => loadLeaders(sport, id, season!))
  const ro = useEspn(`roster:${sport}:${id}`, () => loadRoster(sport, id))
  const who = useMemo(() => new Map((ro.data ?? []).map(p => [p.id, p])), [ro.data])
  return (
    <div className="space-y-4">
      {!!ld.data?.length && (
        <section className="space-y-2" data-testid="team-leaders"><h2 className="text-[16px] font-bold text-bone">Team leaders</h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{ld.data.map(l => { const p = who.get(l.athleteId); return (
            <Link key={l.cat} to={playerHref(sport, l.athleteId)} className="panel flex items-center gap-3 p-3 hover:bg-white/[.03]">
              <Face src={p?.headshot} name={p?.name ?? '?'} size={38} />
              <div className="min-w-0 flex-1"><div className="text-[11px] font-semibold uppercase tracking-[.05em] text-mute">{l.label}</div><div className="truncate text-[14px] font-semibold text-bone">{p?.name ?? 'Player'}</div></div>
              <span className="display-num text-[24px] text-bone">{l.value}</span>
            </Link>) })}</div>
        </section>)}
      {st.loading ? <Skeleton className="h-[300px]" /> : (st.data ?? []).map(c => (
        <section key={c.name} className="panel p-3.5" data-testid="team-stats"><h3 className="mb-2 text-[14px] font-bold text-bone">{c.name}</h3>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">{c.stats.slice(0, 18).map(s => <div key={s.label} className="flex min-w-0 items-baseline justify-between gap-2 border-b border-white/[.04] py-1"><span className="truncate text-[12px] text-mute">{s.label}</span><span className="num shrink-0 text-[13px] font-semibold text-bone">{s.value}</span></div>)}</div>
        </section>))}
      {!st.loading && !st.data?.length && !ld.data?.length && <div className="panel p-5 text-center text-[13px] text-mute">No team stats yet.</div>}
    </div>
  )
}

/** #/team/:sport/:id: header with logo, record, standing and star; Schedule, Roster and Stats tabs */
export default function Team() {
  const { sport: sp = 'nba', id = '' } = useParams()
  const sport = ((SPORTS as string[]).includes(sp) ? sp : 'nba') as Sport
  const nav = useNavigate()
  const [tab, setTab] = useState<T>('schedule')
  const t = useEspn(`team:${sport}:${id}`, () => loadTeam(sport, id))
  const team = t.data?.team
  return (
    <div className="space-y-4" data-testid="team-page">
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => (history.length > 1 ? nav(-1) : nav('/standings?sport=' + sport))} aria-label="Back" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[.08] text-bone hover:bg-white/[.14]"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 5l-7 7 7 7" /></svg></button>
        <span className="text-[12px] font-semibold text-brand">{SPORT_LABEL[sport]}</span>
      </div>
      {t.error && !t.data ? <div className="panel p-5 text-center text-[13px] text-mute">Could not load this team. <button className="text-brand underline" onClick={t.retry}>Try again</button></div> : !team ? <Skeleton className="h-[120px]" /> : (
        <>
          <header className="panel flex items-center gap-4 p-4" data-testid="team-head" style={team.color ? { background: `linear-gradient(120deg, ${team.color}33, transparent 70%)` } : undefined}>
            <Crest side={team} size={64} />
            <div className="min-w-0 flex-1">
              <h1 className="display truncate text-[26px] leading-tight text-bone sm:text-[32px]">{team.name}</h1>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-soft"><span className="num font-semibold text-bone">{t.data!.record}</span>{t.data!.standing && <span className="text-mute">{t.data!.standing}</span>}</div>
              <Link to={`/standings?sport=${sport}`} className="mt-1 inline-block text-[12px] font-semibold text-brand">Standings ›</Link>
            </div>
            <StarButton sport={sport} side={team} size={22} />
          </header>
          <Tabs<T> label="Team sections" value={tab} onChange={setTab} tabs={[{ id: 'schedule', label: 'Schedule' }, { id: 'roster', label: 'Roster' }, { id: 'stats', label: 'Stats' }]} />
          {tab === 'schedule' && <Schedule t={t.data!} sport={sport} />}
          {tab === 'roster' && <Roster sport={sport} id={id} />}
          {tab === 'stats' && <Stats sport={sport} id={id} season={t.data!.season} />}
        </>
      )}
    </div>
  )
}

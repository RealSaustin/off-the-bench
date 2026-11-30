import { isCbb, lp } from '../league'
import { matchesPlayerOrTeam } from '../hub/teamSearch'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useStore } from '../store'
import { PageHead, DaySelect, Empty, Note, Section, Spinner, Tabs, TeamDot } from '../ui'
import { defaultLine } from '../markets'
import { marketHitLabel } from '../odds/edges'
import { lineSrcLabel, realFor, useRealLines } from '../odds/realOdds'
import { teamByAbbr } from '../data/nbaTeams'
import { searchPlayers, useResearch, type ResearchData, type SearchHit } from '../research/data'
import { hitRate, mean, valuesOf } from '../research/hit'
import { RESEARCH_STATS, statById, suggestLine, type ResearchStat } from '../research/stats'
import PlayerResearch, { type ResearchView, type ViewPatch } from '../research/PlayerResearch'
import { MiniBars, RateChip } from '../research/charts'
import TrendsFeed from '../research/TrendsFeed'
import { flagOf, playerAvail } from '../lib/avail'
import NbaAnalyzer from './Analyzer'
import { DayPick, PropsTop, usePropsNav, type StripGame } from '../research/PropsHub'
import { teamLogo } from '../logos'

/** The view lives in the URL so any research page can be shared: #/research/<playerId>?stat=pts&line=24.5 */
export function useResearchView(): [ResearchView, (p: ViewPatch) => void] {
  const [sp, setSp] = useSearchParams()
  const lineRaw = Number.parseFloat(sp.get('line') ?? '')
  const view: ResearchView = { stat: statById(sp.get('stat')), line: Number.isFinite(lineRaw) && lineRaw >= 0 ? lineRaw : null, opp: sp.get('opp') || null, mate: sp.get('mate') || null }
  const set = (p: ViewPatch) => {
    const next = new URLSearchParams(sp)
    if (p.stat) next.set('stat', p.stat.id)
    if ('line' in p) { if (p.line === null || p.line === undefined) next.delete('line'); else next.set('line', String(p.line)) }
    if ('opp' in p) { if (p.opp) next.set('opp', p.opp); else next.delete('opp') }
    if ('mate' in p) { if (p.mate) next.set('mate', p.mate); else next.delete('mate') }
    setSp(next, { replace: true })
  }
  return [view, set]
}

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v)
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t) }, [v, ms])
  return d
}


export function ResearchLanding() {
  const s = useStore()
  const r = useResearch()
  const [view, set] = useResearchView()
  const [q, setQ] = useState('')
  // the player list filters as you type (the match is cached and cheap); only the network search waits for a pause
  const lq = useDeferredValue(q.trim())
  const dq = useDebounced(q.trim(), 350)
  const nav = useNavigate()
  const data = r.status === 'ready' ? r.data : null
  const stat = view.stat
  const { section, view: tab, setSection, setView: setTab } = usePropsNav()
  const [gameSel, setGameSel] = useState('all')
  const sorted = useMemo(() => [...s.dayGames].sort((a, b) => a.tipoff.localeCompare(b.tipoff)), [s.dayGames])
  useEffect(() => { if (gameSel !== 'all' && !sorted.some(g => g.id === gameSel)) setGameSel('all') }, [sorted, gameSel])
  const real = useRealLines(isCbb() ? 'cbb' : 'nba')
  const todayN = sorted.filter(g => new Date(g.tipoff).toLocaleDateString('en-CA') === new Date(sorted[0]?.tipoff ?? 0).toLocaleDateString('en-CA')).length

  const local = useMemo(() => {
    if (!data || lq.length < 2) return []
    const n = lq
    return data.players.filter(p => matchesPlayerOrTeam(n, { name: p.name, team: p.team }, isCbb() ? 'cbb' : 'nba')).sort((a, b) => b.rows.length - a.rows.length).slice(0, 8)
  }, [data, lq])
  const [remote, setRemote] = useState<{ q: string; hits: SearchHit[]; err?: string } | null>(null)
  useEffect(() => {
    if (dq.length < 3) { setRemote(null); return }
    let dead = false
    searchPlayers(dq).then(hits => { if (!dead) setRemote({ q: dq, hits }) }).catch(e => { if (!dead) setRemote({ q: dq, hits: [], err: e instanceof Error ? e.message : String(e) }) })
    return () => { dead = true }
  }, [dq])
  const localIds = new Set(local.map(p => p.id))
  const remoteHits = remote && remote.q === dq ? remote.hits.filter(h => !localIds.has(h.id)) : []

  const go = (id: string) => nav(lp(`/research/${id}?stat=${stat.id}`))
  const toQuery = (id: string, line?: number) => lp(`/research/${id}?stat=${stat.id}${line !== undefined ? `&line=${line}` : ''}`)

  const groups = useMemo(() => {
    if (!data) return []
    return sorted.filter(g => gameSel === 'all' || g.id === gameSel).map(g => {
      const side = (abbr: string, opp: string) => data.players.filter(p => p.team === abbr).map(p => {
        const l10 = p.rows.slice(-10)
        const sp = s.sims[g.id]?.summary.players.find(x => x.id === p.id)
        const pmf = sp?.stats[stat.sim]
        const vals = valuesOf(l10, stat)
        const rl = realFor(real, g.id, p.id, stat.id)
        const line = rl?.line ?? (pmf ? defaultLine(pmf) : suggestLine(vals))
        const lineSrc = rl ? 'real' : pmf ? 'sim' : 'avg'
        const v5 = valuesOf(l10.slice(-5), stat)
        const vh = valuesOf(p.rows.filter(r => r.opp === opp), stat)
        const recent = l10.map(r => ({ v: stat.value(r), date: r.date, opp: r.opp, home: r.home }))
        // Same availability rule as the sim and Trends. A player who sits stays listed for his history, flagged and sorted last.
        const av = playerAvail(s.baseTeamById(abbr), p.id, s.overrides[p.id])
        return { p, recent, avgMin: mean(l10.map(x => x.min)), avg: mean(vals), line, lineSrc, real: rl, hit: hitRate(vals, line), hit5: v5.length >= 3 ? hitRate(v5, line) : null, hitH2h: vh.length ? hitRate(vh, line) : null, opp, sits: av.sits, flag: flagOf(av) ?? (av.sits ? av.label : undefined) }
      }).sort((a, b) => b.avgMin - a.avgMin).slice(0, 8).sort((a, b) => Number(a.sits) - Number(b.sits))
      return { g, away: side(g.awayId, g.homeId), home: side(g.homeId, g.awayId) }
    })
  }, [data, sorted, s.sims, s.baseTeamById, s.overrides, stat, gameSel, real])

  const lg = isCbb() ? 'cbb' : 'nba'
  const firstDay = sorted[0] ? new Date(sorted[0].tipoff).toLocaleDateString('en-CA') : ''
  const strip: StripGame[] = sorted.map(g => ({
    id: g.id, away: g.awayId, home: g.homeId, awayLogo: teamLogo(g.awayId, lg), homeLogo: teamLogo(g.homeId, lg),
    time: new Date(g.tipoff).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
    day: new Date(g.tipoff).toLocaleDateString('en-CA') === firstDay ? undefined : new Date(g.tipoff).toLocaleDateString([], { weekday: 'short' }),
  }))
  const results = tab !== 'analyzer' && lq.length >= 2 ? (
    <div className="mt-2 divide-y divide-white/[.06] overflow-hidden rounded-[14px] border border-white/[.08] bg-[#151515]" data-testid="search-results">
      {local.map(p => <Link key={p.id} to={toQuery(p.id)} className="flex min-h-[48px] items-center gap-2 px-3 py-2 text-[14px] hover:bg-white/[.05]"><TeamDot abbr={p.team} color={teamByAbbr(p.team)?.color ?? '#3d3d3b'} size={22} logo={teamLogo(p.team, lg)} /><b>{p.name}</b><span className="text-mute">{p.team} · {p.pos}</span><span className="ml-auto text-[11px] text-mute">in the logs</span></Link>)}
      {remoteHits.map(h => <Link key={h.id} to={toQuery(h.id)} className="flex min-h-[48px] items-center gap-2 px-3 py-2 text-[14px] hover:bg-white/[.05]"><b>{h.name}</b><span className="text-mute">{[h.team, h.pos].filter(Boolean).join(' · ')}</span><span className="ml-auto text-[11px] text-mute">Player search</span></Link>)}
      {!local.length && !remoteHits.length && <div className="flex items-center gap-2 px-3 py-3 text-[13px] text-mute">{lq.length < 3 ? 'Keep typing' : remote && remote.q === dq ? (remote.err ? `Player search is unavailable right now (${remote.err}).` : 'No players found') : <><Spinner />Searching</>}</div>}
    </div>
  ) : null
  const top = (
    <PropsTop q={q} onQ={setQ} onEnter={() => { if (tab === 'analyzer') return; const first = local[0]?.id ?? remoteHits[0]?.id; if (first) go(first) }} results={results}
      day={s.day ? <DayPick label="Day" value={s.day} onChange={s.setDay} options={s.days.map(d => ({ id: d.key, label: `${d.name === 'Today' || d.name === 'Tomorrow' ? d.name : d.date} · ${d.games} game${d.games === 1 ? '' : 's'}` }))} /> : undefined}
      games={r.status === 'ready' ? strip : []} game={gameSel} onGame={setGameSel} view={tab} onView={setTab} section={section} onSection={setSection} />
  )
  if (section === 'optimizer') return (
    <div className="space-y-3" data-testid="research-landing">
      {top}
      <NbaAnalyzer q="" game="all" mode="edges" />
    </div>
  )
  if (tab === 'analyzer') return (
    <div className="space-y-3" data-testid="research-landing">
      {top}
      <NbaAnalyzer q={q} game={gameSel} />
    </div>
  )
  return (
    <div className="space-y-4" data-testid="research-landing">
      {top}

      {r.status === 'ready' && tab === 'trends' ? <TrendsFeed data={r.data} game={gameSel} /> : r.status === 'loading' ? <div className="min-h-[100svh] space-y-3 py-4" aria-busy="true"><div className="flex items-center gap-3 text-[13px] text-soft"><Spinner />Loading research data</div><div className="skeleton h-[120px]" /><div className="skeleton h-[220px]" /><div className="skeleton h-[220px]" /></div>
        : r.status === 'missing' ? <Empty>The daily research file is not on this site yet. Search above still reads player logs.</Empty>
        : groups.length === 0 ? <Empty>No games on the slate right now. Search above to research any player.</Empty>
        : (
          <div className="space-y-4">
            <div className="scroll-row flex flex-wrap gap-1.5" role="group" aria-label="Stat">
              {RESEARCH_STATS.map((k: ResearchStat) => <button key={k.id} className="pill" aria-pressed={stat.id === k.id} onClick={() => set({ stat: k })}>{k.label}</button>)}
            </div>
            {groups.map(({ g, away, home }) => {
              const a = teamByAbbr(g.awayId), h = teamByAbbr(g.homeId)
              return (
                <Section key={g.id} title={<span className="flex items-center gap-2">{g.awayId} <span className="text-mute">at</span> {g.homeId}</span>} aside={<span>{new Date(g.tipoff).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })} · <Link className="tap text-brand underline" to={lp(`/game/${g.id}/players`)}>Game page</Link></span>}>
                  <div className="grid md:grid-cols-2">
                    {[{ t: a, id: g.awayId, list: away }, { t: h, id: g.homeId, list: home }].map((col, i) => (
                      <div key={col.id} className={i ? 'border-t border-line md:border-l md:border-t-0' : ''}>
                        <div className="flex items-center gap-2 border-b border-ink-700 px-3 py-2 text-[13px] font-semibold text-mute"><TeamDot abbr={col.id} color={col.t?.color ?? '#3d3d3b'} size={20} />{col.t ? `${col.t.city} ${col.t.nick}` : col.id}<span className="ml-auto">L10 avg {stat.label}</span></div>
                        {col.list.length === 0 && <div className="px-3 py-3 text-[13px] text-mute">No logs baked for this team.</div>}
                        {col.list.map(({ p, avg, line, lineSrc, real, hit, hit5, hitH2h, opp, recent, sits, flag }) => (
                          <Link key={p.id} to={toQuery(p.id, line)} className={`block border-b border-ink-700 px-3 py-2.5 last:border-b-0 hover:bg-ink-700 ${sits ? 'opacity-60' : ''}`} data-testid="slate-player" data-sits={sits ? '1' : undefined}>
                            <span className="flex items-center gap-3">
                              <span className="min-w-0 flex-1">
                                <span className="flex items-baseline gap-2"><b className="min-w-0 truncate text-[15px]">{p.name}</b><span className="text-[12px] text-mute">{p.pos}</span>{flag && <span data-testid="slate-player-status" className={`chip !px-1.5 !py-0 !text-[10px] ${sits ? '!text-bad' : '!text-warn'}`}>{sits ? `${flag} · history only` : flag}</span>}</span>
                                <span className="num mt-0.5 block text-[12.5px] text-mute" title={[lineSrcLabel(lineSrc, real), marketHitLabel(real?.books, line, stat.id)].filter(Boolean).join(' · ')}><b className="text-bone">o{line}</b> {stat.label} · avg {avg.toFixed(1)} · {lineSrcLabel(lineSrc, real)}{marketHitLabel(real?.books, line, stat.id) ? ` · ${marketHitLabel(real?.books, line, stat.id)}` : ''}</span>
                              </span>
                              <span className="block w-[104px] shrink-0"><MiniBars values={recent} line={line} width={110} height={30} label={`${p.name} ${stat.name} in the last ${recent.length} games against ${line}`} /></span>
                            </span>
                            <span className="mt-1.5 flex flex-wrap gap-1.5"><RateChip label="L5" h={hit5} /><RateChip label="L10" h={hit} /><RateChip label={`H2H ${opp}`} h={hitH2h} title={hitH2h ? `${hitH2h.over} over in ${hitH2h.n} games vs ${opp}, both seasons` : `No games vs ${opp} in the logs`} /></span>
                          </Link>
                        ))}
                      </div>
                    ))}
                  </div>
                </Section>
              )
            })}
            <Note>L5 and L10 count how many of the last 5 and 10 games went over the line. H2H counts every logged game against tonight's opponent, this season and last. Lines here are the sim's median for the player, or his last 10 game average when the sim has no number. They are starting points, not sportsbook lines. Open a player to set your own. Top 8 rotation players per team by recent minutes.</Note>
          </div>
        )}
    </div>
  )
}

export function ResearchPlayerPage() {
  const { playerId = '' } = useParams()
  const r = useResearch()
  const [view, set] = useResearchView()
  const data: ResearchData | null = r.status === 'ready' ? r.data : null
  return (
    <div>
      {r.status === 'loading' ? <div className="min-h-[100svh] space-y-3 py-4" aria-busy="true"><div className="flex items-center gap-3 text-[13px] text-soft"><Spinner />Loading research data</div><div className="skeleton h-[120px]" /><div className="skeleton h-[220px]" /><div className="skeleton h-[220px]" /></div> : <PlayerResearch playerId={playerId} data={data} view={view} onView={set} />}
    </div>
  )
}

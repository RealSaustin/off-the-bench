import { Fragment, useEffect, useMemo, useState } from 'react'
import { blendWithHistory, calibrateOver } from '../../sim/calibration'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { fb } from '../sportCfg'
import { matchesPlayerOrTeam, sportOf } from '../../hub/teamSearch'
import { useNfl, loadNflResearch } from '../store'
import { dropDnp } from '../played'
import { PageHead, DaySelect, Empty, Pills, Section, Spinner, Tabs, TeamDot, Note, useWidth } from '../../ui'
import { fair, pctText } from '../../markets'
import { pOver, pmfMean, pmfQuantile } from '../../sim/pmf'
import { hitRate, mean, rolling, streakAt } from '../../research/hit'
import { HitRow, MiniBars, RateChip, C_OVER, C_UNDER } from '../../research/charts'
import { startLine } from '../markets'
import { marketHitLabel } from '../../odds/edges'
import { lineSrcLabel, realFor, useRealLines, type RealLine } from '../../odds/realOdds'
import { BookBoard } from '../../components/analyzer/BookBoard'
import { rangeOptions, rangePhrase, rangeRows, rangeShort, RANGE_IDS, type RangeId } from '../../research/range'
import { tcolor } from '../lib'
import { R_STATS, primaryStat, statsFor, type GlRow, type ResFile, type ResPlayer, type RStat } from '../research'
import type { NflSlateGame } from '../bundle'
import NflAnalyzer from './Analyzer'
import type { NflPlayerSummary, NflStatId } from '../summary'
import { Select } from '../../components/Sheet'
import LineEditor from '../../research/LineEditor'
import { userLineKey, useUserLine } from '../../research/userLine'
import { oppDefenseZ, propsPredict, restBefore, ymdET } from '../../propsModel/model'
import { buildPropSplits, defenseBuckets } from '../../research/propSplits'
import { espnHeadshot } from '../../components/analyzer/types'
import { PropSheet, seasonWindowLabel, type WindowTab } from '../../research/PropShell'
import { fbCtxIndex, fbOut, fbStatus } from '../../propsModel/sources'
import { ctxNotes } from '../../propsModel/ctxIndex'
import { CONF_LABEL } from '../../propsModel/model'
import { teamLogo } from '../../logos'
import { pEq } from '../../sim/pmf'
import { DayPick, PropsTop, usePropsNav, type StripGame } from '../../research/PropsHub'
import { WeatherNote, slateWeather } from '../../hub/WeatherChip'
import { useLiveGames } from '../../props/useLive'
import { FB_SHORT } from '../../props/fbRail'
import LiveBar, { liveRead } from '../../props/LiveBar'
import SlipButton from '../../props/SlipButton'
import { legHist } from '../../props/slip'

function useRes() {
  const [res, setRes] = useState<ResFile | null | undefined>(undefined)
  useEffect(() => { loadNflResearch<ResFile>().then(f => setRes(dropDnp(f))) }, [])
  const { nextGame } = useNfl()
  // Each player's next game still to be played: when this week's game is over, H2H, the sim and the header move to the next one
  return useMemo(() => res && { ...res, players: res.players.map(p => { const g = nextGame(p.team); return g ? { ...p, gameId: g.id, opp: g.home.abbr === p.team ? g.away.abbr : g.home.abbr } : p }) }, [res, nextGame])
}

export default function Research() {
  const { playerId } = useParams()
  const res = useRes()
  if (res === undefined) return <div className="min-h-[100svh] space-y-3 py-4" aria-busy="true"><div className="flex items-center gap-3 text-[13px] text-soft"><Spinner />Loading game logs</div><div className="skeleton h-[120px]" /><div className="skeleton h-[220px]" /><div className="skeleton h-[220px]" /></div>
  if (res === null) return <div className="panel p-6 text-soft">No game logs were baked into this build. Run <code>npm run data -- nfl</code> without <code>--no-research</code>.</div>
  return playerId ? <PlayerPage res={res} id={playerId} /> : <Landing res={res} />
}

function simPlayer(s: ReturnType<typeof useNfl>, p: ResPlayer): NflPlayerSummary | undefined {
  return s.sims[p.gameId]?.summary.players.find(x => x.id === p.id)
}
const gameOf = (s: ReturnType<typeof useNfl>, p: ResPlayer): NflSlateGame | undefined => s.slate?.games.find(g => g.id === p.gameId)

const POS_ORDER = ['QB', 'RB', 'WR', 'TE', 'K', 'DL', 'LB', 'CB', 'S']
const dateMs = (d: string) => Date.parse(d)

/** Same skeleton as the NBA Research page: title, search, the games, then Trends and Players tabs. */
function Landing({ res }: { res: ResFile }) {
  const s = useNfl()
  const real = useRealLines(fb().sport === 'cfb' ? 'cfb' : 'nfl')
  const [q, setQ] = useState('')
  const { section, view: tab, setSection, setView: setTab } = usePropsNav()
  const [gameSel, setGameSel] = useState('all')
  const [statId, setStatId] = useState('primary')
  const games = useMemo(() => {
    const ids = new Set(res.players.map(p => p.gameId))
    const pick = s.selGames.filter(g => ids.has(g.id))
    return [...(pick.length ? pick : s.open.filter(g => ids.has(g.id)))].sort((x, y) => x.kickoff.localeCompare(y.kickoff))
  }, [res, s.selGames, s.open])
  useEffect(() => { if (gameSel !== 'all' && !games.some(g => g.id === gameSel)) setGameSel('all') }, [games, gameSel])
  const inGame = (p: ResPlayer) => (gameSel === 'all' ? games.some(g => g.id === p.gameId) : p.gameId === gameSel)
  const hits = useMemo(() => {
    const n = q.trim().toLowerCase()
    if (n.length < 2) return []
    return res.players.filter(p => matchesPlayerOrTeam(n, { name: p.name, team: p.team, opp: p.opp }, sportOf(fb().sport))).sort((x, y) => y.rows.length - x.rows.length).slice(0, 10)
  }, [res, q])
  const trends = useMemo(() => {
    const out: TrendRow[] = []
    for (const p of res.players) {
      if (!inGame(p)) continue
      const sp = simPlayer(s, p)
      if (!sp || p.rows.length < 8) continue
      const st = R_STATS.find(x => x.id === primaryStat(p.pos))!
      if (!st.sim || !sp.stats[st.sim]) continue
      const rl = realFor(real, p.gameId, p.id, st.id)
      const line = rl?.line ?? startLine(sp.stats[st.sim]!, st.step)
      const vals = p.rows.map(st.value)
      out.push({ p, st, line, lineSrc: rl ? 'real' : 'sim', real: rl, l5: hitRate(vals.slice(-5), line), l10: hitRate(vals.slice(-10), line), h2h: hitRate(p.rows.filter(r => r.opp === p.opp).map(st.value), line), sim: calibrateOver(st.sim, pOver(sp.stats[st.sim]!, line), fb().propLeague) })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [res, s, gameSel, games, real])
  const hot = trends.filter(t => t.l5.over >= 4 && t.l10.over >= 7).sort((a, b) => b.l10.overPct - a.l10.overPct).slice(0, 10)
  const cold = trends.filter(t => t.l5.under >= 4 && t.l10.under >= 7).sort((a, b) => b.l10.underPct - a.l10.underPct).slice(0, 10)
  const fixed = statId === 'primary' ? null : R_STATS.find(x => x.id === statId) ?? null
  const groups = useMemo(() => games.filter(g => gameSel === 'all' || g.id === gameSel).map(g => {
    const side = (abbr: string, opp: string) => res.players.filter(p => p.team === abbr && p.rows.length > 0 && (!fixed || fixed.pos.includes(p.pos))).map(p => {
      const st = fixed ?? R_STATS.find(x => x.id === primaryStat(p.pos))!
      const l10 = p.rows.slice(-10)
      const vals = l10.map(st.value)
      const sp = s.sims[g.id]?.summary.players.find(x => x.id === p.id)
      const pmf = st.sim ? sp?.stats[st.sim] : undefined
      const rl = realFor(real, g.id, p.id, st.id)
      const line = rl?.line ?? (pmf ? startLine(pmf, st.step) : Math.max(0.5, Math.floor(mean(vals)) + 0.5))
      const lineSrc = rl ? 'real' : pmf ? 'sim' : 'avg'
      const vh = p.rows.filter(r => r.opp === opp).map(st.value)
      return { p, st, line, lineSrc, real: rl, avg: mean(vals), recent: l10.map(r => ({ v: st.value(r), date: dateMs(r.date), opp: r.opp, home: r.home })), hit: hitRate(vals, line), hit5: vals.length >= 3 ? hitRate(vals.slice(-5), line) : null, hitH2h: vh.length ? hitRate(vh, line) : null, opp }
    }).sort((x, y) => fixed ? y.avg - x.avg : POS_ORDER.indexOf(x.p.pos) - POS_ORDER.indexOf(y.p.pos) || y.avg - x.avg).slice(0, fixed ? 8 : 12)
    return { g, away: side(g.away.abbr, g.home.abbr), home: side(g.home.abbr, g.away.abbr) }
  }), [games, gameSel, res, fixed, s.sims, real])
  const toQuery = (id: string, st?: RStat, line?: number) => `/${fb().sport}/research/${id}${st ? `?stat=${st.id}${line !== undefined ? `&line=${line}` : ''}` : ''}`
  const lg = fb().sport === 'cfb' ? 'cfb' : 'nfl'
  const firstDay = games[0] ? new Date(games[0].kickoff).toLocaleDateString('en-CA') : ''
  const allSameDay = games.every(g => new Date(g.kickoff).toLocaleDateString('en-CA') === firstDay)
  const strip: StripGame[] = games.map(g => ({
    id: g.id, away: g.away.abbr, home: g.home.abbr, awayLogo: teamLogo(g.away.abbr, lg, { id: g.away.id, logo: g.away.logo }), homeLogo: teamLogo(g.home.abbr, lg, { id: g.home.id, logo: g.home.logo }),
    time: new Date(g.kickoff).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
    day: allSameDay ? undefined : new Date(g.kickoff).toLocaleDateString([], { weekday: 'short' }),
  }))
  const results = tab !== 'analyzer' && q.trim().length >= 2 ? (
    <div className="mt-2 divide-y divide-white/[.06] overflow-hidden rounded-[14px] border border-white/[.08] bg-[#151515]" data-testid="search-results">
      {hits.map(p => { const g = gameOf(s, p), t = g ? (g.home.abbr === p.team ? g.home : g.away) : null; return <Link key={p.id} to={toQuery(p.id)} className="flex min-h-[48px] items-center gap-2 px-3 py-2 text-[14px] hover:bg-white/[.05]"><TeamDot abbr={p.team} color={t ? tcolor(t) : '#3d3d3b'} size={22} logo={t ? teamLogo(p.team, lg, { id: t.id, logo: t.logo }) : teamLogo(p.team, lg)} /><b className="min-w-0 truncate">{p.name}</b><span className="shrink-0 text-mute">{p.team} · {p.pos}</span><span className="ml-auto shrink-0 text-[11px] text-mute">{p.opp ? <>{g && g.home.abbr === p.team ? 'vs' : '@'} {p.opp}</> : 'Bye week'}</span></Link> })}
      {!hits.length && <div className="px-3 py-3 text-[13px] text-mute">No player or team matches that.</div>}
    </div>
  ) : null
  const selected = games.find(g => g.id === gameSel)
  const top = (
    <>
      <PropsTop q={q} onQ={setQ} results={results}
        day={s.sel && s.options.length > 0 ? <DayPick label="Games in" value={s.sel} onChange={s.setSel} options={s.options.flatMap(g => g.options.map(o => ({ id: o.id, label: g.label ? `${g.label} · ${o.label}` : o.label })))} /> : undefined}
        games={strip} game={gameSel} onGame={setGameSel} view={tab} onView={setTab} section={section} onSection={setSection} />
      {selected ? <WeatherNote weather={slateWeather(selected)} className="mt-2" /> : null}
    </>
  )
  if (section === 'optimizer') return (
    <div className="space-y-3" data-testid="research-landing">
      {top}
      <NflAnalyzer q="" game="all" mode="edges" />
    </div>
  )
  if (tab === 'analyzer') return (
    <div className="space-y-3" data-testid="research-landing">
      {top}
      <NflAnalyzer q={q} game={gameSel} />
    </div>
  )
  return (
    <div className="space-y-4" data-testid="research-landing">
      {top}

      {tab === 'trends' ? (
        hot.length || cold.length ? (
          <div className="grid gap-5 lg:grid-cols-2" data-testid="trends">
            <TrendTable title="Running hot" sub="Cleared the market line (or the Off the Bench line when no book has the prop) at least 4 of the last 5 and 7 of the last 10" rows={hot} side="over" />
            <TrendTable title="Running cold" sub="Stayed under that line at least 4 of the last 5 and 7 of the last 10" rows={cold} side="under" />
          </div>
        ) : <Empty>No player in {gameSel === 'all' ? 'these games' : 'this game'} is on a run against his market line. Open Players this week to look anyone up.</Empty>
      ) : (
        <div className="space-y-4">
          <div className="scroll-row flex flex-wrap gap-1.5" role="group" aria-label="Stat">
            <button className="pill" aria-pressed={statId === 'primary'} onClick={() => setStatId('primary')}>Main stat by position</button>
            {R_STATS.map(k => <button key={k.id} className="pill" aria-pressed={statId === k.id} onClick={() => setStatId(k.id)}>{k.label}</button>)}
          </div>
          {groups.map(({ g, away, home }) => (
            <Section key={g.id} title={<span className="flex items-center gap-2">{g.away.abbr} <span className="text-mute">at</span> {g.home.abbr}</span>} aside={<span>{new Date(g.kickoff).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })} · <Link className="tap text-brand underline" to={`/${fb().sport}/game/${g.id}/players`}>Game page</Link></span>}>
              <div className="grid md:grid-cols-2">
                {[{ t: g.away, list: away }, { t: g.home, list: home }].map((col, i) => (
                  <div key={col.t.abbr} className={i ? 'border-t border-line md:border-l md:border-t-0' : ''}>
                    <div className="flex items-center gap-2 border-b border-ink-700 px-3 py-2 text-[13px] font-semibold text-mute"><TeamDot abbr={col.t.abbr} color={tcolor(col.t)} size={20} /><span className="min-w-0 truncate">{col.t.name}</span><span className="ml-auto shrink-0">L10 avg {fixed ? fixed.label : 'main stat'}</span></div>
                    {col.list.length === 0 && <div className="px-3 py-3 text-[13px] text-mute">No logs for this stat on this team.</div>}
                    {col.list.map(({ p, st, avg, line, lineSrc, real, hit, hit5, hitH2h, opp, recent }) => (
                      <Link key={p.id} to={toQuery(p.id, st, line)} className="block border-b border-ink-700 px-3 py-2.5 last:border-b-0 hover:bg-ink-700" data-testid="slate-player">
                        <span className="flex items-center gap-3">
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline gap-2"><b className="min-w-0 truncate text-[15px]">{p.name}</b><span className="text-[12px] text-mute">{p.pos}</span></span>
                            <span className="num mt-0.5 block text-[12.5px] text-mute" title={[lineSrcLabel(lineSrc, real), marketHitLabel(real?.books, line, st.id)].filter(Boolean).join(' · ')}><b className="text-bone">o{line}</b> {st.label.toLowerCase()} · avg {avg.toFixed(1)} · {lineSrcLabel(lineSrc, real)}{marketHitLabel(real?.books, line, st.id) ? ` · ${marketHitLabel(real?.books, line, st.id)}` : ''}</span>
                          </span>
                          <span className="block w-[104px] shrink-0"><MiniBars values={recent} line={line} width={110} height={30} label={`${p.name} ${st.label} in the last ${recent.length} games against ${line}`} /></span>
                        </span>
                        <span className="mt-1.5 flex flex-wrap gap-1.5"><RateChip label="L5" h={hit5} /><RateChip label="L10" h={hit} /><RateChip label={`H2H ${opp}`} h={hitH2h} title={hitH2h ? `${hitH2h.over} over in ${hitH2h.n} games vs ${opp}` : `No games vs ${opp} in the logs`} /></span>
                      </Link>
                    ))}
                  </div>
                ))}
              </div>
            </Section>
          ))}
          <Note>L5 and L10 count how many of the last 5 and 10 games went over the line. H2H counts every logged game against this week's opponent, 2025 and 2026. Lines here are the sim's median for the player, or his last 10 game average when the sim has no number. They are starting points, not sportsbook lines. Open a player to set your own.</Note>
        </div>
      )}
    </div>
  )
}

type TrendRow = { p: ResPlayer; st: RStat; line: number; lineSrc?: string; real?: RealLine; l5: ReturnType<typeof hitRate>; l10: ReturnType<typeof hitRate>; h2h: ReturnType<typeof hitRate>; sim: number | null }
function TrendTable({ title, sub, rows, side }: { title: string; sub: string; rows: TrendRow[]; side: 'over' | 'under' }) {
  return (
    <Section title={title} aside={<span>{sub}</span>}>
      {!rows.length ? <div className="px-4 py-6 text-[13px] text-mute">Nobody this week.</div> : (
        <div className="overflow-x-auto"><table className="tbl tbl-stack" data-key-label="L10">
          <thead><tr><th>Player</th><th>Line</th><th>L5</th><th>L10</th><th title="Games against this week's opponent, 2025 and 2026">H2H</th><th>Sim {side}</th></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.p.id}>
              <td className="!whitespace-normal"><Link className="font-bold hover:text-brand" to={`/${fb().sport}/research/${r.p.id}?stat=${r.st.id}&line=${r.line}`}>{r.p.name}</Link> <span className="text-[11px] text-mute">{r.p.team} · {r.st.label}</span></td>
              <td className="num" title={[lineSrcLabel(r.lineSrc ?? 'sim', r.real), marketHitLabel(r.real?.books, r.line, r.st.id)].filter(Boolean).join(' · ')}>{r.line}<div className="text-[10px] font-semibold text-mute">{lineSrcLabel(r.lineSrc ?? 'sim', r.real)}{marketHitLabel(r.real?.books, r.line, r.st.id) ? ` · ${marketHitLabel(r.real?.books, r.line, r.st.id)}` : ''}</div></td>
              <td><RateChip h={r.l5} side={side} /></td><td><RateChip h={r.l10} side={side} /></td><td><RateChip h={r.h2h.n ? r.h2h : null} side={side} title={r.h2h.n ? `${r.h2h.n} games vs ${r.p.opp}` : `No games vs ${r.p.opp} in the logs`} /></td>
              <td className="num text-mute">{r.sim === null ? '' : pctText(side === 'over' ? r.sim : 1 - r.sim, 0)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </Section>
  )
}

const SHORT_LBL = (id: string) => FB_SHORT[id] ?? id.toUpperCase()

function PlayerPage({ res, id }: { res: ResFile; id: string }) {
  const s = useNfl()
  const p = res.players.find(x => x.id === id)
  const want = s.want
  useEffect(() => { if (p?.gameId) want(p.gameId) }, [p, want])
  if (!p) return <div className="panel p-6 text-soft">That player is not in this week's games. <Link className="text-brand underline" to={`/${fb().sport}/research`}>Back to research</Link></div>
  return <PlayerBody res={res} id={id} p={p} />
}

function PlayerBody({ res, id, p }: { res: ResFile; id: string; p: ResPlayer }) {
  const s = useNfl()
  const real = useRealLines(fb().sport === 'cfb' ? 'cfb' : 'nfl')
  const [sp, setSp] = useSearchParams()
  const stats = statsFor(p.pos)
  const st = stats.find(x => x.id === sp.get('stat')) ?? stats.find(x => x.id === primaryStat(p.pos)) ?? stats[0]
  const sim = simPlayer(s, p)
  const pm = st.sim ? sim?.stats[st.sim] : undefined
  const lineParam = parseFloat(sp.get('line') ?? '')
  const rl = p.gameId ? realFor(real, p.gameId, id, st.id) : undefined
  const baseLine = rl?.line ?? (pm ? startLine(pm, st.step) : Math.round(mean(p.rows.map(st.value)) * 2) / 2 + 0.5)
  const lineSrc = rl ? 'real' : pm ? 'sim' : 'avg'
  const ul = useUserLine(userLineKey(fb().propLeague, id, st.id), baseLine, Number.isFinite(lineParam) ? lineParam : null)
  const line = ul.line
  const side = sp.get('side') === 'under' ? 'under' : 'over'
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); n.set(k, v); setSp(n, { replace: true }) }
  const setLine = (v: number) => { ul.setLine(v); set('line', String(Math.max(0, Math.round(v * 10) / 10))) }
  const resetLine = () => { ul.reset(); const n = new URLSearchParams(sp); n.delete('line'); setSp(n, { replace: true }) }
  const rows = p.rows
  const vals = rows.map(st.value)
  const g = gameOf(s, p)
  const team = g ? (g.home.abbr === p.team ? g.home : g.away) : null
  const homeNow = !!g && g.home.abbr === p.team
  const cur = res.season
  const rawWin = sp.get('range') ?? 'l10'
  const win = rawWin === 'last' || (RANGE_IDS as string[]).includes(rawWin) ? rawWin : 'l10'
  const opp = p.opp
  const rawOver = pm ? calibrateOver(st.sim ?? undefined, pOver(pm, line), fb().propLeague) : null
  const l10hit = hitRate(p.rows.map(st.value).slice(-10), line)
  const rawSide = rawOver === null ? null : (side === "over" ? rawOver : 1 - rawOver)
  const simP = rawSide === null ? null : blendWithHistory(rawSide, side === "over" ? l10hit.over : l10hit.under, l10hit.n)
  const cx = fbCtxIndex(res, fb().propLeague)
  const outIds = g ? fbOut(g, p.team) : new Set<string>()
  const liveGames = useLiveGames(fb().sport, useMemo(() => (g ? [{ id: g.id, ms: Date.parse(g.kickoff) }] : []), [g?.id, g?.kickoff]))
  const lv = g ? liveRead(liveGames.get(g.id), id, st.id, false) : null
  const propsPred = propsPredict({
    ctx: g && opp ? cx.ctx(id, st.id, opp, outIds) : undefined,
    league: fb().propLeague,
    market: st.id,
    line,
    home: homeNow,
    opp,
    prior: rows.map(r => ({ value: st.value(r), home: r.home, opp: r.opp, date: ymdET(Date.parse(r.date)), min: r.stats?.snaps ?? r.stats?.offensiveSnaps ?? 0, season: r.season })),
    restDays: g ? restBefore(ymdET(Date.parse(g.kickoff)), res.players.filter(x => x.team === p.team).flatMap(x => x.rows.map(r => ymdET(Date.parse(r.date))))) : null,
    oppZ: oppDefenseZ(res.players.filter(x => st.pos.includes(x.pos)).flatMap(x => x.rows.map(r => ({ opp: r.opp, value: st.value(r) }))), opp),
    curSeason: cur,
  })
  const last = win === 'last' ? rows.filter(r => r.season === cur - 1) : rangeRows(rows, win as RangeId, { cur, opp })
  const thisLab = seasonWindowLabel(cur, 'football')
  const lastLab = seasonWindowLabel(cur - 1, 'football')
  const sheetWins: WindowTab[] = [
    ...(opp ? [{ id: 'h2h', label: 'H2H', hit: hitRate(rows.filter(r => r.opp === opp).map(st.value), line) }] : []),
    { id: 'l5', label: 'L5', hit: hitRate(vals.slice(-5), line) },
    { id: 'l10', label: 'L10', hit: hitRate(vals.slice(-10), line) },
    { id: 'l20', label: 'L20', hit: hitRate(vals.slice(-20), line) },
    { id: 'season', label: thisLab, hit: hitRate(rows.filter(r => r.season === cur).map(st.value), line) },
    { id: 'last', label: lastLab, hit: hitRate(rows.filter(r => r.season === cur - 1).map(st.value), line) },
  ]
  // A stat missing from a game log is unavailable, not a 0
  const gstat = (k: string) => last.flatMap(r => (typeof r.stats[k] === 'number' ? [r.stats[k]] : []))
  const support = (() => {
    const pos = p.pos
    if (pos === 'QB') return [{ k: 'ATT', values: gstat('passingAttempts') }, { k: 'CMP', values: gstat('completions') }, { k: 'RUSH', values: gstat('rushingAttempts') }, { k: 'INT', values: gstat('interceptions') }]
    if (pos === 'RB') return [{ k: 'ATT', values: gstat('rushingAttempts') }, { k: 'YDS', values: gstat('rushingYards') }, { k: 'REC', values: gstat('receptions') }, { k: 'TGT', values: gstat('receivingTargets') }]
    if (pos === 'WR' || pos === 'TE') return [{ k: 'TGT', values: gstat('receivingTargets') }, { k: 'REC', values: gstat('receptions') }, { k: 'YDS', values: gstat('receivingYards') }, { k: 'TD', values: gstat('receivingTouchdowns') }]
    if (['DL', 'LB', 'CB', 'S'].includes(pos)) return [{ k: 'TKL', values: gstat('totalTackles') }, { k: 'SOLO', values: gstat('soloTackles') }, { k: 'SACK', values: gstat('sacks') }, { k: 'PD', values: gstat('passesDefended') }]
    if (pos === 'K') return [{ k: 'PTS', values: gstat('totalKickingPoints') }, { k: 'FGM', values: gstat('fieldGoalsMade') }, { k: 'FGA', values: gstat('fieldGoalAttempts') }]
    return [{ k: st.label, values: last.map(st.value) }]
  })()
  const bars = last.map(r => ({
    id: r.id,
    v: st.value(r),
    opp: r.opp,
    home: r.home,
    sub: `Wk ${r.week}`,
  }))
  const fmtD = (d: string) => {
    const t = Date.parse(d)
    return Number.isFinite(t) ? new Date(t).toLocaleDateString([], { month: 'numeric', day: 'numeric' }) : d
  }
  const nflDates = res.players.filter(x => x.team === p.team).flatMap(x => x.rows.map(r => ymdET(Date.parse(r.date))))
  const defB = defenseBuckets(res.players.filter(x => st.pos.includes(x.pos)).flatMap(x => x.rows.map(r => ({ opp: r.opp, value: st.value(r) }))))
  const propSplits = buildPropSplits(
    rows.map(r => ({ value: st.value(r), home: r.home, opp: r.opp, date: ymdET(Date.parse(r.date)), season: r.season })),
    {
      line, side, opp, home: g ? homeNow : undefined,
      restDays: g ? restBefore(ymdET(Date.parse(g.kickoff)), nflDates) : null,
      curSeason: cur,
      teamDates: nflDates,
      defBuckets: defB,
      football: true,
    },
  )
  const insights = (
    <div className="space-y-3">
      {propsPred.ok ? (
        <div>
          <div className="text-[12px] font-semibold text-mute">Props model</div>
          <div className="mt-0.5 text-[15px] font-extrabold">{CONF_LABEL[propsPred.confidence]}</div>
          <div className="mt-1 text-[13px] leading-snug text-soft">{propsPred.drivers.map(d => d.label).join(' · ') || 'History only.'}</div>
        </div>
      ) : <div className="text-mute">{!propsPred.ok ? 'Needs at least 5 logged games.' : 'No props model for this market.'}</div>}
      <div>
        <div className="text-[12px] font-semibold text-mute">Off the Bench sim</div>
        {simP !== null ? (
          <div className="mt-1 text-[13px] text-soft">
            {pctText(simP, 0)} {side} {line}
            {pm ? ` · mean ${pmfMean(pm).toFixed(1)}` : ''}
            {pm ? ` · median ${pmfQuantile(pm, 0.5)}` : ''}
          </div>
        ) : <div className="mt-1 text-[13px] text-mute">Not in the sim.</div>}
      </div>
      {p.opp ? <p className="text-[12.5px] text-soft">Next game {homeNow ? 'vs' : '@'} {p.opp}{g ? ` · ${new Date(g.kickoff).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}` : ''}.</p>
        : <p className="text-[12.5px] text-soft" data-testid="bye-note">Bye week. {p.team} has no game on this week's schedule, so there is no current line. These are his logged games{rows.length ? `, last one ${fmtD(rows[rows.length - 1].date)} ${rows[rows.length - 1].home ? 'vs' : '@'} ${rows[rows.length - 1].opp}` : ''}.</p>}
      {!rl && <p className="text-[12px] text-mute">No posted sportsbook line, starting line is the Off the Bench (OTB) line.</p>}
    </div>
  )
  const logNode = (
    <div className="max-h-[380px] overflow-y-auto">
      <table className="tbl">
        <thead><tr><th>Wk</th><th>Opp</th><th>{st.label}</th><th /></tr></thead>
        <tbody>{[...rows].reverse().slice(0, 25).map(r => { const v = st.value(r); return <tr key={r.id}><td className="num text-mute">{r.season === cur ? r.week : `${String(r.season).slice(2)} · ${r.week}`}</td><td>{r.home ? 'vs' : '@'} {r.opp}</td><td className="num font-bold">{v}</td><td><span className={`chip !px-1.5 ${v > line ? '!text-good' : v < line ? '!text-bad' : ''}`}>{v > line ? 'over' : v < line ? 'under' : 'push'}</span></td></tr> })}</tbody>
      </table>
    </div>
  )
  const trendNode = (
    <div className="px-1 py-2"><Trend vals={vals} line={line} side={side} /></div>
  )
  const splitsNode = (
    <div className="divide-y divide-ink-700" data-testid="hit-rows">
      {([['At home', rows.filter(r => r.home).map(st.value)], ['On the road', rows.filter(r => !r.home).map(st.value)], ['All logged', vals]] as [string, number[]][]).map(([label, v]) => (
        <div key={label} className="flex items-center justify-between px-1 py-2.5">
          <span className="text-[13px] font-semibold">{label}</span>
          <span className="num text-[14px] font-bold">{v.length ? `${Math.round(((side === 'over' ? hitRate(v, line).over : hitRate(v, line).under) / v.length) * 100)}%` : 'n/a'} <span className="text-[11px] text-mute">{v.length} g</span></span>
        </div>
      ))}
    </div>
  )

  return (
    <>
    {g ? <WeatherNote weather={slateWeather(g)} className="mb-3" /> : null}
    <PropSheet
      variant="sheet"
      testId="research-player"
      closeTo={`/${fb().sport}/research`}
      matchupTo={g ? `/${fb().sport}/game/${g.id}/players` : undefined}
      name={p.name}
      pos={p.pos}
      team={p.team}
      teamColor={team ? tcolor(team) : '#555'}
      headshot={espnHeadshot(fb().headshot, id, 200, 146)}
      logo={teamLogo(p.team, fb().sport === 'cfb' ? 'cfb' : 'nfl')}
      marketName={st.label}
      markets={stats.map(x => ({ id: x.id, label: x.label }))}
      marketId={st.id}
      onMarket={id => { const n = new URLSearchParams(sp); n.set('stat', id); n.delete('line'); setSp(n, { replace: true }) }}
      windows={sheetWins}
      windowId={win}
      onWindow={id => set('range', id)}
      side={side}
      onSide={v => set('side', v)}
      line={line}
      odds={ul.odds}
      oddsSet={ul.oddsSet}
      step={st.step <= 1 ? 0.5 : st.step}
      onLine={setLine}
      onOdds={ul.setOdds}
      custom={ul.custom}
      onResetLine={resetLine}
      srcLabel={[lineSrcLabel(lineSrc, rl), marketHitLabel(rl?.books, line, st.id, side)].filter(Boolean).join(' · ')}
      showEv={ul.custom}
      pred={propsPred}
      sim={{ p: simP, push: pm && pm.scale === 1 && Number.isInteger(line) ? pEq(pm, line) : 0, mean: pm ? pmfMean(pm) : undefined, median: pm ? String(pmfQuantile(pm, 0.5)) : undefined, note: 'Not in the sim.' }}
      bars={bars}
      support={support}
      splits={propSplits}
      live={lv ? <LiveBar r={lv} line={line} side={side} label={SHORT_LBL(st.id)} size="md" /> : undefined}
      bookBoard={rl ? <BookBoard real={rl} line={line} /> : undefined}
      dockExtra={<SlipButton leg={g && (propsPred.ok || simP != null) ? () => ({
        sport: fb().sport, gameId: g.id, tip: Date.parse(g.kickoff), pid: id, name: p.name, team: p.team, opp, home: homeNow,
        m: st.id, ml: SHORT_LBL(st.id), line, side, p: propsPred.ok ? (side === 'over' ? propsPred.pOver : propsPred.pUnder) : simP!, src: propsPred.ok ? 'props' : 'sim',
        headshot: espnHeadshot(fb().headshot, id, 200, 146), color: team ? tcolor(team) : undefined, hist: legHist(rows.map(r => ({ key: r.id, v: st.value(r) })), line, side),
      }) : null} />}
      mates={cx.mateRows(id, st.id, line, side, outIds, mid => (g ? fbStatus(g, mid) : undefined))}
      notes={opp ? ctxNotes(cx.ctx(id, st.id, opp, new Set()), opp, st.label.toLowerCase(), cx.allowInfo(st.id, opp).n, cx.paceInfo(opp).n, false) : undefined}
      insights={insights}
      extras={[
        { id: 'splits', label: 'Splits', node: splitsNode },
        { id: 'trends', label: 'Trend', node: trendNode },
        { id: 'gamelog', label: 'Game log', node: logNode },
      ]}
      footerNote={<>Data built {new Date(res.builtAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Game logs, games he played. <Link className="tap text-brand underline" to={`/player/${fb().sport}/${id}`}>Player page</Link></>}
    />
    </>
  )
}


function Bars({ rows, st, line }: { rows: GlRow[]; st: RStat; line: number }) {
  const [box, w] = useWidth<HTMLDivElement>()
  const W = Math.max(280, w || 560), H = 190, padB = 34, padT = 14
  const vals = rows.map(st.value)
  const top = Math.max(...vals, line, 1) * 1.12
  const slot = W / Math.max(1, rows.length), bw = Math.max(5, Math.min(34, slot * 0.7))
  const y = (v: number) => H - padB - (v / top) * (H - padB - padT)
  return (
    <div ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={`${st.label} by game`} data-testid="game-bars">
        {rows.map((r, i) => { const v = vals[i], x = i * slot + (slot - bw) / 2; return (
          <g key={r.id}>
            <rect x={x} y={y(v)} width={bw} height={Math.max(2, H - padB - y(v))} rx={2} fill={v > line ? C_OVER : v < line ? C_UNDER : '#98948b'} stroke="none" className="gl-b"><title>{`Week ${r.week} ${r.home ? 'vs' : '@'} ${r.opp}: ${v}`}</title></rect>
            {slot >= 16 && <text x={x + bw / 2} y={y(v) - 3} textAnchor="middle" fontSize={10} fontWeight={700} fill="#f4f4ee">{v}</text>}
            {(rows.length <= 12 || i % 2 === 0 || slot >= 28) && <text x={x + bw / 2} y={H - 18} textAnchor="middle" fontSize={9.5} fill="#98948b">{r.opp}</text>}
            <text x={x + bw / 2} y={H - 6} textAnchor="middle" fontSize={9} fill="#6e6a62">{r.week}</text>
          </g>
        ) })}
        <line x1={0} x2={W} y1={y(line)} y2={y(line)} stroke="#0090e8" strokeWidth={2} strokeDasharray="6 4" className="gl-mark" />
        <text x={W - 2} y={y(line) - 4} textAnchor="end" fontSize={11} fontWeight={800} fill="#0090e8">{line}</text>
      </svg>
    </div>
  )
}

function Trend({ vals, line, side = 'over' }: { vals: number[]; line: number; side?: 'over' | 'under' }) {
  const [box, w] = useWidth<HTMLDivElement>()
  const W = Math.max(280, w || 560), H = 170, pad = 24
  if (vals.length < 3) return <div className="py-6 text-center text-[13px] text-mute">Not enough games.</div>
  const roll = rolling(vals, 5)
  const lo = Math.min(...roll, ...vals, line) * 0.9, hi = Math.max(...roll, ...vals, line) * 1.08
  const x = (i: number) => pad + (i / (vals.length - 1)) * (W - pad * 2)
  const y = (v: number) => H - pad - ((v - lo) / (hi - lo || 1)) * (H - pad * 2)
  return (
    <div ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label="Rolling average" data-testid="trend">
        <line x1={pad} x2={W - pad} y1={y(line)} y2={y(line)} stroke="#0090e8" strokeDasharray="6 4" strokeWidth={2} />
        <polyline points={vals.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="#5a5750" strokeWidth={1.5} />
        {vals.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={3.2} fill={v === line ? '#98948b' : (side === 'over' ? v > line : v < line) ? C_OVER : C_UNDER} stroke="#1d1d1d" strokeWidth={1} />)}
        <polyline points={roll.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="#f4f4ee" strokeWidth={3} strokeLinejoin="round" />
        <text x={W - pad} y={y(line) - 5} textAnchor="end" fontSize={11} fontWeight={800} fill="#0090e8">line {line}</text>
        <text x={pad} y={H - 4} fontSize={10} fill="#98948b">oldest</text><text x={W - pad} y={H - 4} textAnchor="end" fontSize={10} fill="#98948b">latest</text>
      </svg>
    </div>
  )
}

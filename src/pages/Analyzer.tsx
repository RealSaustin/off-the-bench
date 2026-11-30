import { useCallback, useMemo } from 'react'
import { useStore } from '../store'
import { Spinner } from '../ui'
import { bookFor } from '../markets'
import { pOver, pmfMean } from '../sim/pmf'
import { teamByAbbr } from '../data/nbaTeams'
import { useResearch } from '../research/data'
import { RESEARCH_STATS, type ResearchStat } from '../research/stats'
import { hoopsRailPicks } from '../props/hoopsRail'
import PropAnalyzer from '../components/analyzer/PropAnalyzer'
import { disagrees, medianLine, rankPicks, espnHeadshot, teamRowStats, pickRates, type AzMarket, type AzPick, type AzProfile, type AzProfileMarket, type AzRow, type AzTeamCard } from '../components/analyzer/types'
import { teamByAbbrSport } from '../hub/teamSearch'
import { teamLogo } from '../logos'
import { lp, rules, isCbb } from '../league'
import { shownSideChance } from '../sim/calibration'
import { getUserLine, useUserLineTick, userLineKey } from '../research/userLine'
import type { GameRow } from '../research/types'
import { oppDefenseZAll, propsPredict, restBefore, ymdET, type PriorGame } from '../propsModel/model'
import { defenseBuckets } from '../research/propSplits'
import { hoopsCtxIndex } from '../propsModel/sources'
import { ctxNotes } from '../propsModel/ctxIndex'
import { playerAvail, sittingIds } from '../lib/avail'
import { realFor, useLinesUpdating, useRealLines } from '../odds/realOdds'
import EdgeBoard, { edgePick, type EdgeMeta } from '../odds/EdgeBoard'
import { calibrateOver } from '../sim/calibration'
import type { Side } from '../odds/edges'

const mk = (s: ResearchStat): AzMarket => ({ id: s.id, label: s.label, name: s.name, step: s.step })
const FIRST: AzMarket = { id: 'first', label: '1st BKT', name: 'First basket', step: 0.5, simOnly: true }
/** Markets the rail ranks, with the recent average a player needs before the market is worth listing for him */
const RAIL: [string, number][] = [['pts', 8], ['reb', 3.5], ['ast', 2.5], ['3pm', 1], ['pra', 15]]
/** Projected minutes tonight a player needs before the rail ranks him */
const MIN_MINUTES = 15
const PROFILE_IDS = ['pts', 'reb', 'ast', '3pm', 'pra', 'pr', 'pa', 'ra', 'stl', 'blk', 'to']
const md = (d: number) => `${Math.floor((d % 10000) / 100)}/${d % 100}`
const msOf = (d: number) => Date.UTC(Math.floor(d / 10000), Math.floor((d % 10000) / 100) - 1, d % 100)
/** Game time label, cached per tipoff: toLocaleString is slow and the rail asks for the same few tipoffs once per player and market */
const whenMemo = new Map<string, string>()
const when = (iso: string) => { let v = whenMemo.get(iso); if (v === undefined) { v = new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }); whenMemo.set(iso, v) } return v }
const seasonLabel = (y: number) => `${y - 1}-${String(y).slice(2)}`
const toRows = (rows: GameRow[], st: ResearchStat): AzRow[] => rows.filter(r => r.min > 0).map(r => ({ key: `${r.eventId}`, ms: msOf(r.date), label: md(r.date), opp: r.opp, home: r.home, season: r.season, v: st.value(r), min: r.min, date: r.date }))
const toPrior = (rows: GameRow[], st: ResearchStat): PriorGame[] => rows.filter(r => r.min > 0).map(r => ({ value: st.value(r), home: r.home, opp: r.opp, date: r.date, min: r.min, season: r.season }))

/** The NBA side of the Prop Analyzer: research logs plus tonight's sims. Lines come from the book snapshot when one exists, else the L10 average. */
export default function NbaAnalyzer({ q, game, mode }: { q?: string; game?: string; mode?: 'edges' } = {}) {
  const s = useStore()
  const r = useResearch()
  const data = r.status === 'ready' ? r.data : null
  const games = useMemo(() => [...s.dayGames].sort((a, b) => a.tipoff.localeCompare(b.tipoff)), [s.dayGames])
  const { baseTeamById, overrides } = s // stable until the teams or the user's switches change
  const statusOf = useCallback((team: string, id: string) => baseTeamById(team)?.injuries?.find(i => i.id === id)?.espnStatus, [baseTeamById])
  const lineTick = useUserLineTick()
  const league = isCbb() ? 'CBB' : 'NBA'
  const realLg = isCbb() ? 'cbb' as const : 'nba' as const
  const real = useRealLines(realLg)
  const linesUpdating = useLinesUpdating(realLg)
  const { defZ, defBuckets } = useMemo(() => {
    const out = new Map<string, Map<string, number>>()
    const buckets: Record<string, { top10: string[]; bottom10: string[] }> = {}
    if (!data) return { defZ: out, defBuckets: buckets }
    for (const st of RESEARCH_STATS) {
      const allowed: { opp: string; value: number }[] = []
      for (const pl of data.players) for (const r of pl.rows) if (r.min > 0) allowed.push({ opp: r.opp, value: st.value(r) })
      const inner = oppDefenseZAll(allowed)
      out.set(st.id, inner)
      const b = defenseBuckets(allowed)
      if (b) buckets[st.id] = b
    }
    return { defZ: out, defBuckets: buckets }
  }, [data])
  const cx = useMemo(() => (data ? hoopsCtxIndex(data, league) : null), [data, league])
  // Teammates who sit tonight by the shared injury rule, per team
  const outFor = useCallback((team: string) => sittingIds(baseTeamById(team), overrides), [baseTeamById, overrides])
  const availOf = useCallback((team: string, id: string) => { const a = playerAvail(baseTeamById(team), id, overrides[id]); return a.level === 'active' ? undefined : a.label }, [baseTeamById, overrides])
  const teamDates = useMemo(() => {
    const m = new Map<string, number[]>()
    if (!data) return m
    for (const pl of data.players) for (const r of pl.rows) {
      const a = m.get(r.team) ?? []
      a.push(r.date); m.set(r.team, a)
    }
    return m
  }, [data])

  const picks = useMemo(() => {
    if (!data || mode === 'edges') return []
    const out = hoopsRailPicks({
      league, espn: rules().espn, curSeason: data.curSeason, players: data.players, games,
      summaryOf: id => s.sims[id]?.summary,
      minutesOf: (team, id) => s.teamById(team)?.players.find(x => x.id === id)?.minutes,
      lineOf: (gid, pid, id, sim) => {
        // user line, then the real market line, then the daily book snapshot, then his L10 median
        const rl = realFor(real, gid, pid, id)
        const saved = getUserLine(userLineKey(league, pid, id)); if (saved) return { line: saved.line, src: 'user', real: rl }
        if (rl) return { line: rl.line, src: 'real', real: rl }
        const book = bookFor(s.book, gid, pid, sim); return book ? { line: book.line, src: 'book' } : null
      },
      statusOf, defZ, teamDates,
      ctxOf: (pid, id, opp, team) => cx?.ctx(pid, id, opp, outFor(team)),
    })
    return rankPicks(out)
  }, [data, games, s.sims, s.book, statusOf, lineTick, league, defZ, defBuckets, teamDates, cx, outFor, real, mode])

  const profileFor = useCallback((playerId: string, gameId: string): AzProfile | null => {
    const p = data?.byId.get(playerId), g = games.find(x => x.id === gameId)
    if (!p || !g || !data) return null
    const sum = s.sims[g.id]?.summary
    const sp = sum?.players.find(x => x.id === p.id)
    const home = p.team === g.homeId
    const markets: AzProfileMarket[] = PROFILE_IDS.map(id => {
      const st = RESEARCH_STATS.find(x => x.id === id)!
      const rows = toRows(p.rows, st)
      const rl = realFor(real, g.id, p.id, id)
      const book = rl ? null : bookFor(s.book, g.id, p.id, st.sim)
      return { market: mk(st), rows, pmf: sp?.stats[st.sim], calStat: st.sim, line: rl?.line ?? book?.line ?? medianLine(rows.slice(-10).map(x => x.v)), lineSrc: rl ? 'real' : book ? 'book' : 'avg', real: rl }
    })
    const fb = sum?.first?.scorer?.[p.id]
    if (fb !== undefined) markets.push({ market: FIRST, rows: [], pmf: undefined, simYes: fb, line: 0.5, lineSrc: 'sim' })
    const opp = home ? g.awayId : g.homeId
    const oz: Record<string, number> = {}
    for (const [id, inner] of defZ) oz[id] = inner.get(opp) ?? 0
    return {
      league: isCbb() ? 'CBB' : 'NBA', curSeason: data.curSeason, playerId: p.id, name: p.name, team: p.team, teamColor: teamByAbbr(p.team)?.color ?? '#3d3d3b', pos: p.pos, status: statusOf(p.team, p.id), headshot: espnHeadshot(rules().espn as 'nba', p.id),
      opp, home, when: when(g.tipoff),
      restDays: restBefore(ymdET(Date.parse(g.tipoff)), teamDates.get(p.team) ?? []),
      oppZ: oz,
      defBuckets,
      teamDates: teamDates.get(p.team) ?? [],
      seasons: [{ id: data.curSeason, label: seasonLabel(data.curSeason) }, { id: data.prevSeason, label: seasonLabel(data.prevSeason) }],
      markets, researchHref: (m, line) => m === 'first' ? lp(`/game/${g.id}/game`) : lp(`/research/${p.id}?stat=${m}&line=${line}`),
      ctxFor: m => cx?.ctx(p.id, m, opp, outFor(p.team)),
      mateRowsFor: (m, line, sd) => cx?.mateRows(p.id, m, line, sd, outFor(p.team), id => availOf(p.team, id)) ?? [],
      notesFor: m => { if (!cx) return []; const st = RESEARCH_STATS.find(x => x.id === m); return ctxNotes(cx.ctx(p.id, m, opp, new Set()), opp, st?.label ?? m, cx.allowInfo(m, opp).n, cx.paceInfo(opp).n, true) },
    }
  }, [data, games, s.sims, s.book, statusOf, lineTick, league, defZ, defBuckets, teamDates, cx, outFor, availOf, real])

  // Edges board helpers: player and game labels, markets, and the sim at any line
  const edgeMeta = useCallback((pid: string, gid: string): EdgeMeta | null => {
    const p = data?.byId.get(pid), g = games.find(x => x.id === gid)
    if (!p || !g) return null
    const home = p.team === g.homeId
    const sport = isCbb() ? 'cbb' : 'nba'
    return { name: p.name, team: p.team, teamColor: teamByAbbr(p.team)?.color ?? '#3d3d3b', pos: p.pos, opp: home ? g.awayId : g.homeId, home, when: when(g.tipoff), headshot: espnHeadshot(rules().espn as 'nba', p.id), logo: teamLogo(p.team, sport) }
  }, [data, games])
  const edgeMarket = useCallback((id: string) => { const st = RESEARCH_STATS.find(x => x.id === id); return st ? mk(st) : null }, [])
  const pmfOf = useCallback((gid: string, pid: string, id: string) => { const st = RESEARCH_STATS.find(x => x.id === id); return st ? s.sims[gid]?.summary?.players.find(x => x.id === pid)?.stats[st.sim] : undefined }, [s.sims])
  const simSide = useCallback((gid: string, pid: string, id: string, L: number, side: Side) => {
    const pm = pmfOf(gid, pid, id); if (!pm) return undefined
    const o = calibrateOver(RESEARCH_STATS.find(x => x.id === id)?.sim, pOver(pm, L), league)
    return side === 'over' ? o : 1 - o
  }, [pmfOf, league])
  const simMean = useCallback((gid: string, pid: string, id: string) => { const pm = pmfOf(gid, pid, id); return pm ? pmfMean(pm) : undefined }, [pmfOf])
  const pickFor = useCallback((key: string) => edgePick(key, real, edgeMeta, edgeMarket, simMean, simSide), [real, edgeMeta, edgeMarket, simMean, simSide])

  // A searched team with no game on the day picked: its next baked game if there is one, and its players' recent form. Never a book line.
  const teamLookup = useCallback((abbr: string): AzTeamCard | null => {
    if (!data || games.some(g => g.homeId === abbr || g.awayId === abbr)) return null
    const sport = isCbb() ? 'cbb' : 'nba'
    const meta = teamByAbbrSport(abbr, sport)
    const now = Date.now()
    const next = s.allGames.filter(g => (g.homeId === abbr || g.awayId === abbr) && Date.parse(g.tipoff) > now - 3 * 3600_000).sort((a, b) => a.tipoff.localeCompare(b.tipoff))[0]
    const status = next ? `Next game ${when(next.tipoff)} ${next.homeId === abbr ? 'vs' : '@'} ${next.homeId === abbr ? next.awayId : next.homeId}, on another day` : `No game on the ${rules().label} schedule in this build`
    const pts = RESEARCH_STATS.find(x => x.id === 'pts')!
    const players = data.players.filter(p => p.team === abbr).map(p => {
      const played = p.rows.filter(x => x.min > 0)
      if (played.length < 3) return null
      const lr = played[played.length - 1]
      return {
        playerId: p.id, name: p.name, pos: p.pos, headshot: espnHeadshot(rules().espn as 'nba', p.id), teamColor: teamByAbbr(p.team)?.color ?? '#3d3d3b', market: mk(pts),
        ...teamRowStats(played.map(pts.value), played.filter(x => x.season === data.curSeason).map(pts.value)),
        last: `${md(lr.date)} ${lr.home ? 'vs' : '@'} ${lr.opp}`,
        lastMs: msOf(lr.date),
        href: lp(`/research/${p.id}?stat=pts`),
      }
    }).filter((x): x is NonNullable<typeof x> => !!x)
    // Players who have not played in three weeks (injured, traded, out of the rotation) go last
    const latest = Math.max(0, ...players.map(x => x.lastMs))
    const stale = (x: { lastMs: number }) => (x.lastMs < latest - 21 * 86400_000 ? 1 : 0)
    players.sort((a, b) => stale(a) - stale(b) || b.l10avg - a.l10avg)
    players.splice(10)
    return { abbr, name: meta?.name ?? abbr, logo: teamLogo(abbr, sport), status, bye: false, players, teamHref: meta?.id ? `/team/${sport}/${meta.id}` : undefined }
  }, [data, games, s.allGames])

  if (r.status === 'loading') return <div className="min-h-[100svh] space-y-3 py-4" aria-busy="true"><div className="flex items-center gap-3 text-[13px] text-soft"><Spinner />Loading research data</div><div className="skeleton h-[120px]" /><div className="skeleton h-[220px]" /><div className="skeleton h-[220px]" /></div>
  if (r.status === 'missing') return <div className="panel p-6 text-soft">The research file is not on this site yet, so the analyzer has no game logs to show.</div>
  if (!games.length && s.phase !== 'sim' && mode !== 'edges') return <div className="panel p-6 text-soft">No games left to play on the baked schedule today. Pick another day on the Sims page, or check back when the daily build refreshes.</div>
  return (
    <PropAnalyzer sport={rules().label} picks={picks} profileFor={profileFor} loading={mode !== 'edges' && s.phase === 'sim'} teamLookup={mode === 'edges' ? undefined : teamLookup} q={q} game={game}
      pickFor={mode === 'edges' ? pickFor : undefined}
      board={mode === 'edges' ? open => <EdgeBoard sport={rules().label} feed={real} updating={linesUpdating} games={games.map(g => ({ id: g.id, label: `${g.awayId}@${g.homeId}`, ms: Date.parse(g.tipoff) }))} game={game ?? 'all'} q={q ?? ''} meta={edgeMeta} market={edgeMarket} simSide={simSide} simMean={simMean} onOpen={open} /> : undefined}
      games={games.map(g => ({ id: g.id, label: `${g.awayId}@${g.homeId}`, when: when(g.tipoff), ms: Date.parse(g.tipoff) }))}
      markets={RAIL.map(([id]) => mk(RESEARCH_STATS.find(x => x.id === id)!))} />
  )
}

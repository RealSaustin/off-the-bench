import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNfl, loadNflResearch } from '../store'
import { fb } from '../sportCfg'
import { dropDnp } from '../played'
import { Spinner } from '../../ui'
import { pOver, pmfMean } from '../../sim/pmf'
import { shownSideChance } from '../../sim/calibration'
import { getUserLine, useUserLineTick, userLineKey } from '../../research/userLine'
import { oppDefenseZAll, propsPredict, restBefore, ymdET, type PriorGame } from '../../propsModel/model'
import { defenseBuckets } from '../../research/propSplits'
import { tcolor } from '../lib'
import { R_STATS, primaryStat, type ResFile, type RStat } from '../research'
import PropAnalyzer from '../../components/analyzer/PropAnalyzer'
import { disagrees, medianLine, rankPicks, espnHeadshot, teamRowStats, pickRates, type AzMarket, type AzPick, type AzProfile, type AzProfileMarket, type AzRow, type AzTeamCard } from '../../components/analyzer/types'
import { teamByAbbrSport } from '../../hub/teamSearch'
import { teamLogo } from '../../logos'
import type { NflSlateGame } from '../bundle'
import { fbCtxIndex, fbOut, fbStatus } from '../../propsModel/sources'
import { fbRailPicks } from '../../props/fbRail'
import { ctxNotes } from '../../propsModel/ctxIndex'
import { realFor, useLinesUpdating, useRealLines } from '../../odds/realOdds'
import EdgeBoard, { edgePick, type EdgeMeta } from '../../odds/EdgeBoard'
import { calibrateOver } from '../../sim/calibration'
import type { Side } from '../../odds/edges'

const SHORT: Record<string, string> = {
  pyds: 'Pass yds', cmp: 'Cmp', att: 'Pass att', ptd: 'Pass TD', int: 'INT', ryds: 'Rush yds', ratt: 'Carries', lrush: 'Long rush', rec: 'Rec', ryd: 'Rec yds',
  lrec: 'Long rec', tgt: 'Targets', scrim: 'R+R yds', tds: 'TD', dtk: 'Tkl+Ast', dsol: 'Solo', dsk: 'Sacks', dtfl: 'TFL', dint: 'Def INT', dpd: 'PD', kpts: 'K pts',
}
const mk = (s: RStat): AzMarket => ({ id: s.id, label: SHORT[s.id] ?? s.label, name: s.label, step: s.step })
/** What the rail ranks for each position, with the recent average a player needs before the market is listed for him */
const RAIL: Record<string, [string, number][]> = {
  QB: [['pyds', 150], ['ptd', 0.8], ['ryds', 15]], RB: [['ryds', 20], ['scrim', 30], ['rec', 1.8], ['tds', 0.25]], WR: [['ryd', 25], ['rec', 2], ['tds', 0.2]], TE: [['ryd', 20], ['rec', 2], ['tds', 0.15]],
  LB: [['dtk', 3]], S: [['dtk', 3]], CB: [['dtk', 2.5]], DL: [['dtk', 2]], K: [['kpts', 5]],
}
const RAIL_IDS = ['pyds', 'ptd', 'ryds', 'scrim', 'ryd', 'rec', 'tds', 'dtk', 'kpts']
/** Game time label, cached per tipoff: toLocaleString is slow and the rail asks for the same few tipoffs once per player and market */
const whenMemo = new Map<string, string>()
const when = (iso: string) => { let v = whenMemo.get(iso); if (v === undefined) { v = new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }); whenMemo.set(iso, v) } return v }
const st = (id: string) => R_STATS.find(x => x.id === id)!

export default function NflAnalyzer({ q, game, mode }: { q?: string; game?: string; mode?: 'edges' } = {}) {
  const s = useNfl()
  const [res, setRes] = useState<ResFile | null | undefined>(undefined)
  useEffect(() => { loadNflResearch<ResFile>().then(f => setRes(dropDnp(f))) }, [])
  const games = useMemo(() => {
    const pick = s.selGames.length ? s.selGames : s.open
    return [...pick].sort((x, y) => x.kickoff.localeCompare(y.kickoff))
  }, [s.selGames, s.open])
  const byTeam = useMemo(() => { const m = new Map<string, NflSlateGame>(); for (const g of games) { m.set(g.home.abbr, g); m.set(g.away.abbr, g) } return m }, [games])
  const side = (g: NflSlateGame, team: string) => (g.home.abbr === team ? g.home : g.away)
  const lineTick = useUserLineTick()
  const realLg = fb().propLeague === 'CFB' ? 'cfb' as const : 'nfl' as const
  const real = useRealLines(realLg)
  const linesUpdating = useLinesUpdating(realLg)
  const { defZ, defBuckets } = useMemo(() => {
    const out = new Map<string, Map<string, number>>()
    const buckets: Record<string, { top10: string[]; bottom10: string[] }> = {}
    if (!res) return { defZ: out, defBuckets: buckets }
    for (const R of R_STATS) {
      const allowed: { opp: string; value: number }[] = []
      for (const pl of res.players) {
        if (!R.pos.includes(pl.pos)) continue
        for (const r of pl.rows) allowed.push({ opp: r.opp, value: R.value(r) })
      }
      const inner = oppDefenseZAll(allowed)
      out.set(R.id, inner)
      const b = defenseBuckets(allowed)
      if (b) buckets[R.id] = b
    }
    return { defZ: out, defBuckets: buckets }
  }, [res])
  const cx = useMemo(() => (res ? fbCtxIndex(res, fb().propLeague) : null), [res])
  const teamDates = useMemo(() => {
    const m = new Map<string, number[]>()
    if (!res) return m
    for (const pl of res.players) for (const r of pl.rows) {
      const a = m.get(pl.team) ?? []
      a.push(ymdET(Date.parse(r.date))); m.set(pl.team, a)
    }
    return m
  }, [res])
  const toPrior = (rows: ResFile['players'][0]['rows'], R: RStat): PriorGame[] => rows.map(r => ({
    value: R.value(r), home: r.home, opp: r.opp, date: ymdET(Date.parse(r.date)), min: r.stats?.snaps ?? r.stats?.offensiveSnaps ?? 0, season: r.season,
  }))

  const picks = useMemo(() => {
    if (!res || mode === 'edges') return []
    const out = fbRailPicks({
      league: fb().propLeague, headshot: fb().headshot, res, games,
      simOf: (gid, pid) => s.sims[gid]?.summary.players.find(x => x.id === pid),
      teamColor: (g, team) => tcolor(side(g as NflSlateGame, team)),
      lineOf: (pid, id) => getUserLine(userLineKey(fb().propLeague, pid, id))?.line ?? null,
      realOf: (gid, pid, id) => realFor(real, gid, pid, id),
      defZ, teamDates,
      ctxOf: (g, pid, id, opp, team) => cx?.ctx(pid, id, opp, fbOut(g as NflSlateGame, team)),
    })
    return rankPicks(out)
  }, [res, games, s.sims, lineTick, defZ, defBuckets, teamDates, cx, real, mode])

  const profileFor = useCallback((playerId: string, gameId: string): AzProfile | null => {
    const p = res?.players.find(x => x.id === playerId), g = games.find(x => x.id === gameId)
    if (!p || !g || !res) return null
    const sp = s.sims[g.id]?.summary.players.find(x => x.id === p.id)
    const home = g.home.abbr === p.team
    const markets: AzProfileMarket[] = R_STATS.filter(R => R.pos.includes(p.pos)).map(R => {
      const rows: AzRow[] = p.rows.map(r => ({ key: r.id, ms: Date.parse(r.date), label: `WK ${r.week}`, opp: r.opp, home: r.home, season: r.season, v: R.value(r), min: r.stats?.snaps ?? r.stats?.offensiveSnaps ?? 0, date: ymdET(Date.parse(r.date)) }))
      const rl = realFor(real, g.id, p.id, R.id)
      return { market: mk(R), rows, pmf: R.sim ? sp?.stats[R.sim] : undefined, calStat: R.sim ?? undefined, line: rl?.line ?? medianLine(rows.slice(-10).map(x => x.v)), lineSrc: rl ? 'real' : 'avg', real: rl }
    })
    // the rail's markets first, in the same order as the tabs on the NBA side
    const order = (RAIL[p.pos] ?? []).map(([id]) => id)
    markets.sort((a, b) => (order.indexOf(a.market.id) + 1 || 99) - (order.indexOf(b.market.id) + 1 || 99))
    const opp = home ? g.away.abbr : g.home.abbr
    const oz: Record<string, number> = {}
    for (const [id, inner] of defZ) oz[id] = inner.get(opp) ?? 0
    return {
      league: fb().propLeague, curSeason: res.season, playerId: p.id, name: p.name, team: p.team, teamColor: tcolor(side(g, p.team)), pos: p.pos, status: sp?.status, headshot: espnHeadshot(fb().headshot, p.id),
      opp, home, when: when(g.kickoff),
      restDays: restBefore(ymdET(Date.parse(g.kickoff)), teamDates.get(p.team) ?? []),
      oppZ: oz,
      defBuckets,
      teamDates: teamDates.get(p.team) ?? [],
      seasons: [{ id: res.season, label: String(res.season) }, { id: res.season - 1, label: String(res.season - 1) }],
      markets, researchHref: (m, line) => `/${fb().sport}/research/${p.id}?stat=${m}&line=${line}`,
      ctxFor: m => cx?.ctx(p.id, m, opp, fbOut(g, p.team)),
      mateRowsFor: (m, line, sd) => cx?.mateRows(p.id, m, line, sd, fbOut(g, p.team), id => fbStatus(g, id)) ?? [],
      notesFor: m => (cx ? ctxNotes(cx.ctx(p.id, m, opp, new Set()), opp, (R_STATS.find(x => x.id === m)?.label ?? m).toLowerCase(), cx.allowInfo(m, opp).n, cx.paceInfo(opp).n, false) : []),
    }
  }, [res, games, s.sims, defZ, defBuckets, teamDates, side, cx, real])

  // Edges board helpers
  const byId = useMemo(() => new Map((res?.players ?? []).map(p => [p.id, p])), [res])
  const edgeMeta = useCallback((pid: string, gid: string): EdgeMeta | null => {
    const p = byId.get(pid), g = games.find(x => x.id === gid)
    if (!p || !g) return null
    const home = g.home.abbr === p.team
    const sideTeam = home ? g.home : g.away
    const sport = fb().sport === 'cfb' ? 'cfb' : 'nfl'
    return { name: p.name, team: p.team, teamColor: tcolor(side(g, p.team)), pos: p.pos, opp: home ? g.away.abbr : g.home.abbr, home, when: when(g.kickoff), headshot: espnHeadshot(fb().headshot, p.id), teamId: sideTeam.id, logo: teamLogo(p.team, sport, { id: sideTeam.id, logo: sideTeam.logo }) }
  }, [byId, games])
  const edgeMarket = useCallback((id: string) => { const R = R_STATS.find(x => x.id === id); return R ? mk(R) : null }, [])
  const pmfOf = useCallback((gid: string, pid: string, id: string) => { const R = R_STATS.find(x => x.id === id); return R?.sim ? s.sims[gid]?.summary.players.find(x => x.id === pid)?.stats[R.sim] : undefined }, [s.sims])
  const simSide = useCallback((gid: string, pid: string, id: string, L: number, sd: Side) => {
    const pm = pmfOf(gid, pid, id); if (!pm) return undefined
    const o = calibrateOver(R_STATS.find(x => x.id === id)?.sim, pOver(pm, L), fb().propLeague)
    return sd === 'over' ? o : 1 - o
  }, [pmfOf])
  const simMean = useCallback((gid: string, pid: string, id: string) => { const pm = pmfOf(gid, pid, id); return pm ? pmfMean(pm) : undefined }, [pmfOf])
  const pickFor = useCallback((key: string) => edgePick(key, real, edgeMeta, edgeMarket, simMean, simSide), [real, edgeMeta, edgeMarket, simMean, simSide])

  // A searched team with no game in the ranked games: bye week, or a game on another day. Recent form only, no line invented.
  const teamLookup = useCallback((abbr: string): AzTeamCard | null => {
    if (!res || byTeam.has(abbr)) return null
    const sport = fb().sport === 'cfb' ? 'cfb' : 'nfl'
    const meta = teamByAbbrSport(abbr, sport)
    const next = s.nextGame(abbr)
    const played = !next && s.slate?.games.some(g => g.home.abbr === abbr || g.away.abbr === abbr)
    const status = next
      ? `Next game ${when(next.kickoff)} ${next.home.abbr === abbr ? 'vs' : '@'} ${next.home.abbr === abbr ? next.away.abbr : next.home.abbr}, on another day of this slate`
      : played ? `Already played this week, no game left on the ${fb().label} schedule` : `No game this week on the ${fb().label} schedule`
    const ORDER = ['QB', 'RB', 'WR', 'TE', 'K', 'DL', 'LB', 'CB', 'S']
    const players = res.players.filter(p => p.team === abbr && p.rows.length >= 3).map(p => {
      const R = st(primaryStat(p.pos))
      const vals = p.rows.map(R.value)
      const lr = p.rows[p.rows.length - 1]
      const d = new Date(lr.date)
      return {
        playerId: p.id, name: p.name, pos: p.pos, headshot: espnHeadshot(fb().headshot, p.id), teamColor: '#3d3d3b', market: mk(R),
        ...teamRowStats(vals, p.rows.filter(r => r.season === res.season).map(R.value)),
        last: `${d.getMonth() + 1}/${d.getDate()} ${lr.home ? 'vs' : '@'} ${lr.opp}`,
        lastMs: d.getTime(),
        href: `/${fb().sport}/research/${p.id}?stat=${R.id}`,
      }
    })
    // Anyone who has not played in three weeks (injured reserve, benched) goes last
    const latest = Math.max(0, ...players.map(x => x.lastMs))
    const stale = (x: { lastMs: number }) => (x.lastMs < latest - 21 * 86400_000 ? 1 : 0)
    players.sort((a, b) => stale(a) - stale(b) || ORDER.indexOf(a.pos) - ORDER.indexOf(b.pos) || b.l10avg - a.l10avg)
    players.splice(14)
    return { abbr, name: meta?.name ?? abbr, logo: teamLogo(abbr, sport), status, bye: !next && !played, players, teamHref: meta?.id ? `/team/${sport}/${meta.id}` : undefined }
  }, [res, byTeam, s])

  if (res === undefined) return <div className="min-h-[100svh] space-y-3 py-4" aria-busy="true"><div className="flex items-center gap-3 text-[13px] text-soft"><Spinner />Loading game logs</div><div className="skeleton h-[120px]" /><div className="skeleton h-[220px]" /><div className="skeleton h-[220px]" /></div>
  if (res === null) return <div className="panel p-6 text-soft">No game logs were baked into this build.</div>
  if (!games.length && s.phase !== 'sim' && mode !== 'edges') return <div className="panel p-6 text-soft">No games left to play on this week's baked schedule. Pick another day or week on the Sims page.</div>
  return (
    <PropAnalyzer sport={fb().label} picks={picks} profileFor={profileFor} loading={mode !== 'edges' && s.phase === 'sim'} teamLookup={mode === 'edges' ? undefined : teamLookup} q={q} game={game}
      pickFor={mode === 'edges' ? pickFor : undefined}
      board={mode === 'edges' ? open => <EdgeBoard sport={fb().label} feed={real} updating={linesUpdating} games={games.map(g => ({ id: g.id, label: `${g.away.abbr}@${g.home.abbr}`, ms: Date.parse(g.kickoff) }))} game={game ?? 'all'} q={q ?? ''} meta={edgeMeta} market={edgeMarket} simSide={simSide} simMean={simMean} onOpen={open} /> : undefined}
      games={games.map(g => ({ id: g.id, label: `${g.away.abbr}@${g.home.abbr}`, when: when(g.kickoff), ms: Date.parse(g.kickoff) }))}
      markets={RAIL_IDS.map(id => mk(st(id)))} />
  )
}

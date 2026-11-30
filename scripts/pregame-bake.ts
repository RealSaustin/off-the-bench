/**
 * Saves our pregame sim for every game that has not started yet, so a final can show "our sim vs the real score" later.
 * Writes public/data/pregame/<sport>.json (one small file per sport, an append-only archive keyed by ESPN game id).
 *
 * Rules (no backfill, no post-hoc sims):
 *  - Only games whose tip is still ahead (at least PREGAME_LEAD_MIN minutes away) and within PREGAME_HOURS get simulated.
 *  - A game that has started keeps whatever entry it already had and is never re-simulated or created.
 *  - The sim is the app's default sim from the baked slate (same engine, same calibration, same seed rule, no user lineup switches).
 *  - An entry is re-run only when the slate it came from changed (a newer daily refresh), so repeated builds are quick.
 * The sims themselves still read only files the daily data build already wrote. After log grading, a later pass
 * fetches ESPN summaries for finished games whose box is not in those logs yet, so yesterday's top props get graded
 * at the 7 AM MT refresh even when the research bake lagged. Runs in `npm run build` after hub-bake.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { setHoops } from '../src/league'
import { registerCbbTeams } from '../src/data/nbaTeams'
import { simulateMany } from '../src/sim/engine'
import { biasHoopsSummary, biasNflSummary } from '../src/calibration/propBias'
import { simulateGame } from '../src/nfl/engine'
import { summarize } from '../src/nfl/summary'
import { setFb, NFL_CFG, CFB_CFG } from '../src/nfl/sportCfg'
import { hashString } from '../src/sim/rng'
import { pmfMean, pmfQuantile, type Pmf } from '../src/sim/pmf'
import type { PregameEntry, PregameFile } from '../src/hub/recap'
import { unpackRow, type ResearchPlayer } from '../src/research/types'
import { RESEARCH_STATS } from '../src/research/stats'
import { hoopsDefZ, hoopsRailPicks, hoopsTeamDates } from '../src/props/hoopsRail'
import { fbDefZ, fbRailPicks, fbTeamDates } from '../src/props/fbRail'
import { hoopsCtxIndex, fbCtxIndex, fbOut } from '../src/propsModel/sources'
import { sittingIds } from '../src/lib/avail'
import { R_STATS, type ResFile } from '../src/nfl/research'
import { dropDnp } from '../src/nfl/played'
import { tcolor } from '../src/nfl/lib'
import { gradeOf, logPicks, trackDay, type TrackFile } from '../src/props/track'
import { gradeTrackFromSummaries } from '../src/props/gradeLive'
import type { ResearchData } from '../src/research/data'

if (process.env.PREGAME_SKIP === '1') { console.log('pregame: skipped (PREGAME_SKIP=1)'); process.exit(0) }
const NOW = Date.now()
const HOURS = Number(process.env.PREGAME_HOURS ?? 36)
const LEAD = Number(process.env.PREGAME_LEAD_MIN ?? 5) * 60_000
const KEEP_DAYS = 75
const OUT = 'public/data/pregame'
const read = <T,>(p: string): T | null => (existsSync(`public/data/${p}`) ? (JSON.parse(readFileSync(`public/data/${p}`, 'utf8')) as T) : null)
const r1 = (x: number) => Math.round(x * 10) / 10
const want = (tip: string) => { const t = Date.parse(tip); return Number.isFinite(t) && t - NOW >= LEAD && t - NOW <= HOURS * 3600e3 }

function load(sport: string): PregameFile {
  const f = read<PregameFile>(`pregame/${sport}.json`)
  return f && f.v === 1 ? f : { v: 1, sport, updatedAt: 0, games: {} }
}
function save(f: PregameFile) {
  const cut = NOW - KEEP_DAYS * 864e5
  for (const [id, e] of Object.entries(f.games)) if (Date.parse(e.tip) < cut) delete f.games[id]
  f.updatedAt = NOW
  mkdirSync(OUT, { recursive: true })
  writeFileSync(`${OUT}/${f.sport}.json`, JSON.stringify(f))
}
// The props track record: each game's Top props candidates, logged before tip and graded from the baked box scores later
const TRACK = 'public/data/proptrack'
function loadTrack(sport: string): TrackFile {
  const f = read<TrackFile>(`proptrack/${sport}.json`)
  return f && f.v === 1 ? f : { v: 1, sport, updatedAt: 0, games: {} }
}
function saveTrack(f: TrackFile) {
  const cut = NOW - KEEP_DAYS * 864e5
  for (const [id, e] of Object.entries(f.games)) if (Date.parse(e.tip) < cut) delete f.games[id]
  f.updatedAt = NOW
  mkdirSync(TRACK, { recursive: true })
  writeFileSync(`${TRACK}/${f.sport}.json`, JSON.stringify(f))
}
/** Grade every logged pick whose game should be over, from the box score in the baked game logs (no network) */
function gradeTrack(f: TrackFile, valueOf: (pid: string, gameId: string, market: string) => number | undefined, teamPlayed: (team: string, gameId: string) => boolean, doneAfterH: number) {
  let n = 0
  for (const g of Object.values(f.games)) {
    if (Date.parse(g.tip) > NOW - doneAfterH * 3600e3) continue
    let changed = false
    for (const p of g.picks) {
      if (p.r !== undefined) continue
      const v = valueOf(p.pid, g.id, p.m)
      if (v === undefined && !teamPlayed(p.team, g.id)) continue // box score not in the logs yet
      p.r = gradeOf(p, v); if (v !== undefined) p.v = v
      changed = true; n++
    }
    if (changed) g.gradedAt = NOW
  }
  return n
}

const pts = (p: Pmf) => ({ median: pmfQuantile(p, 0.5), mean: r1(pmfMean(p)) })

function hoops(lg: 'NBA' | 'CBB', sims: number) {
  setHoops(lg)
  const sport = lg === 'CBB' ? 'cbb' : 'nba'
  const slate = read<any>(`${lg === 'CBB' ? 'cbb/' : ''}slate.json`)
  const f = load(sport)
  const tf = loadTrack(sport)
  if (!slate) { console.log(`pregame ${sport}: no slate`); return }
  if (lg === 'CBB' && slate.teamInfo) registerCbbTeams(slate.teamInfo)
  const rf = read<any>(`${lg === 'CBB' ? 'cbb/' : ''}research.json`)
  const players: ResearchPlayer[] = rf ? rf.players.map((p: any) => ({ id: p.id, name: p.name, team: p.team, pos: p.pos, number: p.number, rows: p.rows.map(unpackRow) })) : []
  const defZ = hoopsDefZ(players), teamDates = hoopsTeamDates(players)
  const cx = hoopsCtxIndex({ players } as ResearchData, lg)
  const teams = new Map<string, any>((slate.teams ?? []).map((t: any) => [t.id, t]))
  // Same seed rule as the app (src/store.tsx): the build's own game order among games with both team profiles
  const games = (slate.games as any[]).filter(g => teams.has(g.homeId) && teams.has(g.awayId))
  let ran = 0, kept = 0
  const t0 = Date.now()
  games.forEach((g, i) => {
    if (!want(g.tipoff)) return
    const prev = f.games[g.id]
    if (prev && prev.slateBuiltAt === slate.builtAt && (!players.length || tf.games[g.id]?.slateBuiltAt === slate.builtAt)) { kept++; return }
    const home = teams.get(g.homeId), away = teams.get(g.awayId)
    const res = simulateMany(g, home, away, sims, 1000 + i * 7919)
    const s = biasHoopsSummary(res.summary, g.league, home, away, g.spreadHome, { total: g.total, lineSource: g.lineSource })
    if (players.length) {
      const picks = hoopsRailPicks({
        league: lg, espn: lg === 'CBB' ? 'mens-college-basketball' : 'nba', curSeason: rf.curSeason, players, games: [g], summaryOf: () => s,
        minutesOf: (team, id) => teams.get(team)?.players?.find((x: any) => x.id === id)?.minutes,
        defZ, teamDates, ctxOf: (pid, id, opp, team) => cx.ctx(pid, id, opp, sittingIds(teams.get(team), {})),
      })
      tf.games[g.id] = { id: g.id, tip: g.tipoff, day: trackDay(g.tipoff), slateBuiltAt: slate.builtAt, loggedAt: NOW, picks: logPicks(picks) }
    }
    f.games[g.id] = {
      id: g.id, tip: g.tipoff, bakedAt: NOW, slateBuiltAt: slate.builtAt, sims, engine: lg,
      home: { abbr: home.abbr ?? g.homeId, ...pts(s.home.G) }, away: { abbr: away.abbr ?? g.awayId, ...pts(s.away.G) },
      homeWin: Math.round(s.homeWin * 1000) / 1000, margin: r1(pmfMean(s.margin.G)), total: r1(pmfMean(s.total.G)),
      ...(g.lineSource === 'espn' && typeof g.spreadHome === 'number' ? { spreadHome: g.spreadHome } : {}),
      ...(g.lineSource === 'espn' && g.total ? { lineTotal: g.total } : {}),
    } satisfies PregameEntry
    ran++
  })
  save(f)
  const byEvent = new Map<string, any>()
  for (const p of players) for (const r of p.rows) byEvent.set(`${p.id}|${r.eventId}`, r)
  const teamGames = new Set(players.flatMap(p => p.rows.filter(r => r.min > 0).map(r => `${r.team}|${r.eventId}`)))
  const graded = gradeTrack(tf, (pid, gid, m) => { const r = byEvent.get(`${pid}|${gid}`); const st = RESEARCH_STATS.find(x => x.id === m); return r && r.min > 0 && st ? st.value(r) : undefined }, (team, gid) => teamGames.has(`${team}|${gid}`), 4)
  saveTrack(tf)
  console.log(`pregame ${sport}: ${ran} simulated, ${kept} unchanged, ${Object.keys(f.games).length} saved (${((Date.now() - t0) / 1000).toFixed(1)}s); props track ${Object.keys(tf.games).length} games, ${graded} picks graded`)
}

function football(sport: 'nfl' | 'cfb') {
  const cfg = sport === 'cfb' ? CFB_CFG : NFL_CFG
  setFb(cfg)
  const slate = read<any>(`${sport}/slate.json`), lg = read<any>(`${sport}/league.json`)
  const f = load(sport)
  const tf = loadTrack(sport)
  if (!slate || !lg) { console.log(`pregame ${sport}: no slate`); return }
  const rawRes = read<ResFile>(`${sport}/research.json`)
  const res = dropDnp(rawRes)
  const defZ = res ? fbDefZ(res) : new Map(), teamDates = res ? fbTeamDates(res) : new Map()
  const cx = res ? fbCtxIndex(res, cfg.propLeague) : null
  let ran = 0, kept = 0
  const t0 = Date.now()
  for (const g of slate.games as any[]) {
    if (!want(g.kickoff) || !g.homeSim || !g.awaySim) continue
    const prev = f.games[g.id]
    if (prev && prev.slateBuiltAt === slate.builtAt && (!res || tf.games[g.id]?.slateBuiltAt === slate.builtAt)) { kept++; continue }
    // Same context as the app's default sim (src/nfl/store.tsx)
    const ctx: any = sport === 'cfb'
      ? { id: g.id, home: g.homeSim, away: g.awaySim, league: lg.league, roof: g.roof, wind: g.weather?.wind ?? 0, temp: g.weather?.temp ?? 60, neutral: g.neutral, spreadHome: g.odds?.spreadHome, total: g.odds?.total, sport: 'cfb' }
      : { id: g.id, home: g.homeSim, away: g.awaySim, league: lg.league, roof: g.roof, wind: g.weather?.wind ?? 0, temp: g.weather?.temp ?? 60, neutral: g.neutral }
    const raw = simulateGame(ctx, cfg.sims, hashString(g.id))
    const s = biasNflSummary(summarize(raw, ctx.home, ctx.away), ctx.spreadHome, { sport: ctx.sport, total: ctx.total })
    if (res && cx) {
      const picks = fbRailPicks({
        league: cfg.propLeague, headshot: cfg.headshot, res, games: [g],
        simOf: (_gid, pid) => s.players.find((x: any) => x.id === pid) as any,
        teamColor: (gg: any, team) => tcolor(gg.home.abbr === team ? gg.home : gg.away),
        defZ, teamDates, ctxOf: (gg: any, pid, id, opp, team) => cx.ctx(pid, id, opp, fbOut(gg, team)),
      })
      tf.games[g.id] = { id: g.id, tip: g.kickoff, day: trackDay(g.kickoff), slateBuiltAt: slate.builtAt, loggedAt: NOW, picks: logPicks(picks) }
    }
    f.games[g.id] = {
      id: g.id, tip: g.kickoff, bakedAt: NOW, slateBuiltAt: slate.builtAt, sims: cfg.sims, engine: sport.toUpperCase(),
      home: { abbr: g.home.abbr, ...pts(s.home.G) }, away: { abbr: g.away.abbr, ...pts(s.away.G) },
      homeWin: Math.round(s.homeWin * 1000) / 1000, margin: r1(pmfMean(s.margin.G)), total: r1(pmfMean(s.total.G)),
      ...(typeof g.odds?.spreadHome === 'number' ? { spreadHome: g.odds.spreadHome } : {}),
      ...(g.odds?.total ? { lineTotal: g.odds.total } : {}),
    } satisfies PregameEntry
    ran++
  }
  save(f)
  // grade from the raw logs: a row with all zeros is still a game he played
  const byEvent = new Map<string, any>()
  const teamGames = new Set<string>()
  for (const p of rawRes?.players ?? []) for (const r of p.rows) { byEvent.set(`${p.id}|${r.id}`, r); if (Object.values(r.stats ?? {}).some(v => v !== 0)) teamGames.add(`${p.team}|${r.id}`) }
  const graded = gradeTrack(tf, (pid, gid, m) => { const r = byEvent.get(`${pid}|${gid}`); const R = R_STATS.find(x => x.id === m); return r && R ? R.value(r) : undefined }, (team, gid) => teamGames.has(`${team}|${gid}`), 5)
  saveTrack(tf)
  console.log(`pregame ${sport}: ${ran} simulated, ${kept} unchanged, ${Object.keys(f.games).length} saved (${((Date.now() - t0) / 1000).toFixed(1)}s); props track ${Object.keys(tf.games).length} games, ${graded} picks graded`)
}


const ESPN_UA = 'Mozilla/5.0 (compatible; OffTheBench/1.0)'
async function espnJson(url: string): Promise<unknown> {
  const r = await fetch(url, { headers: { 'User-Agent': ESPN_UA, Accept: 'application/json' } })
  if (!r.ok) throw new Error(`espn ${r.status}`)
  return r.json()
}
/** When the baked logs do not yet have a finished game, grade leftover pending picks from the final ESPN box. Never invents a stat. */
async function gradePendingEspn() {
  const t0 = Date.now()
  for (const sport of ['nba', 'cbb', 'nfl', 'cfb'] as const) {
    const tf = loadTrack(sport)
    const n = await gradeTrackFromSummaries(tf, espnJson, NOW)
    if (n) saveTrack(tf)
    console.log(`pregame ${sport}: ${n} picks graded from ESPN box scores`)
  }
  console.log(`pregame espn-grade ${((Date.now() - t0) / 1000).toFixed(1)}s`)
}

hoops('NBA', 10_000)
hoops('CBB', 5_000)
football('nfl')
football('cfb')
await gradePendingEspn()

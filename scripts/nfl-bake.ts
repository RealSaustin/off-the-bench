/**
 * NFL data build. Run `npm run data -- nfl`. Writes public/data/nfl/*.json.
 * Inputs: nflverse release files in data/nfl/raw (play by play, charted participation, schedules, players) fetched by scripts/nfl-fetch.mjs,
 * and ESPN's public JSON for the current week (scoreboard, summaries, depth charts, injuries, game logs).
 * The built site loads only these files. No key and no outside request.
 */
import fs from 'node:fs'
import path from 'node:path'
import { espnStats, setEspnReadOnly } from '../pipeline/espnClient'
import { loadDataset } from '../pipeline/nfl/load'
import { loadPlayers } from '../pipeline/nfl/players'
import { buildLeague } from '../pipeline/nfl/league'
import { buildProfiles, neutralTeam } from '../pipeline/nfl/profiles'
import { enrichFromSummary, getDepth, getWeekGames, toNv, type Depth } from '../pipeline/nfl/espn'
import { buildByeResearch, buildNflResearch } from '../pipeline/nfl/research'
import type { NflInjury, NflMeta, NflRosterRow, NflSlateBundle, NflSlateGame } from '../src/nfl/bundle'
import type { NflLeague, NflPlayer, TeamSim } from '../src/nfl/types'
import { pickOffense } from '../src/nfl/lineup'
import { isUnavailable } from '../src/lib/status'
import type { NflProfiles } from '../pipeline/nfl/profiles'

const OUT = path.resolve('public/data/nfl')
const flag = (n: string) => process.argv.includes(n)
const write = (name: string, v: unknown) => { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, name), JSON.stringify(v)) }
const log = (s: string) => console.log(`[nfl] ${s}`)

export { genericPlayer } from '../src/nfl/lineup'

/** Builds one team's sim input from the ESPN depth chart and the charted profiles. Healthy players only, in depth order. The bench keeps
 * the charted profiles of everyone else on the depth chart, so the browser's In/Out switches can play them with their own numbers. */
export function assembleTeam(abbrEspn: string, P: NflProfiles, L: NflLeague, depth: Depth): { sim: TeamSim; used: Set<string>; bench: NflPlayer[] } {
  const nv = toNv(abbrEspn)
  const core = P.teams[nv] ?? neutralTeam(L, nv)
  const byEspn = new Map<string, NflProfiles['players'][string]>()
  for (const p of Object.values(P.players)) byEspn.set(p.id, p)
  const rows = [...depth.qb, ...depth.rb, ...depth.wr, ...depth.te, ...depth.k]
  const o = pickOffense(rows, id => byEspn.get(id), nv, r => isUnavailable(r, rows.filter(x => x.pos === r.pos)))
  const bench: NflPlayer[] = []
  for (const r of rows) {
    if (o.used.has(r.id)) continue
    const pr = byEspn.get(r.id)
    if (pr && pr.pos === r.pos && !bench.some(x => x.id === pr.id)) { const { team: _t, lastWeek: _l, ...rest } = pr as NflPlayer & { team?: string; lastWeek?: number }; bench.push({ ...rest, status: r.status === 'Active' ? undefined : r.status }) }
  }
  return { sim: { ...core, abbr: nv, qb: o.qb, rbs: o.rbs, rec: o.rec, k: o.k } as TeamSim, used: o.used, bench }
}

import { attachDefense } from './nfl-defense'

const sev = (s: string) => (/^(out|injured reserve|ir)\b|suspen|pup|non[- ]?football|^reserve/i.test(s) ? 3 : /^doubtful/i.test(s) ? 2 : /^questionable/i.test(s) ? 1 : 0)
/** Puts the game injury report's status on the depth chart rows when it is stricter */
export function mergeInjuries(d: Depth, inj: NflInjury[]) {
  const by = new Map(inj.map(i => [i.id, i]))
  for (const rows of [d.qb, d.rb, d.wr, d.te, d.k]) for (const r of rows) {
    const i = by.get(r.id)
    if (!i) continue
    if (i.status && sev(i.status) > sev(r.status)) r.status = i.status
    if (i.comment) r.comment = i.comment
  }
}
const OL = new Set(['C', 'G', 'T', 'OT', 'OG', 'OL', 'LT', 'RT', 'LG', 'RG'])
/** Offensive linemen ruled Out or Doubtful this week (injured reserve is left out: a long absence is already in the team's recent plays) */
export const olOut = (inj: NflInjury[]) => Math.min(3, inj.filter(i => OL.has(i.pos) && /^(out|doubtful)\b/i.test(i.status)).length)
/**
 * A modest prior for missing linemen (no backtest: the history has no injury reports): per lineman out, sacks allowed +5%, pressure +3%,
 * yards per carry -1.5%, at most three. Starters are not known from the report, so a backup on it counts too, which is why it stays small.
 */
export function applyLineLoss(sim: TeamSim, k: number): TeamSim {
  const o = sim.off
  return { ...sim, off: { ...o, sack: +(o.sack * (1 + 0.05 * k)).toFixed(4), press: +(o.press * (1 + 0.03 * k)).toFixed(4), rush: +(o.rush * (1 - 0.015 * k)).toFixed(4) } }
}

async function main() {
  if (flag('--offline')) setEspnReadOnly(true)
  const warnings: string[] = []
  const wk = await getWeekGames()
  log(`ESPN week ${wk.week} of ${wk.season}: ${wk.games.length} games`)
  // The week after too, so the games page can look a week ahead. Same depth charts, injuries and profiles as today: they can change.
  let next: Awaited<ReturnType<typeof getWeekGames>> | null = null
  if (!flag('--one-week') && wk.week > 0 && wk.week < 18) {
    try { next = await getWeekGames(wk.week + 1); log(`ESPN week ${next.week}: ${next.games.length} games (look ahead)`) } catch (e) { warnings.push(`week ${wk.week + 1} schedule not available: ${(e as Error).message}`) }
  }
  // A finished game has nothing left to simulate
  const slateGames = [...wk.games, ...(next?.games ?? [])].filter(g => g.status !== 'STATUS_FINAL' && g.status !== 'STATUS_POSTPONED' && g.status !== 'STATUS_CANCELED')
  const ds = await loadDataset([2023, 2024, 2025, 2026])
  const players = await loadPlayers()
  // Profiles must be as-of the earliest unplayed slate game. After a week ends ESPN can still call it the
  // current week, and using that number would drop the week that just finished from the rates.
  const asOfWeek = slateGames.length ? Math.min(...slateGames.map(g => g.week)) : wk.week
  const asOf = { season: wk.season, week: asOfWeek }
  const L = buildLeague(ds, asOf, players)
  const P = buildProfiles(ds, asOf, players, L)
  const lastPlayed = ds.plays.reduce((m, p) => (p.season * 100 + p.week > m ? p.season * 100 + p.week : m), 0)
  log(`profiles: ${Object.keys(P.teams).length} teams, ${Object.keys(P.players).length} players, data through ${lastPlayed}`)

  const games: NflSlateGame[] = []
  for (const g of slateGames) {
    const { injuries } = await enrichFromSummary(g)
    const [dh, da] = [await getDepth(g.home.id), await getDepth(g.away.id)]
    // The game's injury report can be newer or stricter than the depth chart's own tag (a QB Doubtful on the chart and Out on the report): the stricter one wins
    mergeInjuries(dh, injuries.filter(i => i.team === 'home')); mergeInjuries(da, injuries.filter(i => i.team === 'away'))
    const H = assembleTeam(g.home.abbr, P, L, dh), A = assembleTeam(g.away.abbr, P, L, da)
    const notes: string[] = []
    for (const [T, side, ab] of [[H, 'home', g.home.abbr], [A, 'away', g.away.abbr]] as const) {
      const ol = olOut(injuries.filter(i => i.team === side))
      if (ol) { T.sim = applyLineLoss(T.sim, ol); notes.push(`${ab}: ${ol} offensive lineman${ol > 1 ? 'men' : ''} out, pass protection and run game docked`) }
      if (T.sim.qb.generic) notes.push(`${ab} starting QB ${T.sim.qb.name} has no charted history, so he is rated at replacement level`)
      else if (T.sim.qb.nDb < 400) notes.push(`${ab} starting QB ${T.sim.qb.name} has ${T.sim.qb.nDb} career dropbacks in the data, so he is shrunk toward backup level`)
    }
    if (!g.odds) warnings.push(`${g.away.abbr} @ ${g.home.abbr}: no ESPN line yet`)
    const roof: NflSlateGame['roof'] = g.indoor ? 'dome' : 'outdoors'
    const rows = (d: Depth) => [...d.qb, ...d.rb, ...d.wr, ...d.te, ...d.k]
    games.push({
      id: g.id, kickoff: g.kickoff, status: g.status, week: g.week, home: g.home, away: g.away, venue: g.venue, roof, neutral: g.neutral, weather: g.weather, odds: g.odds,
      injuries: injuries as NflInjury[], depth: { home: rows(dh), away: rows(da) }, homeSim: H.sim, awaySim: A.sim, bench: { home: { off: H.bench, def: [] }, away: { off: A.bench, def: [] } }, notes,
    })
  }
  // Defenders (ESPN roster and depth chart plus nflverse rates). A team with no usable roster simply has no `dp` and the replay and sim leave its defense unnumbered
  const dres = await attachDefense(games)
  L.dcal = dres.cal
  warnings.push(...dres.warnings)
  log(`defenders: ${dres.covered}/${dres.total} teams, ${dres.players} players, ${dres.generic} without history`)
  const bundle: NflSlateBundle = {
    builtAt: Date.now(), season: wk.season, week: asOf.week, weeks: [...new Set(games.map(g => g.week))].sort((a, b) => a - b), games, warnings,
    notes: [], espn: { ...espnStats }, dataThrough: `${Math.floor(lastPlayed / 100)} week ${lastPlayed % 100}`,
  }
  write('slate.json', bundle)
  write('league.json', { league: L })
  let hasResearch = false
  if (!flag('--no-research')) {
    const res = await buildNflResearch(games, P, wk.season, asOf.week)
    // Teams on a bye still get their logs, so Props and Research can look them up (labeled as a bye, no line invented)
    const teams = (JSON.parse(fs.readFileSync(path.resolve('src/hub/teams.json'), 'utf8')) as { nfl: { id?: string; abbr: string }[] }).nfl
    const bye = await buildByeResearch(teams, new Set(games.flatMap(g => [g.home.abbr, g.away.abbr])), wk.season, new Set(res.players.map(p => p.id)))
    res.players.push(...bye)
    log(`research: ${bye.length} players from ${new Set(bye.map(p => p.team)).size} teams off the slate`)
    write('research.json', res); hasResearch = true
  }
  const hasReport = fs.existsSync(path.resolve('data/nfl-model-report.json'))
  if (hasReport) fs.copyFileSync(path.resolve('data/nfl-model-report.json'), path.join(OUT, 'model-report.json'))
  const meta: NflMeta = { builtAt: Date.now(), season: wk.season, week: asOf.week, games: games.length, hasReport, hasResearch }
  write('meta.json', meta)
  log(`done: ${games.length} games, ${(fs.statSync(path.join(OUT, 'slate.json')).size / 1024).toFixed(0)} KB slate`)
}
export { main as bakeNfl }
if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e); process.exit(1) })

/**
 * CFB (FBS) data build. Run `npx tsx scripts/bake.ts cfb`. Writes public/data/cfb/*.json.
 * Team and player profiles come from ESPN box scores (2026, plus a shrunk 2025 prior) with
 * opponent-adjusted ratings. The play-by-play engine is the NFL one, with CFB-measured base rates.
 * FCS vs FCS games are left off the slate; an FBS team playing FCS uses a rated or generic weak opponent.
 */
import fs from 'node:fs'
import path from 'node:path'
import { espnStats, setEspnReadOnly } from '../pipeline/espnClient'
import { discoverFbsIds, enrichFromSummary, getCurrentBoard, getDepth, getRosterSkill, getWeekGames, type CfbEspnGame, type Depth } from '../pipeline/cfb/espn'
import { loadSeason } from '../pipeline/cfb/load'
import { assembleTeam, buildProfiles, depthFromUsage, mergeDepth, type BuiltProfiles } from '../pipeline/cfb/profiles'
import { cfbLeagueFromNfl, loadNflLeagueTemplate } from '../pipeline/cfb/league'
import type { NflInjury, NflMeta, NflRosterRow, NflSlateBundle, NflSlateGame } from '../src/nfl/bundle'
import type { NflLeague } from '../src/nfl/types'
import type { CfbPlayerBox } from '../pipeline/cfb/box'
import type { ResFile, ResPlayer, GlRow } from '../src/nfl/research'

const OUT = path.resolve('public/data/cfb')
const flag = (n: string) => process.argv.includes(n)
const write = (name: string, v: unknown) => { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, name), JSON.stringify(v)) }
const log = (s: string) => console.log(`[cfb] ${s}`)

const sev = (s: string) => (/^(out|injured reserve|ir)\b|suspen/i.test(s) ? 3 : /^doubtful/i.test(s) ? 2 : /^questionable/i.test(s) ? 1 : 0)
function mergeInjuries(d: Depth, inj: NflInjury[]) {
  const by = new Map(inj.map(i => [i.id, i]))
  for (const rows of [d.qb, d.rb, d.wr, d.te, d.k]) for (const r of rows) {
    const i = by.get(r.id)
    if (!i) continue
    if (i.status && sev(i.status) > sev(r.status)) r.status = i.status
    if (i.comment) r.comment = i.comment
  }
}

function boxToRow(p: CfbPlayerBox): GlRow {
  return {
    id: p.gameId, week: p.week, date: `${p.season}-${String(p.week).padStart(2, '0')}`, opp: '', home: false, season: p.season,
    stats: {
      passingYards: p.passYds, completions: p.passCmp, passingAttempts: p.passAtt, passingTouchdowns: p.passTd, interceptions: p.ints,
      rushingYards: p.rushYds, rushingAttempts: p.rushAtt, longRushing: p.rushLong, rushingTouchdowns: p.rushTd,
      receptions: p.rec, receivingYards: p.recYds, longReception: p.recLong, receivingTargets: p.tgt || p.rec, receivingTouchdowns: p.recTd,
    },
  }
}

async function depthFor(teamId: string, P: BuiltProfiles): Promise<Depth> {
  const usage = depthFromUsage(teamId, Object.values(P.players))
  let espn = { qb: [] as NflRosterRow[], rb: [] as NflRosterRow[], wr: [] as NflRosterRow[], te: [] as NflRosterRow[], k: [] as NflRosterRow[] }
  try { espn = await getDepth(teamId) } catch { /* optional */ }
  let d = mergeDepth(espn, usage)
  if (d.qb.length + d.rb.length + d.wr.length < 3) {
    try {
      const ros = await getRosterSkill(teamId)
      const asDepth = { qb: ros.filter(r => r.pos === 'QB'), rb: ros.filter(r => r.pos === 'RB'), wr: ros.filter(r => r.pos === 'WR'), te: ros.filter(r => r.pos === 'TE'), k: ros.filter(r => r.pos === 'K') }
      d = mergeDepth(d, asDepth)
    } catch { /* optional */ }
  }
  return mergeDepth(d, usage)
}

async function main() {
  if (flag('--offline')) setEspnReadOnly(true)
  const warnings: string[] = []
  const fbsIds = await discoverFbsIds([2025, 2026])
  log(`${fbsIds.size} FBS teams (from the group-80 scoreboard)`)

  const cur = await getCurrentBoard(fbsIds)
  log(`ESPN week ${cur.week} of ${cur.season}: ${cur.games.length} games`)
  let next: Awaited<ReturnType<typeof getWeekGames>> | null = null
  if (!flag('--one-week') && cur.week > 0 && cur.week < 16) {
    try { next = await getWeekGames({ week: cur.week + 1, season: cur.season, seasontype: 2, fbsIds }); log(`ESPN week ${next.week}: ${next.games.length} games (look ahead)`) }
    catch (e) { warnings.push(`week ${cur.week + 1} schedule not available: ${(e as Error).message}`) }
  }
  const slateGames = [...cur.games, ...(next?.games ?? [])].filter(g => {
    if (/STATUS_FINAL|STATUS_POSTPONED|STATUS_CANCELED|STATUS_CANCELLED/i.test(g.status)) return false
    return g.home.fbs || g.away.fbs
  })
  const asOfWeek = slateGames.length ? Math.min(...slateGames.map(g => g.week)) : cur.week

  log(`loading box scores (2025 + 2026 through week ${asOfWeek - 1})`)
  const prior = await loadSeason(cur.season - 1, fbsIds, { seasontypes: [2, 3], log })
  const curBoxes = await loadSeason(cur.season, fbsIds, { throughWeek: asOfWeek, seasontypes: [2], log })
  const parsed = [...prior, ...curBoxes]
  log(`boxes: ${prior.length} from ${cur.season - 1}, ${curBoxes.length} from ${cur.season} before week ${asOfWeek}`)

  const nflL = loadNflLeagueTemplate()
  const tmp = buildProfiles(parsed, nflL, cur.season, fbsIds)
  const L: NflLeague = cfbLeagueFromNfl(nflL, {
    asOf: `${cur.season} week ${asOfWeek}`,
    seasons: `${cur.season - 1}, ${cur.season}`,
    comp: tmp.leagueRates.comp,
    int: tmp.leagueRates.int,
    sack: tmp.leagueRates.sack,
    ppg: tmp.leagueRates.ppg,
    snaps: tmp.leagueRates.snaps,
    passRate: tmp.leagueRates.passRate,
    hca: tmp.hca,
  })
  const P = buildProfiles(parsed, L, cur.season, fbsIds)
  log(`profiles: ${Object.keys(P.teams).length} teams, ${Object.keys(P.players).length} players, HCA ${P.hca.toFixed(2)} pts, league ${P.leagueRates.ppg.toFixed(1)} PPG / ${P.leagueRates.snaps.toFixed(1)} snaps`)

  const games: NflSlateGame[] = []
  for (const g of slateGames) {
    const { injuries } = await enrichFromSummary(g)
    const [dh, da] = [await depthFor(g.home.id, P), await depthFor(g.away.id, P)]
    mergeInjuries(dh, injuries.filter(i => i.team === 'home'))
    mergeInjuries(da, injuries.filter(i => i.team === 'away'))
    const H = assembleTeam(g.home.abbr, g.home.id, P, L, dh, g.home.fbs)
    const A = assembleTeam(g.away.abbr, g.away.id, P, L, da, g.away.fbs)
    const notes: string[] = []
    if (!g.home.fbs) notes.push(`${g.home.abbr} is FCS: ${P.teams[g.home.id] ? 'rated from games against FBS' : 'a generic below-average FCS profile'}`)
    if (!g.away.fbs) notes.push(`${g.away.abbr} is FCS: ${P.teams[g.away.id] ? 'rated from games against FBS' : 'a generic below-average FCS profile'}`)
    for (const [T, ab] of [[H, g.home.abbr], [A, g.away.abbr]] as const) {
      if (T.sim.qb.generic) notes.push(`${ab} starting QB ${T.sim.qb.name} has no box-score history, so he is rated at replacement level`)
      else if (T.sim.qb.nDb < 40) notes.push(`${ab} starting QB ${T.sim.qb.name} has ${T.sim.qb.nDb} pass attempts in the data, so he is shrunk toward backup level`)
    }
    if (!g.odds) warnings.push(`noline:${g.week}`)
    const roof: NflSlateGame['roof'] = g.indoor ? 'dome' : 'outdoors'
    const rows = (d: Depth) => [...d.qb, ...d.rb, ...d.wr, ...d.te, ...d.k]
    games.push({
      id: g.id, kickoff: g.kickoff, status: g.status, week: g.week, home: g.home, away: g.away, venue: g.venue, roof, neutral: g.neutral, weather: g.weather, odds: g.odds,
      injuries, depth: { home: rows(dh), away: rows(da) }, homeSim: H.sim, awaySim: A.sim, bench: { home: { off: H.bench, def: [] }, away: { off: A.bench, def: [] } }, notes,
    })
  }

  const noLineWeeks = new Map<number, number>()
  const otherWarn: string[] = []
  for (const w of warnings) {
    const m = /^noline:(\d+)$/.exec(w)
    if (m) noLineWeeks.set(+m[1], (noLineWeeks.get(+m[1]) ?? 0) + 1)
    else otherWarn.push(w)
  }
  const lineNotes = [...noLineWeeks.entries()].sort((a, b) => a[0] - b[0]).map(([w, n]) => `${n} week ${w} game${n === 1 ? '' : 's'} ${n === 1 ? 'has' : 'have'} no market line yet`)
  warnings.length = 0
  warnings.push(...lineNotes, ...otherWarn)

  const bundle: NflSlateBundle = {
    builtAt: Date.now(), season: cur.season, week: asOfWeek,
    weeks: [...new Set(games.map(g => g.week))].sort((a, b) => a - b),
    games, warnings, notes: [
      'FBS sims reuse the NFL play-by-play engine with college scoring, pace and efficiency measured from box scores, opponent-adjusted.',
      'Coverage, blitz and pressure tables stay at league average because box scores do not chart them. College overtime is not modeled separately.',
      'FCS vs FCS games are not on the slate. An FBS team playing FCS uses that opponent\'s rating from games against FBS, or a generic below-average profile.',
    ], espn: { ...espnStats },
    dataThrough: `${cur.season} week ${asOfWeek - 1} plus ${cur.season - 1} (shrunk)`,
  }
  write('slate.json', bundle)
  write('league.json', { league: L })

  if (!flag('--no-research')) {
    const byPlayer = new Map<string, CfbPlayerBox[]>()
    for (const r of parsed) for (const p of r.players) {
      const list = byPlayer.get(p.playerId) ?? []
      list.push(p)
      byPlayer.set(p.playerId, list)
    }
    const resPlayers: ResPlayer[] = []
    const seen = new Set<string>()
    for (const g of games) {
      for (const [team, opp, side] of [[g.home, g.away, 'home'], [g.away, g.home, 'away']] as const) {
        const ids = new Set([...g.depth[side].map(r => r.id), g.homeSim === undefined ? '' : '', ...(side === 'home' ? [g.homeSim.qb.id, ...g.homeSim.rbs.map(p => p.id), ...g.homeSim.rec.map(p => p.id)] : [g.awaySim.qb.id, ...g.awaySim.rbs.map(p => p.id), ...g.awaySim.rec.map(p => p.id)])].filter(Boolean))
        for (const id of ids) {
          if (seen.has(id)) continue
          const rows = byPlayer.get(id)
          if (!rows?.length) continue
          seen.add(id)
          const last = rows[rows.length - 1]
          resPlayers.push({
            id, name: last.name, pos: last.pos || 'WR', team: team.abbr, opp: opp.abbr, gameId: g.id,
            rows: rows.map(p => {
              const game = parsed.find(x => x.game.id === p.gameId)?.game
              const home = game ? game.home.id === p.teamId : false
              const oppAbbr = game ? (home ? game.away.abbr : game.home.abbr) : ''
              return { ...boxToRow(p), home, opp: oppAbbr, date: game?.kickoff?.slice(0, 10) ?? boxToRow(p).date }
            }),
          })
        }
      }
    }
    const research: ResFile = { builtAt: Date.now(), season: cur.season, week: asOfWeek, source: 'college football box scores', players: resPlayers }
    write('research.json', research)
    log(`research.json: ${resPlayers.length} players`)
  }

  const hasReport = fs.existsSync(path.resolve('data/cfb-model-report.json'))
  if (hasReport) fs.copyFileSync(path.resolve('data/cfb-model-report.json'), path.join(OUT, 'model-report.json'))
  const meta: NflMeta = { builtAt: Date.now(), season: cur.season, week: asOfWeek, games: games.length, hasReport, hasResearch: !flag('--no-research') }
  write('meta.json', meta)
  log(`done: ${games.length} games, ${(fs.statSync(path.join(OUT, 'slate.json')).size / 1024).toFixed(0)} KB slate`)
  log(`ESPN requests ${espnStats.requests}, cache hits ${espnStats.cacheHits}, failures ${espnStats.failures}`)
}
export { main as bakeCfb }
if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e); process.exit(1) })

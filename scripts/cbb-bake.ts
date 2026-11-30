/**
 * Men's college basketball data build: `npm run data -- cbb`. Writes public/data/cbb/{slate,research,meta}.json.
 * Same model and same polite cached ESPN client as the NBA build, with college rules (src/league.ts) and two college extras:
 *   - only Division I against Division I games, the ones ESPN usually has lines for
 *   - schedule adjusted team ratings fit on every D1 result (2024-25, then 2025-26, then this season), since raw college margins mostly measure schedule
 * No book lines are ever written here. Flags: --date YYYYMMDD, --days N (default 7), --research-days N (default 1, top 6 per team), --offline.
 */
import fs from 'node:fs'
import path from 'node:path'
import { setHoops } from '../src/league'
import { currentSeasonYear, getScoreboard, getStats } from '../pipeline/espnService'
import { buildResearch } from '../pipeline/researchService'
import { espnStats, setEspnReadOnly } from '../pipeline/espnClient'
import { chainRatings, d1Teams, results } from '../pipeline/cbbService'
import { registerCbbTeams, teamByAbbr } from '../src/data/nbaTeams'
import type { ScoreboardGame } from '../src/data/espnParse'
import type { Game } from '../src/types'
import type { BuildMeta, SlateBundle } from '../src/data/bundle'

const arg = (n: string) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined }
const flag = (n: string) => process.argv.includes(n)
const OUT = path.resolve('public/data/cbb')
const denverYmd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver' }).format(d).replace(/-/g, '')
const addDays = (ymd: string, n: number) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8) + n, 12)).toISOString().slice(0, 10).replace(/-/g, '')
const write = (name: string, v: unknown) => { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, name), JSON.stringify(v)) }

async function main() {
  setHoops('CBB')
  if (flag('--offline')) setEspnReadOnly(true)
  const log = (s: string) => console.log(`[cbb] ${s}`)
  const start = arg('--date') ?? denverYmd(new Date())
  const days = Math.max(1, Math.min(10, Number(arg('--days') ?? 7)))
  const researchDays = Number(arg('--research-days') ?? 1)

  const d1 = await d1Teams()
  registerCbbTeams(d1)
  const d1Ids = new Set(d1.map(t => t.espnId))
  log(`${d1.length} Division I teams`)

  // 1. Scoreboards for the slate and four days back (rest days)
  const board = new Map<string, ScoreboardGame[]>()
  for (let i = -4; i < days; i++) {
    const d = addDays(start, i)
    try { board.set(d, (await getScoreboard(d)).games) } catch (e) { if (i >= 0) throw e; log(`no scoreboard for ${d}`) }
  }
  const slateRows: { sb: ScoreboardGame; day: string }[] = []
  let skippedNonD1 = 0
  for (let i = 0; i < days; i++) {
    const d = addDays(start, i)
    for (const sb of board.get(d) ?? []) {
      if (sb.status !== 'pre') continue
      if (!d1Ids.has(sb.homeId) || !d1Ids.has(sb.awayId)) { skippedNonD1++; continue }
      slateRows.push({ sb, day: d })
    }
  }
  log(`${slateRows.length} upcoming D1 games over ${days} day(s), ${slateRows.filter(r => r.sb.spread !== undefined).length} with ESPN lines, ${skippedNonD1} against non D1 teams left out`)
  const lastPlayed = (id: string, day: string): number | undefined => {
    for (let k = 1; k <= 4; k++) if ((board.get(addDays(day, -k)) ?? []).some(g => g.homeId === id || g.awayId === id)) return k - 1
    return undefined
  }
  const byId = (id: string) => d1.find(t => t.espnId === id)!.abbr
  const games: Game[] = slateRows.map(({ sb, day }): Game => {
    const has = sb.total !== undefined && sb.spread !== undefined
    return {
      id: sb.id, league: 'CBB', homeId: byId(sb.homeId), awayId: byId(sb.awayId), tipoff: sb.start,
      spreadHome: has ? sb.spread! : 0, total: has ? sb.total! : 0, mlHome: sb.mlHome ?? 0, mlAway: sb.mlAway ?? 0,
      status: 'prematch', lineSource: has ? 'espn' : 'sim', neutral: sb.neutral || undefined,
      restHome: lastPlayed(sb.homeId, day) ?? 3, restAway: lastPlayed(sb.awayId, day) ?? 3,
    }
  }).sort((a, b) => a.tipoff.localeCompare(b.tipoff))

  // 2. Ratings: last two full seasons as the prior chain, then this season's results so far
  const cur = currentSeasonYear()
  const today = denverYmd(new Date())
  const s1 = await results(`${cur - 3}1101`, `${cur - 2}0410`, today)
  const s2 = await results(`${cur - 2}1101`, `${cur - 1}0410`, today)
  const s3 = await results(`${cur - 1}1101`, addDays(today, -1), today)
  const ratings = chainRatings([s1, s2, s3], d1Ids)
  log(`ratings from ${s1.length} + ${s2.length} + ${s3.length} results`)

  // 3. Profiles
  const abbrs = [...new Set(games.flatMap(g => [g.homeId, g.awayId]))]
  const stats = await getStats(abbrs, { ratings })
  const teams = stats.teams
  const sideMeta = new Map<string, { rank?: number; conf?: string }>()
  for (const rows of board.values()) for (const sb of rows) {
    for (const [id, rank, conf] of [[sb.homeId, sb.homeRank, sb.homeConf], [sb.awayId, sb.awayRank, sb.awayConf]] as const) {
      const prev = sideMeta.get(id) ?? {}
      sideMeta.set(id, { rank: rank ?? prev.rank, conf: conf ?? prev.conf })
    }
  }
  for (const t of teams) {
    const info = teamByAbbr(t.id)
    const m = info ? sideMeta.get(info.espnId) : undefined
    if (m?.rank) t.rank = m.rank
    if (m?.conf) t.conf = m.conf
  }
  const bundle: SlateBundle = {
    builtAt: Date.now(), date: slateRows[0]?.day ?? start,
    games: games.filter(g => teams.some(t => t.id === g.homeId) && teams.some(t => t.id === g.awayId)),
    teams, warnings: stats.warnings, notes: stats.meta.notes, statsFetchedAt: stats.meta.fetchedAt, statsStale: stats.meta.stale,
    season: `${stats.meta.prevSeason - 1}-${String(stats.meta.prevSeason).slice(2)} and ${stats.meta.curSeason - 1}-${String(stats.meta.curSeason).slice(2)}`,
    espn: { ...espnStats }, teamInfo: abbrs.map(a => teamByAbbr(a)).filter((info): info is NonNullable<typeof info> => !!info).map(info => {
      const m = sideMeta.get(info.espnId)
      return m?.conf ? { ...info, conf: m.conf } : info
    }),
  }
  write('slate.json', bundle)
  log(`slate.json: ${bundle.games.length} games, ${teams.length} teams, ${teams.reduce((a, t) => a + t.players.length, 0)} players`)

  // 4. Research logs for teams playing in the next researchDays days only. The Research page fetches anyone else live.
  if (!flag('--no-research')) {
    const soon = addDays(start, researchDays)
    const near = new Set(bundle.games.filter(g => denverYmd(new Date(g.tipoff)) < soon).flatMap(g => [g.homeId, g.awayId]))
    try {
      const rs = await buildResearch(teams.filter(t => near.has(t.id)), cur, 6)
      write('research.json', rs)
      log(`research.json: ${rs.players.length} players from ${near.size} teams`)
    } catch (e) { log(`research skipped: ${(e as Error).message}`) }
  }
  try { fs.rmSync(path.join(OUT, 'lines.json')) } catch { /* never written for college */ }
  const rep = path.resolve('data/cbb-model-report.json')
  const hasReport = fs.existsSync(rep)
  if (hasReport) fs.copyFileSync(rep, path.join(OUT, 'model-report.json'))
  const meta: BuildMeta = { builtAt: Date.now(), hasLines: false, hasReport, games: bundle.games.length, date: bundle.date }
  write('meta.json', meta)
  log(`done. ESPN requests ${espnStats.requests}, cache hits ${espnStats.cacheHits}, failures ${espnStats.failures}`)
}
export { main as bakeCbb }

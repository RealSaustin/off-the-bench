/**
 * Daily data build. Run with `npm run data` (or `npm run daily` to also rebuild the site).
 *
 * What it does, in order:
 *   1. Reads the ESPN scoreboard for the slate dates and the three days before (for rest days). Polite and cached on disk.
 *   2. Builds team and player profiles from ESPN season stats, rosters, injuries and game logs.
 *   3. Optionally reads a book lines snapshot that already sits on disk and bakes it into lines.json. If none exists, no lines file is written
 *      and the app hides every book comparison column.
 *   4. Copies the backtest report (data/model-report.json) if one exists.
 *   5. Writes public/data/*.json. The built site loads only those files. It has no API key and makes no outside requests.
 *
 * `npm run data -- nfl` runs the NFL build (scripts/nfl-bake.ts), `npm run data -- cbb` the men's college basketball build (scripts/cbb-bake.ts), `npm run data -- cfb` the FBS college football build (scripts/cfb-bake.ts).
 * Flags: --date YYYYMMDD  start date (default today, America/Denver)   --days N  slate length in days (default 7, max 10)   --offline  use the disk cache only
 *        --refresh-odds N  spend at most N Odds API credits first (needs ODDS_API_KEY in the environment or .env.local). Off by default.
 */
import fs from 'node:fs'
import path from 'node:path'
import { currentSeasonYear, getScoreboard, getStats } from '../pipeline/espnService'
import { buildResearch } from '../pipeline/researchService'
import { espnStats, setEspnReadOnly } from '../pipeline/espnClient'
import { DEFAULT_WINDOW_HOURS, refresh, setOddsKey, snapshot } from '../pipeline/oddsService'
import { eventToGame, parseEventOdds, toPropMarkets, type ApiEventOdds } from '../src/data/oddsApi'
import type { ScoreboardGame } from '../src/data/espnParse'
import type { Game, PropMarket } from '../src/types'
import type { BuildMeta, LinesBundle, SlateBundle } from '../src/data/bundle'
import { teamByAbbr } from '../src/data/nbaTeams'

const arg = (n: string) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined }
const flag = (n: string) => process.argv.includes(n)
const OUT = path.resolve('public/data')

const etYmd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d).replace(/-/g, '')
const denverYmd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver' }).format(d).replace(/-/g, '')
const addDays = (ymd: string, n: number) => {
  const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8) + n, 12))
  return d.toISOString().slice(0, 10).replace(/-/g, '')
}
const dayDiff = (a: string, b: string) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(4, 6) - 1, +b.slice(6, 8)) - Date.UTC(+a.slice(0, 4), +a.slice(4, 6) - 1, +a.slice(6, 8))) / 86400000)

function write(name: string, value: unknown) {
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, name), JSON.stringify(value))
}
/** Appends rows to .cache/linelog/<name>. The folder is gitignored, local only, and never copied into a build. */
function logLines(name: string, rows: object[]) {
  const dir = path.resolve('.cache/linelog')
  fs.mkdirSync(dir, { recursive: true })
  fs.appendFileSync(path.join(dir, name), rows.map(r => JSON.stringify(r)).join('\n') + '\n')
}
function loadEnvKey(): string {
  if (process.env.ODDS_API_KEY) return process.env.ODDS_API_KEY
  try { return /^ODDS_API_KEY=(.+)$/m.exec(fs.readFileSync('.env.local', 'utf8'))?.[1].trim() ?? '' } catch { return '' }
}

async function main() {
  if (flag('--offline')) setEspnReadOnly(true)
  // The slate starts today in Denver (the owner's time zone), so a finished US Eastern day never leads the slate, and runs a week ahead
  const start = arg('--date') ?? denverYmd(new Date())
  const days = Math.max(1, Math.min(10, Number(arg('--days') ?? 7)))
  const log = (s: string) => console.log(`[data] ${s}`)

  // 1. Scoreboards: the slate days, and four days back for rest.
  const board = new Map<string, ScoreboardGame[]>()
  for (let i = -4; i < days; i++) {
    const d = addDays(start, i)
    try { board.set(d, (await getScoreboard(d)).games) } catch (e) { if (i >= 0) throw e; log(`no scoreboard for ${d}: ${(e as Error).message}`) }
  }
  const slateRows: { sb: ScoreboardGame; day: string }[] = []
  for (let i = 0; i < days; i++) { const d = addDays(start, i); for (const sb of board.get(d) ?? []) if (sb.status === 'pre') slateRows.push({ sb, day: d }) }
  log(`${slateRows.length} upcoming games from ${start} for ${days} day(s)`)

  const lastPlayed = (abbr: string, day: string): number | undefined => {
    for (let k = 1; k <= 4; k++) {
      const gs = board.get(addDays(day, -k)) ?? []
      // A finished game, or for a future day a scheduled one, counts as the team's last game
      if (gs.some(g => (g.status === 'post' || g.status === 'pre' || g.status === 'in') && (g.homeAbbr === abbr || g.awayAbbr === abbr))) return k - 1
    }
    return undefined
  }
  const norm = (a: string) => teamByAbbr(a)?.abbr ?? a
  const games: Game[] = slateRows.map(({ sb, day }): Game => {
    const home = norm(sb.homeAbbr), away = norm(sb.awayAbbr)
    const has = sb.total !== undefined && sb.spread !== undefined
    return {
      id: sb.id, league: 'NBA', homeId: home, awayId: away, tipoff: sb.start,
      spreadHome: has ? sb.spread! : 0, total: has ? sb.total! : 0, mlHome: sb.mlHome ?? 0, mlAway: sb.mlAway ?? 0,
      status: 'prematch', lineSource: has ? 'espn' : 'sim',
      // Rest days between games. Four or more quiet days are all treated as 3 (fully rested).
      restHome: lastPlayed(sb.homeAbbr, day) ?? 3, restAway: lastPlayed(sb.awayAbbr, day) ?? 3,
    }
  }).sort((a, b) => a.tipoff.localeCompare(b.tipoff))

  // 2. Profiles
  const abbrs = [...new Set(games.flatMap(g => [g.homeId, g.awayId]))]
  let teams: SlateBundle['teams'] = [], warnings: string[] = [], notes: string[] = [], fetchedAt = Date.now(), stale = false, season = ''
  if (abbrs.length) {
    const stats = await getStats(abbrs)
    teams = stats.teams; warnings = stats.warnings; notes = stats.meta.notes; fetchedAt = stats.meta.fetchedAt; stale = stats.meta.stale
    season = `${stats.meta.prevSeason - 1}-${String(stats.meta.prevSeason).slice(2)} and ${stats.meta.curSeason - 1}-${String(stats.meta.curSeason).slice(2)}`
  }
  // Line log: the ESPN (DraftKings) game lines seen today, appended to a private local file. No credits are spent.
  const gl = games.filter(g => g.lineSource === 'espn').map(g => ({ id: g.id, home: g.homeId, away: g.awayId, tipoff: g.tipoff, spreadHome: g.spreadHome, total: g.total, mlHome: g.mlHome, mlAway: g.mlAway }))
  if (gl.length) { logLines(`games-${etYmd(new Date())}.jsonl`, gl.map(r => ({ seenAt: new Date().toISOString(), ...r }))); log(`line log: ${gl.length} game lines appended to .cache/linelog (private, not published)`) }
  const bundle: SlateBundle = { builtAt: Date.now(), date: slateRows[0]?.day ?? start, games: games.filter(g => teams.some(t => t.id === g.homeId) && teams.some(t => t.id === g.awayId)), teams, warnings, notes, statsFetchedAt: fetchedAt, statsStale: stale, season, espn: { ...espnStats } }
  write('slate.json', bundle)
  log(`slate.json: ${bundle.games.length} games, ${teams.length} teams`)

  // 2b. Research: game logs for every rotation player on the slate (powers the Research section). Skip with --no-research.
  if (!flag('--no-research') && teams.length) {
    try {
      const rs = await buildResearch(teams.filter(t => bundle.games.some(g => g.homeId === t.id || g.awayId === t.id)), currentSeasonYear())
      write('research.json', rs)
      log(`research.json: ${rs.players.length} players, ${rs.players.reduce((a, p) => a + p.rows.length, 0)} game rows${rs.notes.length ? `, ${rs.notes.length} skipped` : ''}`)
    } catch (e) { log(`research skipped: ${(e as Error).message}`) }
  }

  // 3. Optional book lines
  const spend = Number(arg('--refresh-odds') ?? 0)
  let hasLines = false
  const linesPath = path.join(OUT, 'lines.json')
  try { fs.rmSync(linesPath) } catch { /* none yet */ }
  // Book lines never go into a public build unless this flag is passed on purpose
  const withLines = process.argv.includes('--with-lines')
  try {
    if (withLines && spend > 0) {
      const key = loadEnvKey()
      if (!key) log('--refresh-odds given but no ODDS_API_KEY is set. Skipping.')
      else { setOddsKey(key); const r = await refresh({ maxCredits: spend }); log(`odds refresh spent ${r.spent} credits`) }
    }
    const snap = await snapshot(DEFAULT_WINDOW_HOURS, true)
    const all: PropMarket[] = []
    const outSeen = new Map<string, { team: string; name: string; status: string }>()
    const parse = { props: 0, withPrizePicks: 0, withoutPrizePicks: 0, duplicateLines: 0 }
    for (const e of snap.events) {
      if (!e.data) continue
      const eg = eventToGame(e.event)
      if (!eg) continue
      // Match the book event to an ESPN game by teams and a tip time within a day.
      const g = bundle.games.find(x => x.homeId === eg.homeId && x.awayId === eg.awayId && Math.abs(Date.parse(x.tipoff) - Date.parse(e.event.commence_time)) < 36 * 3600_000)
      if (!g) continue
      const { props, stats } = parseEventOdds(e.data as unknown as ApiEventOdds)
      for (const k of Object.keys(parse) as (keyof typeof parse)[]) parse[k] += stats[k]
      all.push(...toPropMarkets(props, g, teams.find(t => t.id === g.homeId), teams.find(t => t.id === g.awayId)))
    }
    for (const p of all) if (p.outStatus) outSeen.set(p.playerId, { team: p.teamAbbr, name: p.playerName, status: p.outStatus })
    // Line log: private history for future validation. Local file only, never under public/ or dist-static/.
    if (all.length && snap.fetchedAt) {
      logLines(`props-${etYmd(new Date())}.jsonl`, all.map(p => ({ snapshotAt: snap.fetchedAt, ...p })))
      log(`line log: ${all.length} prop lines appended to .cache/linelog (private, not published)`)
    }
    if (!withLines) log('prop lines not baked into public data (pass --with-lines to build a private lines.json)')
    else if (all.length && snap.fetchedAt && Date.now() - snap.fetchedAt > 30 * 3600_000) log('book lines snapshot is older than 30 hours: ignored')
    else if (all.length && snap.fetchedAt) {
      const lines: LinesBundle = { fetchedAt: snap.fetchedAt, props: all, parse, markets: snap.markets, outPlayers: [...outSeen.values()] }
      write('lines.json', lines); hasLines = true
      log(`lines.json: ${all.length} book lines`)
    } else if (withLines) log('no book lines snapshot on disk: lines.json not written, the app will hide book columns')
  } catch (e) { log(`book lines skipped: ${(e as Error).message}`) }

  // 4. Model report
  let hasReport = false
  const rep = path.resolve('data/model-report.json')
  if (fs.existsSync(rep)) { fs.mkdirSync(OUT, { recursive: true }); fs.copyFileSync(rep, path.join(OUT, 'model-report.json')); hasReport = true }
  else try { fs.rmSync(path.join(OUT, 'model-report.json')) } catch { /* none */ }

  const meta: BuildMeta = { builtAt: Date.now(), hasLines, hasReport, games: bundle.games.length, date: bundle.date }
  write('meta.json', meta)
  log(`done. ESPN requests ${espnStats.requests}, cache hits ${espnStats.cacheHits}, failures ${espnStats.failures}`)
}
const sport = process.argv.slice(2).find(a => a === 'nfl' || a === 'nba' || a === 'cbb' || a === 'cfb' || a.startsWith('--sport='))?.replace('--sport=', '') ?? 'nba'
if (sport === 'nfl') import('./nfl-bake').then(m => m.bakeNfl()).catch(e => { console.error(e); process.exit(1) })
else if (sport === 'cbb') import('./cbb-bake').then(m => m.bakeCbb()).catch(e => { console.error(e); process.exit(1) })
else if (sport === 'cfb') import('./cfb-bake').then(m => m.bakeCfb()).catch(e => { console.error(e); process.exit(1) })
else main().catch(e => { console.error(e); process.exit(1) })

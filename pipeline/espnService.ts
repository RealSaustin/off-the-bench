import { espnSiteBase, espnWebBase, isCbb } from '../src/league'
import { espnGet } from './espnClient'
import { buildTeamProfiles, type BuildResult } from '../src/data/espnProfiles'
import { parseByAthlete, parseByTeam, parseGamelog, parseInjuries, parseRoster, parseScoreboard, type AthleteRow, type GameLogRow, type ScoreboardGame } from '../src/data/espnParse'
import { teamByAbbr } from '../src/data/nbaTeams'

const H = 3600_000
const D = 24 * H
// NBA by default. The college build calls setHoops('CBB') first, and every URL here follows it.
const webBase = () => espnWebBase()
const siteBase = () => espnSiteBase()

/** NBA seasons are named by the year they end. October 2026 is season 2027. */
export function currentSeasonYear(now = new Date()): number {
  return now.getUTCMonth() >= 8 ? now.getUTCFullYear() + 1 : now.getUTCFullYear()
}

export interface StatsMeta {
  fetchedAt: number
  stale: boolean
  curSeason: number
  prevSeason: number
  teams: string[]
  notes: string[]
}

export interface StatsPayload extends Omit<BuildResult, 'blends'> { meta: StatsMeta; blends: BuildResult['blends'] }

async function athletes(season: number, ttl: number, track: Track): Promise<AthleteRow[]> {
  const rows: AthleteRow[] = []
  for (let page = 1; page <= (isCbb() ? 40 : 6); page++) {
    const url = `${webBase()}/statistics/byathlete?region=us&lang=en&contentorigin=espn&isqualified=false&limit=300&sort=offensive.avgPoints%3Adesc&season=${season}&seasontype=2&page=${page}`
    const r = await espnGet<any>(url, ttl)
    track(r)
    rows.push(...parseByAthlete(r.data))
    if (page >= (r.data?.pagination?.pages ?? 1)) break
  }
  return rows
}

type Track = (r: { fetchedAt: number; stale: boolean }) => void

export async function getStats(abbrs: string[], opts: { ratings?: Record<string, number> } = {}): Promise<StatsPayload> {
  const cur = currentSeasonYear(), prev = cur - 1
  let oldest = Date.now(), anyStale = false
  const track: Track = r => { oldest = Math.min(oldest, r.fetchedAt); anyStale = anyStale || r.stale }
  const notes: string[] = []

  const teamInfos = abbrs.map(a => teamByAbbr(a)).filter((t): t is NonNullable<typeof t> => !!t)
  const ids = [...new Set(teamInfos.map(t => t.espnId))]

  const [prevRows, curRows] = [await athletes(prev, 7 * D, track), await athletes(cur, 3 * H, track)]
  const teamUrl = (y: number, page = 1) => `${webBase()}/statistics/byteam?region=us&lang=en&contentorigin=espn&sort=offensive.avgPoints%3Adesc&season=${y}&seasontype=2&limit=${isCbb() ? 400 : 50}${page > 1 ? `&page=${page}` : ''}`
  const teamRows = async (y: number, ttl: number) => {
    const r = await espnGet<any>(teamUrl(y), ttl); track(r)
    const rows = parseByTeam(r.data)
    for (let page = 2; page <= Math.min(3, r.data?.pagination?.pages ?? 1); page++) { const x = await espnGet<any>(teamUrl(y, page), ttl); track(x); rows.push(...parseByTeam(x.data)) }
    return rows
  }
  const teamPrevRows = await teamRows(prev, 7 * D), teamCurRows = await teamRows(cur, 3 * H)

  const rosters: Record<string, ReturnType<typeof parseRoster>> = {}
  for (const id of ids) {
    try {
      const r = await espnGet<any>(`${siteBase()}/teams/${id}/roster`, 6 * H); track(r)
      rosters[id] = parseRoster(r.data)
    } catch (e) { notes.push(`Roster failed for team ${id}: ${(e as Error).message}`) }
  }
  let injuries: ReturnType<typeof parseInjuries> = {}
  try {
    const r = await espnGet<any>(`${siteBase()}/injuries`, 20 * 60_000); track(r)
    injuries = parseInjuries(r.data)
  } catch (e) { notes.push(`Injury report unavailable, nobody is treated as out: ${(e as Error).message}`) }

  const input = { prev: prevRows, cur: curRows, teamPrev: teamPrevRows, teamCur: teamCurRows, rosters, injuries, recent: {} as Record<string, GameLogRow[]>, ratings: opts.ratings }

  // First pass finds each rotation. Then recent minutes come from game logs for the top nine players of each team.
  const first = buildTeamProfiles(input, ids)
  // College: game logs for recent minutes are skipped (one or two games this early, and 360 teams). Research fetches logs on its own.
  for (const t of isCbb() ? [] : first.teams) {
    const top = [...t.players, ...(t.unavailable ?? []).map(u => ({ id: u.id, minutes: 0 }))].slice(0, 9)
    for (const p of top) {
      const id = (p as { id: string }).id
      if (!id || (p as { minutes: number }).minutes === 0) continue
      try {
        const curLog = await espnGet<any>(`${webBase()}/athletes/${id}/gamelog?season=${cur}`, 3 * H); track(curLog)
        let rows = parseGamelog(curLog.data)
        if (rows.filter(r => r.min > 0).length < 5) {
          const prevLog = await espnGet<any>(`${webBase()}/athletes/${id}/gamelog?season=${prev}`, 30 * D); track(prevLog)
          rows = [...rows, ...parseGamelog(prevLog.data)]
        }
        input.recent[id] = rows
      } catch { /* recent form is optional */ }
    }
  }
  const built = buildTeamProfiles(input, ids)
  return { teams: built.teams, warnings: built.warnings, blends: built.blends, meta: { fetchedAt: oldest, stale: anyStale, curSeason: cur, prevSeason: prev, teams: built.teams.map(t => t.abbr), notes } }
}

export async function getScoreboard(dateYmd: string): Promise<{ games: ScoreboardGame[]; fetchedAt: number }> {
  const r = await espnGet<any>(`${siteBase()}/scoreboard?dates=${dateYmd}${isCbb() ? '&groups=50&limit=400' : ''}`, 30 * 60_000)
  return { games: parseScoreboard(r.data), fetchedAt: r.fetchedAt }
}

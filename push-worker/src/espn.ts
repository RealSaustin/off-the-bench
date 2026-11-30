/** ESPN reads for the alert cron: tiny per-event scoreboard, a team's schedule, and the newest football plays. */
export type Sport = 'nfl' | 'cfb' | 'nba' | 'cbb'
export const SPORTS: Sport[] = ['nfl', 'cfb', 'nba', 'cbb']
export const PATH: Record<Sport, string> = { nfl: 'football/nfl', cfb: 'football/college-football', nba: 'basketball/nba', cbb: 'basketball/mens-college-basketball' }
const SITE = 'https://site.api.espn.com/apis/site/v2/sports'
const CORE = 'https://sports.core.api.espn.com/v2/sports'
export const isFootball = (s: Sport) => s === 'nfl' || s === 'cfb'

export interface TeamSnap { id: string; abbr: string; score: number }
export interface Snap {
  key: string; sport: Sport; id: string
  state: 'pre' | 'in' | 'post'
  period: number; clock: string; detail: string
  /** ESPN status name, e.g. STATUS_HALFTIME, STATUS_END_PERIOD, STATUS_IN_PROGRESS */
  status?: string
  start: number
  home: TeamSnap; away: TeamSnap
  /** football: the latest play from the scoreboard (id and the team with the ball) */
  last?: { id: string; team: string }
}
export const gameKey = (sport: Sport, id: string) => `${sport}:${id}`

/** One event from site.api .../scoreboard/{eventId} (about 20 KB). */
export function parseEvent(json: any, sport: Sport): Snap | null {
  const comp = json?.competitions?.[0]
  const st = json?.status ?? comp?.status
  const side = (h: 'home' | 'away'): TeamSnap | null => {
    const c = comp?.competitors?.find((x: any) => x.homeAway === h)
    if (!c) return null
    const n = Number.parseInt(String(c.score ?? '0'), 10)
    return { id: String(c.team?.id ?? c.id ?? ''), abbr: String(c.team?.abbreviation ?? ''), score: Number.isFinite(n) ? n : 0 }
  }
  const home = side('home'), away = side('away')
  if (!json?.id || !home || !away || !st) return null
  const s = st.type?.state
  return {
    key: gameKey(sport, String(json.id)), sport, id: String(json.id),
    state: s === 'in' ? 'in' : s === 'post' ? 'post' : 'pre',
    period: Number(st.period) || 0, clock: String(st.displayClock ?? ''), detail: String(st.type?.shortDetail ?? st.type?.detail ?? ''),
    status: String(st.type?.name ?? ''),
    start: Date.parse(json.date ?? comp?.date ?? '') || 0, home, away,
    ...(comp?.situation?.lastPlay?.id ? { last: { id: String(comp.situation.lastPlay.id), team: String(comp.situation.lastPlay.team?.id ?? '') } } : {}),
  }
}
/** The scoreboard's latest play as a play record (used when no fetch of the full list is needed) */
export function lastPlayOf(json: any): CorePlay | null {
  const p = json?.competitions?.[0]?.situation?.lastPlay
  if (!p?.id) return null
  return { idx: 0, id: String(p.id), type: String(p.type?.text ?? ''), text: String(p.text ?? ''), team: p.team?.id ? String(p.team.id) : undefined, scoring: Number(p.scoreValue) > 0, value: Number(p.scoreValue) || 0, yards: Number(p.statYardage) || 0, turnover: false, period: 0, clock: '', away: 0, home: 0 }
}
/** site.api summary (works from Workers; the core plays API refuses Worker requests): every play in order.
 *  Team = offense at the snap, or the team that ends up with the ball on a turnover. */
export function parseSummaryPlays(json: any): CorePlay[] {
  const drives = [...(json?.drives?.previous ?? []), ...(json?.drives?.current ? [json.drives.current] : [])]
  const seen = new Set<string>(), out: CorePlay[] = []
  for (const d of drives) for (const p of d?.plays ?? []) {
    const id = String(p?.id ?? ''); if (!id || seen.has(id)) continue; seen.add(id)
    const turnover = p.isTurnover === true
    const team = turnover ? p.end?.team?.id ?? p.start?.team?.id : p.start?.team?.id ?? d?.team?.id
    out.push({ idx: out.length, id, type: String(p.type?.text ?? ''), text: String(p.text ?? ''), team: team ? String(team) : undefined, scoring: !!p.scoringPlay, value: Number(p.scoreValue) || 0, yards: Number(p.statYardage) || 0, turnover, period: Number(p.period?.number) || 0, clock: String(p.clock?.displayValue ?? ''), away: Number(p.awayScore) || 0, home: Number(p.homeScore) || 0 })
  }
  return out
}
export const summaryUrl = (s: Sport, id: string) => `${SITE}/${PATH[s]}/summary?event=${id}`

export interface SchedGame { id: string; start: number; away: string; home: string }
/** site.api .../teams/{id}/schedule: upcoming and recent games (start times only). */
export function parseSchedule(json: any): SchedGame[] {
  const out: SchedGame[] = []
  for (const e of json?.events ?? []) {
    const c = e?.competitions?.[0]
    const st = c?.status?.type?.state ?? e?.status?.type?.state
    if (st === 'post') continue
    const ab = (h: string) => String(c?.competitors?.find((x: any) => x.homeAway === h)?.team?.abbreviation ?? '')
    const start = Date.parse(e?.date ?? c?.date ?? '')
    if (e?.id && start) out.push({ id: String(e.id), start, away: ab('away'), home: ab('home') })
  }
  return out
}

export interface CorePlay { idx: number; id: string; type: string; text: string; team?: string; scoring: boolean; value: number; yards: number; turnover: boolean; period: number; clock: string; away: number; home: number }
const teamIdOf = (ref?: string) => ref ? /\/teams\/(\d+)/.exec(ref)?.[1] : undefined
/** sports.core.api plays page -> compact plays with their absolute index (page-1)*limit + i. */
export function parsePlays(json: any, page: number, limit: number): { count: number; plays: CorePlay[] } {
  const items = json?.items ?? []
  return {
    count: Number(json?.count) || 0,
    plays: items.map((p: any, i: number): CorePlay => ({
      idx: (page - 1) * limit + i, id: String(p.id ?? ''), type: String(p.type?.text ?? ''), text: String(p.shortText ?? p.text ?? ''),
      team: teamIdOf(p.team?.$ref), scoring: !!p.scoringPlay, value: Number(p.scoreValue) || 0, yards: Number(p.statYardage) || 0,
      turnover: p.isTurnover === true, period: Number(p.period?.number) || 0, clock: String(p.clock?.displayValue ?? ''),
      away: Number(p.awayScore) || 0, home: Number(p.homeScore) || 0,
    })),
  }
}

export const eventUrl = (s: Sport, id: string) => `${SITE}/${PATH[s]}/scoreboard/${id}`
export const scheduleUrl = (s: Sport, teamId: string) => `${SITE}/${PATH[s]}/teams/${teamId}/schedule`
export const PLAYS_LIMIT = 10
export function playsUrl(s: Sport, id: string, page: number, limit = PLAYS_LIMIT) {
  const [sport, league] = PATH[s].split('/')
  return `${CORE}/${sport}/leagues/${league}/events/${id}/competitions/${id}/plays?limit=${limit}&page=${page}`
}

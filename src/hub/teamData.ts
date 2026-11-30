/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react'
import { hubClient } from './data'
import { logoOf, PATH, SITE, type Sport } from './espn'

/**
 * Standings, team and player data, all from ESPN endpoints that send access-control-allow-origin: * (checked with curl):
 *   standings  site.web.api.espn.com/apis/v2/sports/{path}/standings
 *   schedule, roster, statistics  site.api.espn.com/apis/site/v2/sports/{path}/teams/{id}/…
 *   team leaders  sports.core.api.espn.com/v2/sports/{sport}/leagues/{league}/seasons/{y}/types/2/teams/{id}/leaders
 *   athlete, gamelog, splits, overview  site.web.api.espn.com/apis/common/v3/sports/{path}/athletes/{id}/…
 * Not used: site.api …/teams and …/teams/{id}, which send no CORS header (browsers block them).
 */
const WEB = 'https://site.web.api.espn.com/apis'
const CORE = 'https://sports.core.api.espn.com/v2/sports'

export interface TeamRef { id: string; abbr: string; name: string; short: string; logo?: string; color?: string }
const teamRef = (t: any): TeamRef => ({ id: String(t?.id ?? ''), abbr: t?.abbreviation ?? '', name: t?.displayName ?? t?.name ?? '', short: t?.shortDisplayName ?? t?.name ?? t?.abbreviation ?? '', logo: logoOf(t), color: t?.color ? `#${t.color}` : undefined })

/** Small fetch hook: data, error, retry. Cached by the hub client (10 s) and by the browser. */
export function useEspn<T>(key: string | null, load: () => Promise<T>) {
  const [st, set] = useState<{ key?: string; data?: T; error?: string }>({})
  const [n, bump] = useState(0)
  useEffect(() => {
    if (!key) return
    let live = true
    set(s => (s.key === key ? { ...s, error: undefined } : { key }))
    load().then(d => live && set({ key, data: d }), e => live && set({ key, error: String(e?.message ?? e) }))
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, n])
  const same = st.key === key
  return { data: same ? st.data : undefined, error: same ? st.error : undefined, loading: same ? !st.data && !st.error : true, retry: () => bump(x => x + 1) }
}

// ---------- Standings ----------
export interface StandRow { team: TeamRef; stats: Record<string, string>; seed?: number; wins: number; losses: number; pct: number }
export interface StandGroup { name: string; short: string; rows: StandRow[]; children?: StandGroup[]; /** CFB: an FCS conference */ fcs?: boolean }
export type StandMode = 'conf' | 'div'
export const standingsUrl = (s: Sport, mode: StandMode) => `${WEB}/v2/sports/${PATH[s]}/standings${s === 'cbb' ? '?group=50' : s === 'cfb' ? '?group=80' : mode === 'div' || s === 'nfl' ? '?level=3' : ''}`
const pctOf = (rec?: string) => { const m = /^(\d+)-(\d+)(?:-(\d+))?/.exec(rec ?? ''); if (!m) return 0; const w = +m[1], l = +m[2], t = +(m[3] ?? 0); return w + l + t ? (w + t / 2) / (w + l + t) : 0 }
export function parseStandings(j: any, s: Sport): StandGroup[] {
  const leaf = (g: any): StandGroup => {
    const rows: StandRow[] = (g?.standings?.entries ?? []).map((e: any) => {
      const stats: Record<string, string> = {}
      for (const x of e.stats ?? []) if (x?.type && !stats[x.type]) stats[x.type] = x.displayValue ?? x.summary ?? ''
      const seed = Number(stats.playoffseed) || undefined
      return { team: teamRef(e.team), stats, seed, wins: Number(stats.wins) || 0, losses: Number(stats.losses) || 0, pct: Number(stats.winpercent) || 0 }
    })
    if (s === 'cbb' || s === 'cfb') rows.sort((a, b) => pctOf(b.stats.vsconf) - pctOf(a.stats.vsconf) || b.pct - a.pct || b.wins - a.wins)
    else rows.sort((a, b) => (a.seed ?? 99) - (b.seed ?? 99) || b.pct - a.pct)
    return { name: g?.name ?? '', short: g?.abbreviation ?? g?.shortName ?? g?.name ?? '', rows }
  }
  const walk = (g: any): StandGroup => (g?.children?.length ? { name: g.name ?? '', short: g.abbreviation ?? g.name ?? '', rows: [], children: g.children.map(walk) } : leaf(g))
  const top = walk(j)
  return top.children ?? [top]
}
export const loadStandings = async (s: Sport, mode: StandMode): Promise<StandGroup[]> => {
  if (s !== 'cfb') return parseStandings(await hubClient.getJson(standingsUrl(s, mode)), s)
  // College football: FBS conferences (group 80), then FCS (group 81); FCS failing still leaves FBS
  const [fbs, fcs] = await Promise.allSettled([hubClient.getJson(standingsUrl(s, mode)), hubClient.getJson(standingsUrl(s, mode).replace('group=80', 'group=81'))])
  if (fbs.status === 'rejected' && fcs.status === 'rejected') throw fbs.reason
  return [...(fbs.status === 'fulfilled' ? parseStandings(fbs.value, s) : []), ...(fcs.status === 'fulfilled' ? parseStandings(fcs.value, s).map(g => ({ ...g, fcs: true })) : [])]
}

// ---------- Rankings (college) ----------
/** site.api /rankings has CORS. CFB lists the CFP committee (once published), AP, the AFCA Coaches poll and the FCS Coaches poll; CBB lists AP and Coaches. */
export interface RankRow { rank: number; prev: number; points: number; fpv: number; trend: string; record: string; team: TeamRef }
export interface Poll { id: string; name: string; headline: string; date: string; ranks: RankRow[]; others: RankRow[]; dropped: RankRow[] }
const POLL_ORDER = ['cfp', 'ap', 'usa', 'fcs']
export function parseRankings(j: any, s: Sport): Poll[] {
  const row = (r: any): RankRow => ({ rank: Number(r.current) || 0, prev: Number(r.previous) || 0, points: Number(r.points) || 0, fpv: Number(r.firstPlaceVotes) || 0, trend: String(r.trend ?? ''), record: String(r.recordSummary ?? r.team?.recordSummary ?? ''), team: { ...teamRef(r.team), name: [r.team?.location, r.team?.name].filter(Boolean).join(' '), short: r.team?.nickname ?? r.team?.location ?? r.team?.abbreviation ?? '' } })
  const polls: Poll[] = (j?.rankings ?? []).filter((p: any) => POLL_ORDER.includes(p.type) && (s === 'cfb' || (p.type !== 'cfp' && p.type !== 'fcs')) && (p.type === 'fcs' ? /FCS/i.test(p.name ?? '') : !/FCS|Div/i.test(p.name ?? ''))).map((p: any) => ({
    id: String(p.type), name: p.type === 'cfp' ? 'CFP' : p.type === 'ap' ? 'AP' : p.type === 'fcs' ? 'FCS' : 'Coaches', headline: String(p.headline ?? p.name ?? ''), date: String(p.date ?? ''),
    ranks: (p.ranks ?? []).map(row), others: (p.others ?? []).map(row).sort((a: RankRow, b: RankRow) => b.points - a.points), dropped: (p.droppedOut ?? []).map(row),
  }))
  const seen = new Set<string>()
  return polls.filter(p => (seen.has(p.id) ? false : (seen.add(p.id), p.ranks.length > 0))).sort((a, b) => POLL_ORDER.indexOf(a.id) - POLL_ORDER.indexOf(b.id))
}
export const loadRankings = async (s: Sport) => parseRankings(await hubClient.getJson(`${SITE}/${PATH[s]}/rankings`), s)

// ---------- Team ----------
export interface SchedGame { id: string; date: string; state: 'pre' | 'in' | 'post'; home: boolean; opp: TeamRef; us?: number; them?: number; won?: boolean; detail: string; type: string }
export interface TeamInfo { team: TeamRef; record?: string; standing?: string; season?: number; games: SchedGame[] }
const score = (c: any) => { const v = c?.score?.displayValue ?? c?.score; return v === undefined || v === null || v === '' ? undefined : Number(v) }
export function parseSchedule(j: any, id: string): TeamInfo {
  const games: SchedGame[] = (j?.events ?? []).map((e: any) => {
    const c = e.competitions?.[0] ?? {}
    const us = (c.competitors ?? []).find((x: any) => String(x.id ?? x.team?.id) === id) ?? c.competitors?.[0]
    const them = (c.competitors ?? []).find((x: any) => x !== us)
    const st = c.status?.type ?? {}
    return { id: String(e.id), date: e.date ?? c.date, state: st.state ?? 'pre', home: us?.homeAway === 'home', opp: teamRef(them?.team), us: score(us), them: score(them), won: us?.winner, detail: st.shortDetail ?? '', type: e.seasonType?.abbreviation ?? '' }
  })
  return { team: teamRef(j?.team), record: j?.team?.recordSummary, standing: j?.team?.standingSummary, season: j?.season?.year ?? j?.requestedSeason?.year, games }
}
/** NFL schedules come per season type: regular season plus the postseason when there is one */
export async function loadTeam(s: Sport, id: string): Promise<TeamInfo> {
  const base = `${SITE}/${PATH[s]}/teams/${id}/schedule`
  const t = parseSchedule(await hubClient.getJson(base), id)
  if (s !== 'nfl') {
    // ESPN lists only the current part of the season; postseason games join when there are any
    try { const p = parseSchedule(await hubClient.getJson(`${base}?seasontype=3`), id); const have = new Set(t.games.map(g => g.id)); t.games.push(...p.games.filter(g => !have.has(g.id))) } catch { /* none */ }
  }
  t.games.sort((a, b) => a.date.localeCompare(b.date))
  return t
}
export interface RosterPlayer { id: string; name: string; short: string; jersey?: string; pos?: string; headshot?: string; group?: string; height?: string; age?: number; injury?: string }
export function parseRoster(j: any): RosterPlayer[] {
  const one = (a: any, group?: string): RosterPlayer => ({ id: String(a.id), name: a.displayName ?? a.fullName ?? '', short: a.shortName ?? a.displayName ?? '', jersey: a.jersey, pos: a.position?.abbreviation, headshot: a.headshot?.href, group, height: a.displayHeight, age: a.age, injury: a.injuries?.[0]?.status })
  const list = j?.athletes ?? []
  // NFL rosters come in offense, defense and special teams groups; basketball is one flat list
  return list[0]?.items ? list.flatMap((g: any) => (g.items ?? []).map((a: any) => one(a, g.position ?? g.name))) : list.map((a: any) => one(a))
}
export const loadRoster = async (s: Sport, id: string) => parseRoster(await hubClient.getJson(`${SITE}/${PATH[s]}/teams/${id}/roster`))
export interface StatLine { label: string; abbr: string; value: string; rank?: string }
export interface StatCat { name: string; stats: StatLine[] }
export function parseTeamStats(j: any): StatCat[] {
  return (j?.results?.stats?.categories ?? []).map((c: any) => ({ name: c.displayName ?? c.name, stats: (c.stats ?? []).filter((x: any) => x.displayValue !== undefined).map((x: any) => ({ label: x.displayName ?? x.name, abbr: x.abbreviation ?? x.shortDisplayName ?? '', value: x.perGameDisplayValue && /PerGame|avg/i.test(x.name) ? x.perGameDisplayValue : x.displayValue, rank: x.rankDisplayValue })) })).filter((c: StatCat) => c.stats.length)
}
export const loadTeamStats = async (s: Sport, id: string) => parseTeamStats(await hubClient.getJson(`${SITE}/${PATH[s]}/teams/${id}/statistics`))
export interface Leader { cat: string; value: string; athleteId: string }
const coreLeague = (s: Sport) => (s === 'nfl' ? 'football/leagues/nfl' : s === 'cfb' ? 'football/leagues/college-football' : s === 'nba' ? 'basketball/leagues/nba' : 'basketball/leagues/mens-college-basketball')
const LEAD_CATS: Record<Sport, string[]> = { nba: ['pointsPerGame', 'reboundsPerGame', 'assistsPerGame', 'stealsPerGame', 'blocksPerGame', '3PointMadePerGame'], cbb: ['pointsPerGame', 'reboundsPerGame', 'assistsPerGame', 'stealsPerGame', 'blocksPerGame', '3PointMadePerGame'], nfl: ['passingYards', 'rushingYards', 'receivingYards', 'sacks', 'totalTackles', 'interceptions'], cfb: ['passingYards', 'rushingYards', 'receivingYards', 'sacks', 'totalTackles', 'interceptions'] }
export async function loadLeaders(s: Sport, id: string, season: number): Promise<{ cat: string; label: string; value: string; athleteId: string }[]> {
  const j: any = await hubClient.getJson(`${CORE}/${coreLeague(s)}/seasons/${season}/types/2/teams/${id}/leaders`)
  const cats: any[] = j?.categories ?? []
  return LEAD_CATS[s].map(n => cats.find(c => c.name === n)).filter(Boolean).map(c => {
    const l = c.leaders?.[0]; const m = /athletes\/(\d+)/.exec(l?.athlete?.$ref ?? '')
    return { cat: c.name, label: c.shortDisplayName ?? c.displayName ?? c.name, value: l?.displayValue ?? '', athleteId: m?.[1] ?? '' }
  }).filter(x => x.athleteId)
}

// ---------- Player ----------
export interface Athlete { id: string; name: string; jersey?: string; pos?: string; posName?: string; headshot?: string; team?: TeamRef; height?: string; weight?: string; age?: number; exp?: string; college?: string; summary: { label: string; value: string; rank?: string }[] }
export function parseAthlete(j: any): Athlete {
  const a = j?.athlete ?? {}
  return { id: String(a.id ?? ''), name: a.displayName ?? a.fullName ?? '', jersey: a.jersey ?? a.displayJersey, pos: a.position?.abbreviation, posName: a.position?.displayName, headshot: a.headshot?.href, team: a.team ? teamRef(a.team) : undefined, height: a.displayHeight, weight: a.displayWeight, age: a.age, exp: a.displayExperience, college: a.college?.name,
    summary: (a.statsSummary?.statistics ?? []).map((x: any) => ({ label: x.shortDisplayName ?? x.abbreviation ?? x.name, value: x.displayValue, rank: x.rankDisplayValue })) }
}
export interface LogRow { id: string; date: string; opp: string; oppLogo?: string; home: boolean; result: string; score: string; stats: string[] }
export interface GameLog { labels: string[]; names: string[]; rows: LogRow[]; season: string }
export function parseGameLog(j: any): GameLog {
  const st = (j?.seasonTypes ?? []).find((x: any) => (x.categories ?? []).length) ?? j?.seasonTypes?.[0]
  const rows: LogRow[] = []
  for (const c of st?.categories ?? []) for (const e of c.events ?? []) {
    const ev = j.events?.[e.eventId]; if (!ev) continue
    rows.push({ id: String(e.eventId), date: ev.gameDate, opp: ev.opponent?.abbreviation ?? '', oppLogo: ev.opponent?.logo, home: ev.atVs === 'vs', result: ev.gameResult ?? '', score: ev.score ?? '', stats: e.stats ?? [] })
  }
  rows.sort((a, b) => b.date.localeCompare(a.date))
  return { labels: j?.labels ?? [], names: j?.names ?? [], rows, season: st?.displayName ?? '' }
}
export interface Split { label: string; values: string[] }
export interface Splits { labels: string[]; rows: Split[] }
export function parseSplits(j: any): Splits {
  const rows: Split[] = []
  for (const c of j?.splitCategories ?? []) if (['split', 'Result'].includes(c.name ?? c.displayName) || /split|result/i.test(c.displayName ?? '')) for (const x of c.splits ?? []) rows.push({ label: x.displayName, values: x.stats ?? [] })
  return { labels: j?.labels ?? [], rows }
}
export interface NextGame { id: string; date: string; opp?: TeamRef; home?: boolean }
export function parseNext(j: any, teamId?: string): NextGame | undefined {
  const e = j?.nextGame?.league?.events?.[0] ?? j?.nextGame?.events?.[0]
  if (!e) return undefined
  const cs: any[] = e.competitors ?? e.competitions?.[0]?.competitors ?? []
  const us = cs.find(c => String(c.id ?? c.team?.id) === teamId), them = cs.find(c => c !== us)
  return { id: String(e.id), date: e.date, opp: them ? teamRef(them.team ?? them) : undefined, home: us ? us.homeAway === 'home' : undefined }
}
/** Season averages from the overview: labels and one row per split (Regular Season, Last 5 Games, Career) */
export function parseSeason(j: any): { labels: string[]; rows: Split[] } | null {
  const st = j?.statistics
  if (!st?.labels?.length) return null
  return { labels: st.labels, rows: (st.splits ?? []).map((x: any) => ({ label: x.displayName, values: x.stats ?? [] })) }
}
const athUrl = (s: Sport, id: string, part = '') => `${WEB}/common/v3/sports/${PATH[s]}/athletes/${id}${part}`
export async function loadPlayer(s: Sport, id: string) {
  const [a, g, sp, ov] = await Promise.allSettled([hubClient.getJson(athUrl(s, id)), hubClient.getJson(athUrl(s, id, '/gamelog')), hubClient.getJson(athUrl(s, id, '/splits')), hubClient.getJson(athUrl(s, id, '/overview'))])
  if (a.status === 'rejected') throw a.reason
  const athlete = parseAthlete(a.value)
  return { athlete, log: g.status === 'fulfilled' ? parseGameLog(g.value) : null, splits: sp.status === 'fulfilled' ? parseSplits(sp.value) : null, next: ov.status === 'fulfilled' ? parseNext(ov.value, athlete.team?.id) : undefined, season: ov.status === 'fulfilled' ? parseSeason(ov.value) : null }
}
export const teamHref = (s: Sport, id: string) => `/team/${s}/${id}`
export const playerHref = (s: Sport, id: string) => `/player/${s}/${id}`

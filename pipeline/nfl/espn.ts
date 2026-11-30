import { espnGet } from '../espnClient'
import type { NflInjury, NflOdds, NflRosterRow, NflTeamInfo } from '../../src/nfl/bundle'
import { espnInjuryComment } from '../../src/lib/status'

const SITE = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl'
const H = 3600_000

/** ESPN abbreviations that differ from nflverse */
export const toNv = (a: string) => ({ WSH: 'WAS', LAR: 'LA', JAC: 'JAX' } as Record<string, string>)[a] ?? a
export const fromNv = (a: string) => ({ WAS: 'WSH', LA: 'LAR' } as Record<string, string>)[a] ?? a

export interface EspnGame {
  id: string; kickoff: string; status: string; week: number; season: number
  home: NflTeamInfo; away: NflTeamInfo; venue: string; indoor: boolean; neutral: boolean
  weather: { temp: number; gust: number; wind: number; condition: string; precip: number } | null
  odds: NflOdds | null
}

const team = (c: any): NflTeamInfo => ({
  id: String(c.team.id), abbr: c.team.abbreviation, name: c.team.displayName, short: c.team.shortDisplayName ?? c.team.name,
  logo: c.team.logo ?? `https://a.espncdn.com/i/teamlogos/nfl/500/${String(c.team.abbreviation).toLowerCase()}.png`,
  color: '#' + (c.team.color ?? '444444'), record: c.records?.[0]?.summary,
})

/** The current ESPN week, or a given regular season week (used for the week after the current one) */
export async function getWeekGames(week?: number): Promise<{ season: number; week: number; games: EspnGame[] }> {
  const { data } = await espnGet<any>(week ? `${SITE}/scoreboard?seasontype=2&week=${week}` : `${SITE}/scoreboard`, 2 * H)
  const games: EspnGame[] = []
  for (const e of data.events ?? []) {
    const c = e.competitions[0]
    const h = c.competitors.find((x: any) => x.homeAway === 'home'), a = c.competitors.find((x: any) => x.homeAway === 'away')
    let odds: NflOdds | null = null
    const o = (c.odds ?? [])[0]
    if (o && typeof o.overUnder === 'number') {
      const fav = o.homeTeamOdds?.favorite ? -1 : 1
      const sp = typeof o.spread === 'number' ? Math.abs(o.spread) : 0
      odds = { provider: o.provider?.name ?? 'ESPN', spreadHome: sp === 0 ? 0 : fav * sp, total: o.overUnder, mlHome: o.homeTeamOdds?.moneyLine, mlAway: o.awayTeamOdds?.moneyLine, spreadOddsHome: o.homeTeamOdds?.spreadOdds, spreadOddsAway: o.awayTeamOdds?.spreadOdds, overOdds: o.overOdds, underOdds: o.underOdds }
    }
    const w = e.weather
    games.push({
      id: String(e.id), kickoff: e.date, status: e.status?.type?.name ?? '', week: e.week?.number ?? data.week?.number, season: e.season?.year ?? data.season?.year,
      home: team(h), away: team(a), venue: c.venue?.fullName ?? '', indoor: !!c.venue?.indoor, neutral: !!c.neutralSite,
      weather: w ? { temp: w.temperature ?? w.highTemperature ?? 65, gust: 0, wind: 0, condition: w.displayValue ?? '', precip: 0 } : null,
      odds,
    })
  }
  return { season: data.season?.year ?? 2026, week: data.week?.number ?? 0, games }
}

/** Fills moneylines, gust and precipitation from the game summary */
export async function enrichFromSummary(g: EspnGame): Promise<{ injuries: NflInjury[] }> {
  const { data } = await espnGet<any>(`${SITE}/summary?event=${g.id}`, 2 * H)
  const pc = (data.pickcenter ?? [])[0]
  if (pc && g.odds) {
    g.odds.mlHome ??= pc.homeTeamOdds?.moneyLine; g.odds.mlAway ??= pc.awayTeamOdds?.moneyLine
    g.odds.mlHome = pc.homeTeamOdds?.moneyLine ?? g.odds.mlHome; g.odds.mlAway = pc.awayTeamOdds?.moneyLine ?? g.odds.mlAway
  }
  const wx = data.gameInfo?.weather
  if (wx && g.weather) {
    g.weather.gust = Number(wx.gust) || 0
    // ESPN gives only the gust. Sustained wind is typically about two thirds of it, which is what the sim uses.
    g.weather.wind = Math.round((Number(wx.gust) || 0) * 0.67)
    g.weather.precip = Number(wx.precipitation) || 0
    if (!g.weather.temp && wx.temperature) g.weather.temp = wx.temperature
  }
  const inj: NflInjury[] = []
  for (const t of data.injuries ?? []) {
    const side: 'home' | 'away' = String(t.team?.id) === g.home.id ? 'home' : 'away'
    for (const i of t.injuries ?? []) inj.push({ team: side, id: String(i.athlete?.id), name: i.athlete?.displayName ?? '', pos: i.athlete?.position?.abbreviation ?? '', status: i.status ?? '', detail: i.details?.type ?? i.type?.description, comment: espnInjuryComment(i) })
  }
  return { injuries: inj }
}

export interface Depth { qb: NflRosterRow[]; rb: NflRosterRow[]; wr: NflRosterRow[]; te: NflRosterRow[]; k: NflRosterRow[] }
export async function getDepth(teamId: string): Promise<Depth> {
  const { data } = await espnGet<any>(`${SITE}/teams/${teamId}/depthcharts`, 2 * H)
  const charts: any[] = data.depthchart ?? []
  const off = charts.find(c => c.positions?.qb) ?? charts[0]
  const st = charts.find(c => c.positions?.pk)
  const row = (a: any, slot: string, pos: string): NflRosterRow => {
    const st = (a.injuries ?? [])[0]?.status ?? 'Active'
    return { id: String(a.id), name: a.displayName, pos, status: st, slot }
  }
  const list = (key: string, pos: string) => (off?.positions?.[key]?.athletes ?? []).map((a: any) => row(a, key, pos))
  const seen = new Set<string>()
  const uniq = (rows: NflRosterRow[]) => rows.filter(r => (seen.has(r.id) ? false : (seen.add(r.id), true)))
  // Receivers come in three slots. Interleave so each slot's starter comes before any backup.
  const w = ['wr1', 'wr2', 'wr3'].map(k => list(k, 'WR'))
  const wr: NflRosterRow[] = []
  for (let i = 0; i < 6; i++) for (const s of w) if (s[i]) wr.push(s[i])
  return {
    qb: uniq(list('qb', 'QB')), rb: uniq([...list('rb', 'RB'), ...list('fb', 'RB')]), wr: uniq(wr), te: uniq(list('te', 'TE')),
    k: (st?.positions?.pk?.athletes ?? []).map((a: any) => row(a, 'pk', 'K')),
  }
}

export interface GlRow { id: string; week: number; date: string; opp: string; home: boolean; season: number; stats: Record<string, number> }
export async function getGamelog(athleteId: string, season?: number): Promise<GlRow[]> {
  const url = `https://site.web.api.espn.com/apis/common/v3/sports/football/nfl/athletes/${athleteId}/gamelog` + (season ? `?season=${season}` : '')
  let data: any
  try { data = (await espnGet<any>(url, 12 * H)).data } catch { return [] }
  const names: string[] = data.names ?? []
  const rows: GlRow[] = []
  for (const st of data.seasonTypes ?? []) {
    if (!/Regular/i.test(st.displayName ?? '')) continue
    const yr = Number(String(st.displayName).slice(0, 4)) || season || 0
    for (const cat of st.categories ?? []) {
      for (const ev of cat.events ?? []) {
        const meta = data.events?.[ev.eventId]
        if (!meta) continue
        const stats: Record<string, number> = {}
        names.forEach((n, i) => { const v = parseFloat(ev.stats[i]); if (!Number.isNaN(v) && stats[n] === undefined) stats[n] = v })
        rows.push({ id: String(ev.eventId), week: meta.week, date: meta.gameDate, opp: meta.opponent?.abbreviation ?? '', home: meta.atVs !== '@', season: yr, stats })
      }
    }
  }
  const byId = new Map<string, GlRow>()
  for (const r of rows) byId.set(r.id, r)
  return [...byId.values()].sort((a, b) => a.date.localeCompare(b.date))
}

export interface DefRosterRow { id: string; name: string; pos: string; number?: number; status: string }
/** The team's defense group from ESPN's roster endpoint: active players only (injured reserve, practice squad and suspended groups are separate lists and are skipped) */
export async function getDefRoster(teamId: string): Promise<DefRosterRow[]> {
  const { data } = await espnGet<any>(`${SITE}/teams/${teamId}/roster`, 6 * H)
  const g = (data.athletes ?? []).find((x: any) => x.position === 'defense')
  const out: DefRosterRow[] = []
  for (const a of g?.items ?? []) {
    const j = Number.parseInt(String(a.jersey ?? ''), 10)
    out.push({ id: String(a.id), name: a.displayName ?? a.fullName, pos: a.position?.abbreviation ?? '', number: Number.isFinite(j) ? j : undefined, status: (a.injuries ?? [])[0]?.status ?? a.status?.name ?? 'Active' })
  }
  return out
}
/** Defensive depth: for each ESPN player id, his rank in the best slot he holds on the base defense chart (0 starter, 1 first backup) and whether the slot is the nickel corner */
export async function getDefChart(teamId: string): Promise<Map<string, { rank: number; nickel: boolean }>> {
  const { data } = await espnGet<any>(`${SITE}/teams/${teamId}/depthcharts`, 2 * H)
  const chart = (data.depthchart ?? []).find((c: any) => c.positions?.lcb || c.positions?.lde || c.positions?.ss)
  const out = new Map<string, { rank: number; nickel: boolean }>()
  for (const [slot, v] of Object.entries<any>(chart?.positions ?? {})) {
    ;(v.athletes ?? []).forEach((a: any, i: number) => {
      const id = String(a.id), old = out.get(id)
      const nickel = slot === 'nb'
      if (!old || i < old.rank || (i === old.rank && old.nickel && !nickel)) out.set(id, { rank: i, nickel })
    })
  }
  return out
}

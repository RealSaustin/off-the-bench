import { espnGet } from '../espnClient'
import type { NflInjury, NflOdds, NflRosterRow, NflTeamInfo } from '../../src/nfl/bundle'
import { espnInjuryComment } from '../../src/lib/status'

const SITE = 'https://site.api.espn.com/apis/site/v2/sports/football/college-football'
const H = 3600_000
const DAY = 86400_000
/** ESPN group 80 is FBS (FBS I-A). FCS (81) is not fetched: twice the teams and games, little extra signal. */
export const FBS_GROUP = 80

export interface CfbTeamInfo extends NflTeamInfo { fbs: boolean }

export interface CfbEspnGame {
  id: string
  kickoff: string
  status: string
  week: number
  season: number
  seasontype: number
  home: CfbTeamInfo
  away: CfbTeamInfo
  venue: string
  indoor: boolean
  neutral: boolean
  weather: { temp: number; gust: number; wind: number; condition: string; precip: number } | null
  odds: NflOdds | null
  hs?: number
  as?: number
}

/** ESPN poll rank 1-25; 99 (and anything outside that) means unranked */
export function cfbPollRank(c: any): number | undefined {
  const n = Number(c?.curatedRank?.current ?? c?.rank)
  return Number.isFinite(n) && n >= 1 && n <= 25 ? n : undefined
}
/** ESPN conference group id from a scoreboard competitor */
export function cfbConfId(c: any): string | undefined {
  const v = c?.team?.conferenceId
  return v == null || v === '' ? undefined : String(v)
}

const team = (c: any, fbsIds: Set<string>): CfbTeamInfo => {
  const rank = cfbPollRank(c)
  const conf = cfbConfId(c)
  return {
    id: String(c.team.id),
    abbr: String(c.team.abbreviation ?? '').toUpperCase(),
    name: c.team.displayName ?? c.team.name ?? '',
    short: c.team.shortDisplayName ?? c.team.name ?? '',
    logo: c.team.logo ?? `https://a.espncdn.com/i/teamlogos/ncaa/500/${c.team.id}.png`,
    color: '#' + (c.team.color && c.team.color !== '000000' ? c.team.color : '444444'),
    record: c.records?.[0]?.summary,
    fbs: fbsIds.has(String(c.team.id)),
    ...(rank !== undefined ? { rank } : {}),
    ...(conf ? { conf } : {}),
  }
}

function parseOdds(c: any): NflOdds | null {
  const o = (c.odds ?? [])[0]
  if (!o || typeof o.overUnder !== 'number') return null
  const fav = o.homeTeamOdds?.favorite ? -1 : 1
  const sp = typeof o.spread === 'number' ? Math.abs(o.spread) : 0
  return {
    provider: o.provider?.name ?? 'ESPN',
    spreadHome: sp === 0 ? 0 : fav * sp,
    total: o.overUnder,
    mlHome: o.homeTeamOdds?.moneyLine,
    mlAway: o.awayTeamOdds?.moneyLine,
    spreadOddsHome: o.homeTeamOdds?.spreadOdds,
    spreadOddsAway: o.awayTeamOdds?.spreadOdds,
    overOdds: o.overOdds,
    underOdds: o.underOdds,
  }
}

function parseEvent(e: any, fbsIds: Set<string>, fallback: { week: number; season: number; seasontype: number }): CfbEspnGame | null {
  const c = e.competitions?.[0]
  if (!c) return null
  const h = c.competitors?.find((x: any) => x.homeAway === 'home')
  const a = c.competitors?.find((x: any) => x.homeAway === 'away')
  if (!h || !a) return null
  const w = e.weather
  const hs = h.score !== undefined && h.score !== '' ? Number(h.score) : undefined
  const as = a.score !== undefined && a.score !== '' ? Number(a.score) : undefined
  return {
    id: String(e.id),
    kickoff: e.date,
    status: e.status?.type?.name ?? e.status?.type?.state ?? '',
    week: e.week?.number ?? fallback.week,
    season: e.season?.year ?? fallback.season,
    seasontype: e.season?.type ?? fallback.seasontype,
    home: team(h, fbsIds),
    away: team(a, fbsIds),
    venue: c.venue?.fullName ?? '',
    indoor: !!c.venue?.indoor,
    neutral: !!c.neutralSite,
    weather: w ? { temp: w.temperature ?? w.highTemperature ?? 65, gust: 0, wind: 0, condition: w.displayValue ?? '', precip: 0 } : null,
    odds: parseOdds(c),
    hs: Number.isFinite(hs) ? hs : undefined,
    as: Number.isFinite(as) ? as : undefined,
  }
}

export async function getFbsTeams(): Promise<{ id: string; abbr: string; name: string; short: string; logo: string; color: string }[]> {
  const { data } = await espnGet<any>(`${SITE}/teams?groups=${FBS_GROUP}&limit=200`, 7 * DAY)
  const list = data?.sports?.[0]?.leagues?.[0]?.teams ?? []
  return list.map((x: any) => {
    const t = x.team
    return {
      id: String(t.id),
      abbr: String(t.abbreviation ?? '').toUpperCase(),
      name: String(t.displayName ?? t.name ?? ''),
      short: String(t.shortDisplayName ?? t.name ?? ''),
      logo: t.logos?.[0]?.href ?? `https://a.espncdn.com/i/teamlogos/ncaa/500/${t.id}.png`,
      color: '#' + (t.color && t.color !== '000000' ? t.color : '444444'),
    }
  })
}

export async function getWeekGames(opts: { week?: number; season?: number; seasontype?: number; fbsIds: Set<string> }): Promise<{ season: number; week: number; seasontype: number; games: CfbEspnGame[] }> {
  const st = opts.seasontype ?? 2
  const q = [
    `groups=${FBS_GROUP}`,
    `limit=300`,
    `seasontype=${st}`,
    opts.week ? `week=${opts.week}` : '',
    opts.season ? `dates=${opts.season}` : '',
  ].filter(Boolean).join('&')
  const live = opts.season === 2026 && (opts.week ?? 0) >= 11
  const ttl = live ? 2 * H : 30 * DAY
  const { data } = await espnGet<any>(`${SITE}/scoreboard?${q}`, ttl)
  const fallback = { week: data.week?.number ?? opts.week ?? 0, season: data.season?.year ?? opts.season ?? 2026, seasontype: data.season?.type ?? st }
  const games: CfbEspnGame[] = []
  for (const e of data.events ?? []) {
    const g = parseEvent(e, opts.fbsIds, fallback)
    if (g) games.push(g)
  }
  return { season: fallback.season, week: fallback.week, seasontype: fallback.seasontype, games }
}

export async function getCurrentBoard(fbsIds: Set<string>): Promise<{ season: number; week: number; seasontype: number; games: CfbEspnGame[] }> {
  const { data } = await espnGet<any>(`${SITE}/scoreboard?groups=${FBS_GROUP}&limit=300`, 2 * H)
  const fallback = { week: data.week?.number ?? 0, season: data.season?.year ?? 2026, seasontype: data.season?.type ?? 2 }
  const games: CfbEspnGame[] = []
  for (const e of data.events ?? []) {
    const g = parseEvent(e, fbsIds, fallback)
    if (g) games.push(g)
  }
  return { season: fallback.season, week: fallback.week, seasontype: fallback.seasontype, games }
}

export async function getSummaryRaw(eventId: string, ttlMs = 2 * H): Promise<any> {
  const { data } = await espnGet<any>(`${SITE}/summary?event=${eventId}`, ttlMs)
  return data
}

export function applyPickcenter(g: CfbEspnGame, data: any) {
  const pc = (data.pickcenter ?? [])[0]
  if (!pc || typeof pc.overUnder !== 'number') return
  const fav = pc.homeTeamOdds?.favorite ? -1 : 1
  const sp = typeof pc.spread === 'number' ? Math.abs(pc.spread) : 0
  const next: NflOdds = {
    provider: pc.provider?.name ?? g.odds?.provider ?? 'DraftKings',
    spreadHome: sp === 0 ? 0 : fav * sp,
    total: pc.overUnder,
    mlHome: pc.homeTeamOdds?.moneyLine ?? g.odds?.mlHome,
    mlAway: pc.awayTeamOdds?.moneyLine ?? g.odds?.mlAway,
    spreadOddsHome: pc.homeTeamOdds?.spreadOdds ?? g.odds?.spreadOddsHome,
    spreadOddsAway: pc.awayTeamOdds?.spreadOdds ?? g.odds?.spreadOddsAway,
    overOdds: pc.overOdds ?? g.odds?.overOdds,
    underOdds: pc.underOdds ?? g.odds?.underOdds,
  }
  g.odds = next
}

export async function enrichFromSummary(g: CfbEspnGame): Promise<{ injuries: NflInjury[] }> {
  const data = await getSummaryRaw(g.id, 2 * H)
  applyPickcenter(g, data)
  const wx = data.gameInfo?.weather
  if (wx) {
    g.weather ??= { temp: 65, gust: 0, wind: 0, condition: '', precip: 0 }
    g.weather.gust = Number(wx.gust) || g.weather.gust
    g.weather.wind = Math.round((Number(wx.gust) || 0) * 0.67) || g.weather.wind
    g.weather.precip = Number(wx.precipitation) || g.weather.precip
    if (wx.temperature) g.weather.temp = wx.temperature
    if (wx.displayValue) g.weather.condition = wx.displayValue
  }
  const inj: NflInjury[] = []
  for (const t of data.injuries ?? []) {
    const side: 'home' | 'away' = String(t.team?.id) === g.home.id ? 'home' : 'away'
    for (const i of t.injuries ?? []) {
      inj.push({
        team: side,
        id: String(i.athlete?.id ?? ''),
        name: i.athlete?.displayName ?? '',
        pos: i.athlete?.position?.abbreviation ?? '',
        status: i.status ?? '',
        detail: i.details?.type ?? i.type?.description,
        comment: espnInjuryComment(i),
      })
    }
  }
  return { injuries: inj }
}

export interface Depth { qb: NflRosterRow[]; rb: NflRosterRow[]; wr: NflRosterRow[]; te: NflRosterRow[]; k: NflRosterRow[] }
const emptyDepth = (): Depth => ({ qb: [], rb: [], wr: [], te: [], k: [] })

export async function getDepth(teamId: string): Promise<Depth> {
  try {
    const { data } = await espnGet<any>(`${SITE}/teams/${teamId}/depthcharts`, 6 * H)
    const charts: any[] = data.depthchart ?? []
    const off = charts.find(c => c.positions?.qb) ?? charts[0]
    const st = charts.find(c => c.positions?.pk)
    const row = (a: any, slot: string, pos: string): NflRosterRow => {
      const status = (a.injuries ?? [])[0]?.status ?? 'Active'
      return { id: String(a.id), name: a.displayName, pos, status, slot }
    }
    const list = (key: string, pos: string) => (off?.positions?.[key]?.athletes ?? []).map((a: any) => row(a, key, pos))
    const seen = new Set<string>()
    const uniq = (rows: NflRosterRow[]) => rows.filter(r => (seen.has(r.id) ? false : (seen.add(r.id), true)))
    const w = ['wr1', 'wr2', 'wr3', 'wr'].map(k => list(k, 'WR'))
    const wr: NflRosterRow[] = []
    for (let i = 0; i < 6; i++) for (const s of w) if (s[i]) wr.push(s[i])
    return {
      qb: uniq(list('qb', 'QB')),
      rb: uniq([...list('rb', 'RB'), ...list('fb', 'RB')]),
      wr: uniq(wr),
      te: uniq(list('te', 'TE')),
      k: uniq((st?.positions?.pk?.athletes ?? []).map((a: any) => row(a, 'pk', 'K')).concat(list('pk', 'K'))),
    }
  } catch {
    return emptyDepth()
  }
}

export async function getRosterSkill(teamId: string): Promise<NflRosterRow[]> {
  try {
    const { data } = await espnGet<any>(`${SITE}/teams/${teamId}/roster`, 12 * H)
    const out: NflRosterRow[] = []
    for (const g of data.athletes ?? []) {
      const group = String(g.position ?? g.displayName ?? '').toLowerCase()
      if (group.includes('defense') || group.includes('special') && !group.includes('kicker')) {
        // keep kickers from special teams
        if (!group.includes('kicker') && !group.includes('specialist')) continue
      }
      for (const a of g.items ?? []) {
        const pos = String(a.position?.abbreviation ?? '').toUpperCase()
        const mapped = pos === 'QB' || pos === 'RB' || pos === 'FB' || pos === 'WR' || pos === 'TE' || pos === 'PK' || pos === 'K' || pos === 'KB'
        if (!mapped && !group.includes('offense') && !group.includes('kicker')) continue
        const p = pos === 'FB' ? 'RB' : pos === 'PK' || pos === 'KB' ? 'K' : pos === 'K' ? 'K' : pos
        if (!['QB', 'RB', 'WR', 'TE', 'K'].includes(p)) continue
        out.push({ id: String(a.id), name: a.displayName ?? a.fullName, pos: p, status: (a.injuries ?? [])[0]?.status ?? a.status?.name ?? 'Active', slot: p.toLowerCase() })
      }
    }
    return out
  } catch {
    return []
  }
}

/** Teams that appear at least four times on the FBS (group 80) scoreboard in a season.
 *  ESPN's /teams?groups=80 endpoint returns a mixed alphabetical list (D3, FCS and FBS), so we cannot trust it.
 *  An FBS team plays a full slate on this board; an FCS or D3 opponent typically shows up once or twice. */
export async function discoverFbsIds(seasons: number[]): Promise<Set<string>> {
  const out = new Set<string>()
  for (const season of seasons) {
    const counts = new Map<string, number>()
    for (let w = 1; w <= 16; w++) {
      let board: { games: CfbEspnGame[] }
      try { board = await getWeekGames({ week: w, season, seasontype: 2, fbsIds: new Set() }) }
      catch { continue }
      if (!board.games.length) { if (w > 2) break; continue }
      for (const g of board.games) {
        counts.set(g.home.id, (counts.get(g.home.id) ?? 0) + 1)
        counts.set(g.away.id, (counts.get(g.away.id) ?? 0) + 1)
      }
    }
    for (const [id, n] of counts) if (n >= 4) out.add(id)
  }
  return out
}

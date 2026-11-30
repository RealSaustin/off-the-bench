/** Parsers for the unofficial ESPN JSON endpoints. They take parsed JSON and return small typed rows. Missing fields become 0. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { isNonInjuryOut } from '../lib/status'

export interface Counts {
  pts: number; fgm: number; fga: number; tpm: number; tpa: number; ftm: number; fta: number
  ast: number; tov: number; reb: number; stl: number; blk: number; pf: number
}

export interface AthleteRow {
  id: string
  name: string
  teamId: string
  pos: string
  gp: number
  min: number
  c: Counts
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/** Flatten ESPN's categories (names array plus aligned values array) into one lookup. */
function flatten(categories: any[] | undefined, filter?: (c: any) => boolean): Record<string, number> {
  const out: Record<string, number> = {}
  for (const c of categories ?? []) {
    if (filter && !filter(c)) continue
    const names: string[] = c.names ?? c.labels ?? []
    const values: number[] = c.values ?? []
    names.forEach((n, i) => { if (n && !(n in out)) out[n] = num(values[i]) })
  }
  return out
}

/** The byathlete response puts the names once at the top and the values on each athlete, so the two are joined here. */
export function parseByAthlete(json: any): AthleteRow[] {
  const top: any[] = json?.categories ?? []
  const rows: AthleteRow[] = []
  for (const a of json?.athletes ?? []) {
    const cats = (a.categories ?? []).map((c: any) => ({ ...c, names: c.names ?? top.find(t => t.name === c.name)?.names }))
    const f = flatten(cats)
    const at = a.athlete ?? {}
    if (!at.id) continue
    rows.push({
      id: String(at.id),
      name: at.displayName ?? `${at.firstName ?? ''} ${at.lastName ?? ''}`.trim(),
      teamId: String(at.teamId ?? ''),
      pos: at.position?.abbreviation ?? '',
      gp: f.gamesPlayed ?? 0,
      min: f.minutes ?? 0,
      c: {
        pts: f.points ?? 0, fgm: f.fieldGoalsMade ?? 0, fga: f.fieldGoalsAttempted ?? 0,
        tpm: f.threePointFieldGoalsMade ?? 0, tpa: f.threePointFieldGoalsAttempted ?? 0,
        ftm: f.freeThrowsMade ?? 0, fta: f.freeThrowsAttempted ?? 0,
        ast: f.assists ?? 0, tov: f.turnovers ?? 0, reb: f.rebounds ?? 0, stl: f.steals ?? 0, blk: f.blocks ?? 0, pf: f.fouls ?? 0,
      },
    })
  }
  return rows
}

export interface TeamRow {
  id: string
  abbr: string
  gp: number
  /** Season totals for the team itself */
  own: Record<string, number>
  /** Season totals for opponents against this team */
  opp: Record<string, number>
}

/** Each team has "Own ..." categories (splitId 0) and "Opponent ..." categories (splitId 900). */
export function parseByTeam(json: any): TeamRow[] {
  const top: any[] = json?.categories ?? []
  const rows: TeamRow[] = []
  for (const t of json?.teams ?? []) {
    const cats = (t.categories ?? []).map((c: any) => ({ ...c, names: c.names ?? top.find((x: any) => x.name === c.name)?.names }))
    const isOpp = (c: any) => String(c.splitId) === '900' || /^opponent/i.test(c.displayName ?? '')
    const own = flatten(cats, c => !isOpp(c))
    const opp = flatten(cats, isOpp)
    rows.push({ id: String(t.team?.id ?? ''), abbr: t.team?.abbreviation ?? '', gp: own.gamesPlayed ?? 0, own, opp })
  }
  return rows
}

export interface RosterEntry { id: string; name: string; pos: string; jersey: number; status: string }

export function parseRoster(json: any): RosterEntry[] {
  const list: any[] = json?.athletes ?? []
  // Some ESPN rosters are grouped by position (items), others are flat.
  const flat = list.flatMap(x => (Array.isArray(x?.items) ? x.items : [x]))
  return flat.filter(a => a?.id).map(a => ({
    id: String(a.id),
    name: a.displayName ?? a.fullName ?? '',
    pos: a.position?.abbreviation ?? '',
    jersey: Number.parseInt(a.jersey ?? '0', 10) || 0,
    status: a.status?.type ?? 'active',
  }))
}

export interface InjuryEntry {
  athleteId: string
  name: string
  /** ESPN status: Out or Day-To-Day */
  status: string
  comment: string
  /** Our reading of the status plus comment */
  level: 'out' | 'doubtful' | 'questionable' | 'probable'
  /** Body part or injury type, for example Wrist */
  part?: string
  /** ESPN's expected return date, YYYY-MM-DD, when it gives one */
  returnDate?: string
  /** When ESPN last updated the entry, ISO */
  reported?: string
}

function idFromLinks(links: any[] | undefined): string | null {
  for (const l of links ?? []) {
    const m = /\/id\/(\d+)/.exec(l?.href ?? '')
    if (m) return m[1]
  }
  return null
}

export function injuryLevel(status: string, comment: string): InjuryEntry['level'] {
  const s = status.toLowerCase()
  const c = comment.toLowerCase()
  // Only ESPN's own Out status counts as out. Day-To-Day comments are often about an earlier game ("is out for Tuesday").
  if (s === 'out' || isNonInjuryOut(status)) return 'out'
  if (s === 'doubtful') return 'doubtful'
  if (/\bdoubtful\b/.test(c)) return 'doubtful'
  if (/\bprobable\b|\bavailable\b|\bexpected to play\b|\bready to\b|\bcleared\b/.test(c)) return 'probable'
  return 'questionable'
}

/** Returns injuries keyed by ESPN team id. */
export function parseInjuries(json: any): Record<string, InjuryEntry[]> {
  const out: Record<string, InjuryEntry[]> = {}
  for (const t of json?.injuries ?? []) {
    const arr: InjuryEntry[] = []
    for (const i of t.injuries ?? []) {
      const id = String(i.athlete?.id ?? idFromLinks(i.athlete?.links) ?? '')
      if (!id) continue
      const status = String(i.status ?? '')
      const comment = String(i.shortComment ?? '')
      const part = i.details?.type ? String(i.details.type) : undefined
      const returnDate = i.details?.returnDate ? String(i.details.returnDate) : undefined
      const reported = i.date ? String(i.date) : undefined
      arr.push({ athleteId: id, name: i.athlete?.displayName ?? '', status, comment, level: injuryLevel(status, comment), part, returnDate, reported })
    }
    out[String(t.id)] = arr
  }
  return out
}

export interface GameLogRow { eventId: string; date: string; min: number; pts: number; reb: number; ast: number }

/** Regular season rows of a player's gamelog, newest first. Preseason and playoffs are ignored. */
export function parseGamelog(json: any): GameLogRow[] {
  const names: string[] = json?.names ?? []
  const iMin = names.indexOf('minutes'), iPts = names.indexOf('points'), iReb = names.indexOf('totalRebounds'), iAst = names.indexOf('assists')
  const events = json?.events ?? {}
  const rows: GameLogRow[] = []
  for (const st of json?.seasonTypes ?? []) {
    if (!/regular season|^\d{4}-\d{2} season$/i.test(st.displayName ?? '')) continue
    for (const cat of st.categories ?? []) {
      for (const e of cat.events ?? []) {
        const min = Number.parseFloat(e.stats?.[iMin])
        if (!Number.isFinite(min)) continue
        rows.push({
          eventId: String(e.eventId), date: events[e.eventId]?.gameDate ?? '', min,
          pts: Number.parseFloat(e.stats?.[iPts]) || 0, reb: Number.parseFloat(e.stats?.[iReb]) || 0, ast: Number.parseFloat(e.stats?.[iAst]) || 0,
        })
      }
    }
  }
  rows.sort((a, b) => (a.date < b.date ? 1 : -1))
  return rows
}

export interface ScoreboardGame {
  id: string
  start: string
  homeAbbr: string
  awayAbbr: string
  homeId: string
  awayId: string
  status: string
  /** From the DraftKings entry ESPN attaches, when present. Spread is from the home team's side. */
  spread?: number
  total?: number
  mlHome?: number
  mlAway?: number
  /** College: neutral site. Final scores when the game is over. */
  neutral?: boolean
  homeScore?: number
  awayScore?: number
  /** College: ESPN poll rank 1-25 when the team is ranked */
  homeRank?: number
  awayRank?: number
  /** College: ESPN conference group id */
  homeConf?: string
  awayConf?: string
}

/** ESPN poll rank 1-25; 99 (and anything outside that) means unranked */
export function pollRank(c: any): number | undefined {
  const n = Number(c?.curatedRank?.current ?? c?.rank)
  return Number.isFinite(n) && n >= 1 && n <= 25 ? n : undefined
}
/** ESPN conference group id from a scoreboard competitor */
export function teamConfId(c: any): string | undefined {
  const v = c?.team?.conferenceId
  return v == null || v === '' ? undefined : String(v)
}

export function parseScoreboard(json: any): ScoreboardGame[] {
  const out: ScoreboardGame[] = []
  for (const e of json?.events ?? []) {
    const comp = e.competitions?.[0]
    const home = comp?.competitors?.find((c: any) => c.homeAway === 'home')
    const away = comp?.competitors?.find((c: any) => c.homeAway === 'away')
    if (!home || !away) continue
    const odds = comp?.odds?.[0]
    const total = typeof odds?.overUnder === 'number' ? odds.overUnder : undefined
    let spread: number | undefined
    if (typeof odds?.spread === 'number') {
      // ESPN spread is relative to the favorite flag. Normalize to the home team.
      const homeFav = odds?.homeTeamOdds?.favorite
      spread = homeFav === false ? Math.abs(odds.spread) : odds.spread
      if (homeFav === true) spread = -Math.abs(odds.spread)
    }
    const ml = (v: unknown) => { const n = Number.parseInt(String(v ?? ''), 10); return Number.isFinite(n) ? n : undefined }
    const homeRank = pollRank(home), awayRank = pollRank(away), homeConf = teamConfId(home), awayConf = teamConfId(away)
    out.push({
      mlHome: ml(odds?.moneyline?.home?.close?.odds), mlAway: ml(odds?.moneyline?.away?.close?.odds),
      id: String(e.id), start: e.date, homeAbbr: home.team?.abbreviation ?? '', awayAbbr: away.team?.abbreviation ?? '',
      homeId: String(home.team?.id ?? ''), awayId: String(away.team?.id ?? ''), status: e.status?.type?.state ?? '', spread, total,
      ...(comp?.neutralSite ? { neutral: true } : {}), ...(e.status?.type?.state === 'post' ? { homeScore: Number(home.score) || 0, awayScore: Number(away.score) || 0 } : {}),
      ...(homeRank !== undefined ? { homeRank } : {}), ...(awayRank !== undefined ? { awayRank } : {}),
      ...(homeConf ? { homeConf } : {}), ...(awayConf ? { awayConf } : {}),
    })
  }
  return out
}

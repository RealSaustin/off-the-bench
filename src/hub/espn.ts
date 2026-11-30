/* eslint-disable @typescript-eslint/no-explicit-any */
import { nflWeekQuery, type NflWeek } from './scoreParams'
/**
 * Live scores, play by play, box scores and news for the hub, parsed from ESPN's free site API.
 * Pure functions only, so the tests can feed them saved ESPN responses. Fetching and polling live in feed.ts and usePoll.ts.
 */
import { driveView, penaltyOf, playFieldOf, shotSpot, type DriveView, type PlayPath, type PlayPenalty, type ShotSpot } from './viz'
import { possessionSide, situationRedZone } from './redZone'
import type { UpdateItem } from '../live/updates'
import { weatherFromEspn, type GameWeather } from './weather'

export type Sport = 'nba' | 'cbb' | 'nfl' | 'cfb'
export const SPORTS: Sport[] = ['nba', 'cbb', 'nfl', 'cfb']
export const SPORT_LABEL: Record<Sport, string> = { nba: 'NBA', cbb: 'CBB', nfl: 'NFL', cfb: 'CFB' }
export const PATH: Record<Sport, string> = { nba: 'basketball/nba', cbb: 'basketball/mens-college-basketball', nfl: 'football/nfl', cfb: 'football/college-football' }
/** NFL and college football share the field, feed and box score */
export const isFootball = (s: Sport) => s === 'nfl' || s === 'cfb'
/** College sports have polls; CFB is hub only (no sims) */
export const isCollege = (s: Sport) => s === 'cbb' || s === 'cfb'
export const SIM_SPORTS: Sport[] = ['nba', 'cbb', 'nfl']
/** CFB scoreboard filter: the default ESPN list (Top 25 games), all FBS (group 80), FCS (group 81), or one conference id */
export type CfbFilter = 'top25' | 'fbs' | 'fcs' | string
export const SITE = 'https://site.api.espn.com/apis/site/v2/sports'

/** Basketball takes a local date; the NFL default is the current week (finals, live and upcoming together) */
export function scoreboardUrl(sport: Sport, ymd?: string, week?: number | NflWeek, cfb: CfbFilter = 'top25'): string {
  const base = `${SITE}/${PATH[sport]}/scoreboard`
  if (sport === 'cfb') return `${base}?${[typeof week === 'object' ? nflWeekQuery(week) : ymd ? `dates=${ymd}` : '', cfb === 'top25' ? '' : `groups=${cfb === 'fbs' ? 80 : cfb === 'fcs' ? 81 : cfb}&limit=300`].filter(Boolean).join('&')}`.replace(/\?$/, '')
  if (sport === 'nfl') return typeof week === 'object' ? `${base}?${nflWeekQuery(week)}` : week ? `${base}?seasontype=2&week=${Math.max(1, Math.min(18, Math.round(week)))}` : ymd ? `${base}?dates=${ymd}` : base
  const q = [ymd ? `dates=${ymd}` : '', sport === 'cbb' ? 'groups=50&limit=400' : ''].filter(Boolean).join('&')
  return q ? `${base}?${q}` : base
}
export const summaryUrl = (sport: Sport, id: string) => `${SITE}/${PATH[sport]}/summary?event=${encodeURIComponent(id)}`
export const newsUrl = (sport: Sport, limit = 12) => `${SITE}/${PATH[sport]}/news?limit=${limit}`

/** Local calendar date as ESPN wants it */
export const ymdOf = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`

export type GameState = 'pre' | 'in' | 'post'
export interface Side {
  id: string
  abbr: string
  name: string
  short: string
  logo?: string
  color?: string
  /** ESPN alternateColor, used when the primary is too dark for the dark UI */
  altColor?: string
  score: number | null
  record?: string
  rank?: number
  winner?: boolean
}
/** Shot clock and team fouls from ESPN's live situation, when (and only when) it sends them. Never guessed. */
export function hoopsSit(sit: any): Pick<Situation, 'shotClock' | 'homeFouls' | 'awayFouls' | 'homeBonus' | 'awayBonus'> {
  const out: Pick<Situation, 'shotClock' | 'homeFouls' | 'awayFouls' | 'homeBonus' | 'awayBonus'> = {}
  const sc = sit?.shotClock ?? sit?.shotClockDisplay
  if (typeof sc === 'number' && sc >= 0 && sc <= 35) out.shotClock = String(Math.ceil(sc))
  else if (typeof sc === 'string' && /^\d{1,2}(\.\d)?$/.test(sc.trim())) out.shotClock = sc.trim()
  for (const s of ['home', 'away'] as const) {
    const f = sit?.[`${s}Fouls`] ?? sit?.[`${s}TeamFouls`]
    const n = typeof f === 'number' ? f : typeof f?.teamFouls === 'number' ? f.teamFouls : undefined
    if (n !== undefined) out[`${s}Fouls`] = n
    const b = f?.bonusState ?? f?.bonus ?? sit?.[`${s}Bonus`] ?? sit?.[`${s}BonusState`]
    if (b === true || (typeof b === 'string' && /bonus/i.test(b) && !/none|no/i.test(b))) out[`${s}Bonus`] = true
  }
  return out
}
/** ESPN's "1st & Goal at UTAH 3" / "3rd & 7 at DET 39" / "2nd & 4 at 50" split into the down and the ball spot. Null for missing or odd text. */
const DOWN_RE = /^(1st|2nd|3rd|4th)\s*&\s*(\d{1,2}|Goal|inches)\b/i
/** A real down only ("2nd & 4", "1st & Goal at DET 3"). ESPN sends "& Goal" with down 0 on PATs, two-point tries and some timeouts: those give undefined. */
export const realDown = (t: unknown): string | undefined => (typeof t === 'string' && DOWN_RE.test(t.trim()) ? t.trim() : undefined)
export function splitDownDistance(dd?: string, short?: string): { down: string; spot: string } | null {
  const t = (dd ?? '').trim()
  if (DOWN_RE.test(t)) {
    const i = t.lastIndexOf(' at ')
    return i > 0 ? { down: t.slice(0, i).trim(), spot: t.slice(i + 4).trim() } : { down: t, spot: '' }
  }
  const sh = (short ?? '').trim()
  return DOWN_RE.test(sh) ? { down: sh, spot: '' } : null
}

const SIT_SKIP = /timeout|two-minute|official review|injury/i
/**
 * The live down, distance and ball for the game page, from the newest play's END (ESPN's end.downDistanceText and end.team). The summary has no
 * `situation` (only the scoreboard does), so this is what the header and field use between scoreboard polls. Timeouts and the 1st/3rd quarter
 * breaks don't change the down, so they are passed over; after a score, a PAT, halftime or any play without an end down it gives null (no stale spot).
 */
export function situationFromPlays(plays: Pick<Play, 'type' | 'text' | 'period' | 'scoring' | 'field'>[]): { downDistance: string; shortDownDistance: string; possession: 'home' | 'away' } | null {
  for (const p of plays) {
    const t = `${p.type} ${p.text}`
    if (SIT_SKIP.test(p.type)) continue
    if (/end (?:of )?(?:the )?(?:1st|3rd|first|third) quarter/i.test(t) || (/end period/i.test(p.type) && (p.period === 1 || p.period === 3))) continue
    if (p.scoring || /extra point|two-point|conversion|end period|end of half|halftime|end of game|end quarter|end of regulation|coin toss/i.test(t)) return null
    const dd = p.field?.endDown, side = p.field?.endSide
    if (!dd || !side || !DOWN_RE.test(dd.trim())) return null
    const sp = splitDownDistance(dd)!
    return { downDistance: dd.trim(), shortDownDistance: sp.down, possession: side }
  }
  return null
}
export interface Situation {
  /** "3rd & 7 at DET 39" */
  downDistance?: string
  shortDownDistance?: string
  possession?: 'home' | 'away'
  redZone?: boolean
  lastPlay?: string
  /** Home win chance 0 to 1 when ESPN publishes one */
  homeWinPct?: number
  /** Timeouts left, when ESPN gives them: football situation (this half), NBA game summary header (timeoutsRemaining) */
  homeTimeouts?: number
  awayTimeouts?: number
  /** ESPN's play type of `lastPlay` ("Timeout", "Full Timeout", "Official TV Timeout", "End Period") and which side it was for.
   *  `lastPlayTypeOf` is the lastPlay text it came with, so a newer lastPlay from another source never inherits it. */
  lastPlayType?: string
  lastPlayTeam?: 'home' | 'away'
  lastPlayTypeOf?: string
  /** ESPN's id of `lastPlay` and its athletesInvolved ids (scoreboard situation only), so the last play card can name exactly who ESPN lists */
  lastPlayId?: string
  lastPlayAthletes?: string[]
  /** Shot clock seconds as ESPN shows them (hoops only, only when ESPN sends one) */
  shotClock?: string
  /** Team fouls this period and bonus state, only when ESPN sends them */
  homeFouls?: number
  awayFouls?: number
  homeBonus?: boolean
  awayBonus?: boolean
}
export interface HubGame {
  sport: Sport
  id: string
  state: GameState
  detail: string
  shortDetail: string
  period: number
  clock: string
  start: string
  home: Side
  away: Side
  broadcast?: string
  venue?: string
  /** ESPN venue address, used to forecast outdoor games with no ESPN weather */
  venueCity?: string
  venueState?: string
  /** True when ESPN (or a known dome) says the game is indoors */
  indoor?: boolean
  /** Football only: real weather, or Indoors. Missing when there is no data yet. */
  weather?: GameWeather
  /** ESPN's DraftKings line text, for example "UK -33.5", plus the total */
  line?: string
  overUnder?: number
  situation?: Situation
  /** ESPN status.type.name, e.g. STATUS_IN_PROGRESS, STATUS_HALFTIME, STATUS_END_PERIOD */
  status?: string
  /** A nationally televised, ranked or close live game, used to pick the headline game */
  week?: number
  /** NFL: ESPN season type (1 pre, 2 regular, 3 post) and season year */
  seasonType?: 1 | 2 | 3
  seasonYear?: number
}

const intOr = (v: unknown, d: number | null = null): number | null => { const n = Number.parseInt(String(v ?? ''), 10); return Number.isFinite(n) ? n : d }
const relHas = (l: any, ...want: string[]) => want.every(w => (l?.rel ?? []).includes(w))
/** NFL and NBA always publish a 500-dark logo next to the light one; college teams only sometimes, so those need ESPN to name it. */
const proDark = (u?: string) => typeof u === 'string' && /\/i\/teamlogos\/(nfl|nba)\/500\//.test(u) ? u.replace('/500/', '/500-dark/') : undefined
/** Prefer ESPN's dark-mode logo (black wordmarks and outlines turn light) since every surface here is dark. */
export const logoOf = (t: any): string | undefined =>
  t?.logoDark
  || t?.logos?.find((l: any) => relHas(l, 'dark') && !relHas(l, 'scoreboard'))?.href
  || t?.logos?.find((l: any) => relHas(l, 'dark'))?.href
  || proDark(t?.logo)
  || t?.logo || t?.logos?.find((l: any) => relHas(l, 'default'))?.href || t?.logos?.[0]?.href
const hexField = (v: unknown): string | undefined => typeof v === 'string' && /^#?[0-9a-fA-F]{6}$/.test(v.trim()) ? `#${v.trim().replace('#', '')}` : undefined
const pctOf = (v: unknown): number | undefined => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 1 ? n : undefined }

function sideOf(c: any, state: GameState): Side {
  const t = c?.team ?? {}
  const rank = intOr(c?.curatedRank?.current ?? c?.rank)
  return {
    id: String(t.id ?? c?.id ?? ''), abbr: String(t.abbreviation ?? ''), name: String(t.displayName ?? t.name ?? ''), short: String(t.shortDisplayName ?? t.name ?? t.abbreviation ?? ''),
    logo: logoOf(t), color: t.color ? `#${String(t.color).replace('#', '')}` : undefined, altColor: hexField(t.alternateColor),
    score: state === 'pre' ? null : intOr(c?.score), record: (c?.records ?? c?.record)?.find((r: any) => r.type === 'total' || r.name === 'overall')?.summary ?? (c?.records ?? c?.record)?.[0]?.summary,
    rank: rank && rank > 0 && rank <= 25 ? rank : undefined, winner: c?.winner === true ? true : undefined,
  }
}

/** Timeouts left per side, only from fields ESPN fills for that sport: football situation homeTimeouts/awayTimeouts (scoreboard and
 *  summary); NBA game summary header competitors' timeoutsRemaining when ESPN marks timeoutsAvailable. College basketball's header
 *  says timeoutsAvailable false (all zeros), so it has none. */
export function timeoutsOf(sport: Sport, comp: any, sit: any, hc: any, ac: any): { homeTimeouts: number; awayTimeouts: number } | undefined {
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 9
  if (isFootball(sport)) return ok(sit?.homeTimeouts) && ok(sit?.awayTimeouts) ? { homeTimeouts: sit.homeTimeouts, awayTimeouts: sit.awayTimeouts } : undefined
  if (sport === 'nba' && comp?.timeoutsAvailable === true && ok(hc?.timeoutsRemaining) && ok(ac?.timeoutsRemaining)) return { homeTimeouts: hc.timeoutsRemaining, awayTimeouts: ac.timeoutsRemaining }
  return undefined
}


function venueWeather(sport: Sport, ev: any, comp: any, gameInfo?: any): Pick<HubGame, 'indoor' | 'venueCity' | 'venueState' | 'weather'> {
  const v = comp?.venue ?? gameInfo?.venue ?? {}
  const flag = comp?.venue?.indoor ?? gameInfo?.venue?.indoor
  const indoor = typeof flag === 'boolean' ? flag : undefined
  const city = v?.address?.city ? String(v.address.city) : undefined
  const state = v?.address?.state ? String(v.address.state) : undefined
  const raw = ev?.weather ?? comp?.weather ?? gameInfo?.weather
  const weather = isFootball(sport) ? (weatherFromEspn(raw, indoor, sport) ?? undefined) : undefined
  return {
    ...(indoor !== undefined ? { indoor } : {}),
    ...(city ? { venueCity: city } : {}),
    ...(state ? { venueState: state } : {}),
    ...(weather ? { weather } : {}),
  }
}

export function parseScoreboard(json: any, sport: Sport): HubGame[] {
  const out: HubGame[] = []
  for (const e of json?.events ?? []) {
    const comp = e?.competitions?.[0]
    const hc = comp?.competitors?.find((c: any) => c.homeAway === 'home')
    const ac = comp?.competitors?.find((c: any) => c.homeAway === 'away')
    if (!e?.id || !hc || !ac) continue
    const st = e.status ?? comp.status ?? {}
    const s = st.type?.state
    const state: GameState = s === 'in' ? 'in' : s === 'post' ? 'post' : 'pre'
    const home = sideOf(hc, state), away = sideOf(ac, state)
    const sit = comp.situation
    let situation: Situation | undefined
    const tos = timeoutsOf(sport, comp, sit, hc, ac)
    if ((sit || tos) && state === 'in') {
      const poss = sit ? possessionSide(sit.possession, home.id, away.id) : undefined
      const lp = sit?.lastPlay, lpText = lp?.text || undefined, lpType = typeof lp?.type?.text === 'string' && lp.type.text ? lp.type.text : undefined
      const lpTeam = lp?.team?.id != null ? (String(lp.team.id) === home.id ? 'home' : String(lp.team.id) === away.id ? 'away' : undefined) : undefined
      situation = {
        downDistance: sit?.downDistanceText || undefined, shortDownDistance: sit?.shortDownDistanceText || undefined,
        possession: poss,
        redZone: sit ? situationRedZone(sit, { possession: poss, homeAbbr: home.abbr, awayAbbr: away.abbr }) || undefined : undefined, lastPlay: lpText,
        homeWinPct: pctOf(lp?.probability?.homeWinPercentage),
        ...(tos ?? {}),
        ...(lpType ? { lastPlayType: lpType, lastPlayTypeOf: lpText ?? '', ...(lpTeam ? { lastPlayTeam: lpTeam } : {}) } : {}),
        ...(lp?.id ? { lastPlayId: String(lp.id) } : {}),
        ...(Array.isArray(lp?.athletesInvolved) && lp.athletesInvolved.length ? { lastPlayAthletes: lp.athletesInvolved.map((a: any) => String(a?.id ?? '')).filter(Boolean).slice(0, 4) } : {}),
        ...hoopsSit(sit),
      }
    }
    const odds = comp.odds?.[0]
    const bc = comp.broadcasts?.flatMap((b: any) => b.names ?? []) ?? []
    out.push({
      sport, id: String(e.id), state, detail: String(st.type?.detail ?? ''), shortDetail: String(st.type?.shortDetail ?? ''),
      period: Number(st.period ?? 0) || 0, clock: String(st.displayClock ?? ''), start: String(e.date ?? comp.date ?? ''),
      home, away, broadcast: bc.length ? bc.slice(0, 2).join(' · ') : undefined, venue: comp.venue?.fullName || undefined,
      ...venueWeather(sport, e, comp),
      line: odds?.details || undefined, overUnder: typeof odds?.overUnder === 'number' ? odds.overUnder : undefined,
      situation, status: typeof st.type?.name === 'string' && st.type.name ? st.type.name : undefined, week: typeof e.week?.number === 'number' ? e.week.number : undefined,
      seasonType: [1, 2, 3].includes(e.season?.type) ? e.season.type : undefined, seasonYear: typeof e.season?.year === 'number' ? e.season.year : undefined,
    })
  }
  return out
}

/** ESPN's line "DET -2.5" as "DET by 2.5"; "EVEN" as "Pick'em" */
export function spreadText(line?: string): string | undefined {
  if (!line) return undefined
  const t = line.trim()
  if (/^(even|pk|pick)/i.test(t)) return "Pick'em"
  const m = /^([A-Z0-9]{2,5})\s*-\s*(\d+(?:\.\d+)?)$/.exec(t)
  return m ? `${m[1]} by ${m[2]}` : t
}

/** Period label: Q3, 2nd half, OT, 2OT */
export function periodLabel(sport: Sport, period: number): string {
  const reg = sport === 'cbb' ? 2 : 4
  if (period <= 0) return ''
  if (period > reg) return period - reg === 1 ? 'OT' : `${period - reg}OT`
  return sport === 'cbb' ? (period === 1 ? '1st half' : '2nd half') : `Q${period}`
}

const ORDS = ['', '1st', '2nd', '3rd', '4th']
const ordOf = (n: number) => ORDS[n] ?? `${n}th`
/** Overtime name for a period past regulation: OT, 2OT, ... */
export function otLabel(sport: Sport, period: number): string | null {
  const reg = sport === 'cbb' ? 2 : 4
  return period > reg ? (period - reg === 1 ? 'OT' : `${period - reg}OT`) : null
}
/** ESPN-style short status for a running clock, used when a play from a new period lands before ESPN's own status text does */
export function statusText(sport: Sport, period: number, clock: string): string {
  const ot = otLabel(sport, period)
  const p = ot ?? (sport === 'cbb' ? `${ordOf(period)} Half` : ordOf(period))
  return clock ? `${clock} - ${p}` : p
}
const secsOf = (c: string | undefined) => { const m = /^(\d+):(\d+(?:\.\d+)?)/.exec(c ?? ''); return m ? Number(m[1]) * 60 + Number(m[2]) : Number.parseFloat(c ?? '') || 0 }
/**
 * What kind of break a live game is in, from ESPN's short status: halftime, the end of a period, or none (the clock is running).
 * "End of 1st Half" in college basketball is halftime; "End of 2nd Half" there is the end of regulation, not halftime.
 */
export function liveBreak(g: Pick<HubGame, 'sport' | 'shortDetail' | 'period'>): { kind: 'half' } | { kind: 'end'; text: string } | null {
  const raw = (g.shortDetail ?? '').trim(), d = raw.toLowerCase()
  if (d.startsWith('end')) {
    if (g.sport === 'cbb' && /1st half/.test(d)) return { kind: 'half' }
    return { kind: 'end', text: raw.replace(/^End of /i, 'End ').replace(/ (Quarter|Half)$/i, '') }
  }
  if (d === 'halftime' || (d.includes('half') && !d.includes('-'))) return { kind: 'half' }
  return null
}

/** The clock line on a live card: "Q3 4:12", "Halftime", "End 1st", "OT" */
export function liveClock(g: HubGame): string {
  if (g.state !== 'in') return g.shortDetail
  const br = liveBreak(g)
  if (br) return br.kind === 'half' ? 'Halftime' : br.text
  // College football overtime has no game clock: ESPN sends 0:00, which is not a time to show
  if (g.sport === 'cfb' && g.period > 4 && !secsOf(g.clock)) return otLabel(g.sport, g.period) ?? ''
  return `${periodLabel(g.sport, g.period)} ${g.clock}`.trim()
}

export const stateRank: Record<GameState, number> = { in: 0, pre: 1, post: 2 }
/** Live first, then upcoming by start, then finals newest first */
export function sortGames(games: HubGame[]): HubGame[] {
  return [...games].sort((a, b) => stateRank[a.state] - stateRank[b.state] || (a.state === 'post' ? b.start.localeCompare(a.start) : a.start.localeCompare(b.start)) || a.id.localeCompare(b.id))
}

/** How much a game is worth headlining: live and close beats ranked beats national TV */
export function marquee(g: HubGame): number {
  let s = 0
  if (g.state === 'in') { s += 50; if (g.home.score !== null && g.away.score !== null) s += Math.max(0, 20 - Math.abs(g.home.score - g.away.score)) }
  if (g.home.rank) s += 26 - g.home.rank
  if (g.away.rank) s += 26 - g.away.rank
  if (g.broadcast && /ESPN|ABC|TNT|NBC|CBS|FOX|PRIME|NETFLIX|PEACOCK/i.test(g.broadcast)) s += 8
  return s
}

// ---------- game summary ----------

export interface Play {
  id: string
  seq: number
  text: string
  period: number
  clock: string
  homeScore: number
  awayScore: number
  scoring: boolean
  /** Points the play scored when ESPN says (basketball) */
  value?: number
  team?: 'home' | 'away'
  type: string
  /** NFL down and distance before the snap */
  down?: string
  /** Football: ESPN's full situation at the snap with the ball spot ("1st & 10 at DET 29"), real downs only */
  spotText?: string
  /** Football: ESPN's drive id this play belongs to (summary plays only) */
  driveId?: string
  /** Football: ESPN statYardage, when sent */
  yards?: number
  /** Home win chance after the play when ESPN publishes it */
  homeWinPct?: number
  big: boolean
  /** Basketball: a field goal or free throw try, the shooter's ESPN id and the shot spot (null when ESPN has none) */
  shooting?: boolean
  athleteId?: string
  /** Every ESPN participant id, in order (a substitution's incoming then outgoing player). */
  athleteIds?: string[]
  spot?: ShotSpot | null
  /** Basketball: the passer on an assisted basket */
  assistId?: string
  /** Football: start and end on the field (home goal = 0) for the live animation */
  field?: PlayPath
  /** Football: a flag on the play, from ESPN's penalty data and text only */
  penalty?: PlayPenalty
  /** ESPN wallclock of the play (UTC ISO), when sent */
  wall?: string
}
export interface BoxAthlete { id: string; name: string; short: string; starter: boolean; /** ESPN's live on-court flag, basketball only. */ active: boolean; dnp: boolean; stats: string[]; headshot?: string; pos?: string; jersey?: string; /** ESPN's DNP reason, e.g. "DNP-COACH'S DECISION" */ reason?: string }
/** Injury listed on the game summary, when ESPN publishes one. */
export interface PlayerInjury { id: string; side: 'home' | 'away'; short: string; name: string; headshot?: string; pos?: string; status: string; text: string }
/** `key` is ESPN's group name (passing, rushing, receiving, defensive...); `name` its display text */
export interface BoxGroup { name: string; key?: string; labels: string[]; athletes: BoxAthlete[]; /** ESPN's team totals row, aligned with labels */ totals?: string[]; /** ESPN's full name for each label */ descriptions?: string[] }
export interface BoxTeam { side: 'home' | 'away'; abbr: string; logo?: string; groups: BoxGroup[]; totals: { label: string; value: string; abbr?: string }[] }
export interface Leader { side: 'home' | 'away'; category: string; name: string; short: string; headshot?: string; value: string }
/** One ESPN drive as the summary sends it. Nothing derived except the score after (from the drive's last play). */
export interface DriveInfo {
  id: string
  side?: 'home' | 'away'
  /** ESPN displayResult ("Touchdown", "Punt", "Field Goal", "Downs"); absent on the drive in progress */
  result?: string
  /** ESPN's own "7 plays, 79 yards, 3:11" */
  description?: string
  elapsed?: string
  offensivePlays?: number
  yards?: number
  startText?: string
  endText?: string
  isScore: boolean
  /** ESPN drives.current */
  current: boolean
  /** Score after the drive's last play, when the drive has plays */
  awayScore?: number
  homeScore?: number
  playIds: string[]
}
export interface GameDetail {
  game: HubGame | null
  /** Newest first */
  plays: Play[]
  /** Home win chance by play, oldest first */
  winProb: number[]
  box: BoxTeam[]
  leaders: Leader[]
  /** NFL: the drive on the field */
  drive?: DriveView | null
  /** Football: every ESPN drive, oldest first (summary `drives.previous` plus `drives.current`) */
  drives?: DriveInfo[]
  /** Short name and jersey by ESPN athlete id, from the box score */
  roster: Record<string, { short: string; jersey?: string; name?: string; headshot?: string; pos?: string; side?: 'home' | 'away' }>
  /** From the summary's injuries list; empty when ESPN does not send one. */
  injuries?: PlayerInjury[]
}

const BIG_NFL = /touchdown|intercept|fumble|safety|blocked|field goal good|sack/i
export function isBig(sport: Sport, p: Omit<Play, 'big'>, regPeriods: number): boolean {
  if (isFootball(sport)) { const tx = /REVERSED\./.test(p.text) ? p.text.split(/REVERSED\.\s*/).pop()! : p.text; return p.scoring || BIG_NFL.test(p.type) || /INTERCEPTED|FUMBLES|recovered by|TOUCHDOWN/.test(tx) }
  if (!p.scoring) return /block/i.test(p.type) && p.period >= regPeriods
  const close = Math.abs(p.homeScore - p.awayScore) <= 6
  return /dunk|alley oop/i.test(p.text + ' ' + p.type) || (p.value === 3 && close) || (p.period >= regPeriods && close && clockSec(p.clock) <= 120)
}
export const clockSec = (c: string): number => { const m = /^(\d+):(\d+)/.exec(c); return m ? Number(m[1]) * 60 + Number(m[2]) : Number.parseFloat(c) || 0 }

export function parseSummary(json: any, sport: Sport): GameDetail {
  const hc = json?.header?.competitions?.[0]
  const homeId = String(hc?.competitors?.find((c: any) => c.homeAway === 'home')?.team?.id ?? hc?.competitors?.find((c: any) => c.homeAway === 'home')?.id ?? '')
  const sideOfTeam = (id: unknown): 'home' | 'away' | undefined => (id === undefined || id === null || id === '' ? undefined : String(id) === homeId ? 'home' : 'away')
  // The header looks like one scoreboard event, so the scoreboard parser reads it too
  const odds = hc?.odds ?? json.pickcenter
  const game = hc ? parseScoreboard({ events: [{ id: json.header.id, date: hc.date, status: hc.status, competitions: [{ ...hc, situation: json.situation ?? hc.situation, ...(hc.odds ? {} : odds ? { odds } : {}) }] }] }, sport)[0] ?? null : null
  // the summary header has no venue; the stadium and weather are under gameInfo
  if (game) {
    if (!game.venue && json?.gameInfo?.venue?.fullName) game.venue = String(json.gameInfo.venue.fullName)
    const extra = venueWeather(sport, json.header, hc, json.gameInfo)
    if (extra.indoor !== undefined) game.indoor = extra.indoor
    if (extra.venueCity && !game.venueCity) game.venueCity = extra.venueCity
    if (extra.venueState && !game.venueState) game.venueState = extra.venueState
    if (extra.weather) game.weather = extra.weather
  }
  const wp = new Map<string, number>()
  const winProb: number[] = []
  for (const w of json?.winprobability ?? []) { const p = pctOf(w?.homeWinPercentage); if (p !== undefined) { winProb.push(p); if (w.playId) wp.set(String(w.playId), p) } }
  const raw: { p: any; team?: unknown; drive?: string }[] = []
  const drives: DriveInfo[] = []
  if (isFootball(sport)) {
    const prevD: any[] = json?.drives?.previous ?? [], curD = json?.drives?.current
    // ESPN sometimes repeats the current drive as the last previous one: keep one, marked current
    const all = [...prevD.filter(d => !curD || String(d?.id) !== String(curD?.id)), ...(curD ? [curD] : [])]
    for (const d of all) {
      const did = d?.id != null ? String(d.id) : undefined
      for (const p of d?.plays ?? []) raw.push({ p, team: p?.start?.team?.id ?? d?.team?.id, drive: did })
      if (!did) continue
      const last = (d.plays ?? []).at(-1)
      drives.push({
        id: did, side: sideOfTeam(d.team?.id), result: d.displayResult ? String(d.displayResult) : undefined, description: d.description ? String(d.description) : undefined,
        elapsed: d.timeElapsed?.displayValue ? String(d.timeElapsed.displayValue) : undefined, offensivePlays: typeof d.offensivePlays === 'number' ? d.offensivePlays : undefined, yards: typeof d.yards === 'number' ? d.yards : undefined,
        startText: d.start?.text ? String(d.start.text) : undefined, endText: d.end?.text ? String(d.end.text) : undefined, isScore: d.isScore === true, current: d === curD,
        ...(last ? { awayScore: intOr(last.awayScore, 0)!, homeScore: intOr(last.homeScore, 0)! } : {}),
        playIds: (d.plays ?? []).map((p: any) => String(p?.id ?? '')).filter(Boolean),
      })
    }
  } else for (const p of json?.plays ?? []) raw.push({ p, team: p?.team?.id })
  const homeAbbr0 = game?.home.abbr ?? '', awayAbbr0 = game?.away.abbr ?? ''
  const reg = sport === 'cbb' ? 2 : 4
  const seen = new Set<string>()
  const plays: Play[] = []
  for (const { p, team, drive: driveId } of raw) {
    if (!p?.id || seen.has(String(p.id))) continue
    seen.add(String(p.id))
    const text = String(p.text ?? '').trim()
    if (!text) continue
    const side = sideOfTeam(team)
    const aliases = { home: [game?.home.short, game?.home.name].filter((s): s is string => !!s), away: [game?.away.short, game?.away.name].filter((s): s is string => !!s) }
    const field = isFootball(sport) ? playFieldOf(p, side, homeAbbr0, awayAbbr0, { homeId, aliases }) : undefined
    const penalty = isFootball(sport) ? penaltyOf(p, homeAbbr0, awayAbbr0, aliases) : undefined
    const base = {
      id: String(p.id), seq: Number(p.sequenceNumber ?? plays.length) || plays.length, text, period: Number(p.period?.number ?? 0) || 0, clock: String(p.clock?.displayValue ?? ''),
      homeScore: intOr(p.homeScore, 0)!, awayScore: intOr(p.awayScore, 0)!, scoring: p.scoringPlay === true,
      value: typeof p.scoreValue === 'number' ? p.scoreValue : undefined, team: side, type: String(p.type?.text ?? ''),
      down: isFootball(sport) ? realDown(p.start?.shortDownDistanceText) : undefined, homeWinPct: wp.get(String(p.id)), ...(p.wallclock ? { wall: String(p.wallclock) } : {}),
      ...(isFootball(sport) ? { ...(realDown(p.start?.downDistanceText) ? { spotText: realDown(p.start?.downDistanceText) } : {}), ...(driveId ? { driveId } : {}), ...(typeof p.statYardage === 'number' ? { yards: p.statYardage } : {}) } : {}),
      ...(isFootball(sport) ? { ...(field ? { field } : {}), ...(penalty ? { penalty } : {}) } : { shooting: p.shootingPlay === true, athleteId: p.participants?.[0]?.athlete?.id ? String(p.participants[0].athlete.id) : undefined, athleteIds: ((ids: string[]) => ids.length ? ids : undefined)((p.participants ?? []).map((x: any) => x?.athlete?.id ? String(x.athlete.id) : '').filter(Boolean)), spot: p.coordinate && !/free throw/i.test(`${p.type?.text ?? ''} ${text}`) ? shotSpot(p.coordinate) : null, assistId: p.scoringPlay === true && /assist/i.test(text) && p.participants?.[1]?.athlete?.id ? String(p.participants[1].athlete.id) : undefined }),
    }
    plays.push({ ...base, big: isBig(sport, base, reg) })
  }
  // ESPN orders by sequence; keep that and reverse for newest first
  plays.sort((a, b) => a.seq - b.seq)
  plays.reverse()

  const box: BoxTeam[] = []
  for (const t of json?.boxscore?.players ?? []) {
    const side = sideOfTeam(t?.team?.id) ?? 'away'
    const groups: BoxGroup[] = (t.statistics ?? []).map((g: any) => ({
      name: String(g.text ?? g.name ?? ''), key: g.name ? String(g.name) : undefined, labels: (g.labels ?? g.names ?? []).map(String),
      athletes: (g.athletes ?? []).filter((a: any) => a?.athlete).map((a: any) => ({ id: String(a.athlete.id), name: String(a.athlete.displayName ?? ''), short: String(a.athlete.shortName ?? a.athlete.displayName ?? ''), starter: a.starter === true, active: a.active === true, dnp: a.didNotPlay === true || !(a.stats ?? []).length, stats: (a.stats ?? []).map(String), headshot: a.athlete.headshot?.href || undefined, pos: a.athlete.position?.abbreviation || undefined, jersey: a.athlete.jersey ? String(a.athlete.jersey) : undefined, ...(a.reason ? { reason: String(a.reason) } : {}) })),
      ...(Array.isArray(g.totals) && g.totals.length ? { totals: g.totals.map(String) } : {}), ...(Array.isArray(g.descriptions) ? { descriptions: g.descriptions.map(String) } : {}),
    })).filter((g: BoxGroup) => g.athletes.length)
    const tt = (json?.boxscore?.teams ?? []).find((x: any) => String(x?.team?.id) === String(t?.team?.id))
    box.push({ side, abbr: String(t?.team?.abbreviation ?? ''), logo: logoOf(t?.team), groups, totals: (tt?.statistics ?? []).slice(0, 30).map((s: any) => ({ label: String(s.label ?? s.abbreviation ?? s.name), value: String(s.displayValue ?? ''), abbr: String(s.abbreviation ?? s.label ?? s.name ?? '') })) })
  }
  box.sort((a, b) => (a.side === 'away' ? -1 : 1) - (b.side === 'away' ? -1 : 1))

  const leaders: Leader[] = []
  for (const t of json?.leaders ?? []) {
    const side = sideOfTeam(t?.team?.id) ?? 'away'
    for (const c of (t.leaders ?? []).slice(0, 3)) {
      const l = c?.leaders?.[0]
      if (!l?.athlete) continue
      leaders.push({ side, category: String(c.displayName ?? c.name ?? ''), name: String(l.athlete.displayName ?? ''), short: String(l.athlete.shortName ?? l.athlete.displayName ?? ''), headshot: l.athlete.headshot?.href, value: String(l.displayValue ?? '') })
    }
  }
  const roster: GameDetail['roster'] = {}
  for (const t of json?.boxscore?.players ?? []) for (const g of t?.statistics ?? []) for (const a of g?.athletes ?? []) if (a?.athlete?.id && !roster[String(a.athlete.id)]) roster[String(a.athlete.id)] = { short: String(a.athlete.shortName ?? a.athlete.displayName ?? ''), jersey: a.athlete.jersey ? String(a.athlete.jersey) : undefined, name: a.athlete.displayName ? String(a.athlete.displayName) : undefined, headshot: a.athlete.headshot?.href || undefined, pos: a.athlete.position?.abbreviation || undefined, side: sideOfTeam(t?.team?.id) }
  const homeAbbr = game?.home.abbr ?? '', awayAbbr = game?.away.abbr ?? ''
  // The summary carries no live situation: take the down, distance and ball from the newest play's end (or none when that is not current)
  if (game && game.state === 'in' && isFootball(sport) && !game.situation?.downDistance) {
    const fromPlays = situationFromPlays(plays)
    if (fromPlays) game.situation = { ...game.situation, ...fromPlays, redZone: situationRedZone({ downDistanceText: fromPlays.downDistance }, { possession: fromPlays.possession, homeAbbr, awayAbbr }) || undefined }
  }
  const drive = isFootball(sport) && game && game.state !== 'pre' ? driveView(json, homeId, homeAbbr, awayAbbr, game.state === 'in' ? game.situation : undefined) : undefined
  const injuries: PlayerInjury[] = []
  for (const block of json?.injuries ?? []) {
    const side = sideOfTeam(block?.team?.id)
    if (!side) continue
    for (const x of block?.injuries ?? []) {
      const a = x?.athlete
      if (!a?.id) continue
      const d = x?.details ?? {}
      const bits = [d.side, d.type, d.detail].filter((s: unknown) => typeof s === 'string' && s && s !== 'Not Specified')
      const raw = String(x?.status ?? x?.type?.description ?? 'Out')
      const status = raw.charAt(0).toUpperCase() + raw.slice(1)
      injuries.push({
        id: String(a.id), side, short: String(a.shortName ?? a.displayName ?? ''), name: String(a.displayName ?? a.shortName ?? ''),
        headshot: a.headshot?.href || undefined, pos: a.position?.abbreviation || undefined,
        status, text: bits.length ? `${status} · ${bits.join(' ')}` : status,
      })
    }
  }
  return { game, plays, winProb, box, leaders, drive, ...(drives.length ? { drives } : {}), roster, injuries }

}

// ---------- news and the combined feed ----------

export interface NewsItem { id: string; sport: Sport; headline: string; description: string; published: string; image?: string; link?: string }
export function parseNews(json: any, sport: Sport): NewsItem[] {
  return (json?.articles ?? []).filter((a: any) => a?.headline).map((a: any) => ({
    id: `${sport}-${a.id ?? a.headline}`, sport, headline: String(a.headline), description: String(a.description ?? ''), published: String(a.published ?? a.lastModified ?? ''),
    image: (a.images ?? []).find((i: any) => i.type === 'header' || i.width >= 400)?.url ?? a.images?.[0]?.url,
    link: a.links?.web?.href ?? a.links?.mobile?.href,
  }))
}

export type FeedItem =
  | { kind: 'play'; key: string; at: number; sport: Sport; game: HubGame; play: Play }
  | { kind: 'final'; key: string; at: number; sport: Sport; game: HubGame }
  | { kind: 'news'; key: string; at: number; sport: Sport; news: NewsItem }
  /** An availability change the watcher logged (see live/updates) */
  | { kind: 'injury'; key: string; at: number; sport: Sport; update: UpdateItem }

const ts = (s: string) => { const t = Date.parse(s); return Number.isFinite(t) ? t : 0 }
/**
 * One stream for every sport: big plays from live games, finals, and headlines, newest first.
 * Plays carry no wall clock in every feed, so a play is placed at its game's last poll time minus its distance from the newest play.
 */
export function buildFeed(o: { games: HubGame[]; details: Record<string, GameDetail | undefined>; news: NewsItem[]; now: number; maxPlaysPerGame?: number }): FeedItem[] {
  const out: FeedItem[] = []
  for (const g of o.games) {
    if (g.state === 'post') {
      // Finals stay fresh for 18 hours after the start plus a typical length
      const end = ts(g.start) + (isFootball(g.sport) ? 3.3 : 2.4) * 3600e3
      if (o.now - end < 18 * 3600e3) out.push({ kind: 'final', key: `final-${g.sport}-${g.id}`, at: Math.min(o.now, end), sport: g.sport, game: g })
    }
    const d = o.details[`${g.sport}:${g.id}`]
    if (!d || g.state === 'pre') continue
    const big = d.plays.filter(p => p.big).slice(0, o.maxPlaysPerGame ?? 6)
    big.forEach((p, i) => out.push({ kind: 'play', key: `play-${g.sport}-${g.id}-${p.id}`, at: (g.state === 'in' ? o.now : Math.min(o.now, ts(g.start) + 2.4 * 3600e3)) - 1000 - i * 60_000, sport: g.sport, game: g, play: p }))
  }
  for (const n of o.news) out.push({ kind: 'news', key: `news-${n.id}`, at: ts(n.published), sport: n.sport, news: n })
  return out.sort((a, b) => b.at - a.at || a.key.localeCompare(b.key))
}

/** Which plays are new since the last poll, for the insert animation */
export function newIds(prev: Play[] | undefined, next: Play[]): Set<string> {
  if (!prev) return new Set()
  const had = new Set(prev.map(p => p.id))
  return new Set(next.filter(p => !had.has(p.id)).map(p => p.id))
}

/** Poll delay: fast while something is live, slow otherwise, backing off on failures, paused when hidden */
export function pollDelay(o: { live: boolean; failures: number; hidden: boolean; liveMs?: number }): number | null {
  if (o.hidden) return null
  const base = o.live ? (o.liveMs ?? 15_000) : 90_000
  if (!o.failures) return base
  // live: back off but keep checking at least once a minute so a recovered feed is picked up quickly
  return Math.min(o.live ? 60_000 : 5 * 60_000, base * 2 ** Math.min(5, o.failures))
}

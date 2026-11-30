/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Where things are on the court and field, from ESPN's play data. Pure functions so the tests can check them against saved responses.
 *
 * Basketball: ESPN's play `coordinate` is in feet with the basket at x 25, y 0: x runs 0 to 50 across the court, y is feet out from the basket
 * (layups read about 0 to 1, a 25 foot three about 25). Free throws and plays with no spot carry a junk value near -214748340.
 * Football: a field x of 0 is the home goal line and 100 the away goal line (the same as our replay Field). Home always attacks to the right.
 */
export type SideKey = 'home' | 'away'

/** A shot spot in feet: `out` from the basket toward half court, `across` from the middle (negative is the left side looking at the basket) */
export interface ShotSpot { out: number; across: number }
export function shotSpot(c: any): ShotSpot | null {
  const x = Number(c?.x), y = Number(c?.y)
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < -2 || x > 52 || y < -6 || y > 94) return null
  return { out: Math.min(46, Math.max(-4, y)), across: Math.max(-25, Math.min(25, x - 25)) }
}
/** Free throws have no ESPN spot; they sit at the line, 13.75 ft out from the basket center */
export const FT_SPOT: ShotSpot = { out: 13.75, across: 0 }

/** Our replay Court (940 by 500, 10 px a foot): home shoots at the left basket, away at the right */
export const COURT_MAP_W = 940
export const HOOP_HOME_RAW = { x: 52, y: 250 }
export const HOOP_AWAY_RAW = { x: 888, y: 250 }
export function courtXY(s: ShotSpot, side: SideKey): { x: number; y: number } {
  return side === 'home' ? { x: 52 + s.out * 10, y: 250 + s.across * 10 } : { x: 888 - s.out * 10, y: 250 - s.across * 10 }
}
/**
 * Shot and hoop on the displayed court. LiveViz uses `swap` so away is left and home is right (same as the header).
 * ESPN coordinates are always relative to the basket the shooter is attacking, in every period.
 * Do not flip hoops at halftime on this fixed diagram: after the swap, home still attacks the right hoop.
 */
export function displayCourtXY(s: ShotSpot, side: SideKey, swap = true): { x: number; y: number; hoop: { x: number; y: number } } {
  const raw = courtXY(s, side)
  const hoop = side === 'home' ? HOOP_HOME_RAW : HOOP_AWAY_RAW
  if (!swap) return { x: raw.x, y: raw.y, hoop }
  return { x: COURT_MAP_W - raw.x, y: raw.y, hoop: { x: COURT_MAP_W - hoop.x, y: hoop.y } }
}

/** What the last basketball play means for who has the ball next */
export function possessionAfter(p: { text: string; type: string; team?: SideKey; scoring: boolean; shooting?: boolean; value?: number }): SideKey | undefined {
  if (!p.team) return undefined
  const other: SideKey = p.team === 'home' ? 'away' : 'home'
  const t = `${p.type} ${p.text}`.toLowerCase()
  if (/turnover|offensive foul|charge/.test(t)) return other
  if (/rebound/.test(t)) return p.team
  if (p.scoring && p.shooting && !/free throw/.test(t)) return other
  if (/free throw (\d) of \1/.test(t) && p.scoring) return other
  return undefined
}

/** The kind of basketball play, for the caption */
export function hoopsKind(p: { type: string; text: string; shooting?: boolean }): 'shot' | 'ft' | 'rebound' | 'turnover' | 'foul' | 'timeout' | 'sub' | 'other' {
  const t = `${p.type} ${p.text}`.toLowerCase()
  if (/free throw/.test(t)) return 'ft'
  if (p.shooting) return 'shot'
  if (/rebound/.test(t)) return 'rebound'
  if (/turnover|steal|traveling|violation/.test(t)) return 'turnover'
  if (/foul/.test(t)) return 'foul'
  if (/timeout/.test(t)) return 'timeout'
  if (/enters the game|substitution/.test(t)) return 'sub'
  return 'other'
}

// ---------- football ----------

/** Normalize an ESPN team token ("N'west", "TA&M", "CANES") for comparison with an abbreviation or short name. */
export function normTeamToken(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '')
}
export type SpotOpts = { homeId?: string; aliases?: { home?: string[]; away?: string[] } }

/** ESPN's NFL play text uses the league's own codes for a few teams ("BLT 45" for Baltimore, abbreviation BAL) */
const TEXT_ALIASES: Record<string, string[]> = { BAL: ['BLT'], CLE: ['CLV'], HOU: ['HST'], ARI: ['ARZ'], LAR: ['LA'] }
const withTextAliases = (abbr: string) => [abbr, ...(TEXT_ALIASES[normTeamToken(abbr)] ?? [])]
function sideFromToken(tok: string, homeAbbr: string, awayAbbr: string, aliases?: SpotOpts['aliases']): SideKey | undefined {
  const t = normTeamToken(tok)
  if (!t) return undefined
  const homes = [...withTextAliases(homeAbbr), ...(aliases?.home ?? [])].map(normTeamToken).filter(Boolean)
  const aways = [...withTextAliases(awayAbbr), ...(aliases?.away ?? [])].map(normTeamToken).filter(Boolean)
  if (homes.includes(t)) return 'home'
  if (aways.includes(t)) return 'away'
  // "OhioSt" vs "OSU": one starts with the other when the shorter token is at least 3 characters
  for (const h of homes) if (h.length >= 3 && (t.startsWith(h) || h.startsWith(t))) return 'home'
  for (const a of aways) if (a.length >= 3 && (t.startsWith(a) || a.startsWith(t))) return 'away'
  return undefined
}

/** "MIN 33", "at MIN 33", "1st & 10 at MIN 33", "at TA&M 35", "50" to a field x (0 = home goal, 100 = away goal). */
export function fieldXFromText(text: string | undefined, homeAbbr: string, awayAbbr: string, aliases?: SpotOpts['aliases']): number | null {
  if (!text) return null
  const m = /(?:^|\bat\s+)(?:([A-Za-z0-9'&.]{2,12})\s+)?(\d{1,2})\s*$/i.exec(text.trim())
  if (!m) return null
  const n = Number(m[2])
  if (!(n >= 0 && n <= 50)) return null
  if (n === 50) return 50
  if (!m[1]) return null
  const side = sideFromToken(m[1], homeAbbr, awayAbbr, aliases)
  if (side === 'home') return n
  if (side === 'away') return 100 - n
  return null
}

/**
 * "caught at VU42", "caught at NU 00", "intercepted by #9 B.Turner at NU 09".
 * Same field-x convention as fieldXFromText. Null when the token cannot be mapped.
 */
export function catchSpotX(text: string | undefined, homeAbbr: string, awayAbbr: string, aliases?: SpotOpts['aliases']): number | null {
  if (!text) return null
  const m = /(?:caught|intercepted)\s+(?:by\s+.{0,48}?)?\s*at\s+([A-Za-z'&.]{2,12})\s*(\d{1,2})\b/i.exec(text)
  if (!m) return null
  const n = Number(m[2])
  if (!(n >= 0 && n <= 50)) return null
  if (n === 50) return 50
  const side = sideFromToken(m[1], homeAbbr, awayAbbr, aliases)
  if (side === 'home') return n
  if (side === 'away') return 100 - n
  return null
}

/**
 * How the ball should travel on the field: on the turf, a pass arc, or a high kick/punt/FG.
 * Uses ESPN's play type first, then the play text. Scoring labels ("Rushing Touchdown") still classify.
 */
export type FlightKind = 'run' | 'pass' | 'kick'
export function flightKind(type: string, text: string): FlightKind {
  const typ = type ?? ''
  const t = `${typ} ${text}`
  if (/field goal/i.test(t)) return 'kick'
  if (/kickoff/i.test(typ) || /kickoff|kicks \d+ yards/i.test(t)) return 'kick'
  // ESPN names a punt that is returned "Punt Return"; that is still the kick, a high arc
  if (/\bpunt\b/i.test(typ)) return 'kick'
  if (/\bsack/i.test(t)) return 'run'
  if (/\bkneel/i.test(t)) return 'run'
  if (/\bscramble/i.test(t)) return 'run'
  if (/rush|rushing/i.test(typ)) return 'run'
  if (/incomplet/i.test(t) || /pass|reception|intercept/i.test(t)) return 'pass'
  if (/\breturn\b/i.test(t)) return 'run'
  if (/\brun\b/i.test(typ)) return 'run'
  return 'run'
}

/** Map an ESPN team id on a spot to home/away when we know the home team's id. */
export function teamSide(id: unknown, homeId?: string): SideKey | undefined {
  if (id === undefined || id === null || id === '' || !homeId) return undefined
  // summary plays carry { id }, sports.core.api plays carry { $ref: ".../teams/33?..." }; anything else is unknown, never 'away'
  const o = typeof id === 'object' && id ? (id as { id?: unknown; $ref?: unknown }) : undefined
  const raw = o ? (o.id ?? /\/teams\/(\d+)/.exec(String(o.$ref ?? ''))?.[1]) : id
  if (raw === undefined || raw === null || raw === '' || typeof raw === 'object') return undefined
  return String(raw) === String(homeId) ? 'home' : 'away'
}

/** Yards to the end zone for the team with the ball, to a field x (home attacks toward 100) */
export const xFromYte = (yte: number, offense: SideKey) => (offense === 'home' ? 100 - yte : yte)
/** The line to gain: `distance` yards toward the end zone the offense attacks, capped at the goal line */
export function firstDownX(ballX: number, distance: number, offense: SideKey): number {
  return offense === 'home' ? Math.min(100, ballX + distance) : Math.max(0, ballX - distance)
}
/** "3rd & 7" or "3rd & Goal" to down and distance */
export function parseDown(text: string | undefined): { down: number; distance: number | 'goal' } | null {
  const m = /([1-4])(?:st|nd|rd|th)\s*&\s*(Goal|\d+|inches)/i.exec(text ?? '')
  if (!m) return null
  return { down: Number(m[1]), distance: /goal/i.test(m[2]) ? 'goal' : /inch/i.test(m[2]) ? 1 : Number(m[2]) }
}

/** The end zone the side is attacking on our fixed diagram (home always toward 100, away toward 0). Quarters do not flip this. */
export const attackGoal = (side: SideKey): 0 | 100 => (side === 'home' ? 100 : 0)

/**
 * One spot in an ESPN play's start or end, in field x (0 = home goal, 100 = away goal).
 * Prefer the possession text ("VAN 25"), then ESPN's 0–100 `yardLine` (already in this coordinate system),
 * then yards-to-endzone using the team that OWNS the spot (`s.team`), not necessarily the play's original offense.
 * Using the original offense for the end of a punt, interception, kickoff or fumble is what made those plays run backwards.
 */
export function spotX(s: any, offense: SideKey | undefined, homeAbbr: string, awayAbbr: string, opts?: SpotOpts): number | null {
  if (!s) return null
  const fromText = fieldXFromText(s.possessionText, homeAbbr, awayAbbr, opts?.aliases) ?? fieldXFromText(s.downDistanceText, homeAbbr, awayAbbr, opts?.aliases)
  if (fromText !== null) return fromText
  const yl = Number(s.yardLine)
  if (Number.isFinite(yl) && yl >= 0 && yl <= 100) return yl
  const side = teamSide(s.team, opts?.homeId) ?? offense
  const yte = Number(s.yardsToEndzone)
  if (side && Number.isFinite(yte) && yte >= 0 && yte <= 100) return xFromYte(yte, side)
  return null
}

export interface DriveSeg { from: number; to: number; kind: 'run' | 'pass' | 'incomplete' | 'sack' | 'penalty' | 'score' | 'turnover' | 'kick' | 'other'; text: string }
export interface DriveView {
  offense: SideKey
  startX: number
  /** When set, the first-down line is hidden (a kickoff with no down yet). */
  hideFirst?: boolean
  segs: DriveSeg[]
  /** Current ball spot, the line of scrimmage for the next snap (live) or the end of the focused play (scrub) */
  ballX: number
  /** Line of scrimmage at the snap, when this view is for a focused / historical play */
  snapX?: number
  /** Line to gain, missing when unknown */
  firstX?: number
  downText?: string
  redZone: boolean
  summary?: string
  lastText?: string
}

const NO_SNAP = /timeout|end period|end of half|end of game|two-minute|end quarter/i
function segKind(type: string, text: string, scoring: boolean): DriveSeg['kind'] {
  const t = `${type} ${text}`
  if (scoring) return 'score'
  if (/intercept|fumble/i.test(t) && /intercept|recovered by/i.test(text)) return 'turnover'
  if (/sack/i.test(type)) return 'sack'
  if (/penalty/i.test(type)) return 'penalty'
  if (/incomplet/i.test(type)) return 'incomplete'
  if (/pass|reception/i.test(type)) return 'pass'
  if (/rush|run/i.test(type)) return 'run'
  if (/kick|punt|field goal/i.test(type)) return 'kick'
  return 'other'
}

export interface PlayPath {
  from: number
  to: number
  kind: DriveSeg['kind']
  /** Catch or interception spot, when ESPN's text gives one. Used to drop a pass onto the turf for YAC. */
  catchX?: number
  /** Yards toward the starting team's attack goal (negative is a loss, or a kick/return the other way). */
  yards: number
  /** Sign of (to − from) in field x: +1 toward the away end zone (x=100). */
  dir: -1 | 0 | 1
  attackGoal: 0 | 100
  touchdown: boolean
  fieldGoal: boolean
  firstDown: boolean
  /** ESPN's down and distance after the play ("1st & Goal at LAC 2") and the team with the ball then */
  endDown?: string
  endSide?: SideKey
  /** ESPN's own yards for the play (statYardage, else "for -3 yards" / "no gain" in the text): the yards tag's number and sign */
  gain?: number
}

/** ESPN's yards for a play: `statYardage`, else the play text. Never from field spots or the screen direction. */
export function espnGain(p: any): number | undefined {
  const y = p?.statYardage
  if (typeof y === 'number' && Number.isFinite(y)) return y
  if (typeof y === 'string' && /^-?\d+$/.test(y.trim())) return Number(y)
  const t = String(p?.text ?? '')
  if (/\bno gain\b/i.test(t)) return 0
  const loss = /\bfor (?:a )?loss of (\d{1,3}) yards?\b/i.exec(t)
  if (loss) return -Number(loss[1])
  const m = /\bfor (-?\d{1,3}) yards?\b/i.exec(t)
  return m ? Number(m[1]) : undefined
}

const isTd = (type: string, text: string) => /touchdown/i.test(`${type} ${text}`)
const isDefensiveTd = (type: string, text: string) => isTd(type, text) && /intercept|fumble|punt return|kick return|kickoff return|blocked.*return|pick six/i.test(`${type} ${text}`)
const isFg = (type: string, text: string) => /field goal/i.test(`${type} ${text}`)
const clampX = (x: number) => Math.max(0, Math.min(100, x))

/**
 * One football play's path on the field (home goal = 0), for the live animation and feed replay.
 * Kickoffs are included. Made and missed field goals fly to the posts, not ESPN's dummy kickoff-spot end.
 * Interceptions, punts and fumbles use the END spot's team for yards-to-endzone, so the ball does not reverse.
 */
export function playFieldOf(p: any, offense: SideKey | undefined, homeAbbr: string, awayAbbr: string, opts?: SpotOpts): PlayPath | undefined {
  if (!p) return undefined
  const type = String(p.type?.text ?? p.type ?? ''), text = String(p.text ?? '')
  if (NO_SNAP.test(`${type} ${text}`)) return undefined
  const startSide = teamSide(p.start?.team, opts?.homeId) ?? offense
  const endSide = teamSide(p.end?.team, opts?.homeId) ?? startSide
  if (!startSide && !offense) {
    // Still try to read start/end from text or yardLine without a side
  }
  const from = spotX(p.start, startSide ?? offense, homeAbbr, awayAbbr, opts)
  if (from === null) return undefined
  const kind0 = segKind(type, text, p.scoringPlay === true || p.scoring === true)
  const kind: DriveSeg['kind'] = /kickoff/i.test(type) ? 'kick' : kind0
  const td = isTd(type, text)
  const defTd = isDefensiveTd(type, text)
  const fg = isFg(type, text)
  let to = spotX(p.end, endSide ?? startSide ?? offense, homeAbbr, awayAbbr, opts)
  if (td) {
    const scorer = defTd ? (teamSide(p.end?.team, opts?.homeId) ?? (startSide === 'home' ? 'away' : startSide === 'away' ? 'home' : offense === 'home' ? 'away' : 'home')) : (startSide ?? offense)
    if (scorer) to = attackGoal(scorer)
  } else if (fg && (startSide ?? offense)) {
    // ESPN's end spot on a kick is often the next kickoff placement, which made FGs fly backwards or barely move
    to = attackGoal((startSide ?? offense)!)
  } else if (to === null) {
    const y = Number(p.statYardage)
    const side = startSide ?? offense
    to = side && Number.isFinite(y) ? clampX(from + (side === 'home' ? y : -y)) : from
  }
  if (to === null) to = from
  const side = startSide ?? offense
  const yards = side ? (to - from) * (side === 'home' ? 1 : -1) : to - from
  const rawDir = Math.sign(to - from)
  const dir: -1 | 0 | 1 = rawDir === 0 ? 0 : rawDir > 0 ? 1 : -1
  const goal = td && defTd && endSide ? attackGoal(endSide) : side ? attackGoal(side) : 100
  const catchAt = catchSpotX(text, homeAbbr, awayAbbr, opts?.aliases) ?? undefined
  return { from, to, kind, yards, dir, attackGoal: goal, touchdown: td, fieldGoal: fg, firstDown: /1st down/i.test(text) && !td, catchX: catchAt, ...(p.end?.downDistanceText ? { endDown: String(p.end.downDistanceText) } : {}), ...(endSide ? { endSide } : {}), ...(espnGain(p) !== undefined ? { gain: espnGain(p) } : {}) }
}



/**
 * Punt, kickoff or field-goal length from ESPN's play text ("punt 31 yards to the UCF13").
 * Never net yards after a return, and never |end − start| on the field (those disagreed with the text
 * when a return or a yard-line mapping was off).
 */
export function kickYardsFromText(type: string, text: string): number | null {
  const t = `${type} ${text}`
  const punt = /\bpunts?(?:ed)?(?:\s+for)?\s+(\d+)\s+yards?\b/i.exec(t)
  if (punt) return Number(punt[1])
  const ko = /\bkickoffs?(?:\s+for)?\s+(\d+)\s+yards?\b/i.exec(t)
  if (ko) return Number(ko[1])
  const fg = /(\d+)\s*[-–]?\s*yard(?:s)?\s+(?:field\s*goal|fg)\b/i.exec(t)
  if (fg) return Number(fg[1])
  return null
}

/** True when the snap ended the drive: the other team (or a kickoff) has the ball next. */
export function isChangeOfPossession(type: string, text: string): boolean {
  const t = `${type} ${text}`
  if (/kickoff/i.test(t)) return true
  if (/\bpunt\b/i.test(t) && !/fake punt/i.test(t)) return true
  if (/field goal/i.test(t)) return true
  if (/intercept/i.test(t)) return true
  if (/touchdown|safety/i.test(t)) return true
  if (/turnover on downs/i.test(t)) return true
  if (/fumble/i.test(t) && /recovered by/i.test(text)) return true
  return false
}

/** Line to gain from a ball spot. Inside the opponent's 10 it is goal to go (the goal line). */
export function firstDownAt(ballX: number, offense: SideKey, distance: number | 'goal' = 10): number {
  const toGoal = offense === 'home' ? 100 - ballX : ballX
  if (distance === 'goal' || toGoal <= 10) return attackGoal(offense)
  return firstDownX(ballX, distance, offense)
}


export interface DrivePlay {
  id: string
  type: string
  text: string
  team?: SideKey
  down?: string
  scoring?: boolean
  field?: Pick<PlayPath, 'from' | 'to' | 'kind'>
}

/**
 * The drive and situation at a focused play: only snaps from that drive up to and including it,
 * LOS at that play's snap, first down from the snap's down-and-distance (goal to go inside the 10).
 * `plays` is newest-first, as the game feed stores them.
 */
export function driveAtPlay(plays: DrivePlay[], playId: string): DriveView | null {
  const i = plays.findIndex(p => p.id === playId)
  if (i < 0) return null
  const focus = plays[i]
  const of = (p: DrivePlay) => `${p.type} ${p.text}`
  const drive: DrivePlay[] = []
  for (let j = i; j < plays.length; j++) {
    const p = plays[j]
    if (NO_SNAP.test(of(p))) continue
    if (j !== i && isChangeOfPossession(p.type, p.text)) {
      if (/kickoff/i.test(of(p))) drive.push(p)
      break
    }
    drive.push(p)
  }
  const chrono = [...drive].reverse()
  const firstOff = chrono.find(p => !/kickoff/i.test(of(p)) && p.team)
  const offense: SideKey | undefined = firstOff?.team ?? focus.team
  if (!offense) return null
  const offSnaps = chrono.filter(p => !/kickoff/i.test(of(p)) && p.field)
  const startX = offSnaps[0]?.field?.from ?? focus.field?.from
  if (startX == null) return null
  const segs: DriveSeg[] = offSnaps.map(p => ({ from: p.field!.from, to: p.field!.to, kind: p.field!.kind, text: p.text }))
  const snapX = focus.field?.from ?? startX
  const ballX = focus.field?.to ?? snapX
  const dd = parseDown(focus.down)
  const kickoff = /kickoff/i.test(of(focus))
  const hideFirst = kickoff && !dd
  const firstX = hideFirst ? undefined : firstDownAt(snapX, offense, dd?.distance ?? 10)
  const toGoal = offense === 'home' ? 100 - snapX : snapX
  return {
    offense, startX, segs, ballX, snapX, firstX, hideFirst,
    downText: focus.down, redZone: toGoal <= 20, lastText: focus.text,
  }
}

/**
 * LOS and first-down from the ESPN live situation, when it has possession and a down-and-distance.
 * Prefer this over the current-drive object, which can lag a possession change by several seconds.
 */
export function linesFromSituation(
  sit: { downDistance?: string; possession?: SideKey; redZone?: boolean; lastPlay?: string } | undefined,
  homeAbbr: string, awayAbbr: string, aliases?: SpotOpts['aliases'],
): { offense: SideKey; losX: number; firstX?: number; downText: string; hideFirst: boolean; redZone: boolean } | null {
  if (!sit?.possession || !sit.downDistance) return null
  const losX = fieldXFromText(sit.downDistance.split(/\bat\b/i)[1], homeAbbr, awayAbbr, aliases)
  if (losX === null) return null
  const dd = parseDown(sit.downDistance)
  const hideFirst = !dd || (/kickoff/i.test(sit.lastPlay ?? '') && !dd)
  const firstX = hideFirst || !dd ? undefined : firstDownAt(losX, sit.possession, dd.distance)
  const toGoal = sit.possession === 'home' ? 100 - losX : losX
  return { offense: sit.possession, losX, firstX, downText: sit.downDistance, hideFirst, redZone: sit.redZone ?? toGoal <= 20 }
}

/** Overlay a (possibly stale) drive with a fresher situation or a just-arrived change of possession. */
export function applyFieldSituation(
  drive: DriveView | null | undefined,
  sit: { downDistance?: string; possession?: SideKey; redZone?: boolean; lastPlay?: string } | undefined,
  last: { type: string; text: string; team?: SideKey; field?: { from: number; to: number; kind: string; endDown?: string; endSide?: SideKey } } | undefined,
  homeAbbr: string, awayAbbr: string, aliases?: SpotOpts['aliases'],
): DriveView | null | undefined {
  const lines = linesFromSituation(sit, homeAbbr, awayAbbr, aliases)
  const cop = last ? isChangeOfPossession(last.type, last.text) : false
  // The newest play (often from the fast plays lane) can land before the situation and the summary's drive catch up.
  // When both still sit at that play's snap, move the ball to where the play ended, with ESPN's down and distance after it.
  const f = last?.field
  const base = lines ? { offense: lines.offense, ballX: lines.losX } : drive ? { offense: drive.offense, ballX: drive.ballX } : undefined
  if (f && !cop && base && Math.abs(f.to - f.from) >= 1 && Math.abs(base.ballX - f.from) < 1.5 && (!last!.team || last!.team === base.offense)) {
    const offense = f.endSide ?? base.offense
    const after = linesFromSituation({ downDistance: f.endDown, possession: offense }, homeAbbr, awayAbbr, aliases)
    const ballX = after && Math.abs(after.losX - f.to) < 1.5 ? after.losX : f.to
    const sameDrive = !!drive && drive.offense === offense
    const seg: DriveSeg = { from: f.from, to: f.to, kind: f.kind as DriveSeg['kind'], text: last!.text }
    const segs = sameDrive ? (drive!.segs.at(-1)?.text === last!.text ? drive!.segs : [...drive!.segs, seg]) : [seg]
    const toGoal = offense === 'home' ? 100 - ballX : ballX
    return {
      offense,
      startX: sameDrive ? drive!.startX : f.from,
      segs,
      ballX,
      firstX: after ? after.firstX : undefined,
      hideFirst: after ? after.hideFirst : true,
      downText: after?.downText,
      redZone: toGoal <= 20,
      summary: sameDrive ? drive!.summary : undefined,
      lastText: last!.text,
    }
  }
  // A stale scoreboard can still show the punting team's snap after the punt has landed.
  const staleSit = !!(lines && cop && last?.field && (
    (last.team ? lines.offense === last.team : drive && lines.offense === drive.offense)
    && Math.abs(lines.losX - last.field.from) < 1.5
  ))
  if (lines && !staleSit) {
    const reset = !drive || drive.offense !== lines.offense || cop
    const keepStart = !reset && drive ? (drive.segs.length && Math.abs(drive.startX - drive.segs[0].from) > 8 ? drive.segs[0].from : drive.startX) : lines.losX
    return {
      offense: lines.offense,
      startX: reset ? lines.losX : keepStart,
      segs: reset ? [] : drive!.segs,
      ballX: lines.losX,
      firstX: lines.hideFirst ? undefined : lines.firstX,
      hideFirst: lines.hideFirst,
      downText: lines.downText,
      redZone: lines.redZone,
      summary: reset ? undefined : drive?.summary,
      lastText: last?.text ?? drive?.lastText,
    }
  }
  if (cop && last?.field) {
    const offense: SideKey = last.team === 'home' ? 'away' : last.team === 'away' ? 'home' : (drive?.offense === 'home' ? 'away' : 'home')
    const ballX = last.field.to
    const toGoal = offense === 'home' ? 100 - ballX : ballX
    const kickoff = /kickoff/i.test(`${last.type} ${last.text}`)
    const scored = /touchdown|field goal is good/i.test(`${last.type} ${last.text}`) && !/no good|nullified|reversed/i.test(last.text)
    const firstX = scored ? undefined : firstDownAt(ballX, offense, kickoff || toGoal > 10 ? 10 : 'goal')
    return {
      offense, startX: ballX, segs: [], ballX, firstX, hideFirst: scored,
      downText: toGoal <= 10 ? '1st & Goal' : '1st & 10',
      redZone: toGoal <= 20,
      lastText: last.text,
    }
  }
  return drive
}

/**
 * The drive on the field: ESPN's `drives.current` while live, else the last finished drive. The ball spot and down come from the
 * summary's situation when ESPN sends one, else from the end of the last snap.
 */
export function driveView(json: any, homeId: string, homeAbbr: string, awayAbbr: string, sit?: { downDistance?: string; possession?: SideKey; redZone?: boolean }): DriveView | null {
  const d = json?.drives?.current ?? json?.drives?.previous?.at?.(-1)
  if (!d) return null
  const offense: SideKey = String(d.team?.id ?? '') === homeId ? 'home' : 'away'
  const plays = (d.plays ?? []).filter((p: any) => p?.text && !NO_SNAP.test(String(p.type?.text ?? '')))
  const opts: SpotOpts = { homeId }
  const firstOff = plays.find((p: any) => !/kickoff/i.test(String(p.type?.text ?? '')))
  // ESPN often records a kickoff drive's start as the kicking team's goal ("BYU 0"). Start the bar at the first offensive snap.
  const startX = spotX(firstOff?.start, offense, homeAbbr, awayAbbr, opts) ?? fieldXFromText(d.start?.text, homeAbbr, awayAbbr)
  if (startX === null) return null
  const segs: DriveSeg[] = []
  let at = startX
  for (const p of plays) {
    if (/kickoff/i.test(String(p.type?.text ?? ''))) continue
    const path = playFieldOf(p, offense, homeAbbr, awayAbbr, opts)
    if (!path) continue
    segs.push({ from: path.from, to: path.to, kind: path.kind, text: String(p.text) })
    at = path.to
  }
  const last = plays.at(-1)
  const lastType = String(last?.type?.text ?? last?.type ?? '')
  const lastText = String(last?.text ?? '')
  const lastEndSide = last ? teamSide(last.end?.team, homeId) : undefined
  const cop = last ? isChangeOfPossession(lastType, lastText) : false
  const sitLines = linesFromSituation(sit, homeAbbr, awayAbbr)
  // A punt/kickoff/turnover/score still lives on the old drive in ESPN; the next offense is the end-spot team (or the situation).
  const nextOffense = (cop && lastEndSide && lastEndSide !== offense ? lastEndSide : (cop ? (offense === 'home' ? 'away' : 'home') : offense))

  let ballX: number
  let firstX: number | undefined
  let downText: string | undefined
  let outOffense = offense
  let outStart = startX
  let outSegs = segs
  let hideFirst = false
  let redZone: boolean

  // Prefer the live situation. Treat it as stale only when it is still the snap of a change-of-possession play
  // (e.g. "4th & 3 at BAY 44" after the punt has already landed at the BYU 14).
  const lastStartX = last ? spotX(last.start, offense, homeAbbr, awayAbbr, opts) : null
  const sitIsAtSnap = !!(sitLines && cop && sitLines.offense === offense && lastStartX !== null && Math.abs(sitLines.losX - lastStartX) < 1.5)
  if (sitLines && !sitIsAtSnap) {
    outOffense = sitLines.offense
    ballX = sitLines.losX
    firstX = sitLines.hideFirst ? undefined : sitLines.firstX
    downText = sitLines.downText
    hideFirst = sitLines.hideFirst
    redZone = sitLines.redZone
    if (outOffense !== offense || cop) {
      outSegs = []
      outStart = ballX
    }
  } else if (cop && last) {
    outOffense = nextOffense
    ballX = spotX(last.end, lastEndSide ?? outOffense, homeAbbr, awayAbbr, opts) ?? at
    downText = last.end?.downDistanceText ?? undefined
    const dd = parseDown(downText) ?? { down: 1, distance: 10 as const }
    const kickoff = /kickoff/i.test(lastType)
    // after a touchdown or made field goal the next snap is a kickoff: no line to gain at the goal line
    const scored = last.scoringPlay === true && (isTd(lastType, lastText) || isFg(lastType, lastText))
    hideFirst = (kickoff || scored) && !parseDown(downText)
    firstX = hideFirst ? undefined : firstDownAt(ballX, outOffense, dd.distance)
    redZone = (outOffense === 'home' ? 100 - ballX : ballX) <= 20
    outSegs = []
    outStart = ballX
  } else {
    downText = sit?.downDistance ?? last?.end?.downDistanceText ?? undefined
    ballX = fieldXFromText(downText?.split(/\bat\b/i)[1], homeAbbr, awayAbbr) ?? (last ? spotX(last.end, teamSide(last.end?.team, homeId) ?? offense, homeAbbr, awayAbbr, opts) : null) ?? at
    const dd = parseDown(downText)
    firstX = dd ? firstDownAt(ballX, offense, dd.distance) : undefined
    redZone = sit?.redZone ?? (offense === 'home' ? 100 - ballX : ballX) <= 20
  }
  if (outSegs.length && Math.abs(outStart - outSegs[0].from) > 8) outStart = outSegs[0].from
  return { offense: outOffense, startX: outStart, segs: outSegs, ballX, firstX, hideFirst, downText, redZone, summary: outSegs.length ? d.description || undefined : undefined, lastText: last?.text }
}

/** Recent shooting plays that have a real ESPN coordinate, newest first. Never invents a location. */
export function recentLocatedShots<T extends { shooting?: boolean; spot?: ShotSpot | null; team?: SideKey; type: string; text: string }>(plays: T[], limit = 8): T[] {
  return plays.filter(p => p.shooting && p.spot && p.team && hoopsKind(p) === 'shot').slice(0, Math.max(0, limit))
}

/** Live possession from the summary situation when ESPN sends it, else inferred from the last play. */
export function possessionOf(sit: { possession?: SideKey } | undefined, last?: Parameters<typeof possessionAfter>[0]): SideKey | undefined {
  return sit?.possession ?? (last ? possessionAfter(last) : undefined)
}

/** A player we may draw on the floor: only when ESPN sent a real coordinate. The box-score five have no (x, y). */
export interface LocatedFloorPlayer { id: string; side: SideKey; spot: ShotSpot }
export function locatedFloorPlayers(plays: Array<{ athleteId?: string; team?: SideKey; spot?: ShotSpot | null; shooting?: boolean }>): LocatedFloorPlayer[] {
  const out: LocatedFloorPlayer[] = []
  const seen = new Set<string>()
  for (const p of plays) {
    if (!p.athleteId || !p.team || !p.spot || seen.has(p.athleteId)) continue
    // A shot coordinate is the ball, not the player's standing spot, so we do not use it as a floor position.
    if (p.shooting) continue
    seen.add(p.athleteId)
    out.push({ id: p.athleteId, side: p.team, spot: p.spot })
  }
  return out
}

export interface DriveChartMark { from: number; to: number; kind: DriveSeg['kind'] }
/** Drive-strip marks from a real DriveView. Empty when there is no drive. */
export function driveChartMarks(v: DriveView | null | undefined): DriveChartMark[] {
  if (!v) return []
  return v.segs.map(s => ({ from: s.from, to: s.to, kind: s.kind }))
}

/** A flag on a football play, only from what ESPN gives: its penalty object (type, yards, status) and the play text ("PENALTY on MIN-W.Fries, Offensive Holding, 10 yards, enforced at MIN 26 - No Play.") */
export interface PlayPenalty {
  /** ESPN's penalty name, e.g. "Offensive Holding" */
  name?: string
  yards?: number
  /** Team token from the text ("MIN"), and its side when it maps to a team in the game */
  team?: string
  side?: SideKey
  status?: 'accepted' | 'declined' | 'offsetting'
  noPlay: boolean
  /** Field x (home goal = 0) of "enforced at ..." when the text has it */
  spotX?: number
}
export function penaltyOf(p: any, homeAbbr: string, awayAbbr: string, aliases?: SpotOpts['aliases']): PlayPenalty | undefined {
  if (!p) return undefined
  const text = String(p.text ?? '')
  const obj = p.penalty && typeof p.penalty === 'object' ? p.penalty : undefined
  const m = /penalty on\s+([A-Za-z0-9&'.]{2,12})(?:-([^,]*))?,\s*([^,]+?)(?:,|\.|$)/i.exec(text)
  if (!obj && !m && p.isPenalty !== true) return undefined
  const clause = m ? text.slice(m.index) : text
  const tok = m?.[1]
  const side = tok ? sideFromToken(tok, homeAbbr, awayAbbr, aliases) : undefined
  const rawName = obj?.type?.text ? String(obj.type.text) : m?.[3]?.trim()
  const name = rawName && !/^\d+\s*yards?$/i.test(rawName) && !/^(declined|offsetting)$/i.test(rawName) ? rawName : undefined
  const ym = /,\s*(\d{1,2})\s*yards?\b/i.exec(clause)
  const yards = typeof obj?.yards === 'number' && obj.yards > 0 ? obj.yards : ym ? Number(ym[1]) : undefined
  const slug = String(obj?.status?.slug ?? '').toLowerCase()
  const status: PlayPenalty['status'] = /declined/.test(slug) || /\bdeclined\b/i.test(clause) ? 'declined' : /offset/.test(slug) || /\boffsetting\b/i.test(clause) ? 'offsetting' : (obj || m) ? 'accepted' : undefined
  const em = /enforced at\s+((?:[A-Za-z0-9&'.]{2,12}\s*)?\d{1,2})\b/i.exec(clause)
  const spot = em ? fieldXFromText(em[1].replace(/([A-Za-z])(\d)/, '$1 $2'), homeAbbr, awayAbbr, aliases) : null
  return { name, yards: status === 'accepted' ? yards : undefined, team: side ? (side === 'home' ? homeAbbr : awayAbbr) : tok ? tok.toUpperCase() : undefined, side, status, noPlay: /\bno play\b/i.test(clause), spotX: spot ?? undefined }
}
/** The compact flag pill text: "FLAG · Offensive Holding · 10 yds · MIN", only the parts ESPN gave */
export function penaltyLabel(f: PlayPenalty): string {
  return ['FLAG', f.name, f.status === 'declined' ? 'Declined' : f.status === 'offsetting' ? 'Offsetting' : f.yards ? `${f.yards} yds` : undefined, f.team].filter(Boolean).join(' · ')
}

/**
 * Where an incomplete pass was aimed, from ESPN's direction words only ("pass incomplete short right to J.Smith",
 * "pass incomplete deep middle to #4 J.Smith thrown to NU 26"). ESPN gives no target spot, so this is a rough zone, never a spot.
 * Null for spikes, penalties, interceptions, or text with no direction. A throwaway or grounding counts only with a direction AND a receiver.
 */
export interface IncTarget { depth: 'short' | 'deep'; lane: 'left' | 'middle' | 'right'; receiver?: string }
export function incompleteTarget(type: string, text: string): IncTarget | null {
  const t = String(text ?? '')
  if (!/\bincomplete\b/i.test(t) || !/\bpass\b/i.test(t)) return null
  // a reversed ruling means ESPN's text holds two outcomes; keep the current look
  if (/\bspike|\bspiked\b|penalty|\bno play\b|intercept|\breversed\b/i.test(`${type ?? ''} ${t}`)) return null
  const dm = /\bpass(?:\s+incomplete)?\s+(short|deep)\s+(left|middle|right)\b/i.exec(t)
  if (!dm) return null
  const receiver = receiverAfter(t.slice(dm.index + dm[0].length))
  if (/thrown away|throws? (?:it |the ball )?away|throwaway|intentional grounding/i.test(t) && !receiver) return null
  return { depth: dm[1].toLowerCase() as IncTarget['depth'], lane: dm[2].toLowerCase() as IncTarget['lane'], ...(receiver ? { receiver } : {}) }
}
/** The receiver's last name right after the direction: "to J.Dotson.", "to #1 R.Joseph Jr. thrown to", "intended for A.St. Brown" */
function receiverAfter(rest: string): string | undefined {
  const m = /^\s+(?:intended for|to)\s+(?:#\d{1,2}\s+)?([A-Z][^\s([,]*(?:\s+[A-Z][^\s([,]*){0,2})/.exec(rest)
  if (!m) return undefined
  const toks: string[] = []
  // ESPN can run the next sentence on with no space: "to E.Ayomanor.Tennessee challenged..."
  for (const tok of m[1].split(/\s+/).map(x => x.replace(/^((?:[A-Z][a-z]{0,2}\.)?[A-Z][A-Za-z'\-]{2,})\.[A-Z].*$/, '$1.'))) {
    if (/^(?:Jr|Sr|II|III|IV|V)\.?$/.test(tok)) break
    if (/^[A-Z]{3,}$/.test(tok) && toks.length) break
    toks.push(tok)
    // a sentence end ("J.Dotson. The Replay..."), but not "A.St. Brown"
    if (/\.$/.test(tok) && !/(?:^|\.)St\.$/.test(tok)) break
  }
  let name = toks.join(' ').replace(/\.$/, '').replace(/^[A-Z][a-z]{0,2}\.(?=[A-Z])/, '')
  if (!/\./.test(toks.join(' ')) && name.includes(' ')) name = name.split(' ').pop()!
  return /^[A-Z][A-Za-z'.\- ]{1,24}$/.test(name) ? name : undefined
}
/** Rough yards past the line for a short (5-8) or deep (18-22) throw, and yards off the middle for a left/right lane */
export const INC_DEPTH = { short: 6.5, deep: 20 } as const
export const INC_LANE = 15
/**
 * The end of the approximate incomplete-pass arrow on the surface (field x with home goal = 0, y 0 = far sideline), from the line of scrimmage
 * toward the goal the offense attacks. Clamped to the back of the end zone. Left/right are the passer's, so they flip with the direction:
 * the page draws away on the left, so an offense going to x=100 moves right-to-left on screen and its left is the near (bottom) side.
 */
export function incompleteAim(losX: number, goal: 0 | 100, t: IncTarget, midY: number, statedX?: number | null): { x: number; y: number; stated?: true } {
  const dir = goal === 100 ? 1 : -1
  const side = t.lane === 'middle' ? 0 : t.lane === 'left' ? 1 : -1
  const y = midY + side * dir * INC_LANE
  // ESPN's stated yard line ("thrown to IOWA16") sets the depth when it is on the field and past the line; else the standard depth
  if (statedX != null && Number.isFinite(statedX) && statedX >= 0 && statedX <= 100 && (statedX - losX) * dir > 0) return { x: statedX, y, stated: true }
  const x = Math.max(-10, Math.min(110, losX + dir * INC_DEPTH[t.depth]))
  return { x, y }
}

/**
 * The yard line ESPN says an incomplete pass was thrown to (CFB: "thrown to IOWA16", "thrown to NU 26", "thrown to 50"), in field x.
 * Null unless the team token maps to exactly one side: an exact code or alias first, else a prefix match ("MIC" for MICH) on one side only.
 */
export function statedThrowX(text: string | undefined, homeAbbr: string, awayAbbr: string, aliases?: SpotOpts['aliases']): number | null {
  const m = /\bthrown to\s+(?:([A-Za-z][A-Za-z'&.]{1,11})\s*(\d{1,2})|(50))\b/i.exec(text ?? '')
  if (!m) return null
  if (m[3]) return 50
  const n = Number(m[2])
  if (!(n >= 0 && n <= 50)) return null
  if (n === 50) return 50
  const side = throwTokenSide(m[1], homeAbbr, awayAbbr, aliases)
  return side === 'home' ? n : side === 'away' ? 100 - n : null
}
/**
 * The side a CFB play-text team code means, only when exactly one team fits. ESPN's text codes often differ from the abbreviation
 * (OSU for OKST, UA for ALA, VU for VAN, MAR for MRSH, CANES for MIA, USC for SC, UMD for MD), so it tries, in order:
 * exact codes and names; initials from the short name with or without a U ("OSU", "UA", "VU", "WF", "UND"); then a prefix of the
 * name or code ("MIC", "IND", "OhioSt") or the end of the full name ("CANES"). A tier that fits both teams gives up (null).
 */
export function throwTokenSide(tok: string, homeAbbr: string, awayAbbr: string, aliases?: SpotOpts['aliases']): SideKey | undefined {
  const t = normTeamToken(tok)
  if (t.length < 2) return undefined
  const keys = (abbr: string, names: string[] = []) => {
    const exact = [...withTextAliases(abbr), ...names].map(normTeamToken).filter(Boolean)
    const derived: string[] = [`U${normTeamToken(abbr)}`]
    for (const nm of names) {
      const words = nm.split(/[\s-]+/).map(w => w.replace(/[^A-Za-z]/g, '')).filter(Boolean)
      if (!words.length) continue
      const ini = words.map(w => w[0]).join('').toUpperCase()
      derived.push(ini, `${ini}U`, `U${ini}`)
    }
    return { exact, derived: derived.filter(k => k.length >= 2), long: exact.filter(x => x.length >= 3) }
  }
  const H = keys(homeAbbr, aliases?.home), A = keys(awayAbbr, aliases?.away)
  const tiers: ((k: ReturnType<typeof keys>) => boolean)[] = [
    k => k.exact.includes(t),
    k => k.derived.includes(t),
    k => k.long.some(x => (t.length >= 3 && x.startsWith(t)) || t.startsWith(x) || (t.length >= 4 && x.endsWith(t))),
  ]
  for (const fits of tiers) {
    const h = fits(H), a = fits(A)
    if (h !== a) return h ? 'home' : 'away'
    if (h && a) return undefined
  }
  return undefined
}

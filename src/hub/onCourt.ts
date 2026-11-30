/**
 * Who is on the court (basketball) or named on the last snap (football).
 *
 * Basketball: ESPN's boxscore `active` flag is the live on-court five. When it is
 * exactly five, we use it. Otherwise we derive the five from starters plus
 * substitution plays ("X enters the game for Y", or CBB's "X subbing in/out for Team").
 * Football: ESPN publishes no on-field personnel. We only name players on the last
 * snap and, when useful, skill players already mentioned on this drive.
 */
import { type BoxAthlete, type BoxTeam, type GameDetail, type Play } from './espn'
import { nflBallPeople, nflFinalText, nflPeople, rosterNames, type FieldPerson } from './playFeed'

export interface CourtPlayer {
  id: string
  name: string
  short: string
  headshot?: string
  pos?: string
  starter: boolean
  pts: string
  reb: string
  ast: string
  pf: string
  side: 'home' | 'away'
}

export type CourtSource = 'active' | 'derived' | 'starters'
export interface OnCourt {
  away: CourtPlayer[]
  home: CourtPlayer[]
  awaySource: CourtSource
  homeSource: CourtSource
  /** "On court", "Last on court", or "Starters". */
  label: string
}

export interface SubEvent {
  enter?: string
  exit?: string
  side?: 'home' | 'away'
}

const SUB_TYPE = /substitution/i
const ENTERS = /^(.+?) enters the game for (.+)$/i
const SUB_OUT = /^(.+?) subbing out for (.+)$/i
const SUB_IN = /^(.+?) subbing in for (.+)$/i

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Map a display or short name to a roster id. Exact normalized match only, never a guess. */
export function rosterIdOf(name: string, roster: GameDetail['roster'], side?: 'home' | 'away'): string | undefined {
  const n = norm(name)
  if (!n) return undefined
  const hits: string[] = []
  for (const [id, r] of Object.entries(roster)) {
    if (norm(r.name ?? '') === n || norm(r.short) === n) {
      if (!side || r.side === side) hits.push(id)
    }
  }
  return hits.length === 1 ? hits[0] : undefined
}

export function isSubPlay(p: Pick<Play, 'type' | 'text'>): boolean {
  return SUB_TYPE.test(p.type) || ENTERS.test(p.text) || SUB_OUT.test(p.text) || SUB_IN.test(p.text)
}

/**
 * One substitution: NBA combines enter and exit in one play; CBB sends a "subbing in"
 * play and a "subbing out" play. Ids come from ESPN participants when present, else from
 * the names in the text against the roster.
 */
export function parseSubPlay(p: Pick<Play, 'type' | 'text' | 'team' | 'athleteIds' | 'athleteId'>, roster: GameDetail['roster'] = {}): SubEvent | null {
  if (!isSubPlay(p)) return null
  const ids = p.athleteIds?.length ? p.athleteIds : (p.athleteId ? [p.athleteId] : [])
  const text = p.text.trim()
  const pair = ENTERS.exec(text)
  if (pair) {
    const enter = ids[0] ?? rosterIdOf(pair[1], roster, p.team)
    const exit = ids[1] ?? rosterIdOf(pair[2], roster, p.team)
    if (!enter && !exit) return null
    const side = p.team ?? roster[enter ?? '']?.side ?? roster[exit ?? '']?.side
    return { enter, exit, side }
  }
  const out = SUB_OUT.exec(text)
  if (out) {
    const exit = ids[0] ?? rosterIdOf(out[1], roster, p.team)
    if (!exit) return null
    return { exit, side: p.team ?? roster[exit]?.side }
  }
  const inn = SUB_IN.exec(text)
  if (inn) {
    const enter = ids[0] ?? rosterIdOf(inn[1], roster, p.team)
    if (!enter) return null
    return { enter, side: p.team ?? roster[enter]?.side }
  }
  // Participants only, no parseable text (should not happen on ESPN, but ids alone can still work)
  if (ids.length >= 2) return { enter: ids[0], exit: ids[1], side: p.team ?? roster[ids[0]]?.side ?? roster[ids[1]]?.side }
  return null
}

/** Starters plus every substitution, in sequence order. The set may drift mid-pair on live CBB. */
export function deriveOnCourt(plays: Play[], roster: GameDetail['roster'], box: BoxTeam[]): { home: Set<string>; away: Set<string> } {
  const court: { home: Set<string>; away: Set<string> } = { home: new Set(), away: new Set() }
  for (const t of box) {
    const side = t.side
    for (const a of t.groups.flatMap(g => g.athletes)) if (a.starter && !a.dnp) court[side].add(a.id)
  }
  const chrono = [...plays].sort((a, b) => a.seq - b.seq)
  for (const p of chrono) {
    const ev = parseSubPlay(p, roster)
    if (!ev) continue
    const side = ev.side ?? roster[ev.enter ?? '']?.side ?? roster[ev.exit ?? '']?.side
    if (!side) continue
    if (ev.exit) court[side].delete(ev.exit)
    if (ev.enter) court[side].add(ev.enter)
  }
  return court
}

function labelsOf(t: BoxTeam): string[] { return (t.groups[0]?.labels ?? []).map(l => l.toUpperCase()) }

function stat(a: BoxAthlete, labels: string[], key: string): string {
  const i = labels.indexOf(key)
  return i >= 0 ? (a.stats[i] ?? '–') : '–'
}

function toPlayer(a: BoxAthlete, side: 'home' | 'away', labels: string[]): CourtPlayer {
  return { id: a.id, name: a.name, short: a.short, headshot: a.headshot, pos: a.pos, starter: a.starter, pts: stat(a, labels, 'PTS'), reb: stat(a, labels, 'REB'), ast: stat(a, labels, 'AST'), pf: stat(a, labels, 'PF'), side }
}

function athletesOf(t: BoxTeam | undefined): BoxAthlete[] {
  if (!t) return []
  const seen = new Set<string>()
  const out: BoxAthlete[] = []
  for (const a of t.groups.flatMap(g => g.athletes)) {
    if (seen.has(a.id)) continue
    seen.add(a.id)
    out.push(a)
  }
  return out
}

function pickIds(activeIds: string[], derived: Set<string>, starterIds: string[]): { ids: string[]; source: CourtSource } {
  if (activeIds.length === 5) return { ids: activeIds, source: 'active' }
  if (derived.size === 5) return { ids: [...derived], source: 'derived' }
  if (starterIds.length === 5 && derived.size === 0 && activeIds.length === 0) return { ids: starterIds, source: 'starters' }
  // Pre-game (no plays yet): starters even when active is unset.
  if (starterIds.length === 5 && derived.size === 5 && [...derived].every(id => starterIds.includes(id))) return { ids: starterIds, source: 'starters' }
  if (derived.size >= 3 && derived.size <= 6) return { ids: [...derived], source: 'derived' }
  if (activeIds.length >= 3 && activeIds.length <= 6) return { ids: activeIds, source: 'active' }
  if (starterIds.length) return { ids: starterIds, source: 'starters' }
  return { ids: [], source: 'starters' }
}

function teamLine(t: BoxTeam | undefined, derived: Set<string>, preferStarters: boolean): { players: CourtPlayer[]; source: CourtSource } {
  if (!t) return { players: [], source: 'starters' }
  const aths = athletesOf(t)
  const labels = labelsOf(t)
  const byId = new Map(aths.map(a => [a.id, a]))
  const activeIds = aths.filter(a => a.active && !a.dnp).map(a => a.id)
  const starterIds = aths.filter(a => a.starter && !a.dnp).map(a => a.id)
  const pick = preferStarters && starterIds.length ? { ids: starterIds, source: 'starters' as const } : pickIds(activeIds, derived, starterIds)
  const players = pick.ids.map(id => byId.get(id)).filter((a): a is BoxAthlete => !!a).map(a => toPlayer(a, t.side, labels))
  return { players, source: pick.source }
}

/**
 * Current (or closing, or starting) five for each team. Prefers ESPN's `active` flag
 * when it lists exactly five; otherwise the substitution replay. Never pads a short list.
 */
export function onCourtOf(d: Pick<GameDetail, 'box' | 'plays' | 'roster' | 'game'>): OnCourt | null {
  const g = d.game
  if (!g || !d.box.length) return null
  const preferStarters = g.state === 'pre'
  const derived = preferStarters ? { home: new Set<string>(), away: new Set<string>() } : deriveOnCourt(d.plays, d.roster, d.box)
  const away = teamLine(d.box.find(b => b.side === 'away'), derived.away, preferStarters)
  const home = teamLine(d.box.find(b => b.side === 'home'), derived.home, preferStarters)
  if (!away.players.length && !home.players.length) return null
  const label = g.state === 'pre' ? 'Starters' : g.state === 'post' ? 'Last on court' : 'On court'
  return { away: away.players, home: home.players, awaySource: away.source, homeSource: home.source, label }
}

// ---------- football: last snap and this drive, never claimed as "on the field" ----------

export interface SnapPerson {
  id?: string
  short: string
  headshot?: string
  pos?: string
  jersey?: string
  side?: 'home' | 'away'
  /** Short role shown under the headshot. */
  role: string
}

const NO_SNAP = /timeout|end (of )?(period|quarter|half|game)|two-minute|end quarter/i
const SPECIAL = /kickoff|extra point|timeout/i

/** Strip CFB jersey numbers ("#6 K.Luster") so the NFL name parser can read the text. */
export function stripJerseys(text: string): string {
  return nflFinalText(text).replace(/#\d+\s+/g, '')
}

/** Clock, jersey numbers, and CFB formation prefixes ("Shotgun", "No Huddle-Shotgun") removed. */
export function cleanSnapText(text: string): string {
  return stripJerseys(text).replace(/^\([^)]*\)\s*/, '').replace(/^(?:No Huddle-?)?(?:Shotgun )/i, '')
}

/** Initials-and-last, with an optional Jr/Sr/III, tight enough that it will not backtrack. */
const SNAP_NAME = String.raw`[A-Z][A-Za-z]*\.\s?[A-Z][A-Za-z'’-]*\.?(?:,?\s*(?:Jr\.?|Sr\.?|III|II|IV))?`

/**
 * Skill-player names on a snap, from cleaned text. Tight patterns (no case-insensitive NAME+)
 * so we do not trip the exponential regex in nflPeople when the text starts with a name.
 */
export function skillFromSnap(text: string): { passer?: string; receiver?: string; rusher?: string; sacked?: string } {
  const t = cleanSnapText(text)
  const name = (re: RegExp) => re.exec(t)?.[1]
  return {
    passer: name(new RegExp(`(${SNAP_NAME})\\s+pass\\b`)),
    sacked: name(new RegExp(`(${SNAP_NAME})\\s+sacked\\b`)),
    rusher: name(new RegExp(`(${SNAP_NAME})\\s+(?:rush|up the middle|left end|right end|left tackle|right tackle|left guard|right guard)\\b`)),
    receiver: name(new RegExp(`\\bto\\s+(${SNAP_NAME})`)),
  }
}

export function passerName(text: string): string | undefined { return skillFromSnap(text).passer }

function lookPerson(name: string | undefined, roster: GameDetail['roster'], byName = rosterNames(roster)): FieldPerson | undefined {
  if (!name) return undefined
  const id = byName.get(name.toLowerCase().replace(/[^a-z]/g, ''))
  const r = id ? roster[id] : undefined
  return r ? { id, short: r.short, jersey: r.jersey, headshot: r.headshot, side: r.side } : { short: name.replace(/\.(?=\S)/, '. ') }
}

function personFrom(fp: FieldPerson | undefined, role: string): SnapPerson | undefined {
  if (!fp) return undefined
  return { id: fp.id, short: fp.short, headshot: fp.headshot, jersey: fp.jersey, side: fp.side, role }
}

/** Tacklers named in the trailing parentheses: "(T.White)" or "(#1 S.Brown; #44 Z.Bergmann)". */
export function tacklersOf(text: string, roster: GameDetail['roster'], byName = rosterNames(roster)): SnapPerson[] {
  const t = stripJerseys(text)
  const paren = /\(([^)]+)\)\s*\.?$/.exec(t)
  if (!paren) return []
  const inner = paren[1]
  if (/^sack split by /i.test(inner) || /penalty|holding|offsides|pass interference|\bH:|\bLS:/i.test(inner)) return []
  const raw = inner.replace(/,\s*(Jr\.?|Sr\.?|III|II|IV)\b/gi, ' $1').split(/;|,| and /i).map(s => s.replace(/^(?:sack(?:ed)?(?: by)?|tackle(?:d)?(?: by)?)\s+/i, '').replace(/#\d+\s+/g, '').trim()).filter(Boolean)
  const out: SnapPerson[] = []
  const seen = new Set<string>()
  for (const n of raw) {
    // A yards-or-clock fragment, not a name
    if (/^\d/.test(n) || /yard|clock|no huddle|shotgun/i.test(n)) continue
    const id = byName.get(n.toLowerCase().replace(/[^a-z]/g, ''))
    const r = id ? roster[id] : undefined
    const key = id ?? n
    if (seen.has(key)) continue
    seen.add(key)
    out.push(r ? { id, short: r.short, headshot: r.headshot, pos: r.pos, jersey: r.jersey, side: r.side, role: 'Tackle' } : { short: n.replace(/\.(?=\S)/, '. '), role: 'Tackle' })
  }
  return out
}

function roleFor(p: Pick<Play, 'text' | 'type'>, who: ReturnType<typeof nflPeople>): { hero: string; helper?: string } {
  const all = `${p.type} ${p.text}`
  if (/intercept/i.test(all)) return { hero: 'INT', helper: 'Pass' }
  if (who.helperRole === 'sacked') return { hero: 'Sack', helper: 'QB' }
  if (who.helperRole === 'pass') return { hero: 'Rec', helper: 'QB' }
  if (/field goal|extra point|punt|kickoff/i.test(all)) return { hero: /punt/i.test(all) ? 'Punt' : /kickoff/i.test(all) ? 'Kick' : 'K' }
  return { hero: 'Rush' }
}

/** Players ESPN named on the last snap. Labeled "Last play", never "On the field". */
export function lastPlayPersonnel(d: Pick<GameDetail, 'plays' | 'roster' | 'game'>): { label: 'Last play'; people: SnapPerson[]; play?: Play } | null {
  const last = d.plays.find(p => !NO_SNAP.test(`${p.type} ${p.text}`))
  if (!last) return null
  // Keep formation prefixes: nflPeople's NAME regex with the i flag backtracks on a leading initial.
  const text = stripJerseys(last.text)
  const who = nflPeople(text, last.type)
  const ball = nflBallPeople({ ...last, text }, d.roster)
  const byName = rosterNames(d.roster)
  const skill = skillFromSnap(last.text)
  const incomplete = /incomplete/i.test(`${last.type} ${last.text}`)
  if (!ball.passer && (skill.passer || skill.sacked)) ball.passer = lookPerson(skill.passer ?? skill.sacked, d.roster, byName)
  if (!ball.carrier && skill.receiver && !skill.sacked) ball.carrier = lookPerson(skill.receiver, d.roster, byName)
  if (!ball.carrier && skill.rusher) ball.carrier = lookPerson(skill.rusher, d.roster, byName)
  const merged = { ...who, helperRole: who.helperRole ?? (skill.sacked ? 'sacked' as const : (skill.passer || skill.receiver ? 'pass' as const : undefined)), helper: who.helper ?? skill.passer ?? skill.sacked, hero: who.hero ?? skill.receiver ?? skill.rusher }
  const roles = roleFor(last, merged)
  if (incomplete && roles.hero === 'Rec') roles.hero = 'Target'
  const people: SnapPerson[] = []
  const seen = new Set<string>()
  const push = (p?: SnapPerson) => {
    if (!p) return
    const k = p.id ?? p.short
    if (seen.has(k)) return
    seen.add(k)
    people.push(p)
  }
  if (ball.passer) push(personFrom(ball.passer, skill.sacked || roles.helper === 'sacked' ? 'QB' : (roles.helper === 'QB' || skill.passer ? 'QB' : (roles.helper ?? 'Pass'))))
  if (ball.carrier) push(personFrom(ball.carrier, roles.hero))
  for (const t of tacklersOf(last.text, d.roster)) push(skill.sacked ? { ...t, role: "Sack" } : t)
  if (!people.length) return null
  return { label: 'Last play', people, play: last }
}

/** Offensive skill players already named on the current drive's snaps. Labeled "This drive". */
export function thisDrivePersonnel(d: Pick<GameDetail, 'plays' | 'roster' | 'drive' | 'game'>): { label: 'This drive'; people: SnapPerson[]; snaps: number } | null {
  const offense = d.drive?.offense ?? d.game?.situation?.possession
  const snaps: Play[] = []
  for (const p of d.plays) {
    if (NO_SNAP.test(`${p.type} ${p.text}`)) continue
    if (SPECIAL.test(p.type) && snaps.length) break
    if (/kickoff/i.test(`${p.type} ${p.text}`) && snaps.length) break
    if (offense && p.team && p.team !== offense && snaps.length) break
    if (offense && p.team && p.team !== offense && !snaps.length) continue
    snaps.push(p)
    if (snaps.length >= 20) break
  }
  if (snaps.length < 2) return null
  const people: SnapPerson[] = []
  const seen = new Set<string>()
  const push = (p?: SnapPerson) => {
    if (!p) return
    const k = (p.id ?? p.short) + p.role
    if (seen.has(k)) return
    seen.add(k)
    people.push(p)
  }
  // Oldest first so the QB from the first pass lands first
  for (const p of [...snaps].reverse()) {
    const text = stripJerseys(p.text)
    const ball = nflBallPeople({ ...p, text }, d.roster)
    const who = nflPeople(text, p.type)
    const skill = skillFromSnap(p.text)
    if (!ball.passer && (skill.passer || skill.sacked)) ball.passer = lookPerson(skill.passer ?? skill.sacked, d.roster)
    if (!ball.carrier && skill.receiver && !skill.sacked) ball.carrier = lookPerson(skill.receiver, d.roster)
    if (!ball.carrier && skill.rusher) ball.carrier = lookPerson(skill.rusher, d.roster)
    const roles = roleFor(p, { ...who, helperRole: who.helperRole ?? (skill.sacked ? 'sacked' as const : (skill.passer || skill.receiver ? 'pass' as const : undefined)) })
    if (ball.passer) push(personFrom(ball.passer, 'QB'))
    if (ball.carrier) push(personFrom(ball.carrier, roles.hero === 'INT' || roles.hero === 'Sack' ? roles.hero : (roles.hero === 'Rec' || roles.hero === 'Target' ? 'Rec' : 'Rush')))
  }
  if (!people.length) return null
  return { label: 'This drive', people, snaps: snaps.length }
}

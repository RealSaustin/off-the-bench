/**
 * Name matching against the box-score roster, the overhead play view from ESPN spots, and period marks for recap share.
 * Player of the Game and the recap fun cards live in recapCards.ts.
 */
import type { GameDetail, Play, Sport } from './espn'
import { isFootball } from './espn'
import { firstDownAt, parseDown, type ShotSpot } from './viz'

/** Football: box-score players named in the play text ("J.Daniels pass ... to S.Diggs") with where each appears */
export function namedHits(text: string, roster: GameDetail['roster']): { id: string; at: number }[] {
  const t = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const hits: { id: string; at: number }[] = []
  for (const [id, r] of Object.entries(roster)) {
    let at = -1
    for (const re of nameRes(r)) {
      const i = t.search(re)
      if (i >= 0) { at = i; break }
    }
    if (at >= 0) hits.push({ id, at })
  }
  return hits.sort((a, b) => a.at - b.at)
}
const SUFFIX = /^(jr\.?|sr\.?|ii|iii|iv|v)$/i
const PARTICLE = /^(st\.?|van|von|de|del|la|le|da|di|dos)$/i
function foldName(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim()
}
function lastRe(last: string) {
  return last.toLowerCase().split(/\s+/).map(p => {
    const bare = p.replace(/\.$/, '')
    return bare.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.?'
  }).join('\\s*')
}
/** Initials + last names from a box short ("J. Burrow", "Jake Bates") or a full display name ("Amon-Ra St. Brown", "Ted Hurst III"). */
function nameRes(r: { short?: string; name?: string }): RegExp[] {
  const out: RegExp[] = []
  const seen = new Set<string>()
  const add = (initial: string, last: string) => {
    const i = initial[0]?.toLowerCase()
    const l = last.trim()
    if (!i || !/[a-z]/.test(i) || l.replace(/\./g, '').length < 3) return
    const key = `${i}|${l.toLowerCase()}`
    if (seen.has(key)) return
    seen.add(key)
    out.push(new RegExp(`(^|[^a-z])${i}\\.\\s?${lastRe(l)}(?![a-z])`))
  }
  for (const raw of [r.short, r.name]) {
    if (!raw?.trim()) continue
    const n = foldName(raw)
    const abbr = /^([A-Za-z])\.?\s+(.+)$/.exec(n)
    if (abbr) add(abbr[1], abbr[2].replace(/\s+(jr\.?|sr\.?|ii|iii|iv|v)$/i, ''))
    const parts = n.split(' ').filter(w => !SUFFIX.test(w))
    if (parts.length >= 2) {
      add(parts[0], parts[parts.length - 1])
      if (parts.length >= 3 && PARTICLE.test(parts[parts.length - 2])) add(parts[0], `${parts[parts.length - 2]} ${parts[parts.length - 1]}`)
    }
  }
  return out
}

/** On a TD play, drop the extra-point clause so the kicker and holder cannot become the lead. */
function textForFootballNames(type: string, text: string): string {
  if (!/touchdown/i.test(`${type} ${text}`)) return text
  const xp = text.search(/\bextra point\b/i)
  if (xp <= 0 || !/touchdown/i.test(text.slice(0, xp))) return text
  // The kicker is named immediately before "extra point"; drop that name too.
  const head = text.slice(0, xp)
  const kick = /[A-Za-z]\.\s*[A-Za-z][A-Za-z.'-]*\s*$/.exec(head)
  return (kick ? head.slice(0, kick.index) : head).trimEnd()
}

export function namedPlayers(text: string, roster: GameDetail['roster']): string[] {
  return namedHits(text, roster).map(h => h.id)
}

/**
 * Football: the player the moment is about, first. Receiver on a catch, ball carrier on a run, returner on a return,
 * defender on an interception / sack / fumble recovery, kicker on a field goal; else the first name in ESPN's text.
 */
export function footballPlayers(type: string, text: string, roster: GameDetail['roster']): string[] {
  text = textForFootballNames(type, text)
  const hits = namedHits(text, roster)
  if (hits.length < 2) return hits.map(h => h.id)
  const t = text.toLowerCase(), ty = type.toLowerCase()
  // holders, long snappers and centers listed on kicks are never the subject
  const helper = (at: number) => /(center-|holder-|h:\s*#?\d*\s*|ls:\s*#?\d*\s*)$/.test(t.slice(Math.max(0, at - 12), at + 1))
  const after = (i: number) => hits.find(h => h.at > i && !helper(h.at))
  let lead: { id: string; at: number } | undefined
  const kw = (re: RegExp) => { const m = re.exec(t); return m ? m.index : -1 }
  if (/field goal|extra point/.test(ty)) lead = hits[0]
  else if (/interception/.test(ty) || kw(/intercepted by/) >= 0) lead = after(kw(/intercepted by/) >= 0 ? kw(/intercepted by/) : kw(/intercept/))
  else if (/sack/.test(ty) || kw(/\bsacked\b/) >= 0) lead = after(kw(/\bsacked\b/))
  else if (kw(/recovered by/) >= 0 && (/fumble recovery \(opponent\)|fumble return/.test(ty))) lead = after(kw(/recovered by/))
  else if (/kickoff|punt|kick return/.test(ty)) lead = hits.slice(1).find(h => !helper(h.at))
  else if (/pass|reception/.test(ty) && kw(/\bpass\b/) >= 0) { const p = kw(/\bpass\b/); const to = t.indexOf(' to ', p); lead = to >= 0 ? after(to) : undefined }
  if (!lead) return hits.map(h => h.id)
  return [lead.id, ...hits.filter(h => h.id !== lead!.id).map(h => h.id)]
}


// ---------- aerial play view (ESPN positions only) ----------

export type PlayViz =
  | { kind: 'field'; from: number; to: number; catchX?: number; offense: 'home' | 'away'; down?: string; firstDownX?: number; gain?: number; td: boolean; fg: boolean; turnover: boolean; pass: boolean; kick: boolean }
  | { kind: 'court'; spot: ShotSpot; side: 'home' | 'away'; made: boolean; value: number; college: boolean }

/**
 * The overhead view for a play, or null when ESPN did not send what it needs.
 * Football: ESPN's start (line of scrimmage) and end spots, its yards, down and distance; a pass arc only when ESPN's text gives the catch spot.
 * Basketball: ESPN's shot coordinate and make/miss. No player dots are ever drawn.
 */
export function vizOf(p: Play, sport: Sport): PlayViz | null {
  if (isFootball(sport)) {
    const f = p.field
    if (!f) return null
    if (f.to === f.from && f.gain === undefined && !f.touchdown) return null
    const offense: 'home' | 'away' = f.attackGoal === 100 ? 'home' : 'away'
    const dd = parseDown(p.down)
    const turnover = f.kind === 'turnover' || /intercept|fumble/i.test(p.type)
    const kick = f.kind === 'kick' || f.fieldGoal || /punt|kickoff/i.test(p.type)
    const pass = /pass|reception|interception/i.test(p.type) && !kick
    return {
      kind: 'field', from: f.from, to: f.to, offense,
      ...(pass && f.catchX !== undefined ? { catchX: f.catchX } : {}),
      ...(p.down ? { down: p.down } : {}),
      ...(dd && !turnover && !kick && !(f.touchdown && /intercept|fumble|return/i.test(p.text)) ? { firstDownX: firstDownAt(f.from, offense, dd.distance) } : {}),
      ...(f.gain !== undefined ? { gain: f.gain } : {}),
      td: f.touchdown, fg: f.fieldGoal, turnover, pass, kick,
    }
  }
  if (!p.shooting || !p.spot || !p.team || /free throw/i.test(`${p.type} ${p.text}`)) return null
  return { kind: 'court', spot: p.spot, side: p.team, made: p.scoring, value: p.value ?? (/three point/i.test(p.text) ? 3 : 2), college: sport === 'cbb' }
}

/** Where each period starts in a list of plays (oldest first): index and label */
export function periodMarks(plays: Pick<Play, 'period'>[], sport: Sport): { i: number; label: string }[] {
  const out: { i: number; label: string }[] = []
  const reg = sport === 'cbb' ? 2 : 4
  let top = plays[0]?.period ?? 1
  for (let i = 1; i < plays.length; i++) {
    const p = plays[i].period
    // only a new, later period (a stray out-of-order play never adds a second marker)
    if (p > top && p > 1 && (top = p)) out.push({ i, label: p > reg ? (p - reg === 1 ? 'OT' : `${p - reg}OT`) : sport === 'cbb' ? '2H' : `Q${p}` })
  }
  return out
}

/**
 * ESPN availability words that mean a player does not play, shared by the NFL and NBA builds, the browser's live merge and the In/Out
 * panels. Case insensitive. Suspensions in any spelling (Suspension, Suspended, Susp, Reserve/Suspended), PUP, non football injury and
 * reserve lists sit, as do Out, injured reserve and Doubtful. Questionable, Probable, Day-To-Day and Active play.
 */
export const OUT_STATUS = /^(out\b|injured reserve|ir\b|doubtful|reserve\b)|suspen|\bsusp\b|\bpup\b|physically unable|non[- ]?football/i
export const isOutStatus = (s: string | undefined | null) => !!s && OUT_STATUS.test(s.trim())
/** Out for reasons other than an injury (suspension, reserve lists), so the NBA reads them as Out even without ESPN's Out word */
export const isNonInjuryOut = (s: string | undefined | null) => !!s && /suspen|\bsusp\b|\bpup\b|physically unable|non[- ]?football|^(injured )?reserve\b|^ir\b/i.test(s.trim())
/** A short readable chip for a status */
export function statusChip(s: string): string {
  const t = s.trim()
  if (/suspen|\bsusp\b/i.test(t)) return 'Suspended'
  if (/^injured reserve$/i.test(t) || /^ir$/i.test(t)) return 'IR'
  if (/\bpup\b|physically unable/i.test(t)) return 'PUP'
  if (/non[- ]?football/i.test(t)) return 'NFI'
  if (/^no games/i.test(t)) return 'No games'
  if (/^day-to-day$/i.test(t)) return 'DTD'
  return t
}

/** Join ESPN short and long injury notes. The announcement that a backup will start often lives only in the long note. */
export function espnInjuryComment(i: { shortComment?: unknown; longComment?: unknown; comment?: unknown }): string | undefined {
  const parts = [i.shortComment, i.longComment, i.comment].map(x => String(x ?? '').trim()).filter(Boolean)
  return parts.length ? [...new Set(parts)].join(' ') : undefined
}

export interface NamedAvailability {
  id: string
  name: string
  pos?: string
  team?: string
  status?: string
  comment?: string
}

const SUFFIX = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v'])
const NAME_TOKEN = "A-Za-z''.-"
const NAME_BEFORE = new RegExp(`([A-Z][${NAME_TOKEN}]*(?:\\s+[A-Z][${NAME_TOKEN}]*){0,2})\\s+$`)

function nameParts(name: string): { full: string; first: string; last: string; tokens: string[] } {
  const tokens = name.toLowerCase().replace(/[’]/g, "'").replace(/[^a-z0-9'\s-]/g, '').trim().split(/\s+/).filter(t => t && !SUFFIX.has(t.replace(/\./g, '')))
  return { full: tokens.join(' '), first: tokens[0] ?? '', last: tokens[tokens.length - 1] ?? '', tokens }
}

/** True when `extracted` (a full name or a last name) refers to `playerName`. Last-name-only matches require 3+ letters. */
export function nameRefersTo(extracted: string, playerName: string): boolean {
  const e = nameParts(extracted), p = nameParts(playerName)
  if (!e.last || !p.last || e.last !== p.last) return false
  if (e.last.length < 3) return false
  if (e.tokens.length >= 2 && e.first !== p.first) return false
  return true
}

const START_PHRASES = [
  /will\s+be\s+(?:named\s+)?(?:the\s+)?(?:team'?s\s+)?starting\b/gi,
  /will\s+start(?:ing)?\b/gi,
  /(?:is|has\s+been|was)\s+(?:stated|slated|named|confirmed|set)\s+(?:as\s+(?:the\s+)?starter|to\s+start)\b/gi,
]
const BAD_AFTER_START = /^\s*(?:practicing|practice|training|the\s+season|on\s+(?:IR|PUP|injured)|stretching|rehab)\b/i

/** Subjects of conservative "will start" / "will be the starting" / "is slated to start" phrases. Skips conditionals and "will start practicing". */
export function extractAnnouncedStarters(comment: string): string[] {
  const text = comment.replace(/\s+/g, ' ').trim()
  const names: string[] = []
  for (const re of START_PHRASES) {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) {
      const after = text.slice(m.index + m[0].length)
      if (BAD_AFTER_START.test(after)) continue
      const before = text.slice(0, m.index)
      const clause = before.split(/[.!?]/).pop() ?? before
      if (/\b(?:if|unless)\b/i.test(clause)) continue
      const nm = NAME_BEFORE.exec(before)
      if (nm) names.push(nm[1])
    }
  }
  return names
}

export function isAnnouncedStarter(comment: string | undefined | null, playerName: string): boolean {
  if (!comment || !playerName) return false
  return extractAnnouncedStarters(comment).some(n => nameRefersTo(n, playerName))
}

/** The player's own note says they will not start, or that they are the backup / emergency QB. */
export function ownCommentSaysSits(comment: string | undefined | null, playerName: string): boolean {
  if (!comment || !playerName) return false
  const text = comment.replace(/\s+/g, ' ')
  const notStart = /\b(?:will not|won['’]t|is not(?: expected)? to)\s+start\b/i
  if (notStart.test(text)) {
    const m = new RegExp(`([A-Z][${NAME_TOKEN}]*(?:\\s+[A-Z][${NAME_TOKEN}]*){0,2})\\s+(?:will not|won['’]t|is not(?: expected)? to)\\s+start\\b`).exec(text)
    if (m && !nameRefersTo(m[1], playerName)) return false
    return true
  }
  if (/\b(?:active )?as the backup\b|\bas a backup\b|\bin a backup role\b|\bemergency (?:third )?QB\b/i.test(text)) {
    return extractAnnouncedStarters(text).every(n => !nameRefersTo(n, playerName)) && nameParts(playerName).last.length >= 3 && text.toLowerCase().includes(nameParts(playerName).last)
  }
  return false
}

function exclusivePos(pos: string | undefined): string | null {
  const p = (pos ?? '').toUpperCase()
  if (p === 'QB') return 'QB'
  if (p === 'K' || p === 'PK') return 'K'
  return null
}

/**
 * Players who should not start, given ESPN notes. A Questionable incumbent sits when a teammate (or their own note)
 * announces someone else as the starter at QB or K. Other positions only honor an explicit "will not start" / backup note,
 * so a receiver listed as starting does not sit the rest of the room.
 */
export function announcedSits(players: NamedAvailability[]): Set<string> {
  const sits = new Set<string>()
  for (const p of players) {
    if (ownCommentSaysSits(p.comment, p.name)) sits.add(p.id)
  }
  const groups = new Map<string, NamedAvailability[]>()
  for (const p of players) {
    const pos = exclusivePos(p.pos)
    if (!pos) continue
    const key = `${p.team ?? ''}::${pos}`
    const arr = groups.get(key) ?? []
    arr.push(p)
    groups.set(key, arr)
  }
  for (const group of groups.values()) {
    const pooled = group.map(p => p.comment).filter(Boolean).join(' \n ')
    const starters = group.filter(p => isAnnouncedStarter(p.comment, p.name) || isAnnouncedStarter(pooled, p.name))
    if (!starters.length) continue
    const keep = new Set(starters.map(p => p.id))
    for (const p of group) if (!keep.has(p.id)) sits.add(p.id)
  }
  return sits
}

export function isUnavailable(r: NamedAvailability, teammates?: NamedAvailability[]): boolean {
  if (isOutStatus(r.status)) return true
  if (ownCommentSaysSits(r.comment, r.name)) return true
  if (teammates && exclusivePos(r.pos)) return announcedSits(teammates).has(r.id)
  return false
}

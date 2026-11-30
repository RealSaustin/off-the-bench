/** Name matching between ESPN and The Odds API. Handles accents, suffixes, initials, punctuation and nicknames. */

const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v'])

/** Lower case, no accents, no punctuation, hyphens become spaces, suffixes removed. */
export function normName(raw: string): string {
  let s = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  s = s.replace(/[’'`´.]/g, '').replace(/[-_]/g, ' ').replace(/[^a-z0-9 ]/g, ' ')
  const parts = s.split(/\s+/).filter(Boolean)
  while (parts.length > 1 && SUFFIXES.has(parts[parts.length - 1])) parts.pop()
  // Collapse spelled out initials: "p j washington" becomes "pj washington"
  const out: string[] = []
  let i = 0
  while (i < parts.length) {
    if (parts[i].length === 1 && i + 1 < parts.length - 1 && parts[i + 1].length === 1) {
      let joined = ''
      while (i < parts.length - 1 && parts[i].length === 1) joined += parts[i++]
      out.push(joined)
    } else out.push(parts[i++])
  }
  return out.join(' ')
}

/** Groups of first names that refer to the same person. The first entry is the canonical form. */
const FIRST_GROUPS: string[][] = [
  ['alexander', 'alex', 'alexandre'], ['nicolas', 'nic', 'nick', 'nicholas'], ['cameron', 'cam'], ['zachary', 'zach', 'zack'],
  ['matthew', 'matt'], ['michael', 'mike'], ['christopher', 'chris'], ['william', 'will', 'bill', 'billy'],
  ['joshua', 'josh'], ['benjamin', 'ben'], ['jonathan', 'jon'], ['moritz', 'moe'], ['herbert', 'herb'],
  ['kenneth', 'kenny', 'ken'], ['robert', 'rob', 'bobby', 'bob'], ['daniel', 'dan', 'danny'], ['anthony', 'tony'],
  ['timothy', 'tim'], ['joseph', 'joe'], ['thomas', 'tom'], ['patrick', 'pat'], ['jeffrey', 'jeff'], ['andrew', 'andy', 'drew'],
  ['nathaniel', 'nate'], ['carlton', 'bub'], ['gregory', 'gg'], ['tristan', 'tristan'],
  ['jacob', 'jake'], ['isaiah', 'zay'], ['maxwell', 'max'], ['jordan', 'jordan'], ['theodore', 'theo'],
  ['kevon', 'kevon'], ['cristiano', 'cris'], ['vincent', 'vince'], ['donovan', 'donovan'], ['santiago', 'santi'],
  ['ronald', 'ron', 'ronnie'], ['dennis', 'denny'], ['lonnie', 'lonnie'], ['marcus', 'marc'], ['frederick', 'fred', 'freddie'],
].filter(g => g.length > 1)

const FIRST_CANON = new Map<string, string>()
for (const g of FIRST_GROUPS) for (const n of g) FIRST_CANON.set(n, g[0])

export function canonFirst(first: string): string { return FIRST_CANON.get(first) ?? first }

/** Hand written aliases for names that differ too much for the rules above. Keys and values are normName forms. */
const FULL_ALIASES: Record<string, string> = {
  'nic claxton': 'nicolas claxton',
  'bub carrington': 'carlton carrington',
  'gg jackson': 'gregory jackson',
  'cam thomas': 'cameron thomas',
  'moe wagner': 'moritz wagner',
  'ron holland': 'ronald holland',
}

export interface NameKey { full: string; first: string; last: string }

export function nameKey(raw: string): NameKey {
  let full = normName(raw)
  if (FULL_ALIASES[full]) full = FULL_ALIASES[full]
  const parts = full.split(' ')
  const first = canonFirst(parts[0])
  const last = parts.slice(1).join(' ')
  return { full: `${first} ${last}`.trim(), first, last }
}

export interface Candidate<T> { name: string; value: T }

/**
 * Find the best candidate for a name. Steps, in order: exact normalized name, nickname aware name, unique last name with a
 * matching first initial, unique last name when the first names share a three letter prefix.
 */
export function matchName<T>(raw: string, cands: Candidate<T>[]): T | null {
  const norm = normName(raw)
  const key = nameKey(raw)
  const keyed = cands.map(c => ({ c, norm: normName(c.name), key: nameKey(c.name) }))
  const exact = keyed.filter(k => k.norm === norm)
  if (exact.length === 1) return exact[0].c.value
  const nick = keyed.filter(k => k.key.full === key.full)
  if (nick.length === 1) return nick[0].c.value
  const lastSame = keyed.filter(k => k.key.last === key.last && key.last)
  if (lastSame.length === 1) {
    const f = lastSame[0].key.first
    if (f[0] === key.first[0]) return lastSame[0].c.value
    if (f.length >= 3 && key.first.length >= 3 && (f.startsWith(key.first.slice(0, 3)) || key.first.startsWith(f.slice(0, 3)))) return lastSame[0].c.value
  }
  if (lastSame.length > 1) {
    const byFirst = lastSame.filter(k => k.key.first === key.first || k.key.first[0] === key.first[0])
    if (byFirst.length === 1) return byFirst[0].c.value
  }
  return null
}

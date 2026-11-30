/** Device cache of the last Home boards, game summaries, and Props list (speed2-2026-11-27).
 *  localStorage, size-capped, with a written-at timestamp so cached live scores
 *  can be shown as Updating… instead of current. Sync so first paint can use it. */
const PREFIX = 'otb.last.v1.'
const MAX_BYTES = 1_400_000
const MAX_DETAILS = 6
const MAX_DETAIL_BYTES = 220_000
const MAX_RESEARCH_BYTES = 900_000
const BOARDS_TTL_MS = 6 * 60 * 60 * 1000
const DETAIL_TTL_MS = 6 * 60 * 60 * 1000
const RESEARCH_TTL_MS = 24 * 60 * 60 * 1000
const SEED_TTL_MS = 6 * 60 * 60 * 1000

export type Envelope<T> = { at: number; data: T }

const mem = new Map<string, string>()
const memStore: Storage = {
  getItem: k => mem.get(k) ?? null,
  setItem: (k, v) => { mem.set(k, v) },
  removeItem: k => { mem.delete(k) },
  clear: () => { mem.clear() },
  key: i => [...mem.keys()][i] ?? null,
  get length() { return mem.size },
} as Storage

function storage(): Storage | null {
  try { if (globalThis.localStorage) return globalThis.localStorage } catch { /* */ }
  return memStore
}

function key(kind: string) { return PREFIX + kind }

export function readEnvelope<T>(kind: string, ttlMs: number, now = Date.now()): Envelope<T> | undefined {
  const s = storage()
  if (!s) return
  let raw: string | null
  try { raw = s.getItem(key(kind)) } catch { return }
  if (!raw) return
  try {
    const env = JSON.parse(raw) as Envelope<T>
    if (!env || typeof env.at !== 'number' || env.data === undefined) return
    if (now - env.at > ttlMs) {
      try { s.removeItem(key(kind)) } catch { /* */ }
      return
    }
    return env
  } catch { return }
}

export function writeEnvelope<T>(kind: string, data: T, at = Date.now()): boolean {
  const s = storage()
  if (!s) return false
  const raw = JSON.stringify({ at, data } satisfies Envelope<T>)
  try {
    s.setItem(key(kind), raw)
    prune(s)
    return true
  } catch {
    try { prune(s, true); s.setItem(key(kind), raw); return true } catch { return false }
  }
}

function listOurKeys(s: Storage): string[] {
  const out: string[] = []
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i)
    if (k && k.startsWith(PREFIX)) out.push(k)
  }
  return out
}

function prune(s: Storage, aggressive = false) {
  const keys = listOurKeys(s)
  type Row = { k: string; at: number; n: number }
  const rows: Row[] = []
  let total = 0
  for (const k of keys) {
    let raw = ''
    try { raw = s.getItem(k) || '' } catch { continue }
    total += k.length + raw.length
    let at = 0
    try { at = (JSON.parse(raw) as Envelope<unknown>).at || 0 } catch { at = 0 }
    rows.push({ k, at, n: k.length + raw.length })
  }
  const cap = aggressive ? Math.floor(MAX_BYTES * 0.6) : MAX_BYTES
  if (total <= cap) {
    evictExtraDetails(s, rows)
    return
  }
  rows.sort((a, b) => a.at - b.at)
  for (const r of rows) {
    if (total <= cap) break
    try { s.removeItem(r.k) } catch { /* */ }
    total -= r.n
  }
  evictExtraDetails(s, rows.filter(r => {
    try { return s.getItem(r.k) != null } catch { return false }
  }))
}

function evictExtraDetails(s: Storage, rows: { k: string; at: number }[]) {
  const details = rows.filter(r => r.k.startsWith(PREFIX + 'detail:')).sort((a, b) => a.at - b.at)
  while (details.length > MAX_DETAILS) {
    const r = details.shift()
    if (!r) break
    try { s.removeItem(r.k) } catch { /* */ }
  }
}

export function boardsKey(sportsKey: string) { return 'boards:' + sportsKey }
export function detailKey(sport: string, id: string) { return 'detail:' + sport + ':' + id }
export function seedKey(sport: string, id: string) { return 'seed:' + sport + ':' + id }
export function researchKey(league: string) { return 'research:' + league }

export function getBoards<T>(sportsKey: string, now = Date.now()) {
  return readEnvelope<T>(boardsKey(sportsKey), BOARDS_TTL_MS, now)
}
export function setBoards<T>(sportsKey: string, data: T, at = Date.now()) {
  return writeEnvelope(boardsKey(sportsKey), data, at)
}

export function getDetail<T>(sport: string, id: string, now = Date.now()) {
  return readEnvelope<T>(detailKey(sport, id), DETAIL_TTL_MS, now)
}
export function setDetail<T>(sport: string, id: string, data: T, at = Date.now()) {
  // Cap a bloated live feed so one CBB game cannot blow the store.
  const slim = slimDetail(data)
  const raw = JSON.stringify(slim)
  if (raw.length > MAX_DETAIL_BYTES) {
    const tighter = slimDetail(data, 40)
    return writeEnvelope(detailKey(sport, id), tighter, at)
  }
  return writeEnvelope(detailKey(sport, id), slim, at)
}

export function getSeed<T>(sport: string, id: string, now = Date.now()) {
  return readEnvelope<T>(seedKey(sport, id), SEED_TTL_MS, now)
}
export function setSeed<T>(sport: string, id: string, data: T, at = Date.now()) {
  return writeEnvelope(seedKey(sport, id), data, at)
}

export function getResearch<T>(league: string, now = Date.now()) {
  return readEnvelope<T>(researchKey(league), RESEARCH_TTL_MS, now)
}
export function setResearch<T>(league: string, data: T, at = Date.now()) {
  const raw = JSON.stringify(data)
  if (raw.length > MAX_RESEARCH_BYTES) return false
  return writeEnvelope(researchKey(league), data, at)
}

/** Keep header + a short recent play list so we can paint a game offline without filling the store. */
function slimDetail<T>(data: T, playCap = 80): T {
  if (!data || typeof data !== 'object') return data
  const d = data as Record<string, unknown>
  const plays = Array.isArray(d.plays) ? d.plays.slice(0, playCap) : d.plays
  return { ...d, plays } as T
}

export function agoLabel(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 60) return s <= 1 ? '1s ago' : s + 's ago'
  const m = Math.round(s / 60)
  if (m < 60) return m + 'm ago'
  const h = Math.round(m / 60)
  return h + 'h ago'
}

/** Test hook: drop every otb.last.v1. key. */
export function clearLastStore() {
  const s = storage()
  if (!s) return
  for (const k of listOurKeys(s)) {
    try { s.removeItem(k) } catch { /* */ }
  }
}

export const LAST_CAPS = { MAX_BYTES, MAX_DETAILS, MAX_DETAIL_BYTES, BOARDS_TTL_MS, DETAIL_TTL_MS, RESEARCH_TTL_MS }

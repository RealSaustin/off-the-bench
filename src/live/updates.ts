/**
 * The "Latest updates" log: availability changes the watcher saw, kept in this browser (last 60, three days). Nothing pops up: a game's
 * tile gets a small "Updated" tag and its page a compact note until dismissed. A sim store marks a game's updates once its sims re ran.
 */
import { useMemo, useSyncExternalStore } from 'react'

export interface UpdateItem {
  key: string
  /** When this browser saw it (ms) */
  at: number
  sport: 'nba' | 'nfl' | 'cbb'
  kind: 'injury' | 'lineup'
  team: string
  text: string
  playerId?: string
  from?: string
  to?: string
  comment?: string
  /** Where it came from, shown beside it */
  source: string
  /** ESPN's own time stamp on the entry */
  espnAt?: string
  gameId?: string
  /** AWY @ HOME */
  matchup?: string
  /** The change moves a player in or out of a sim lineup */
  moves?: boolean
  /** The game's sims have re run with it */
  simsAt?: number
  /** Seen on the first check after the app was closed, so it happened some time in between */
  whileAway?: boolean
}

const KEY = 'offthebench.updates.v1'
const SEEN_KEY = 'offthebench.updates.seen.v1'
const MAX = 60, KEEP_MS = 3 * 86400_000
/** How long a game's tile and page show an update the user has not dismissed */
export const RECENT_MS = 12 * 3600_000
const hasWin = typeof window !== 'undefined'

let items: UpdateItem[] = load()
let seen: Set<string> = loadSeen()
const subs = new Set<() => void>()
const emit = () => { for (const f of subs) f() }
function load(): UpdateItem[] {
  if (!hasWin) return []
  try { const a = JSON.parse(window.localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a.filter((x: UpdateItem) => x && x.key && Date.now() - x.at < KEEP_MS) : [] } catch { return [] }
}
function loadSeen(): Set<string> {
  if (!hasWin) return new Set()
  try { const a = JSON.parse(window.localStorage.getItem(SEEN_KEY) || '[]'); return new Set(Array.isArray(a) ? a.filter(k => typeof k === 'string') : []) } catch { return new Set() }
}
function saveSeen() { if (hasWin) try { window.localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].filter(k => items.some(i => i.key === k)))) } catch { /* private mode */ } }
function save() { if (hasWin) try { window.localStorage.setItem(KEY, JSON.stringify(items)) } catch { /* private mode */ } }

export function subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f) } }
export const getUpdates = () => items
export const getSeen = () => seen

/** Adds updates, newest first; one already logged (same key) is skipped. Returns the ones that were new. */
export function addUpdates(list: UpdateItem[], now = Date.now()): UpdateItem[] {
  const have = new Set(items.map(i => i.key))
  const fresh = list.filter(i => !have.has(i.key))
  if (!fresh.length) return []
  items = [...fresh, ...items].filter(i => now - i.at < KEEP_MS).sort((a, b) => b.at - a.at).slice(0, MAX)
  save(); emit()
  return fresh
}

/** A sim store re ran these games with the latest lineups: their recent updates (last 15 minutes) say so */
export function markSims(sport: UpdateItem['sport'], gameIds: string[], now = Date.now()) {
  const ids = new Set(gameIds)
  const hit = items.filter(i => i.sport === sport && i.gameId && ids.has(i.gameId) && !i.simsAt && now - i.at < 15 * 60_000)
  if (!hit.length) return
  const keys = new Set(hit.map(i => i.key))
  items = items.map(i => (keys.has(i.key) ? { ...i, simsAt: now } : i))
  save(); emit()
}

/** A game's recent updates the user has not dismissed, newest first (the tile tag and the game page note) */
export function gameUpdates(list: UpdateItem[], seenKeys: Set<string>, sport: UpdateItem['sport'], gameId: string | undefined, now = Date.now()): UpdateItem[] {
  if (!gameId) return []
  return list.filter(i => i.sport === sport && i.gameId === gameId && now - i.at < RECENT_MS && !seenKeys.has(i.key))
}
/** The note on a game's page was dismissed: its updates stop showing there and on the tile (they stay in Latest updates and the Feed) */
export function dismissGame(sport: UpdateItem['sport'], gameId: string) {
  const ks = items.filter(i => i.sport === sport && i.gameId === gameId).map(i => i.key)
  if (!ks.length) return
  seen = new Set([...seen, ...ks]); saveSeen(); emit()
}

export const clockText = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })

export function useUpdates(): UpdateItem[] { return useSyncExternalStore(subscribe, getUpdates, getUpdates) }
export function useGameUpdates(sport: UpdateItem['sport'], gameId: string | undefined): UpdateItem[] {
  const list = useUpdates()
  const seenKeys = useSyncExternalStore(subscribe, getSeen, getSeen)
  return useMemo(() => gameUpdates(list, seenKeys, sport, gameId), [list, seenKeys, sport, gameId])
}

/** For tests */
export function resetUpdates() { items = []; seen = new Set(); emit() }

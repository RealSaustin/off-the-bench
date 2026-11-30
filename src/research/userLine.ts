import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { americanToProb } from '../lib/odds'
import { expectedValue, outcome } from '../lib/ev'

/**
 * Lines the user typed in from their own sportsbook app, kept in this browser per sport, player and market.
 * Nothing leaves the device. Odds default to -110 when none was entered.
 */
export interface UserLine { line: number; odds?: number; at: number }
export const DEFAULT_ODDS = -110
const KEY = 'offthebench.userlines.v1'
let lineTick = 0
const MAX = 400
const TTL_MS = 10 * 24 * 3600_000

export const userLineKey = (sport: string, playerId: string, market: string) => `${sport}|${playerId}|${market}`

type Store = Record<string, UserLine>
function read(): Store {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || '{}') as Store
    return raw && typeof raw === 'object' ? raw : {}
  } catch { return {} }
}
function write(s: Store) {
  try { window.localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* private mode: lasts for this page only */ }
}

/** Drops entries older than the TTL and keeps the newest MAX, so the store never grows without bound */
export function prune(s: Store, now = Date.now()): Store {
  const live = Object.entries(s).filter(([, v]) => v && Number.isFinite(v.line) && now - (v.at ?? 0) < TTL_MS)
  live.sort((a, b) => b[1].at - a[1].at)
  return Object.fromEntries(live.slice(0, MAX))
}

export function getUserLine(key: string): UserLine | undefined { return read()[key] }
export function saveUserLine(key: string, v: { line: number; odds?: number } | null, now = Date.now()) {
  const s = read()
  if (v === null) delete s[key]
  else s[key] = { line: v.line, ...(v.odds !== undefined ? { odds: v.odds } : {}), at: now }
  write(prune(s, now))
  lineTick++
  window.dispatchEvent(new CustomEvent('otb-userline', { detail: key }))
}

/** Parses an American price as typed: "-110", "110", "+105", "EVEN". Returns undefined for anything that is not a valid price. */
export function parseAmerican(text: string): number | undefined {
  const t = text.trim().toLowerCase()
  if (!t) return undefined
  if (t === 'even' || t === 'ev') return 100
  const n = Number(t.replace(/^\+/, ''))
  if (!Number.isFinite(n) || !Number.isInteger(n)) return undefined
  if (Math.abs(n) < 100) return undefined
  return n
}
export const fmtAmericanText = (o: number) => (o > 0 ? `+${o}` : String(o))

/** A line as typed: any number at or above zero, rounded to a tenth */
export function parseLine(text: string): number | undefined {
  const v = Number.parseFloat(text.replace(',', '.'))
  return Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : undefined
}

/** Model EV per $1 and the break even at the user's price, for one side with pushes refunded */
export function evAt(win: number, push: number, odds: number): { ev: number; breakEven: number } {
  return { ev: expectedValue(outcome(win, push), odds), breakEven: americanToProb(odds) }
}

/**
 * The line for one player and market: a line from the URL wins, then the one saved in this browser, then the default.
 * Setting a line or a price saves it; reset forgets both.
 */
export function useUserLine(key: string, fallback: number, urlLine?: number | null) {
  const [saved, setSaved] = useState<UserLine | undefined>(() => getUserLine(key))
  useEffect(() => {
    setSaved(getUserLine(key))
    const on = (e: Event) => { if ((e as CustomEvent).detail === key) setSaved(getUserLine(key)) }
    window.addEventListener('otb-userline', on)
    return () => window.removeEventListener('otb-userline', on)
  }, [key])
  const line = urlLine ?? saved?.line ?? fallback
  const custom = (urlLine !== null && urlLine !== undefined && urlLine !== fallback) || saved !== undefined
  const odds = saved?.odds ?? DEFAULT_ODDS
  const setLine = useCallback((v: number) => { const cur = getUserLine(key); saveUserLine(key, { line: Math.max(0, Math.round(v * 10) / 10), odds: cur?.odds }) }, [key])
  const setOdds = useCallback((o: number | undefined) => { const cur = getUserLine(key); saveUserLine(key, { line: cur?.line ?? line, odds: o }) }, [key, line])
  const reset = useCallback(() => saveUserLine(key, null), [key])
  return { line, odds, oddsSet: saved?.odds !== undefined, custom, setLine, setOdds, reset }
}

/** Increments whenever any saved line changes, so a ranked list can recompute. */
export function useUserLineTick(): number {
  return useSyncExternalStore(
    on => { window.addEventListener('otb-userline', on); return () => window.removeEventListener('otb-userline', on) },
    () => lineTick,
    () => 0,
  )
}

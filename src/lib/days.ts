/**
 * Slate days. A day is a calendar date in America/Denver (the owner's time zone). A finished day drops off on its own:
 * the default day is today or the next day that still has a game to play, never a completed past day.
 */
export const SLATE_TZ = 'America/Denver'
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: SLATE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })

/** YYYY-MM-DD in Denver */
export const dayKeyOf = (t: string | number | Date): string => fmt.format(new Date(t))
export const todayKey = (now = Date.now()) => dayKeyOf(now)
export function addDayKey(key: string, n: number): string {
  const d = new Date(`${key}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
/** "Today", "Tomorrow", or "Sat" plus the date, for a Denver day key */
export function dayName(key: string, now = Date.now()): string {
  const t = todayKey(now)
  if (key === t) return 'Today'
  if (key === addDayKey(t, 1)) return 'Tomorrow'
  return new Date(`${key}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
}
export const dayDate = (key: string) => new Date(`${key}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })

export type GameState = 'pre' | 'in' | 'post' | undefined
/**
 * A game is over when ESPN says so. Without a live state it is treated as over once its start plus a typical game length has passed
 * (3.5 hours for the NBA, 4.5 for the NFL), so a stale build still drops yesterday.
 */
export function isFinished(start: string, state: GameState, now: number, lengthMs: number): boolean {
  if (state === 'post') return true
  if (state === 'in') return false
  // ESPN still says 'pre' long after the start only when a game was postponed or the data is stale; the clock decides then
  return Date.parse(start) + lengthMs < now
}
export const NBA_GAME_MS = 3.5 * 3600_000
export const NFL_GAME_MS = 4.5 * 3600_000

export interface DayOption { key: string; name: string; date: string; games: number; left: number }

/** Days from today on that still have a game to play, in order. */
export function openDays<T>(items: T[], startOf: (t: T) => string, done: (t: T) => boolean, now = Date.now()): DayOption[] {
  const t = todayKey(now)
  const by = new Map<string, { games: number; left: number }>()
  for (const it of items) {
    const k = dayKeyOf(startOf(it))
    if (k < t) continue
    const e = by.get(k) ?? { games: 0, left: 0 }
    e.games++
    if (!done(it)) e.left++
    by.set(k, e)
  }
  return [...by.entries()].filter(([, e]) => e.left > 0).sort(([a], [b]) => a.localeCompare(b)).map(([key, e]) => ({ key, name: dayName(key, now), date: dayDate(key), ...e }))
}

/** The chosen day when it is still open, otherwise the first open day, otherwise null. */
export function pickDay(days: DayOption[], chosen: string | null | undefined): string | null {
  if (chosen && days.some(d => d.key === chosen)) return chosen
  return days[0]?.key ?? null
}

/** Whether a game's day is after today, so its lines, injuries and rotation can still move */
export const isFutureDay = (start: string, now = Date.now()) => dayKeyOf(start) > todayKey(now)
/** "Today", "Tomorrow", or "Sun, Nov 8" for a game time, for card headers */
export function cardDay(t: string, now = Date.now()): string {
  const k = dayKeyOf(t), n = dayName(k, now)
  return n === 'Today' || n === 'Tomorrow' ? n : dayDate(k)
}

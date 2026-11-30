import { useSyncExternalStore } from 'react'
import { SPORTS, type Sport } from './espn'
import { favLeagues, onFavLeaguesChange } from './favorites'

const KEY = 'otb:sport-order:v1'
let cachedRead: Sport[] | null | undefined
/** Stable snapshot for useSyncExternalStore. A new array on every getSnapshot would crash the Scores tab. */
let snapshot: Sport[] = SPORTS
const subs = new Set<() => void>()

function same(a: Sport[], b: Sport[]) {
  return a.length === b.length && a.every((s, i) => s === b[i])
}

function sanitize(raw: unknown): Sport[] | null {
  if (!Array.isArray(raw)) return null
  const list = raw.filter((s): s is Sport => SPORTS.includes(s as Sport))
  if (!list.length) return null
  return [...list, ...SPORTS.filter(s => !list.includes(s))]
}

function read(): Sport[] | null {
  if (cachedRead !== undefined) return cachedRead
  try { cachedRead = sanitize(JSON.parse(localStorage.getItem(KEY) || 'null')) } catch { cachedRead = null }
  return cachedRead
}

function emit() { subs.forEach(f => f()) }

function write(next: Sport[] | null) {
  cachedRead = next && sanitize(next)
  try {
    if (cachedRead) localStorage.setItem(KEY, JSON.stringify(cachedRead))
    else localStorage.removeItem(KEY)
  } catch { /* private mode */ }
  refreshSnapshot()
  emit()
}

function refreshSnapshot() {
  let next: Sport[]
  try { next = read() ?? defaultSportOrder() } catch { next = [...SPORTS] }
  if (!Array.isArray(next) || !next.length) next = [...SPORTS]
  next = sanitize(next) ?? [...SPORTS]
  if (!same(snapshot, next)) snapshot = next
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', e => {
    if (e.key === KEY || e.key === 'otb:fav-leagues:v1') {
      cachedRead = undefined
      refreshSnapshot()
      emit()
    }
  })
}

onFavLeaguesChange(() => {
  refreshSnapshot()
  emit()
})

/** Favorite leagues first (in league order), then the rest. Used when the user has not saved a custom order. */
export function defaultSportOrder(): Sport[] {
  try {
    const favs = favLeagues()
    const lead = Array.isArray(favs) ? favs.filter((s): s is Sport => SPORTS.includes(s)) : []
    return [...lead, ...SPORTS.filter(s => !lead.includes(s))]
  } catch {
    return [...SPORTS]
  }
}

export function sportOrder(): Sport[] {
  refreshSnapshot()
  return snapshot
}

export function setSportOrder(list: Sport[]) { write(sanitize(list) ?? defaultSportOrder()) }

export function resetSportOrder() { write(null) }

export function moveSport(sport: Sport, dir: -1 | 1): Sport[] {
  const cur = [...sportOrder()]
  const i = cur.indexOf(sport)
  const j = i + dir
  if (i < 0 || j < 0 || j >= cur.length) return sportOrder()
  ;[cur[i], cur[j]] = [cur[j], cur[i]]
  setSportOrder(cur)
  return sportOrder()
}

export function useSportOrder(): Sport[] {
  return useSyncExternalStore(cb => { subs.add(cb); return () => { subs.delete(cb) } }, sportOrder, () => SPORTS)
}

/** Test hook */
export function resetSportOrderCache() { cachedRead = undefined; snapshot = SPORTS; refreshSnapshot() }

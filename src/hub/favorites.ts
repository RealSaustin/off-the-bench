import { useSyncExternalStore } from 'react'
import { isCollege, SPORTS, type HubGame, type Side, type Sport } from './espn'

/** Starred teams, kept on this device only. Key is sport:teamId (falls back to the abbreviation). */
const KEY = 'otb:favorites:v1'
export interface FavTeam { sport: Sport; id: string; abbr: string; name: string; logo?: string }
const key = (sport: Sport, s: Pick<Side, 'id' | 'abbr'>) => `${sport}:${s.id || s.abbr}`

let cache: Record<string, FavTeam> | null = null
const subs = new Set<() => void>()
function read(): Record<string, FavTeam> {
  if (cache) return cache
  try { cache = JSON.parse(localStorage.getItem(KEY) || '{}') || {} } catch { cache = {} }
  return cache!
}
function write(next: Record<string, FavTeam>) {
  cache = next
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode */ }
  subs.forEach(f => f())
}
if (typeof window !== 'undefined') window.addEventListener('storage', e => { if (e.key === KEY) { cache = null; subs.forEach(f => f()) } })

export const favList = () => Object.values(read())
/** Called after every star or unstar (push alerts re-sync the followed teams) */
export const onFavsChange = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
/** True if this side is starred. Matches sport+id or sport+abbr so a saved id still hits a tile that only has an abbreviation, and the other way around. */
export function isFav(sport: Sport, s: Pick<Side, 'id' | 'abbr'>) {
  const cur = read()
  if (cur[key(sport, s)]) return true
  if (s.id && s.abbr && (cur[`${sport}:${s.id}`] || cur[`${sport}:${s.abbr}`])) return true
  return Object.values(cur).some(t => t.sport === sport && ((s.id && t.id === s.id) || (s.abbr && (t.abbr === s.abbr || t.id === s.abbr))))
}
export function toggleFav(sport: Sport, s: Pick<Side, 'id' | 'abbr' | 'name' | 'logo'>) {
  const k = key(sport, s), cur = { ...read() }
  // Unstar also drops a row saved under the other key (id vs abbr) so a toggle always clears the team
  if (isFav(sport, s)) {
    delete cur[k]
    if (s.id) delete cur[`${sport}:${s.id}`]
    if (s.abbr) delete cur[`${sport}:${s.abbr}`]
    for (const [rk, t] of Object.entries(cur)) {
      if (t.sport === sport && ((s.id && t.id === s.id) || (s.abbr && (t.abbr === s.abbr || t.id === s.abbr)))) delete cur[rk]
    }
  } else {
    cur[k] = { sport, id: s.id || s.abbr, abbr: s.abbr, name: s.name, logo: s.logo }
  }
  write(cur)
}
/** Account sync: replace the whole starred set (one change event) */
export function replaceFavs(list: FavTeam[]) { const next: Record<string, FavTeam> = {}; for (const t of list) next[`${t.sport}:${t.id || t.abbr}`] = t; write(next) }
export const favGame = (g: HubGame) => isFav(g.sport, g.home) || isFav(g.sport, g.away)
/** Favorites first, everything else keeps its order */
export const favFirst = (games: HubGame[]) => { const f = games.filter(favGame); return f.length ? [...f, ...games.filter(g => !favGame(g))] : games }
const stateRank = (s: HubGame['state']) => s === 'in' ? 0 : s === 'pre' ? 1 : 2
/** Favorite games for the Scores "Your teams" row: live, then upcoming, then final, by start time. */
export function pinFavGames(games: HubGame[]) {
  return games.filter(favGame).sort((a, b) => stateRank(a.state) - stateRank(b.state) || a.start.localeCompare(b.start))
}


const idOf = (v: string | number | undefined) => (v == null || v === '' ? '' : String(v))
const abbrOf = (v: string | undefined) => (v ?? '').trim().toUpperCase()
/** True when this side of a game is the starred team. Same sport matches id or abbreviation; college teams also match across CFB and CBB when the ESPN id or abbreviation is the same school. NBA and NFL stay in their own league so UTAH the Jazz is not Utah the Utes. */
export function favMatchesGame(f: FavTeam, g: HubGame) {
  const id = idOf(f.id)
  const abbr = abbrOf(f.abbr)
  const hit = (s: { id: string; abbr: string }) => !!(id && idOf(s.id) === id) || !!(abbr && abbrOf(s.abbr) === abbr)
  if (g.sport === f.sport) return hit(g.home) || hit(g.away)
  if (!isCollege(f.sport) || !isCollege(g.sport)) return false
  return hit(g.home) || hit(g.away)
}
const todayOf = (iso: string, now: number) => new Date(iso).toDateString() === new Date(now).toDateString()
const ownFirst = (f: FavTeam) => (a: HubGame, b: HubGame) => Number(b.sport === f.sport) - Number(a.sport === f.sport) || a.start.localeCompare(b.start)
/**
 * The game a Home favorite chip should show: a live game for that school (own sport first),
 * otherwise that sport's next game, an upcoming college game today in the other college sport,
 * or that sport's final today. Another sport's final is left alone so a CBB-only BYU chip
 * does not also read Final when only the football game is over.
 */
export function gameForFav(f: FavTeam, games: HubGame[], now = Date.now()): HubGame | undefined {
  const cands = games.filter(g => favMatchesGame(f, g))
  if (!cands.length) return undefined
  const live = cands.filter(g => g.state === 'in').sort(ownFirst(f))
  if (live[0]) return live[0]
  const pre = cands.filter(g => g.state === 'pre').sort(ownFirst(f))
  const ownPre = pre.filter(g => g.sport === f.sport)
  if (ownPre[0]) return ownPre[0]
  const otherPreToday = pre.filter(g => g.sport !== f.sport && todayOf(g.start, now))
  if (otherPreToday[0]) return otherPreToday[0]
  const ownPostToday = cands.filter(g => g.sport === f.sport && g.state === 'post' && todayOf(g.start, now))
  return ownPostToday.sort(ownFirst(f))[0]
}
/** Two college favorites are the same school in different sports (the two BYU chips). */
export function sameCollegeSchool(a: FavTeam, b: FavTeam) {
  if (a === b) return false
  if (!isCollege(a.sport) || !isCollege(b.sport) || a.sport === b.sport) return false
  const id = idOf(a.id) && idOf(a.id) === idOf(b.id)
  const abbr = abbrOf(a.abbr) && abbrOf(a.abbr) === abbrOf(b.abbr)
  return !!(id || abbr)
}
/** Show a small CFB/CBB tag when two starred teams are the same school, or when the chip is showing the other college sport's game. */
export function favNeedsSportTag(f: FavTeam, favs: FavTeam[], g?: HubGame) {
  if (g && g.sport !== f.sport) return true
  return favs.some(o => sameCollegeSchool(f, o))
}

/** Re-renders when the starred set changes; returns a version number to key memos on */
export function useFavs() {
  return useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb) }, () => read(), () => read())
}


/** Starred leagues, kept on this device with the same localStorage pattern as teams. An empty list means every league. */
const LEAGUE_KEY = 'otb:fav-leagues:v1'
let leagueCache: Sport[] | null = null
const leagueSubs = new Set<() => void>()
function readLeagues(): Sport[] {
  if (leagueCache) return leagueCache
  try {
    const raw = JSON.parse(localStorage.getItem(LEAGUE_KEY) || '[]')
    leagueCache = Array.isArray(raw) ? raw.filter((s: unknown): s is Sport => SPORTS.includes(s as Sport)) : []
  } catch { leagueCache = [] }
  return leagueCache!
}
function writeLeagues(next: Sport[]) {
  const uniq = SPORTS.filter(s => next.includes(s))
  // All four, or none, both mean the default: every league
  leagueCache = uniq.length === SPORTS.length ? [] : uniq
  try { localStorage.setItem(LEAGUE_KEY, JSON.stringify(leagueCache)) } catch { /* private mode */ }
  leagueSubs.forEach(f => f())
}
if (typeof window !== 'undefined') window.addEventListener('storage', e => { if (e.key === LEAGUE_KEY) { leagueCache = null; leagueSubs.forEach(f => f()) } })

/** Leagues used for Top games. With none stored, every league is included. */
export function favLeagues(): Sport[] {
  const stored = readLeagues()
  return stored.length ? stored : [...SPORTS]
}
export function isFavLeague(sport: Sport) {
  return favLeagues().includes(sport)
}
export function toggleFavLeague(sport: Sport) {
  const cur = favLeagues()
  const next = cur.includes(sport) ? cur.filter(s => s !== sport) : [...cur, sport]
  writeLeagues(next)
}
export function replaceFavLeagues(list: Sport[]) { writeLeagues(list) }
export const onFavLeaguesChange = (f: () => void) => { leagueSubs.add(f); return () => { leagueSubs.delete(f) } }
export function useFavLeagues() {
  return useSyncExternalStore(cb => { leagueSubs.add(cb); return () => leagueSubs.delete(cb) }, () => readLeagues(), () => readLeagues() as Sport[])
}

/**
 * Team and player lookup for Ranked props, Research, Trends and Scores.
 * Matches against ESPN team metadata (abbreviation, location, nickname, full name)
 * plus a few well-known short nicknames ESPN does not store (Bucs, Pats, Niners…).
 * Queries are case- and accent-insensitive partials.
 */
import baked from './teams.json'

export type TeamSport = 'nba' | 'nfl' | 'cbb' | 'cfb'

export interface TeamMeta {
  id?: string
  abbr: string
  name: string
  short?: string
  nick?: string
  city?: string
  logo?: string
}

/** Official-ish short nicks that ESPN's display/short names do not include. */
const ALIASES: Record<string, Partial<Record<TeamSport, string[]>>> = {
  TB: { nfl: ['Bucs'] },
  NE: { nfl: ['Pats'] },
  SF: { nfl: ['Niners', '49ers'] },
  JAX: { nfl: ['Jags'] },
  MIN: { nfl: ['Vikes'], nba: ['Wolves', 'T-Wolves'] },
  MIA: { nfl: ['Fins', 'Phins'] },
  ARI: { nfl: ['Cards'] },
  LAC: { nfl: ['Bolts'] },
  PHI: { nba: ['Sixers', '76ers'] },
  DAL: { nba: ['Mavs'] },
  GSW: { nba: ['Dubs', 'Warriors'] },
  GS: { nba: ['Dubs', 'Warriors'] },
  NOP: { nba: ['Pels'] },
  NO: { nba: ['Pels'] },
  SAS: { nba: ['Spurs'] },
  SA: { nba: ['Spurs'] },
  CLE: { nba: ['Cavs'] },
  POR: { nba: ['Blazers'] },
  MEM: { nba: ['Grizz'] },
  WAS: { nba: ['Wiz'] },
  WSH: { nba: ['Wiz'] },
  NYK: { nba: ['Knicks'] },
  BKN: { nba: ['Nets'] },
  ALA: { cfb: ['Bama'] },
}

const DATA = baked as unknown as { nba: TeamMeta[]; nfl: TeamMeta[]; cbb: TeamMeta[]; cfb: TeamMeta[] }

const INDEX: Record<TeamSport, Map<string, TeamMeta>> = {
  nba: indexOf(DATA.nba),
  nfl: indexOf(DATA.nfl),
  cbb: indexOf(DATA.cbb),
  cfb: indexOf(DATA.cfb),
}

const BY_ID: Record<TeamSport, Map<string, TeamMeta>> = {
  nba: indexById(DATA.nba),
  nfl: indexById(DATA.nfl),
  cbb: indexById(DATA.cbb),
  cfb: indexById(DATA.cfb),
}

function indexOf(list: TeamMeta[]): Map<string, TeamMeta> {
  const m = new Map<string, TeamMeta>()
  for (const t of list ?? []) if (t?.abbr) m.set(t.abbr.toUpperCase(), t)
  return m
}

function indexById(list: TeamMeta[]): Map<string, TeamMeta> {
  const m = new Map<string, TeamMeta>()
  for (const t of list ?? []) if (t?.id) m.set(String(t.id), t)
  return m
}

export function sportOf(label: string | undefined | null): TeamSport {
  const s = (label ?? '').trim().toLowerCase()
  if (s === 'nfl') return 'nfl'
  if (s === 'cfb' || s === 'college football' || s === 'ncaaf') return 'cfb'
  if (s === 'cbb' || s === 'college basketball' || s === 'ncaab' || s.includes('college')) return 'cbb'
  return 'nba'
}

export function teamByAbbrSport(abbr: string | undefined | null, sport: TeamSport): TeamMeta | undefined {
  if (!abbr) return undefined
  return INDEX[sport].get(abbr.toUpperCase())
}

export function teamByIdSport(id: string | undefined | null, sport: TeamSport): TeamMeta | undefined {
  if (!id) return undefined
  return BY_ID[sport].get(String(id))
}

export function teamsFor(sport: TeamSport): TeamMeta[] {
  return DATA[sport] ?? []
}

/** Lower case, accents stripped. Keeps spaces and digits so "tampa bay" and "76ers" still match. */
const FOLD = new Map<string, string>()
export function foldQuery(raw: string): string {
  let v = FOLD.get(raw)
  if (v === undefined) {
    v = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
    // names and team terms repeat on every keystroke; the cache stays small (one entry per distinct string)
    if (FOLD.size > 50_000) FOLD.clear()
    FOLD.set(raw, v)
  }
  return v
}

function aliases(abbr: string, sport: TeamSport): string[] {
  const row = ALIASES[abbr.toUpperCase()]
  return (row?.[sport] ?? []).slice()
}

/** Searchable strings for one team: abbr, full name, short/nick, city, location, aliases. */
export function teamTerms(t: TeamMeta, sport?: TeamSport): string[] {
  const out: string[] = []
  const add = (s?: string) => { if (s && s.trim()) out.push(s.trim()) }
  add(t.abbr)
  add(t.name)
  add(t.short)
  add(t.nick)
  add(t.city)
  const nick = t.short || t.nick
  if (t.name && nick) {
    const esc = nick.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const ended = t.name.replace(new RegExp('\\s*' + esc + '\\s*$', 'i'), '').trim()
    const started = t.name.replace(new RegExp('^\\s*' + esc + '\\s*', 'i'), '').trim()
    if (ended && ended.toLowerCase() !== t.name.toLowerCase()) add(ended)
    if (started && started.toLowerCase() !== t.name.toLowerCase()) add(started)
  }
  if (sport && t.abbr) for (const a of aliases(t.abbr, sport)) add(a)
  return out
}

/** Folded search terms per team object, built once */
const TERMS = new WeakMap<TeamMeta, Map<string, string[]>>()
function foldedTerms(team: TeamMeta, sport?: TeamSport): string[] {
  let m = TERMS.get(team)
  if (!m) { m = new Map(); TERMS.set(team, m) }
  const k = sport ?? ''
  let v = m.get(k)
  if (!v) { v = teamTerms(team, sport).map(foldQuery); m.set(k, v) }
  return v
}

export function teamMatches(query: string, team: TeamMeta, sport?: TeamSport): boolean {
  const q = foldQuery(query)
  if (!q) return true
  return foldedTerms(team, sport).some(t => t.includes(q))
}

/** Per query and sport: which known team abbreviations match, so each player row is one lookup */
let ABBR_HITS: { q: string; sport: TeamSport; hits: Map<string, boolean> } | null = null
export function lookupAndMatch(query: string, abbr: string | undefined, sport: TeamSport, fallback?: Partial<TeamMeta>): boolean {
  if (abbr && !fallback) {
    if (!ABBR_HITS || ABBR_HITS.q !== query || ABBR_HITS.sport !== sport) ABBR_HITS = { q: query, sport, hits: new Map() }
    const c = ABBR_HITS.hits.get(abbr)
    if (c !== undefined) return c
    const known = teamByAbbrSport(abbr, sport)
    const v = known ? teamMatches(query, known, sport) : foldQuery(abbr).includes(foldQuery(query))
    ABBR_HITS.hits.set(abbr, v)
    return v
  }
  const t = (abbr && teamByAbbrSport(abbr, sport)) || (fallback?.abbr || fallback?.name ? { abbr: abbr ?? fallback?.abbr ?? '', name: fallback?.name ?? '', short: fallback?.short, nick: fallback?.nick, city: fallback?.city } : undefined)
  if (!t) return !!(abbr && foldQuery(abbr).includes(foldQuery(query)))
  return teamMatches(query, t, sport)
}

/** True when the query hits the player's name, his team, or the opponent's team. */
export function matchesPlayerOrTeam(
  query: string,
  player: { name: string; team: string; opp?: string },
  sport: TeamSport,
  fallback?: { team?: Partial<TeamMeta>; opp?: Partial<TeamMeta> },
): boolean {
  const q = foldQuery(query)
  if (!q) return true
  if (foldQuery(player.name).includes(q)) return true
  if (lookupAndMatch(query, player.team, sport, fallback?.team)) return true
  if (player.opp && lookupAndMatch(query, player.opp, sport, fallback?.opp)) return true
  return false
}

/** Option label for a team filter: "Tampa Bay Buccaneers (TB)". */
export function teamOptionLabel(abbr: string, sport: TeamSport): string {
  const t = teamByAbbrSport(abbr, sport)
  return t?.name ? `${t.name} (${t.abbr})` : abbr
}

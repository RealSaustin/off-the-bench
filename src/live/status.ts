/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Player availability watching, the pure part: reading ESPN's injury report and team rosters into one map per sport, comparing two
 * reads, the words for a change, and how often to ask. Nothing here touches the network or the page, so all of it is tested directly.
 *
 * A status only ever comes from ESPN. A player missing from the report counts as available only when the read covered his team.
 */
import { espnInjuryComment, isOutStatus } from '../lib/status'

export type WatchSport = 'nba' | 'nfl'
export interface StatusRow {
  id: string
  name: string
  /** J. Brunson */
  short: string
  /** ESPN team abbreviation */
  team: string
  /** Our canonical word: Out, Doubtful, Questionable, Probable, Day-To-Day, Injured Reserve, Suspended, PUP, Active */
  status: string
  comment?: string
  /** When ESPN last changed the entry (its own stamp) */
  date?: string
  pos?: string
}
export type StatusMap = Record<string, StatusRow>
export interface StatusRead { rows: StatusMap; /** Teams this read speaks for: missing players on these teams are available */ teams: string[] }

/** ESPN's wording folded to one word per level. Unknown words are kept as ESPN wrote them. */
export function statusLabel(raw: string | undefined | null): string {
  const s = String(raw ?? '').trim()
  if (!s) return 'Active'
  if (/suspen|\bsusp\b/i.test(s)) return 'Suspended'
  if (/^injured reserve|^ir\b/i.test(s)) return 'Injured Reserve'
  if (/\bpup\b|physically unable/i.test(s)) return 'PUP'
  if (/^out\b/i.test(s)) return 'Out'
  if (/^doubtful/i.test(s)) return 'Doubtful'
  if (/^questionable/i.test(s)) return 'Questionable'
  if (/^probable/i.test(s)) return 'Probable'
  if (/^day[- ]to[- ]day/i.test(s)) return 'Day-To-Day'
  if (/^active/i.test(s)) return 'Active'
  return s
}
/** How serious a status is, for "ruled out" versus "upgraded" words: higher sits more */
export function severity(label: string): number {
  if (label === 'Active') return 0
  if (label === 'Probable') return 1
  if (label === 'Day-To-Day' || label === 'Questionable') return 2
  if (label === 'Doubtful') return 3
  if (isOutStatus(label) || label === 'Out') return 4
  return 2
}
export const sits = (label: string) => severity(label) >= 3

const idFromLinks = (links: any): string | undefined => {
  for (const l of links ?? []) { const m = /\/id\/(\d+)/.exec(String(l?.href ?? '')); if (m) return m[1] }
  return undefined
}
const shortOf = (a: any) => String(a?.shortName || a?.displayName || '')

/** ESPN's league injury report (`.../injuries`). Every team is covered: a team with nobody listed has nobody hurt. */
export function parseInjuryReport(json: any): StatusRead {
  const rows: StatusMap = {}
  const teams = new Set<string>()
  for (const t of json?.injuries ?? []) {
    for (const i of t.injuries ?? []) {
      const a = i.athlete ?? {}
      const id = String(a.id ?? idFromLinks(a.links) ?? '')
      const team = String(a.team?.abbreviation ?? '')
      if (team) teams.add(team)
      if (!id || !team) continue
      // Active rows stay: they say ESPN cleared the player (an NFL report keeps them a while), which equals not listed for a change
      rows[id] = { id, name: String(a.displayName ?? ''), short: shortOf(a), team, status: statusLabel(i.status), comment: espnInjuryComment(i), date: i.date ? String(i.date) : undefined, pos: a.position?.abbreviation }
    }
  }
  return { rows, teams: [...teams] }
}

/** One team's roster (`.../teams/{id}/roster`): each athlete carries `injuries: [{status, date}]`. Covers that team only. */
export function parseRoster(json: any, team: string): StatusRead {
  const rows: StatusMap = {}
  const list: any[] = Array.isArray(json?.athletes) ? json.athletes.flatMap((g: any) => (Array.isArray(g?.items) ? g.items : [g])) : []
  for (const a of list) {
    const inj = a?.injuries?.[0]
    if (!a?.id || !inj) continue
    rows[String(a.id)] = { id: String(a.id), name: String(a.displayName ?? ''), short: shortOf(a), team, status: statusLabel(inj.status), date: inj.date ? String(inj.date) : undefined, pos: a.position?.abbreviation }
  }
  return { rows, teams: [team] }
}

export interface StatusChange { id: string; name: string; short: string; team: string; from: string; to: string; comment?: string; date?: string }

/**
 * What moved between two reads. Only teams the new read covers are compared, so a partial read (one roster) never clears anyone else.
 * `drops: false` (a game page's short list) adds and changes entries but never takes anyone off.
 * New on the report means from Active; dropped from it means back to Active.
 */
export function diffStatuses(prev: StatusMap, next: StatusRead, o: { drops?: boolean } = {}): StatusChange[] {
  const covered = new Set(o.drops === false ? [] : next.teams)
  const out: StatusChange[] = []
  const ids = new Set([...Object.keys(prev).filter(id => covered.has(prev[id].team)), ...Object.keys(next.rows)])
  for (const id of ids) {
    const a = prev[id], b = next.rows[id]
    const from = a?.status ?? 'Active', to = b?.status ?? 'Active'
    if (from === to) continue
    // An older copy of the same entry (two ESPN caches a few seconds apart) is not a change
    if (a?.date && b?.date && Date.parse(b.date) < Date.parse(a.date)) continue
    const r = b ?? a!
    out.push({ id, name: r.name, short: r.short, team: r.team, from, to, comment: b?.comment, date: b?.date })
  }
  return out.sort((x, y) => severity(y.to) - severity(x.to) || x.team.localeCompare(y.team) || x.name.localeCompare(y.name))
}

/** The map after a read: the covered teams' rows replaced, everyone else kept */
export function mergeStatuses(prev: StatusMap, next: StatusRead, o: { drops?: boolean } = {}): StatusMap {
  const covered = new Set(o.drops === false ? [] : next.teams)
  const out: StatusMap = {}
  for (const [id, r] of Object.entries(prev)) if (!covered.has(r.team)) out[id] = r
  for (const [id, r] of Object.entries(next.rows)) { const a = out[id]; if (!(a?.date && r.date && Date.parse(r.date) < Date.parse(a.date))) out[id] = r }
  return out
}

/** "ruled Out", "upgraded to Probable", "off the injury report" */
export function changeVerb(c: Pick<StatusChange, 'from' | 'to'>): string {
  if (c.to === 'Active') return c.from === 'Active' ? 'active' : 'off the injury report, available'
  if (c.to === 'Out') return 'ruled Out'
  if (c.to === 'Injured Reserve') return 'placed on Injured Reserve'
  if (c.to === 'Suspended') return 'suspended'
  if (c.from === 'Active') return `listed ${c.to}`
  return severity(c.to) > severity(c.from) ? `downgraded to ${c.to}` : severity(c.to) < severity(c.from) ? `upgraded to ${c.to}` : `now ${c.to}`
}
export const changeText = (c: StatusChange) => `${c.short || c.name} ${changeVerb(c)}`
/** True when the change moves a player in or out of a sim lineup (doubtful and worse sit) */
export const movesLineup = (c: Pick<StatusChange, 'from' | 'to'>) => sits(c.from) !== sits(c.to)

/** Starters newly posted or changed since the last read, per team */
export function diffStarters(prev: Record<string, string[]> | undefined, next: Record<string, string[]>): { team: string; ids: string[]; first: boolean }[] {
  const out: { team: string; ids: string[]; first: boolean }[] = []
  for (const [team, ids] of Object.entries(next)) {
    if (ids.length < 5) continue
    const was = prev?.[team]
    if (was && was.slice().sort().join() === ids.slice().sort().join()) continue
    out.push({ team, ids, first: !was })
  }
  return out
}

export interface WatchGame { id: string; start: string; state: 'pre' | 'in' | 'post'; home: string; away: string; homeId?: string; awayId?: string; label: string }
export const WINDOW_MS = 90 * 60_000
/** Tip within 90 minutes, or past tip but not started yet (a delay) */
export const inWindow = (g: WatchGame, now: number) => { const d = Date.parse(g.start) - now; return g.state === 'pre' && d <= WINDOW_MS && d > -45 * 60_000 }
/** A game today: in progress, or tipping within 16 hours */
export const onToday = (g: WatchGame, now: number) => g.state === 'in' || (g.state === 'pre' && Date.parse(g.start) - now < 16 * 3600_000 && Date.parse(g.start) - now > -3 * 3600_000)

/**
 * How long to wait before the next availability check. Hidden tab: null (stop; check again on return).
 * NBA report (54 KB): 30 s inside 90 minutes of a tip, 60 s on a game day, 5 minutes otherwise.
 * NFL report (360 KB compressed, 9 MB of JSON): 3 minutes on a game day, 15 otherwise; the teams inside 90 minutes of kickoff are read
 * from their rosters (27 KB each) every 60 s instead (see `rosterDelay`).
 * Each failure in a row doubles the wait, up to 10 minutes.
 */
export function reportDelay(o: { sport: WatchSport; games: WatchGame[]; now: number; failures: number; hidden: boolean }): number | null {
  if (o.hidden) return null
  const win = o.games.some(g => inWindow(g, o.now)), today = o.games.some(g => onToday(g, o.now))
  const base = o.sport === 'nba' ? (win ? 30_000 : today ? 60_000 : 300_000) : today || win ? 180_000 : 900_000
  return backoff(base, o.failures)
}
export const rosterDelay = (failures: number) => backoff(60_000, failures)
export const backoff = (base: number, failures: number) => Math.min(base * 2 ** Math.min(Math.max(failures, 0), 5), Math.max(base, 600_000))

/** A game summary's `injuries` block (the NBA's lists both teams in full). Covers the two teams in the game's header. */
export function parseSummaryInjuries(json: any): StatusRead {
  const rows: StatusMap = {}
  const teams = new Set<string>((json?.header?.competitions?.[0]?.competitors ?? []).map((c: any) => String(c?.team?.abbreviation ?? '')).filter(Boolean))
  for (const t of json?.injuries ?? []) {
    const team = String(t?.team?.abbreviation ?? '')
    if (!team) continue
    teams.add(team)
    for (const i of t.injuries ?? []) {
      const a = i.athlete ?? {}
      const id = String(a.id ?? idFromLinks(a.links) ?? '')
      if (!id) continue
      rows[id] = { id, name: String(a.displayName ?? ''), short: shortOf(a), team, status: statusLabel(i.status), comment: espnInjuryComment(i), date: i.date ? String(i.date) : undefined, pos: a.position?.abbreviation }
    }
  }
  return { rows, teams: [...teams] }
}

/** Starters per team (ESPN abbreviation) and their names, once ESPN posts a lineup */
export function parseSummaryStarters(json: any): { starters: Record<string, string[]>; names: Record<string, string> } {
  const starters: Record<string, string[]> = {}, names: Record<string, string> = {}
  for (const t of json?.boxscore?.players ?? []) {
    const abbr = String(t?.team?.abbreviation ?? '')
    if (!abbr) continue
    const ids: string[] = []
    for (const g of t.statistics ?? []) for (const a of g.athletes ?? []) if (a?.starter && a.athlete?.id) { const id = String(a.athlete.id); ids.push(id); names[id] = String(a.athlete.shortName || a.athlete.displayName || id) }
    const u = [...new Set(ids)]
    if (u.length) starters[abbr] = u
  }
  return { starters, names }
}

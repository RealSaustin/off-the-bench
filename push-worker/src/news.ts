/**
 * Team news alerts: ESPN's own team news feed and injury list, read for followed teams only,
 * about every 10 minutes per team. Pure parsing and filtering here; the cron in index.ts stores state in D1.
 * Headlines, descriptions and injury comments are ESPN's words, passed through verbatim.
 */
import { PATH, type Sport } from './espn'

const SITE = 'https://site.api.espn.com/apis/site/v2/sports'
export const newsUrl = (s: Sport, team: string) => `${SITE}/${PATH[s]}/news?team=${team}`
export const injuriesUrl = (s: Sport, team: string) => `${SITE}/${PATH[s]}/injuries?team=${team}`

export interface NewsItem { id: string; kind: 'news' | 'injury'; at: number; title: string; body: string; link?: string }
export interface Article { id: string; type: string; headline: string; description: string; published: number; teams: string[]; link?: string }

export function parseNews(json: any): Article[] {
  return (json?.articles ?? []).map((a: any): Article => ({
    id: String(a?.id ?? ''), type: String(a?.type ?? ''), headline: String(a?.headline ?? '').trim(), description: String(a?.description ?? '').trim(),
    published: Date.parse(a?.published ?? '') || 0,
    teams: [...new Set<string>((a?.categories ?? []).filter((c: any) => c?.type === 'team').map((c: any) => String(c.teamId ?? c.team?.id ?? '')).filter(Boolean))],
    link: espnLink(a?.links?.web?.href),
  })).filter((a: Article) => a.id && a.headline)
}
const espnLink = (h: unknown): string | undefined => {
  try { const u = new URL(String(h)); return u.protocol === 'https:' && /(^|\.)espn\.com$/.test(u.hostname) ? u.href : undefined } catch { return undefined }
}

/** Recaps, previews, highlights, betting, fantasy, polls and other roundups never alert */
const FLUFF = /fantasy|\bbet(s|ting)?\b|\bodds\b|best bets|\bpicks?\b|predict|projection|rankings?|power rank|\bpoll\b|highlights|uniforms?|arrivals|trolls|mock draft|grades|\bprops?\b|takeaways|what we learned|by the numbers|top moments|game recap/i
/** Trades, signings and releases, injuries, coaching moves, discipline and other hard team news */
const BREAKING = new RegExp([
  String.raw`\btrade[sd]?\b`, String.raw`\btrading\b`, String.raw`\bacquir`, String.raw`\bsign(s|ed|ing)?\b`, String.raw`\bre-sign`, String.raw`\bextension\b`, String.raw`\bcontract\b`,
  String.raw`\breleas(e|es|ed)\b`, String.raw`\bwaive[sd]?\b`, String.raw`\bclaim(s|ed)?\b.*\bwaivers\b`, String.raw`\bactivate[sd]?\b`, String.raw`\bcut[s]?\b`,
  String.raw`\binjur`, String.raw`\b(rule[sd]?|is|are|will be|remains?|listed) out\b`, String.raw`\bout(,| for\b| indefinitely| vs\b| against\b| with\b| \d| tonight| (sun|mon|tues|wednes|thurs|fri|satur)day)`,
  String.raw`\bsidelined\b`, String.raw`\bshut down\b`, String.raw`season-ending`, String.raw`\bIR\b`, String.raw`injured reserve`, String.raw`\bsurgery\b`, String.raw`\btorn\b`,
  String.raw`\bfracture`, String.raw`\bsprain`, String.raw`\bstrain\b`, String.raw`\bconcussion`, String.raw`\bachilles\b`, String.raw`\bACL\b`, String.raw`\bMCL\b`, String.raw`\bhamstring\b`,
  String.raw`\bfire[sd]\b`, String.raw`\bhire[sd]?\b`, String.raw`\bhiring\b`, String.raw`coaching search`, String.raw`\b(names?|named)\b.*\b(coach|coordinator|GM|general manager|president)\b`,
  String.raw`\bresign(s|ed)?\b`, String.raw`\bstep(s|ping)? down\b`, String.raw`\bretire[sd]?\b`, String.raw`\bsuspen(d|ded|sion)\b`, String.raw`\bejected\b`, String.raw`\barrest`,
  String.raw`\bcharged\b`, String.raw`\bpolice\b`, String.raw`\bhospitalized\b`, String.raw`\bdies\b`, String.raw`\bdied\b`, String.raw`not extending`, String.raw`\btransfer portal\b`,
  String.raw`\beligibility\b`, String.raw`\bdismissed\b`, String.raw`\bbenched\b`,
].join('|'), 'i')

export const NEWS = { maxAgeMs: 6 * 3600e3, maxTeams: 3, injuryAgeMs: 48 * 3600e3 }
/** A real breaking item for this team: ESPN headline news (or a 'Sources:' story) about at most 3 teams, recent, not fluff, with a news keyword */
export function isBreaking(a: Article, team: string, now: number): boolean {
  if (a.type !== 'HeadlineNews' && !(a.type === 'Story' && /^sources?:/i.test(a.headline))) return false
  if (!a.teams.includes(team) || a.teams.length > NEWS.maxTeams) return false
  if (!a.published || now - a.published > NEWS.maxAgeMs || a.published - now > 3600e3) return false
  if (FLUFF.test(a.headline)) return false
  return BREAKING.test(a.headline) || /^sources?:/i.test(a.headline)
}

export interface Injury { athlete: string; name: string; pos: string; status: string; eff: string; rank: number; comment: string; date: number; id: string }
/** How bad a status is: only moves up to Doubtful, Out, IR or a suspension alert */
const effOf = (status: string, comment: string): { eff: string; rank: number } => {
  const s = status.toLowerCase()
  if (/\binactive\b/i.test(comment) && s === 'out') return { eff: 'Inactive', rank: 0 } // game-day inactive lists: depth players, not news
  if (/injured reserve|^ir$|reserve/.test(s)) return { eff: 'Injured Reserve', rank: 3 }
  if (/suspen/.test(s)) return { eff: 'Suspended', rank: 2 }
  if (s === 'out') return { eff: 'Out', rank: 2 }
  if (/ruled out|has been ruled out|won't return|will not return/i.test(comment)) return { eff: 'Ruled out', rank: 2 }
  if (s === 'doubtful') return { eff: 'Doubtful', rank: 1 }
  return { eff: status || 'Active', rank: 0 }
}
/** Newest entry per player from site.api .../injuries?team= (the list holds each update) */
export function parseInjuries(json: any): Injury[] {
  const by = new Map<string, Injury>()
  for (const i of json?.injuries ?? []) {
    const href = (i?.athlete?.links ?? []).map((l: any) => String(l?.href ?? '')).find((h: string) => /\/id\/\d+/.test(h)) ?? ''
    const name = String(i?.athlete?.displayName ?? '')
    const athlete = /\/id\/(\d+)/.exec(href)?.[1] ?? name
    if (!athlete) continue
    const comment = String(i?.shortComment ?? '').trim(), status = String(i?.status ?? '')
    const date = Date.parse(i?.date ?? '') || 0
    const cur = by.get(athlete)
    if (cur && cur.date >= date) continue
    by.set(athlete, { athlete, name, pos: String(i?.athlete?.position?.abbreviation ?? ''), status, ...effOf(status, comment), comment, date, id: String(i?.id ?? '') })
  }
  return [...by.values()]
}
/** Stored per team: player -> rank last seen */
export type InjMemo = Record<string, number>
/** Injury items for players whose status just got worse (to Doubtful, Out, IR or suspended), and the new memo
 *  (players gone from ESPN's list are dropped, so a later setback alerts again). */
export function injuryChanges(list: Injury[], memo: InjMemo, now: number, teamAbbr: string): { items: NewsItem[]; memo: InjMemo } {
  const out: NewsItem[] = []
  for (const p of list) {
    const prev = memo[p.athlete] ?? 0
    if (p.rank > prev && p.rank >= 1 && now - p.date < NEWS.injuryAgeMs && p.comment) {
      out.push({ id: `i${p.athlete}:${p.eff}:${p.id}`, kind: 'injury', at: p.date, title: `🚑 ${teamAbbr} · ${p.name}${p.pos ? ` (${p.pos})` : ''}: ${p.eff}`, body: p.comment })
    }
  }
  return { items: out, memo: seedInjuries(list) }
}
export function seedInjuries(list: Injury[]): InjMemo { return Object.fromEntries(list.map(p => [p.athlete, p.rank])) }

export const newsItem = (a: Article, teamAbbr: string): NewsItem => ({ id: `n${a.id}`, kind: 'news', at: a.published, title: `📰 ${teamAbbr} · ${a.headline}`, body: a.description || a.headline, link: a.link })

/** Per device and team: at most a few a day, and bursts held back and merged */
export const NEWS_RATE = { perDay: 3, gapMs: 30 * 60e3, keepMs: 12 * 3600e3 }
export interface NewsLog { sent: string[]; times: number[] }
/** What one device gets now for one team: null (nothing, quiet, inside the gap) or one merged note; `mark` lists ids to record as handled */
export function planNews(pending: NewsItem[], log: NewsLog, now: number, quiet: boolean): { note: { title: string; body: string; link?: string; ids: string[] } | null; mark: string[] } {
  const fresh = pending.filter(p => !log.sent.includes(p.id) && now - p.at < NEWS_RATE.keepMs)
  if (!fresh.length || quiet) return { note: null, mark: [] }
  const today = log.times.filter(t => now - t < 86400e3)
  if (today.length >= NEWS_RATE.perDay) return { note: null, mark: fresh.map(p => p.id) } // over the daily cap: dropped, never sent late
  if (today.length && now - Math.max(...today) < NEWS_RATE.gapMs) return { note: null, mark: [] } // hold; merged into the next one
  // News stories first, newest first; injuries after
  const order = [...fresh].sort((a, b) => (a.kind === b.kind ? b.at - a.at : a.kind === 'news' ? -1 : 1))
  const top = order[0], rest = order.slice(1)
  const body = rest.length ? `${top.body}${top.body.endsWith('.') ? '' : '.'} +${rest.length} more: ${rest.map(r => r.title.replace(/^\S+\s+\S+\s+·\s+/, '')).join(' · ')}` : top.body
  return { note: { title: top.title, body: body.slice(0, 400), link: top.link, ids: fresh.map(p => p.id) }, mark: fresh.map(p => p.id) }
}

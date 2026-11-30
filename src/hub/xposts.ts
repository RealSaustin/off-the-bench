/**
 * X posts for games and teams: real posts from official team, league and insider accounts, collected by the
 * refresh routine with the X read tools (no paid API in the app) and baked into public/data/xposts.json.
 * Only ids, links, the author handle, the text verbatim, the time and a media flag are kept.
 * Shared by the app (rendering) and scripts/xposts (planning queries, reading results, merging the store).
 */
import type { Sport } from './espn'

export type XMedia = 'video' | 'photo' | null
/** A photo or clip exactly as X returned it: photos on pbs.twimg.com, clips as one video.twimg.com mp4 (the best at or under 720p) plus X's poster */
export interface XMediaItem { kind: 'photo' | 'video' | 'gif'; src: string; poster?: string; w?: number; h?: number; ms?: number }
export interface XPost { id: string; url: string; handle: string; text: string; at: string; media: XMedia; /** sport:teamId when the author is a team account */ team?: string; /** native media, only when X returned real URLs */ m?: XMediaItem[]; /** 'fan': a reaction from a fan account (fan search), not an official or insider account */ kind?: 'fan'; /** the author's X display name, profile picture (pbs.twimg.com) and blue check, as X returned them */ au?: XAuthor }
export interface XAuthor { name?: string; img?: string; v?: true }
export interface XStore { v: 1; at: string; posts: Record<string, XPost>; games: Record<string, string[]>; teams: Record<string, string[]> }
export const EMPTY_STORE: XStore = { v: 1, at: '', posts: {}, games: {}, teams: {} }

// ---------------- display ----------------
const TCO = /https:\/\/t\.co\/[A-Za-z0-9]+/g
/** The post text split into plain text and links, verbatim. The last t.co link of a post with media is X's own link to that
 *  photo or clip (X hides it in its own embeds too), so it is left out of the text; the card shows the media badge instead. */
export function textParts(p: Pick<XPost, 'text' | 'media'>): { t: string; href?: string }[] {
  let text = p.text
  if (p.media) { const all = [...text.matchAll(TCO)]; const last = all.at(-1); if (last && text.slice(last.index! + last[0].length).trim() === '') text = text.slice(0, last.index).trimEnd() }
  const out: { t: string; href?: string }[] = []
  let i = 0
  for (const m of text.matchAll(/https?:\/\/\S+|@[A-Za-z0-9_]{1,15}|#[A-Za-z0-9_]+/g)) {
    if (m.index! > i) out.push({ t: text.slice(i, m.index) })
    const s = m[0]
    out.push({ t: s, href: s.startsWith('@') ? `https://x.com/${s.slice(1)}` : s.startsWith('#') ? `https://x.com/hashtag/${s.slice(1)}` : s })
    i = m.index! + s.length
  }
  if (i < text.length) out.push({ t: text.slice(i) })
  return out
}
export function ago(iso: string, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60e3))
  if (m < 60) return `${Math.max(1, m)}m`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h`
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' })
}
/** Display order: accounts take turns (each newest first), so one busy account does not fill the first screen */
export function mixAuthors(posts: XPost[]): XPost[] {
  const by = new Map<string, XPost[]>()
  for (const p of [...posts].sort((a, b) => b.at.localeCompare(a.at))) { const k = p.handle.toLowerCase(); by.set(k, [...(by.get(k) ?? []), p]) }
  const qs = [...by.values()], out: XPost[] = []
  while (qs.some(q => q.length)) for (const q of qs) { const p = q.shift(); if (p) out.push(p) }
  return out
}
export const gamePosts = (s: XStore | null | undefined, sport: Sport, id: string): XPost[] => (s?.games[`${sport}:${id}`] ?? []).map(i => s!.posts[i]).filter(Boolean)
export const teamPosts = (s: XStore | null | undefined, sport: Sport, id: string): XPost[] => (s?.teams[`${sport}:${id}`] ?? []).map(i => s!.posts[i]).filter(Boolean)

// ---------------- collection (scripts/xposts) ----------------
export interface HandleInfo { handle: string; abbr: string; name: string; short: string }
export interface Handles { teams: Record<Sport, Record<string, HandleInfo>>; league: Record<Sport, string[]>; insiders: Record<Sport, string[]> }
export interface PlanGame { key: string; sport: Sport; id: string; start: string; state: string; label: string; teams: { key: string; handle?: string; kw: string; abbr?: string }[] }
export interface PlanCall { kind: 'team' | 'league' | 'fan'; sport: Sport; team?: string; games: string[]; query: string; start_time: string; end_time: string; fan?: FanGame }

const isoMin = (ms: number) => new Date(Math.floor(ms / 60e3) * 60e3).toISOString().replace('.000Z', 'Z')
/** Words that name a team in league or insider posts: the nickname for pro teams ('Lions'), the school for college ('Ohio State') */
export function teamKeyword(sport: Sport, name: string, short: string): string {
  const school = name.endsWith(short) ? name.slice(0, -short.length).trim() : name
  const w = sport === 'nfl' || sport === 'nba' ? short : school
  return /\s/.test(w) ? `"${w}"` : w
}
/** One call per team account (both sides of a game, so one busy account cannot crowd out the other), one per sport for league and insiders.
 *  Budget order: games of `favor` teams first, then the sports in turn (newest game first in each), so a small --max still covers every sport. */
export function planCalls(games: PlanGame[], h: Handles, now: number, maxCalls: number, favor: string[] = []): { calls: PlanCall[]; skipped: string[] } {
  const calls: PlanCall[] = [], skipped: string[] = []
  const order: Sport[] = ['nfl', 'nba', 'cfb', 'cbb']
  const fav = (g: PlanGame) => g.teams.some(t => favor.includes(t.key))
  const queues = order.map(s => games.filter(g => g.sport === s && g.teams.some(t => t.handle) && !fav(g)).sort((a, b) => Date.parse(b.start) - Date.parse(a.start)))
  const seq: PlanGame[] = games.filter(fav).sort((a, b) => order.indexOf(a.sport) - order.indexOf(b.sport))
  while (queues.some(q => q.length)) for (const q of queues) { const g = q.shift(); if (g) seq.push(g) }
  // league and insider calls first (one per sport with games), then team accounts in budget order
  for (const s of order) {
    const gs = games.filter(g => g.sport === s && g.teams.some(t => t.handle))
    if (!gs.length || calls.length >= maxCalls) continue
    const from = [...h.league[s], ...h.insiders[s]].map(x => `from:${x}`).join(' OR ')
    const kws = [...new Set(seq.filter(g => g.sport === s).flatMap(g => g.teams.map(t => t.kw)))]
    // keyword list kept under X's 1,024 character query limit
    let kwq = ''; for (const k of kws) { if ((`(${from}) (${kwq} OR ${k}) -is:retweet -is:reply`).length > 1000) break; kwq = kwq ? `${kwq} OR ${k}` : k }
    const t0 = Math.min(...gs.map(g => Date.parse(g.start))) - 3 * 3600e3
    calls.push({ kind: 'league', sport: s, games: gs.map(g => g.key), query: `(${from}) (${kwq}) -is:retweet -is:reply`, start_time: isoMin(t0), end_time: isoMin(now - 60e3) })
  }
  const seenTeam = new Set<string>()
  for (const g of seq) for (const t of g.teams) {
    if (!t.handle || seenTeam.has(t.key)) continue
    seenTeam.add(t.key)
    if (calls.length >= maxCalls) { skipped.push(`${g.key} ${t.handle}`); continue }
    const mine = games.filter(x => x.teams.some(y => y.key === t.key))
    const start = Math.min(...mine.map(x => Date.parse(x.start))) - 3 * 3600e3
    const end = Math.min(now - 60e3, Math.max(...mine.map(x => Date.parse(x.start))) + 6 * 3600e3)
    if (end <= start) continue
    calls.push({ kind: 'team', sport: g.sport, team: t.key, games: mine.map(x => x.key), query: `from:${t.handle} -is:retweet -is:reply`, start_time: isoMin(start), end_time: isoMin(end) })
  }
  return { calls, skipped }
}

const TWIMG = /^https:\/\/(video|pbs)\.twimg\.com\//
/** Pick the mp4 to play: the largest whose short side is at most 720 px (size read from X's /WxH/ path), else the highest bit rate up to 2.5 Mbps, else the smallest */
export function bestMp4(variants: any[]): string | undefined {
  const mp4 = (variants ?? []).filter(v => v?.content_type === 'video/mp4' && typeof v.url === 'string' && /^https:\/\/video\.twimg\.com\//.test(v.url))
  if (!mp4.length) return undefined
  const short = (u: string) => { const m = u.match(/\/(\d+)x(\d+)\//); return m ? Math.min(+m[1], +m[2]) : undefined }
  const sized = mp4.filter(v => short(v.url) !== undefined && short(v.url)! <= 720).sort((a, b) => short(b.url)! - short(a.url)!)
  if (sized.length) return sized[0].url
  const br = (v: any) => Number(v.bit_rate) || 0
  const capped = mp4.filter(v => br(v) <= 2_500_000).sort((a, b) => br(b) - br(a))
  return (capped[0] ?? [...mp4].sort((a, b) => br(a) - br(b))[0]).url
}
/** includes.media entry -> what the card can show natively, or undefined when X gave no usable URL (the card then falls back to the embed or link) */
export function mediaItem(m: any): XMediaItem | undefined {
  const num = (v: any) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : undefined)
  const size = { ...(num(m?.width) ? { w: num(m.width) } : {}), ...(num(m?.height) ? { h: num(m.height) } : {}) }
  if (m?.type === 'photo') return typeof m.url === 'string' && TWIMG.test(m.url) ? { kind: 'photo', src: m.url, ...size } : undefined
  if (m?.type === 'video' || m?.type === 'animated_gif') {
    const src = bestMp4(m.variants)
    if (!src) return undefined
    const poster = typeof m.preview_image_url === 'string' && TWIMG.test(m.preview_image_url) ? m.preview_image_url : undefined
    return { kind: m.type === 'video' ? 'video' : 'gif', src, ...(poster ? { poster } : {}), ...size, ...(num(m.duration_ms) ? { ms: num(m.duration_ms) } : {}) }
  }
  return undefined
}

/** Profile picture at X's 'bigger' size (73 px, sharp at 2x for a 30 px avatar); only pbs.twimg.com profile images are kept */
export function avatarUrl(u: unknown): string | undefined {
  if (typeof u !== 'string' || !/^https:\/\/pbs\.twimg\.com\/profile_images\//.test(u)) return undefined
  return u.replace(/_(normal|bigger|mini|200x200|400x400)(\.[a-z]+)?$/i, '_bigger$2')
}
function author(u: any): XAuthor {
  const img = avatarUrl(u?.profile_image_url), name = typeof u?.name === 'string' && u.name.trim() ? u.name : undefined
  return { ...(name ? { name } : {}), ...(img ? { img } : {}), ...(u?.verified === true ? { v: true as const } : {}) }
}

/** A search_posts_all answer -> posts kept verbatim, only from the accounts the call asked for */
export function readSearch(json: any, allowed: string[], teamOf: Record<string, string>): XPost[] {
  const users = new Map<string, string>((json?.includes?.users ?? []).map((u: any) => [String(u.id), String(u.username)]))
  const authors = new Map<string, XAuthor>((json?.includes?.users ?? []).map((u: any) => [String(u.id), author(u)]))
  const raw = new Map<string, any>((json?.includes?.media ?? []).map((m: any) => [String(m.media_key), m]))
  const media = new Map<string, string>([...raw].map(([k, m]) => [k, String(m.type)]))
  const ok = new Set(allowed.map(a => a.toLowerCase()))
  const out: XPost[] = []
  for (const d of json?.data ?? []) {
    const handle = users.get(String(d.author_id))
    if (!handle || !ok.has(handle.toLowerCase()) || !d.id || typeof d.text !== 'string') continue
    if ((d.referenced_tweets ?? []).some((r: any) => r.type === 'retweeted' || r.type === 'replied_to')) continue
    const types = (d.attachments?.media_keys ?? []).map((k: string) => media.get(k))
    const m: XMedia = types.some((t: string | undefined) => t === 'video' || t === 'animated_gif') ? 'video' : types.includes('photo') ? 'photo' : null
    const id = String(d.id)
    const items = (d.attachments?.media_keys ?? []).map((k: string) => mediaItem(raw.get(k))).filter(Boolean).slice(0, 4) as XMediaItem[]
    out.push({ id, url: `https://x.com/${handle}/status/${id}`, handle, text: d.text, at: String(d.created_at ?? ''), media: m, ...(teamOf[handle.toLowerCase()] ? { team: teamOf[handle.toLowerCase()] } : {}), ...(items.length ? { m: items } : {}), ...(Object.keys(authors.get(String(d.author_id)) ?? {}).length ? { au: authors.get(String(d.author_id)) } : {}) })
  }
  return out
}

/** Which planned games a league or insider post belongs to: it names a team (@handle or keyword) and falls inside the game window */
export function gamesForLeaguePost(p: XPost, games: PlanGame[]): string[] {
  const t = p.text.toLowerCase(), at = Date.parse(p.at)
  return games.filter(g => at >= Date.parse(g.start) - 3 * 3600e3 && at <= Date.parse(g.start) + 6 * 3600e3 && g.teams.some(x =>
    (x.handle && t.includes(`@${x.handle.toLowerCase()}`)) || new RegExp(`\\b${x.kw.replace(/"/g, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(p.text))).map(g => g.key)
}

// ---------------- fan reactions ----------------
/** Fan posts: only liked posts from real accounts, a few per game. Tuned on the 2026-11-22 searches: 25 likes left most games
 *  empty once media accounts were dropped; 10 keeps real fans; at 5 about half the extra posts were betting, AI and pick accounts. */
export const FAN = { minLikes: 10, minFollowers: 100, perGame: 8, maxHashtags: 4, maxMentions: 3 }
export type FanTags = Partial<Record<Sport, Record<string, string[]>>> & { generic?: Partial<Record<Sport, string[]>> }
/** Known media accounts (reporters, analysts, outlets, ex-players): never shown as fans. scripts/xposts/media_accounts.json */
export type MediaAccounts = Partial<Record<Sport | 'all', string[]>>
/** What a fan post must be about: per team, 'strong' words name it on their own (nicknames, hashtags, handles), 'weak' words are
 *  generic nicknames ('Giants', 'Heat', 'Kansas') that only count when the other team is named too; 'others' name other teams
 *  of the same sport playing that day. */
export interface FanGame { teams: { strong: string[]; weak: string[] }[]; others: string[] }
const stripQ = (w: string) => w.replace(/"/g, '')
const ABBR_STOP = new Set(['CAR', 'MIN', 'MIA', 'SAC', 'NO', 'SF', 'GB', 'KC', 'LV', 'TB', 'NE', 'SC', 'GS', 'NY', 'LA', 'SA', 'OU', 'KU', 'UK', 'IU', 'NU', 'USC'])
const q = (w: string) => (/\s/.test(w) ? `"${w}"` : w)
/** The words for one team: its keyword and the names fans use, split into strong and weak (generic) */
export function fanWords(sport: Sport, t: PlanGame['teams'][number], tags: FanTags): { strong: string[]; weak: string[]; tags: string[]; abbr: string[] } {
  const gen = new Set((tags.generic?.[sport] ?? []).map(w => w.toLowerCase()))
  const all = [...new Set([stripQ(t.kw), ...(tags[sport]?.[t.key.split(':')[1]] ?? [])])]
  const words = all.filter(w => !w.startsWith('#')), hash = all.filter(w => w.startsWith('#'))
  // abbreviations ('NYG') are too short to search alone (X search ignores case: 'TEN', 'CHI'), so they only back up the other team's name
  const abbr = t.abbr && t.abbr.length >= 3 && /^[A-Z&]+$/.test(t.abbr) && !ABBR_STOP.has(t.abbr) && !words.some(w => w.toLowerCase() === t.abbr!.toLowerCase()) ? [t.abbr] : []
  return { strong: words.filter(w => !gen.has(w.toLowerCase())), weak: words.filter(w => gen.has(w.toLowerCase())), tags: hash, abbr }
}
/** Where a word appears in a post: whole words, hashtags as written, handles as @handle */
function hasWord(text: string, w: string): boolean {
  const e = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // short all-caps words (abbreviations, 'BYU') must match in caps so 'nyg' or 'tcu' in a word do not count
  return new RegExp(`(^|[^\\w#@])${e}(?!\\w)`, /^[A-Z&]{2,4}$/.test(w) ? '' : 'i').test(text)
}
/** Is this fan post about this game? It must name one of the teams (a generic nickname only with the other team named too),
 *  and a post that names another team playing that day is kept only if it names both teams of this game. */
export function fanAbout(text: string, g: FanGame): string | undefined {
  const strong = g.teams.map(t => t.strong.some(w => hasWord(text, w))), weak = g.teams.map(t => t.weak.some(w => hasWord(text, w)))
  const named = g.teams.map((_, i) => strong[i] || (weak[i] && g.teams.some((_, j) => j !== i && (strong[j] || weak[j]))))
  if (!named.some(Boolean)) return 'off game'
  if (!named.every(Boolean) && g.others.some(w => hasWord(text, w))) return 'other game'
  return undefined
}
/** Bios, names and handles that mark a reporter, analyst, outlet or former player: always dropped */
const MEDIA_BIO = new RegExp([
  '\\b(reporter|writer|journalist|columnist|correspondent|editor|anchor|analyst|broadcaster|play-by-play|insider|contributor|producer|covering|cover(s|ing)? the|writ(e|es|ing) (at|for|about)|breaking news|news)\\b',
  '@(espn|theathletic|nflnetwork|nflonfox|nfloncbs|cbssports|foxsports|nbcsports|yahoosports|si_|pff|ringer|barstool|bleacherreport|br_|usatoday|nytimes|clutchpoints|on3|247sports|rivals|sirius|audacy|wfan|ssn)',
  '\\b(former|ex-?|retired)\\s*(nfl|nba|college|pro|d1)?\\s*(player|athlete|wr|qb|rb|te|lb|cb|db|de|dt|ol|ot|safety|guard|forward|center|coach)\\b',
  '\\b(nfl|nba)\\s*(vet|veteran|alum)\\b',
].join('|'), 'i')
const MEDIA_NAME = /\b(news|report|network|media|tv|fm|insider|buzz|wire|central|highlights|daily|nation)\b/i
const MEDIA_HANDLE = /(news|report|analyst|reporter|network|media|insider|buzz|wire|central|highlights|daily|tv$|fm$|^dnvr|^br_|^espn|^cbs|^fox|^nbc|^pff|^si_)/i
/** Shows: a podcast, radio show or host. Dropped unless the bio clearly says fan */
const SHOW_BIO = /\b((co-?)?hosts?|hosted|podcast(er|s)?|radio|show)\b/i
const SHOW_NAME = /(podcast|\bpod\b|\bshow\b|radio|sports ?talk|pod$|show$)/i
const FAN_BIO = /\b(fans?|fanatic|die ?-?hards?|super ?fan|season ticket( holder)?s?|sth|lifelong|bleed\w*|fan of the year)\b/i
/** Media or show account? `teamTags` are team hashtags (#BillsMafia): a bio with one counts as a fan bio */
export function mediaAccount(u: any, teamTags: string[] = []): string | undefined {
  const name = String(u?.name ?? ''), handle = String(u?.username ?? ''), bio = String(u?.description ?? '')
  if (MEDIA_HANDLE.test(handle) || MEDIA_NAME.test(name)) return 'media name'
  if (MEDIA_BIO.test(bio)) return 'media bio'
  const fan = FAN_BIO.test(bio) || teamTags.some(t => bio.toLowerCase().includes(t.toLowerCase()))
  if (!fan && (SHOW_NAME.test(handle) || SHOW_NAME.test(name) || SHOW_BIO.test(bio))) return 'show'
  return undefined
}
/** Slurs/hate words and sexual words: a post containing any is dropped, never edited. Ordinary swearing is allowed (Austin's call). */
const BLOCK = new RegExp('\\b(' + [
  'n[i1]gg(a|er|uh)s?', 'f[a@]gg?(ot)?s?', 'retard(ed|s)?', 'tr[a@]nn(y|ies)', 'k[i1]kes?', 'sp[i1]cs?', 'ch[i1]nks?', 'wetbacks?', 'coons?', 'dykes?',
  'whores?', 'sluts?',
  'porn\\w*', 'nsfw', 'nudes?', 'onlyfans', 'horny', 'dicks?', 'puss(y|ies)', 'cocks?', 'tits', 'titties', 'boobs?', 'sex(y|ual)?', 'blowjobs?', 'cum',
].join('|') + ')\\b', 'i')
/** Betting, promo and giveaway spam */
const SPAM_TEXT = /\b(promo code|use code|code\s*:|bonus bets?|odds boost|parlay|lock of the day|free picks?|picks? in bio|link in (my )?bio|giveaway|dm (me|us)|sign ?up|deposit|sportsbook|crypto|airdrop|nft|telegram|whatsapp)\b/i
const SPAM_HOST = /(^|\.)(draftkings|fanduel|betmgm|caesars|bet365|prizepicks|underdogfantasy|underdog|sleeper|stake|bovada|mybookie|betonline|fanatics|hardrock|espnbet|thescore|linktr\.ee|beacons\.ai|onlyfans|fansly|patreon|whop|discord|t\.me|telegram|bit\.ly|tinyurl|cutt\.ly|shorturl)\b/i
/** Sportsbook and promo brand accounts */
const SPAM_HANDLE = /(draftkings|fanduel|betmgm|caesars|bet365|prizepicks|underdog|bovada|mybookie|betonline|espnbet|hardrock|fanatics|stake|sportsbook|picks|bets\b|betting|parlay)/i
export function fanBlocked(text: string, urls: string[] = []): string | undefined {
  if (BLOCK.test(text)) return 'words'
  if (SPAM_TEXT.test(text)) return 'promo'
  if (urls.some(u => { try { return SPAM_HOST.test(new URL(u).hostname) } catch { return false } })) return 'promo link'
  if ((text.match(/#\w+/g) ?? []).length > FAN.maxHashtags) return 'hashtags'
  if ((text.match(/@\w+/g) ?? []).length > FAN.maxMentions) return 'mentions'
  return undefined
}
/** One fan search per game: the teams' nicknames (or schools), the names fans use and their hashtags, minus every official,
 *  league and insider account; recent English original posts. Ranked by X's relevancy, then by likes in readFans. */
export function fanQuery(g: PlanGame, h: Handles, tags: FanTags, media: MediaAccounts = {}, maxLen = 1000): string {
  const per = g.teams.map(t => fanWords(g.sport, t, tags))
  const terms: string[] = []
  per.forEach((w, i) => {
    terms.push(...w.strong.map(q), ...w.tags)
    // a generic nickname only with the other team: (Jets (Bills OR #BillsMafia))
    const other = per.filter((_, j) => j !== i).flatMap(o => [...o.strong.map(q), ...o.tags, ...o.weak.map(q), ...o.abbr])
    for (const x of w.weak) terms.push(other.length ? `(${q(x)} (${other.join(' OR ')}))` : q(x))
  })
  const official = [...new Set([...g.teams.map(t => t.handle).filter(Boolean) as string[], ...h.league[g.sport], ...h.insiders[g.sport]])]
  let out = `(${[...new Set(terms)].join(' OR ')}) ${official.map(x => `-from:${x}`).join(' ')}`
  const tail = ' lang:en -is:retweet -is:reply -is:nullcast'
  // as many known media accounts as fit (the rest are filtered after the search)
  for (const m of [...new Set([...(media[g.sport] ?? []), ...(media.all ?? [])])].filter(m => /^\w{1,15}$/.test(m))) { if (out.length + tail.length + m.length + 7 > maxLen) break; out += ` -from:${m}` }
  return out + tail
}
/** The words a fan post is checked against after the search: this game's teams and the other teams of the sport that day */
export function fanGame(g: PlanGame, games: PlanGame[], h: Handles, tags: FanTags): FanGame {
  const teams = g.teams.map(t => { const w = fanWords(g.sport, t, tags); return { strong: [...w.strong, ...w.tags, ...(t.handle ? [`@${t.handle}`] : [])], weak: [...w.weak, ...w.abbr] } })
  const mine = new Set(teams.flatMap(t => [...t.strong, ...t.weak].map(w => w.toLowerCase())))
  const others = games.filter(o => o.key !== g.key && o.sport === g.sport && Math.abs(Date.parse(o.start) - Date.parse(g.start)) < 16 * 3600e3)
    .flatMap(o => o.teams.filter(t => !g.teams.some(x => x.key === t.key)).flatMap(t => { const w = fanWords(o.sport, t, tags); return [...w.strong, ...w.tags] }))
  return { teams, others: [...new Set(others)].filter(w => !mine.has(w.toLowerCase())) }
}
/** Fan searches, at most `max`: games of favored teams first, then NFL, NBA, CFB, CBB (newest first), only games under way or over */
export function planFans(games: PlanGame[], h: Handles, tags: FanTags, now: number, max: number, favor: string[] = [], media: MediaAccounts = {}): PlanCall[] {
  const order: Sport[] = ['nfl', 'nba', 'cfb', 'cbb']
  const live = games.filter(g => (g.state === 'in' || g.state === 'post') && Date.parse(g.start) < now)
  const fav = (g: PlanGame) => g.teams.some(t => favor.includes(t.key))
  const seq = [...live.filter(fav), ...live.filter(g => !fav(g)).sort((a, b) => order.indexOf(a.sport) - order.indexOf(b.sport) || Date.parse(b.start) - Date.parse(a.start))]
  return seq.slice(0, Math.max(0, max)).map(g => ({ kind: 'fan', sport: g.sport, games: [g.key], query: fanQuery(g, h, tags, media), start_time: isoMin(Date.parse(g.start) - 3600e3), end_time: isoMin(Math.min(now - 60e3, Date.parse(g.start) + 5 * 3600e3)), fan: fanGame(g, games, h, tags) }))
}
/** A fan search answer -> the best liked fan posts, verbatim; drops official accounts, sensitive media, blocked words, promo spam and small or new accounts */
export function readFans(json: any, exclude: string[], why: Record<string, number> = {}, opt: { media?: string[]; game?: FanGame; likes?: Record<string, number> } = {}): XPost[] {
  const med = new Set((opt.media ?? []).map(x => x.toLowerCase()))
  const users = new Map<string, any>((json?.includes?.users ?? []).map((u: any) => [String(u.id), u]))
  const raw = new Map<string, any>((json?.includes?.media ?? []).map((m: any) => [String(m.media_key), m]))
  const ex = new Set(exclude.map(x => x.toLowerCase()))
  const drop = (r: string) => { why[r] = (why[r] ?? 0) + 1 }
  const out: { p: XPost; likes: number }[] = []
  for (const d of json?.data ?? []) {
    const u = users.get(String(d.author_id)), handle = u?.username
    if (!handle || !d.id || typeof d.text !== 'string') { drop('incomplete'); continue }
    if (ex.has(String(handle).toLowerCase())) { drop('official'); continue }
    if (SPAM_HANDLE.test(String(handle))) { drop('promo account'); continue }
    if ((d.referenced_tweets ?? []).some((r: any) => r.type === 'retweeted' || r.type === 'replied_to')) { drop('retweet/reply'); continue }
    if (d.possibly_sensitive === true) { drop('sensitive'); continue }
    if (med.has(String(handle).toLowerCase())) { drop('media list'); continue }
    const media_ = mediaAccount(u, (opt.game?.teams ?? []).flatMap(t => t.strong.filter(w => w.startsWith('#'))))
    if (media_) { drop(media_); continue }
    if (d.lang && d.lang !== 'en') { drop('language'); continue }
    const likes = Number(d.public_metrics?.like_count ?? 0)
    if (likes < FAN.minLikes) { drop('likes'); continue }
    if (Number(u?.public_metrics?.followers_count ?? FAN.minFollowers) < FAN.minFollowers) { drop('followers'); continue }
    const urls = (d.entities?.urls ?? []).map((x: any) => String(x.unwound_url ?? x.expanded_url ?? '')).filter((x: string) => x && !/^https:\/\/(x|twitter)\.com\/[^/]+\/status\/\d+\/(photo|video)\//.test(x))
    const blocked = fanBlocked(d.text, urls)
    if (blocked) { drop(blocked); continue }
    const off = opt.game && fanAbout(d.text, opt.game)
    if (off) { drop(off); continue }
    const types = (d.attachments?.media_keys ?? []).map((k: string) => raw.get(k)?.type)
    const media: XMedia = types.some((t: string | undefined) => t === 'video' || t === 'animated_gif') ? 'video' : types.includes('photo') ? 'photo' : null
    const items = (d.attachments?.media_keys ?? []).map((k: string) => mediaItem(raw.get(k))).filter(Boolean).slice(0, 4) as XMediaItem[]
    const au = author(u), id = String(d.id)
    out.push({ likes, p: { id, url: `https://x.com/${handle}/status/${id}`, handle, text: d.text, at: String(d.created_at ?? ''), media, kind: 'fan', ...(items.length ? { m: items } : {}), ...(Object.keys(au).length ? { au } : {}) } })
  }
  for (const x of out) if (opt.likes) opt.likes[x.p.id] = x.likes
  return out.sort((a, b) => b.likes - a.likes).slice(0, FAN.perGame).map(x => x.p)
}

/** An account with fan posts in two or more games of one refresh is a template or poll bot ('Who do you think is going to win today?
 *  The Ravens or the Panthers'), not a fan reacting: drop it everywhere. Returns the dropped handles. */
export function dropRepeatFans(fans: Map<string, XPost[]>): string[] {
  const seen = new Map<string, Set<string>>()
  for (const [g, ps] of fans) for (const p of ps) { const h = p.handle.toLowerCase(); if (!seen.has(h)) seen.set(h, new Set()); seen.get(h)!.add(g) }
  const bad = new Set([...seen].filter(([, gs]) => gs.size > 1).map(([h]) => h))
  for (const [g, ps] of fans) fans.set(g, ps.filter(p => !bad.has(p.handle.toLowerCase())))
  return [...bad]
}

export const LIMITS = { perGame: 12, perTeam: 8, keepDays: 5 }
/** Pick a game's posts: newest first with clips and both teams up front, at most `perGame` */
export function pickForGame(posts: XPost[], teamKeys: string[]): XPost[] {
  const by = [...new Map(posts.map(p => [p.id, p])).values()].sort((a, b) => b.at.localeCompare(a.at))
  const out: XPost[] = []
  const take = (f: (p: XPost) => boolean, n: number) => { for (const p of by) { if (out.length >= LIMITS.perGame || n <= 0) return; if (!out.includes(p) && f(p)) { out.push(p); n-- } } }
  for (const k of teamKeys) take(p => p.team === k && p.media === 'video', 2) // each team's newest clips
  take(p => !p.team, 2) // league or insider
  for (const k of teamKeys) take(p => p.team === k, 2)
  take(() => true, LIMITS.perGame)
  return out.sort((a, b) => b.at.localeCompare(a.at))
}
/** Merge one refresh into the stored file: replace the refreshed games and teams, keep the rest for `keepDays`, drop unreferenced posts */
export function mergeStore(prev: XStore, fresh: { games: Record<string, XPost[]>; teams: Record<string, XPost[]> }, now: number): XStore {
  const cut = now - LIMITS.keepDays * 86400e3
  const posts: Record<string, XPost> = {}, games: Record<string, string[]> = {}, teams: Record<string, string[]> = {}
  const put = (p: XPost) => { posts[p.id] = p; return p.id }
  for (const [k, ids] of Object.entries(prev.games)) if (!(k in fresh.games)) { const ps = ids.map(i => prev.posts[i]).filter(p => p && Date.parse(p.at) >= cut); if (ps.length) games[k] = ps.map(put) }
  for (const [k, ids] of Object.entries(prev.teams)) if (!(k in fresh.teams)) { const ps = ids.map(i => prev.posts[i]).filter(p => p && Date.parse(p.at) >= cut); if (ps.length) teams[k] = ps.map(put) }
  for (const [k, ps] of Object.entries(fresh.games)) if (ps.length) games[k] = ps.map(put)
  for (const [k, ps] of Object.entries(fresh.teams)) if (ps.length) teams[k] = [...ps].sort((a, b) => b.at.localeCompare(a.at)).slice(0, LIMITS.perTeam).map(put)
  return { v: 1, at: new Date(now).toISOString(), posts, games, teams }
}

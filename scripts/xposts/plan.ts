/**
 * Step 1 of the X posts refresh: pick the games (ESPN scoreboards, free) and write the X search calls to make.
 *   npx tsx scripts/xposts/plan.ts [--max 80] [--fans 12] [--hours 36] [--favor nfl:27,nba:26,cbb:252,cfb:252]
 * Writes scripts/xposts/work/plan.json and prints one line per call with the exact search_posts_all arguments.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { planCalls, planFans, teamKeyword, type FanTags, type Handles, type MediaAccounts, type PlanGame } from '../../src/hub/xposts'
import type { Sport } from '../../src/hub/espn'
import { FAN_FIELDS, FIELDS } from './fields'

const arg = (n: string, d: number) => { const i = process.argv.indexOf(`--${n}`); const v = i > 0 ? Number(process.argv[i + 1]) : NaN; return Number.isFinite(v) && v >= 0 ? v : d }
const MAX = arg('max', 80), HOURS = arg('hours', 36), FANS = arg('fans', 12)
const fi = process.argv.indexOf('--favor'), FAVOR = fi > 0 ? String(process.argv[fi + 1] ?? '').split(',').filter(Boolean) : []
const DIR = new URL('./work/', import.meta.url).pathname
const H: Handles = JSON.parse(readFileSync(new URL('./handles.json', import.meta.url).pathname, 'utf8'))
const TAGS: FanTags = JSON.parse(readFileSync(new URL('./fantags.json', import.meta.url).pathname, 'utf8'))
const MEDIA: MediaAccounts = JSON.parse(readFileSync(new URL('./media_accounts.json', import.meta.url).pathname, 'utf8'))
const SITE = 'https://site.api.espn.com/apis/site/v2/sports'
const PATH: Record<Sport, string> = { nfl: 'football/nfl', nba: 'basketball/nba', cbb: 'basketball/mens-college-basketball', cfb: 'football/college-football' }
const ymd = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }).replace(/-/g, '')
const now = Date.now()
const days = [ymd(new Date(now - 86400e3)), ymd(new Date(now))]
const urls: [Sport, string][] = [
  ['nfl', `${SITE}/${PATH.nfl}/scoreboard`],
  ...days.map(d => ['nba', `${SITE}/${PATH.nba}/scoreboard?dates=${d}`] as [Sport, string]),
  ...days.map(d => ['cbb', `${SITE}/${PATH.cbb}/scoreboard?dates=${d}&groups=50&limit=400`] as [Sport, string]),
  ['cfb', `${SITE}/${PATH.cfb}/scoreboard?groups=80&limit=300`],
]
const games = new Map<string, PlanGame>()
for (const [s, u] of urls) {
  const r = await fetch(u, { headers: { Accept: 'application/json' } })
  if (!r.ok) { console.error(`ESPN ${r.status} ${u}`); continue }
  const j: any = await r.json()
  for (const e of j.events ?? []) {
    const c = e.competitions?.[0], start = Date.parse(e.date ?? c?.date)
    if (!start || start < now - HOURS * 3600e3 || start > now + 3 * 3600e3) continue
    const side = (h: string) => c?.competitors?.find((x: any) => x.homeAway === h)?.team ?? {}
    const teams = ['away', 'home'].map(h => { const t = side(h); const info = H.teams[s][String(t.id)]; return { key: `${s}:${t.id}`, handle: info?.handle, kw: teamKeyword(s, String(t.displayName ?? ''), String(t.name ?? t.shortDisplayName ?? '')), ...(t.abbreviation ? { abbr: String(t.abbreviation) } : {}) } })
    if (!teams.some(t => t.handle)) continue
    games.set(`${s}:${e.id}`, { key: `${s}:${e.id}`, sport: s, id: String(e.id), start: new Date(start).toISOString(), state: String(c?.status?.type?.state ?? ''), label: `${side('away').abbreviation} @ ${side('home').abbreviation}`, teams })
  }
}
const list = [...games.values()]
const { calls: official, skipped } = MAX > 0 ? planCalls(list, H, now, MAX, FAVOR) : { calls: [], skipped: [] }
const calls = [...official, ...planFans(list, H, TAGS, now, FANS, FAVOR, MEDIA)]
rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true })
writeFileSync(`${DIR}plan.json`, JSON.stringify({ at: new Date(now).toISOString(), games: list, calls }, null, 1))
console.log(`${list.length} games with an official account, ${calls.length} calls (${official.length} official, ${calls.length - official.length} fan)${skipped.length ? `, ${skipped.length} team accounts skipped (over --max ${MAX})` : ''}`)
calls.forEach((c, i) => console.log(`CALL ${i} ${JSON.stringify({ query: c.query, start_time: c.start_time, end_time: c.end_time, ...(c.kind === 'fan' ? FAN_FIELDS : FIELDS) })}`))

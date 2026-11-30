/**
 * Step 2, once per call: read the saved search_posts_all result for plan call N.
 *   npx tsx scripts/xposts/ingest.ts N <result file written by the tool (write_to_file: true)> [--page2]
 * A fan call that keeps fewer than 3 posts prints a MORE line: make that one extra call (the next page) and ingest it with --page2,
 * which adds its posts to res-N.json (best liked first, at most 8).
 * Keeps only posts from the accounts that call asked for, verbatim. Writes scripts/xposts/work/res-N.json.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { FAN, readFans, readSearch, type Handles, type MediaAccounts, type PlanCall, type XPost } from '../../src/hub/xposts'
import { FAN_FIELDS, FAN_MORE_BELOW } from './fields'

const [n, file] = process.argv.slice(2), PAGE2 = process.argv.includes('--page2')
const DIR = new URL('./work/', import.meta.url).pathname
const plan = JSON.parse(readFileSync(`${DIR}plan.json`, 'utf8'))
const call: PlanCall = plan.calls[Number(n)]
if (!call || !file) { console.error('usage: ingest.ts <call index> <result file>'); process.exit(1) }
const H: Handles = JSON.parse(readFileSync(new URL('./handles.json', import.meta.url).pathname, 'utf8'))
/** The tool's saved file can point at a longer "Full text" file, and wraps the JSON in a few lines of notes */
function parse(path: string): any {
  let s = readFileSync(path, 'utf8')
  const full = /Full text: (\/\S+?\.txt)/.exec(s)?.[1]
  if (full && existsSync(full)) s = readFileSync(full, 'utf8')
  const j = s.indexOf('{"data"') >= 0 ? s.indexOf('{"data"') : s.indexOf('{"meta"')
  if (j < 0) return { data: [] }
  // the JSON object ends where its braces balance
  let depth = 0, inStr = false, esc = false
  for (let k = j; k < s.length; k++) {
    const ch = s[k]
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue }
    if (ch === '"') inStr = true; else if (ch === '{') depth++; else if (ch === '}' && --depth === 0) return JSON.parse(s.slice(j, k + 1))
  }
  throw new Error('no complete JSON in the result file')
}
const allowed = call.kind === 'team' ? [call.query.match(/from:(\w+)/)![1]] : [...H.league[call.sport], ...H.insiders[call.sport]]
const teamOf = Object.fromEntries(Object.entries(H.teams[call.sport]).map(([id, t]) => [t.handle.toLowerCase(), `${call.sport}:${id}`]))
const json = parse(file)
// fan calls: every official, league and insider account of the sport is excluded; the rest is filtered and ranked by likes
const why: Record<string, number> = {}
const official = [...Object.values(H.teams[call.sport]).map(t => t.handle), ...H.league[call.sport], ...H.insiders[call.sport]]
// and so is every known media account; call.fan holds the words a post must use to be about this game
const M: MediaAccounts = JSON.parse(readFileSync(new URL('./media_accounts.json', import.meta.url).pathname, 'utf8'))
const media = Object.entries(M).filter(([k, v]) => Array.isArray(v) && k !== 'note').flatMap(([, v]) => v as string[])
const likes: Record<string, number> = {}
let posts: XPost[] = call.kind === 'fan' ? readFans(json, official, why, { media, game: call.fan, likes }) : readSearch(json, allowed, teamOf)
if (PAGE2) {
  // add to the first page: best liked first, no repeats, at most perGame
  const prev = JSON.parse(readFileSync(`${DIR}res-${n}.json`, 'utf8'))
  Object.assign(likes, prev.likes ?? {})
  const all = new Map<string, XPost>([...(prev.posts as XPost[]), ...posts].map(p => [p.id, p]))
  posts = [...all.values()].sort((a, b) => (likes[b.id] ?? 0) - (likes[a.id] ?? 0)).slice(0, FAN.perGame)
}
writeFileSync(`${DIR}res-${n}.json`, JSON.stringify({ call: Number(n), posts, ...(call.kind === 'fan' ? { likes } : {}) }))
const dropped = Object.entries(why).map(([k, v]) => `${k} ${v}`).join(', ')
console.log(`call ${n}${PAGE2 ? ' page 2' : ''} (${call.kind} ${call.team ?? call.games[0] ?? call.sport}): ${posts.length} posts kept of ${json?.data?.length ?? 0}${dropped ? ` (dropped: ${dropped})` : ''}`)
const next = json?.meta?.next_token
if (call.kind === 'fan' && !PAGE2 && posts.length < FAN_MORE_BELOW && next) console.log(`MORE ${n} ${JSON.stringify({ query: call.query, start_time: call.start_time, end_time: call.end_time, ...FAN_FIELDS, next_token: next })}`)

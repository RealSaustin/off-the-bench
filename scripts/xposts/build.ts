/**
 * Step 3: merge the call results into public/data/xposts.json.
 *   npx tsx scripts/xposts/build.ts
 * Team posts go to the planned game whose window (3 h before to 6 h after the start) holds them; league and insider
 * posts go to a game when they name one of its teams. Games and teams refreshed now are replaced; older ones are kept 5 days.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dropRepeatFans, EMPTY_STORE, gamesForLeaguePost, mergeStore, pickForGame, type PlanCall, type PlanGame, type XPost, type XStore } from '../../src/hub/xposts'

const DIR = new URL('./work/', import.meta.url).pathname
const OUT = new URL('../../public/data/xposts.json', import.meta.url).pathname
const plan: { games: PlanGame[]; calls: PlanCall[] } = JSON.parse(readFileSync(`${DIR}plan.json`, 'utf8'))
const byKey = new Map(plan.games.map(g => [g.key, g]))
const inWindow = (p: XPost, g: PlanGame) => { const t = Date.parse(p.at), s = Date.parse(g.start); return t >= s - 3 * 3600e3 && t <= s + 6 * 3600e3 }
const perGame = new Map<string, XPost[]>(), perTeam = new Map<string, XPost[]>()
const add = (m: Map<string, XPost[]>, k: string, p: XPost) => { if (!m.has(k)) m.set(k, []); m.get(k)!.push(p) }
const done = new Set<number>()
for (const f of readdirSync(DIR).filter(f => /^res-\d+\.json$/.test(f))) {
  const r: { call: number; posts: XPost[] } = JSON.parse(readFileSync(DIR + f, 'utf8'))
  const c = plan.calls[r.call]; if (!c) continue
  done.add(r.call)
  const gs = c.games.map(k => byKey.get(k)!).filter(Boolean)
  for (const p of r.posts) {
    if (c.kind === 'fan') continue
    if (c.kind === 'team') { add(perTeam, c.team!, p); for (const g of gs) if (inWindow(p, g)) add(perGame, g.key, p) }
    else for (const k of gamesForLeaguePost(p, gs)) add(perGame, k, p)
  }
}
const fans = new Map<string, XPost[]>()
for (const f of readdirSync(DIR).filter(f => /^res-\d+\.json$/.test(f))) {
  const r: { call: number; posts: XPost[] } = JSON.parse(readFileSync(DIR + f, 'utf8'))
  const c = plan.calls[r.call]; if (c?.kind === 'fan') fans.set(c.games[0], r.posts)
}
const repeat = dropRepeatFans(fans)
if (repeat.length) console.log(`fan accounts in several games dropped: ${repeat.join(', ')}`)
const prev: XStore = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : EMPTY_STORE
const prevGame = (k: string) => (prev.games[k] ?? []).map(i => prev.posts[i]).filter(Boolean)
const games: Record<string, XPost[]> = {}, teams: Record<string, XPost[]> = {}
// a game's official part is replaced only when every official call that covers it came back, and its fan part only when its fan
// search came back; the other part is kept from the last file, so a fan-only or official-only run never wipes the rest
for (const g of plan.games) {
  const covering = plan.calls.map((c, i) => [c, i] as const).filter(([c]) => c.kind !== 'fan' && c.games.includes(g.key))
  const offFresh = covering.length > 0 && covering.every(([, i]) => done.has(i))
  const fanFresh = fans.has(g.key)
  if (!offFresh && !fanFresh) continue
  const off = offFresh ? pickForGame(perGame.get(g.key) ?? [], g.teams.map(t => t.key)) : prevGame(g.key).filter(p => p.kind !== 'fan')
  const fan = fanFresh ? fans.get(g.key)! : prevGame(g.key).filter(p => p.kind === 'fan')
  games[g.key] = [...off, ...fan]
}
plan.calls.forEach((c, i) => { if (c.kind === 'team' && done.has(i)) teams[c.team!] = perTeam.get(c.team!) ?? [] })
const next = mergeStore(prev, { games, teams }, Date.now())
writeFileSync(OUT, JSON.stringify(next))
const withPosts = Object.values(games).filter(p => p.length).length
const fanCount = [...fans.values()].reduce((n, p) => n + p.length, 0)
console.log(`fan posts kept: ${fanCount} across ${[...fans.values()].filter(p => p.length).length} games`)
console.log(`calls answered ${done.size}/${plan.calls.length}; games refreshed ${Object.keys(games).length} (${withPosts} with posts); file: ${Object.keys(next.games).length} games, ${Object.keys(next.teams).length} teams, ${Object.keys(next.posts).length} posts, ${(JSON.stringify(next).length / 1024).toFixed(0)} KB`)

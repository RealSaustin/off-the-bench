/* College backtest. Usage: BT_SPORT=cbb tsx scripts/backtest/cbb.ts [--n 1000] [--from 20251117] [--to 20251207] [--shard 0/1] [--out f.json] [--set CBB_TUNING.hca=0.012 ...]
   Point in time: player and team stats from games before each date, a 2024-25 prior, and schedule adjusted ratings fit on results before the date. */
import fs from 'node:fs'
import { setHoops } from '../../src/league'
setHoops('CBB')
import { loadIndex, readGame, loadPrior, SeasonState, evalGame, type GameRec } from './lib'
import { CBB_TUNING } from '../../src/sim/engine'
import { CBB_PARAMS } from '../../src/data/espnProfiles'
import { registerCbbTeams, type NbaTeamInfo } from '../../src/data/nbaTeams'
import { d1Teams, results, chainRatings, priorWithNonD1 } from '../../pipeline/cbbService'
import { fitRatings } from '../../src/data/ratings'

const args = process.argv.slice(2)
const get = (k: string, d?: string) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d }
const n = Number(get('n', '1000'))
const from = get('from', '20251117')!, to = get('to', '20251207')!
const [sh, shN] = get('shard', '0/1')!.split('/').map(Number)
const out = get('out', '.cache/backtest-cbb/out.json')!
const RP = { keep: 0.6, priorGames: 6 }
const roots: Record<string, Record<string, number>> = { CBB_TUNING: CBB_TUNING as never, CBB_PARAMS: CBB_PARAMS as never, RP }
args.forEach((a, i) => {
  if (a !== '--set') return
  const [p, val] = args[i + 1].split('='); const [root, key] = p.split('.')
  if (!(key in roots[root])) throw new Error('Unknown parameter ' + p)
  roots[root][key] = Number(val)
})

const t0 = Date.now()
const d1 = await d1Teams()
const d1Ids = new Set(d1.map(t => t.espnId))
const index = loadIndex()
// Opponents outside D1 still need a registry entry
const extra = new Map<string, NbaTeamInfo>()
const games = index.map(r => readGame(r.id))
for (const g of games) for (const s of [g.home, g.away]) if (!d1Ids.has(s.id) && !extra.has(s.id)) extra.set(s.id, { espnId: s.id, abbr: s.abbr, city: s.abbr, nick: '', color: '#555', name: s.abbr })
registerCbbTeams([...d1, ...extra.values()])

// Ratings prior: the full 2024-25 season, from ESPN scoreboards (cached for a year)
const r2425 = await results('20241104', '20250406', '20991231')
const prior = chainRatings([r2425], d1Ids, 1, 1)
const priorKeep = Object.fromEntries(Object.entries(prior).map(([k, v]) => [k, v * RP.keep]))
const cur = games.map(g => ({ date: g.date.slice(0, 10).replace(/-/g, ''), home: g.home.id, away: g.away.id, hs: g.home.score, as: g.away.score, neutral: g.neutral }))
const ratingsByDay = new Map<string, Record<string, number>>()
const ratingsBefore = (day: string) => {
  let r = ratingsByDay.get(day)
  if (!r) { const gs = cur.filter(x => x.date < day); r = fitRatings(gs, priorWithNonD1(gs, priorKeep, d1Ids), RP.priorGames).ratings; ratingsByDay.set(day, r) }
  return r
}

const pr = await loadPrior(2026)
const state = new SeasonState(2026)
const recs: GameRec[] = []
let idx = 0, attempted = 0
const skipped: string[] = []
for (const g of games) {
  const ymd = g.date.slice(0, 10).replace(/-/g, '')
  // Test only D1 against D1 with ESPN lines, the games the site shows
  const eligible = ymd >= from && ymd <= to && d1Ids.has(g.home.id) && d1Ids.has(g.away.id) && g.odds && Number.isFinite(g.odds.spreadHome)
  if (eligible && idx++ % shN === sh) {
    attempted++
    const r = evalGame(g, state, pr, n, { injuries: 'inferred', ratings: ratingsBefore(ymd) })
    if (r) recs.push(r); else skipped.push(`${ymd} ${g.away.abbr}@${g.home.abbr}`)
  }
  state.add(g)
}
fs.writeFileSync(out, JSON.stringify({ meta: { n, from, to, sets: args.filter((_, i) => args[i - 1] === '--set'), games: recs.length, attempted, skipped, seconds: (Date.now() - t0) / 1000 }, recs }))
console.log(`cbb shard ${sh}/${shN}: ${recs.length}/${attempted} games in ${((Date.now() - t0) / 1000).toFixed(0)}s`)

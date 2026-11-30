/* Runs one shard of the backtest. Usage: tsx scripts/backtest/shard.ts --shard 0/3 --n 800 --out file.json [--stride 1] [--from 20251021] [--to 20270101] [--inj inferred] [--set TUNING.hca=0.004 ...] */
import fs from 'node:fs'
import { loadIndex, readGame, loadPrior, SeasonState, evalGame, type GameRec, type InjuryMode } from './lib'
import { TUNING } from '../../src/sim/engine'
import { CALIB, PARAMS } from '../../src/data/espnProfiles'

const args = process.argv.slice(2)
const get = (k: string, d?: string) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d }
const [sh, shN] = (get('shard', '0/1') as string).split('/').map(Number)
const n = Number(get('n', '800')), stride = Number(get('stride', '1'))
const from = get('from', '20241001') as string, to = get('to', '20271001') as string
const inj = get('inj', 'inferred') as InjuryMode
const out = get('out', '.cache/backtest/out.json') as string
const roots: Record<string, Record<string, number>> = { TUNING: TUNING as never, CALIB: CALIB as never, PARAMS: PARAMS as never }
args.forEach((a, i) => {
  if (a !== '--set') return
  const [path, val] = args[i + 1].split('=')
  const [root, key] = path.split('.')
  if (!(key in roots[root])) throw new Error('Unknown parameter ' + path)
  roots[root][key] = Number(val)
})

const index = loadIndex()
const priors = new Map<number, Awaited<ReturnType<typeof loadPrior>>>()
const recs: GameRec[] = []
let state: SeasonState | null = null
let idx = 0, attempted = 0
const skipped: string[] = []
const t0 = Date.now()
for (const row of index) {
  const g = readGame(row.id)
  if (!state || state.season !== g.season) state = new SeasonState(g.season)
  if (!priors.has(g.season)) priors.set(g.season, await loadPrior(g.season))
  const ymd = g.date.slice(0, 10).replace(/-/g, '')
  const mine = ymd >= from && ymd <= to && idx % stride === 0 && Math.floor(idx / stride) % shN === sh
  if (mine) {
    const r = evalGame(g, state, priors.get(g.season)!, n, { injuries: inj })
    attempted++
    if (r) recs.push(r); else skipped.push(g.date.slice(0, 10) + ' ' + g.away.abbr + '@' + g.home.abbr)
  }
  state.add(g)
  idx++
}
fs.writeFileSync(out, JSON.stringify({ meta: { n, stride, from, to, inj, sets: args.filter((_, i) => args[i - 1] === '--set'), games: recs.length, attempted, skipped, seconds: (Date.now() - t0) / 1000 }, recs }))
console.log(`shard ${sh}/${shN}: ${recs.length} games in ${((Date.now() - t0) / 1000).toFixed(0)}s`)

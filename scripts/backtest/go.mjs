// Orchestrates a backtest run: node scripts/backtest/go.mjs --tag base --n 800 [--stride 1] [--shards 3] [--set TUNING.hca=0.004]... [--inj inferred] [--from 20251001] [--to ...]
import { spawn } from 'node:child_process'
const args = process.argv.slice(2)
const get = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d }
const tag = get('tag', 'run'), shards = Number(get('shards', '3'))
const pass = []
for (let i = 0; i < args.length; i++) if (['--n', '--stride', '--inj', '--from', '--to'].includes(args[i]) || args[i] === '--set') { pass.push(args[i], args[i + 1]); i++ }
await Promise.all(Array.from({ length: shards }, (_, s) => new Promise((res, rej) => {
  const c = spawn('npx', ['tsx', 'scripts/backtest/shard.ts', '--shard', `${s}/${shards}`, '--out', `.cache/backtest/out-${tag}-${s}.json`, ...pass], { stdio: ['ignore', 'inherit', 'inherit'] })
  c.on('exit', code => (code === 0 ? res() : rej(new Error('shard failed ' + s))))
})))
console.log('done', tag)

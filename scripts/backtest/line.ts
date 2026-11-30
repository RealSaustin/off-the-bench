// prints one compact comparison line for a tag: tuning half (before split) and held out half (from split)
import fs from 'node:fs'
import { aggregate } from './aggregate'
const [tag, split] = [process.argv[2], process.argv[3] ?? '20260201']
const files = fs.readdirSync('.cache/backtest').filter(f => f.startsWith(`out-${tag}-`))
const all = files.flatMap(f => JSON.parse(fs.readFileSync('.cache/backtest/' + f, 'utf8')).recs)
const sims = JSON.parse(fs.readFileSync('.cache/backtest/' + files[0], 'utf8')).meta.n
const ymd = (r: any) => r.date.slice(0, 10).replace(/-/g, '')
const f = (x: number, d = 3) => x.toFixed(d)
const row = (name: string, rs: any[]) => {
  const a = aggregate(rs, sims)
  return `${name} n${a.games} brierSub ${f(a.win.brierSub, 4)} (mkt ${f(a.win.brierMarket, 4)}) lossSub ${f(a.win.loss, 4)} mMAE ${f(a.margin.maeSim, 2)} slope ${f(a.margin.slope, 2)} totBias ${f(a.total.biasSim, 2)} totMAE ${f(a.total.maeSim, 2)} FT1 ${f(a.first.methodSim[2], 3)}/${f(a.first.methodActual[2], 3)} PTSmae ${f(a.players.PTS.mae, 2)} cov80 PTS ${f(a.players.PTS.cover80, 2)} PRA ${f(a.players.PRA.cover80, 2)} MIN ${f(a.players.MIN.cover80, 2)}`
}
console.log(`[${tag}]\n ${row('tune', all.filter(r => ymd(r) < split))}\n ${row('hold', all.filter(r => ymd(r) >= split))}`)

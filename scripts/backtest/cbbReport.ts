/* Summarises college backtest shards. Usage: tsx scripts/backtest/cbbReport.ts out1.json [out2.json ...] [--json data/cbb-model-report.json] */
import fs from 'node:fs'
import type { GameRec } from './lib'
const args = process.argv.slice(2)
const ji = args.indexOf('--json')
const jsonOut = ji >= 0 ? args[ji + 1] : null
const files = args.filter((a, i) => !a.startsWith('--') && (ji < 0 || i !== ji + 1))
const recs: GameRec[] = files.flatMap(f => JSON.parse(fs.readFileSync(f, 'utf8')).recs)
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
const sd = (a: number[]) => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))) }
const rmse = (a: number[]) => Math.sqrt(mean(a.map(x => x * x)))
const devig = (h: number, a: number) => { const p = (o: number) => (o < 0 ? -o / (-o + 100) : 100 / (o + 100)); const ph = p(h), pa = p(a); return ph / (ph + pa) }
const g = recs.filter(r => r.mkt && Number.isFinite(r.mkt.total) && Number.isFinite(r.mkt.spreadHome))
const realPts = g.flatMap(r => [r.actual.hs, r.actual.as]), simPts = g.flatMap(r => [r.sim.homeMean, r.sim.awayMean])
const simTeamSd = Math.sqrt(sd(simPts) ** 2 + mean(g.flatMap(r => [(r.sim.sdH ?? 0) ** 2, (r.sim.sdA ?? 0) ** 2])))
const realM = g.map(r => r.actual.hs - r.actual.as), realT = g.map(r => r.actual.hs + r.actual.as)
const simM = g.map(r => r.sim.mean), mktM = g.map(r => -r.mkt!.spreadHome)
const simT = g.map(r => r.sim.mt), mktT = g.map(r => r.mkt!.total)
const ml = g.filter(r => r.mkt!.mlHome && r.mkt!.mlAway && r.actual.hs !== r.actual.as)
const win = (r: GameRec) => (r.actual.hs > r.actual.as ? 1 : 0)
const brier = (f: (r: GameRec) => number) => mean(ml.map(r => (f(r) - win(r)) ** 2))
// Against the spread: side the sim prefers, pushes dropped
const ats = g.map(r => { const edge = r.sim.mean + r.mkt!.spreadHome; const res = realM[g.indexOf(r)] + r.mkt!.spreadHome; return res === 0 ? null : (edge > 0) === (res > 0) ? 1 : 0 }).filter((x): x is 0 | 1 => x !== null)
const ou = g.map((r, i) => { const res = realT[i] - r.mkt!.total; return res === 0 ? null : (r.sim.mt > r.mkt!.total) === (res > 0) ? 1 : 0 }).filter((x): x is 0 | 1 => x !== null)
const st = recs.flatMap(r => r.players.filter(p => p.st))
const pm = (k: string) => { const x = st.filter(p => p.k === k); return { n: x.length, sim: +mean(x.map(p => p.mean)).toFixed(2), real: +mean(x.map(p => p.actual)).toFixed(2), mae: +mean(x.map(p => Math.abs(p.mean - p.actual))).toFixed(2) } }
const out = {
  games: g.length, from: g.map(r => r.date).sort()[0]?.slice(0, 10), to: g.map(r => r.date).sort().at(-1)?.slice(0, 10),
  teamPoints: { realMean: +mean(realPts).toFixed(2), simMean: +mean(simPts).toFixed(2), realSd: +sd(realPts).toFixed(2), simSd: +simTeamSd.toFixed(2) },
  margin: { realSd: +sd(realM).toFixed(2), simSd: +mean(g.map(r => r.sim.sdM)).toFixed(2), residSdSim: +sd(realM.map((m, i) => m - simM[i])).toFixed(2), residSdMkt: +sd(realM.map((m, i) => m - mktM[i])).toFixed(2), maeSim: +mean(realM.map((m, i) => Math.abs(m - simM[i]))).toFixed(2), maeMkt: +mean(realM.map((m, i) => Math.abs(m - mktM[i]))).toFixed(2), sdSimMeans: +sd(simM).toFixed(2), sdMktMeans: +sd(mktM).toFixed(2), simVsMktCorr: +(mean(simM.map((s, i) => (s - mean(simM)) * (mktM[i] - mean(mktM)))) / sd(simM) / sd(mktM)).toFixed(3) },
  total: { realMean: +mean(realT).toFixed(2), simMean: +mean(simT).toFixed(2), mktMean: +mean(mktT).toFixed(2), maeSim: +mean(realT.map((t, i) => Math.abs(t - simT[i]))).toFixed(2), maeMkt: +mean(realT.map((t, i) => Math.abs(t - mktT[i]))).toFixed(2), simSd: +mean(g.map(r => r.sim.sdT)).toFixed(2), residSdMkt: +sd(realT.map((t, i) => t - mktT[i])).toFixed(2) },
  moneyline: { games: ml.length, brierSim: +brier(r => r.sim.pHome).toFixed(4), brierMkt: +brier(r => devig(r.mkt!.mlHome!, r.mkt!.mlAway!)).toFixed(4), brierCoin: 0.25 },
  sides: { atsGames: ats.length, atsHit: +mean(ats).toFixed(3), ouGames: ou.length, ouHit: +mean(ou).toFixed(3) },
  starters: { PTS: pm('PTS'), REB: pm('REB'), AST: pm('AST'), MIN: pm('MIN') },
  homeAdv: { realMarginMean: +mean(realM).toFixed(2), simMarginMean: +mean(simM).toFixed(2), mktMarginMean: +mean(mktM).toFixed(2) },
}
console.log(JSON.stringify(out, null, 1))
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ league: 'CBB', builtAt: Date.now(), ...out }))

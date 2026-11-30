/* Calibration study. Fits recalibration maps on one season and scores them on the other, so the gain is out of sample.
 * Usage: tsx scripts/backtest/calib.ts <tag> [--write]   (--write fits on all seasons and writes src/sim/calibration.json) */
import fs from 'node:fs'
import type { GameRec } from './lib'
import { LINE_Q } from './lib'

const tag = process.argv[2] ?? 'base3'
const write = process.argv.includes('--write')
const files = fs.readdirSync('.cache/backtest').filter(f => f.startsWith(`out-${tag}-`))
const recs: GameRec[] = files.flatMap(f => JSON.parse(fs.readFileSync('.cache/backtest/' + f, 'utf8')).recs)
const logit = (p: number) => { const q = Math.min(1 - 1e-4, Math.max(1e-4, p)); return Math.log(q / (1 - q)) }
const sig = (x: number) => 1 / (1 + Math.exp(-x))

/** Logistic fit of y on a*logit(p)+b with a small ridge toward (1, 0) so thin samples cannot invent a wild map */
function fitLogit(ps: number[], ys: number[], ridge = 0): { a: number; b: number } {
  let a = 1, b = 0
  const xs = ps.map(logit)
  for (let it = 0; it < 40; it++) {
    let ga = ridge * (a - 1), gb = 0, haa = ridge, hab = 0, hbb = 1e-9
    for (let i = 0; i < xs.length; i++) {
      const p = sig(a * xs[i] + b), e = p - ys[i], w = p * (1 - p)
      ga += e * xs[i]; gb += e; haa += w * xs[i] * xs[i]; hab += w * xs[i]; hbb += w
    }
    const det = haa * hbb - hab * hab
    const da = (hbb * ga - hab * gb) / det, db = (haa * gb - hab * ga) / det
    a -= da; b -= db
    if (Math.abs(da) + Math.abs(db) < 1e-9) break
  }
  return { a, b }
}
const loss = (ps: number[], ys: number[]) => ps.reduce((t, p, i) => t - (ys[i] ? Math.log(Math.max(1e-6, p)) : Math.log(Math.max(1e-6, 1 - p))), 0) / ps.length
const brier = (ps: number[], ys: number[]) => ps.reduce((t, p, i) => t + (p - ys[i]) ** 2, 0) / ps.length
const apply = (m: { a: number; b: number }, ps: number[]) => ps.map(p => sig(m.a * logit(p) + m.b))
const seasons = [...new Set(recs.map(r => r.season))].filter(s => recs.filter(r => r.season === s).length > 300).sort()
const out: Record<string, any> = {}
const rep: any[] = []

function study(name: string, get: (rs: GameRec[]) => { p: number[]; y: number[] }, ridge = 0) {
  console.log(`\n## ${name}`)
  const all = get(recs)
  const fit = fitLogit(all.p, all.y, ridge)
  out[name] = { a: +fit.a.toFixed(4), b: +fit.b.toFixed(4), n: all.p.length }
  for (const test of seasons) {
    const train = seasons.filter(s => s !== test)
    const tr = get(recs.filter(r => train.includes(r.season))), te = get(recs.filter(r => r.season === test))
    if (te.p.length < 50 || tr.p.length < 50) continue
    const m = fitLogit(tr.p, tr.y, ridge)
    const cal = apply(m, te.p)
    rep.push({ kind: 'prob', name, test, n: te.p.length, a: +m.a.toFixed(3), b: +m.b.toFixed(3), logBefore: loss(te.p, te.y), logAfter: loss(cal, te.y), brierBefore: brier(te.p, te.y), brierAfter: brier(cal, te.y) })
    console.log(`test ${test} (fit on ${train.join('+')}) n${te.p.length} map a ${m.a.toFixed(3)} b ${m.b.toFixed(3)} | logloss ${loss(te.p, te.y).toFixed(4)} -> ${loss(cal, te.y).toFixed(4)} | brier ${brier(te.p, te.y).toFixed(4)} -> ${brier(cal, te.y).toFixed(4)}`)
  }
  console.log(`all-season fit a ${fit.a.toFixed(3)} b ${fit.b.toFixed(3)} n${all.p.length}`)
}

study('win', rs => ({ p: rs.map(r => r.sim.pHome), y: rs.map(r => (r.actual.hs > r.actual.as ? 1 : 0)) }))

// margin and total as linear recalibration of the mean: actual = a + b * sim
function lin(name: string, get: (r: GameRec) => [number, number]) {
  console.log(`\n## ${name} (actual = a + b * sim)`)
  const fitOf = (rs: GameRec[]) => { const xy = rs.map(get); const n = xy.length; const mx = xy.reduce((t, v) => t + v[0], 0) / n, my = xy.reduce((t, v) => t + v[1], 0) / n; let sxy = 0, sxx = 0; for (const [x, y] of xy) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2 } const b = sxy / sxx; return { a: my - b * mx, b } }
  const mae = (rs: GameRec[], m: { a: number; b: number }) => rs.reduce((t, r) => { const [x, y] = get(r); return t + Math.abs(y - (m.a + m.b * x)) }, 0) / rs.length
  const fit = fitOf(recs); out[name] = { a: +fit.a.toFixed(4), b: +fit.b.toFixed(4), n: recs.length }
  for (const test of seasons) {
    const tr = recs.filter(r => r.season !== test), te = recs.filter(r => r.season === test)
    const m = fitOf(tr)
    rep.push({ kind: 'mae', name, test, n: te.length, maeBefore: mae(te, { a: 0, b: 1 }), maeAfter: mae(te, m) })
    console.log(`test ${test} fit ${m.a.toFixed(2)} + ${m.b.toFixed(3)} x | mae ${mae(te, { a: 0, b: 1 }).toFixed(3)} -> ${mae(te, m).toFixed(3)}`)
  }
  console.log(`all fit ${fit.a.toFixed(2)} + ${fit.b.toFixed(3)} x`)
}
lin('margin', r => [r.sim.mean, r.actual.hs - r.actual.as])
lin('total', r => [r.sim.mt, r.actual.hs + r.actual.as])

// Player lines, per stat
for (const k of ['PTS', 'REB', 'AST', '3PM', 'PRA']) {
  study('prop_' + k, rs => {
    const p: number[] = [], y: number[] = []
    for (const r of rs) for (const pl of r.players) if (pl.k === k) for (const l of pl.lines) { p.push(l[1]); y.push(l[2]) }
    return { p, y }
  })
}

// First scorer: temper and mix with a minutes based prior. q_i = (1-lam) p_i^g / sum + lam * m_i^d / sum
console.log('\n## first scorer')
const firstRecs = (rs: GameRec[]) => rs.filter(r => r.first && r.first.fact)
function firstLoss(rs: GameRec[], g: number, lam: number, d: number, eps: number, sb = 1): number {
  let t = 0, n = 0
  for (const r of firstRecs(rs)) {
    const f = r.first!, fs_ = f.fsim
    const sp = fs_.reduce((a, x) => a + Math.pow(Math.max(x.p, 1e-6), g), 0)
    const wm = (x: typeof fs_[number]) => Math.pow(Math.max(x.m, 1), d) * (x.st ? sb : 1)
    const sm = fs_.reduce((a, x) => a + wm(x), 0)
    const q = (x: typeof fs_[number]) => (1 - eps) * ((1 - lam) * Math.pow(Math.max(x.p, 1e-6), g) / sp + lam * wm(x) / sm)
    const hit = fs_.find(x => x.id === f.fact!.id)
    t += -Math.log(hit ? q(hit) : eps / 8); n++
  }
  return t / n
}
const grid: { g: number; lam: number; d: number; eps: number; sb: number; loss: number }[] = []
for (const g of [0.6, 0.8, 1]) for (const lam of [0, 0.3, 0.5, 0.7, 0.9]) for (const d of [0.5, 1, 2]) for (const eps of [0.05, 0.08, 0.12]) for (const sb of [1, 2, 4]) grid.push({ g, lam, d, eps, sb, loss: 0 })
const lossOn = (ss: number[], x: typeof grid[number]) => firstLoss(recs.filter(r => ss.includes(r.season)), x.g, x.lam, x.d, x.eps, x.sb)
console.log('baseline (g1 lam0 eps0.0001):', seasons.map(s => `${s} ${firstLoss(recs.filter(r => r.season === s), 1, 0, 1, 1e-4).toFixed(4)}`).join(' | '))
for (const test of seasons) {
  const tr = seasons.filter(s => s !== test)
  let best = grid[0], bl = 1e9
  for (const x of grid) { const l = lossOn(tr, x); if (l < bl) { bl = l; best = x } }
  rep.push({ kind: 'first', name: 'first', test, n: firstRecs(recs.filter(r => r.season === test)).length, params: best, trainLoss: bl, testLoss: lossOn([test], best), rawLoss: firstLoss(recs.filter(r => r.season === test), 1, 0, 1, 1e-4), uniform: Math.log(20) })
  console.log(`test ${test}: best on ${tr.join('+')}: g ${best.g} lam ${best.lam} d ${best.d} eps ${best.eps} sb ${best.sb} train ${bl.toFixed(4)} -> test ${lossOn([test], best).toFixed(4)} (uniform over 20 = ${Math.log(20).toFixed(4)})`)
}
let best = grid[0], bl = 1e9
for (const x of grid) { const l = lossOn(seasons, x); if (l < bl) { bl = l; best = x } }
out.first = { g: best.g, lam: best.lam, d: best.d, eps: best.eps, sb: best.sb, n: firstRecs(recs).length }
console.log('all-season best', JSON.stringify(out.first), bl.toFixed(4))
void LINE_Q
// player prop slopes come from calib2.ts and nfl-calib.ts at external lines; keep them, and drop this script's old sim quantile prop maps
if (write) { const prev = JSON.parse(fs.readFileSync('src/sim/calibration.json', 'utf8')); for (const k of Object.keys(out)) if (k.startsWith('prop_')) delete (out as Record<string, unknown>)[k]; fs.writeFileSync('src/sim/calibration.json', JSON.stringify({ ...out, props: prev.props }, null, 1)); fs.writeFileSync('data/calibration-report.json', JSON.stringify(rep)) }

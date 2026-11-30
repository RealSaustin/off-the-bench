/* Prop calibration report at the analyzer's lines (L10 median) and at sim quantile lines.
 * Usage: tsx scripts/backtest/calib2.ts <glob prefix e.g. .cache/backtest/out-cal0-> [--split season|date:YYYY-MM-DD] [--json out.json] */
import fs from 'node:fs'
import path from 'node:path'
const pre = process.argv[2]
const dir = path.dirname(pre), base = path.basename(pre)
const files = fs.readdirSync(dir).filter(f => f.startsWith(base) && f.endsWith('.json'))
const recs: any[] = files.flatMap(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).recs)
const argv = process.argv.slice(3)
const split = argv[argv.indexOf('--split') + 1] ?? 'season'
const grp = (r: any) => split.startsWith('date:') ? (r.date.slice(0, 10) < split.slice(5) ? 'A' : 'B') : String(r.season)
const logit = (p: number) => { const q = Math.min(1 - 1e-4, Math.max(1e-4, p)); return Math.log(q / (1 - q)) }
const sig = (x: number) => 1 / (1 + Math.exp(-x))
function fit(ps: number[], ys: number[]) { let a = 1, b = 0; const xs = ps.map(logit)
  for (let it = 0; it < 50; it++) { let ga = 0, gb = 0, haa = 1e-9, hab = 0, hbb = 1e-9
    for (let i = 0; i < xs.length; i++) { const p = sig(a * xs[i] + b), e = p - ys[i], w = p * (1 - p); ga += e * xs[i]; gb += e; haa += w * xs[i] ** 2; hab += w * xs[i]; hbb += w }
    const det = haa * hbb - hab * hab, da = (hbb * ga - hab * gb) / det, db = (haa * gb - hab * ga) / det; a -= da; b -= db; if (Math.abs(da) + Math.abs(db) < 1e-9) break }
  return { a, b } }
/** Slope only (shrink toward 50%, no lean to either side): 1D Newton on a */
function fit0(ps: number[], ys: number[]) { let a = 1; const xs = ps.map(logit)
  for (let it = 0; it < 50; it++) { let g = 0, h = 1e-9; for (let i = 0; i < xs.length; i++) { const p = sig(a * xs[i]), e = p - ys[i]; g += e * xs[i]; h += p * (1 - p) * xs[i] ** 2 } const d = g / h; a -= d; if (Math.abs(d) < 1e-10) break }
  return { a, b: 0 } }
const ll = (ps: number[], ys: number[]) => ps.reduce((t, p, i) => t - Math.log(Math.max(1e-4, ys[i] ? p : 1 - p)), 0) / ps.length
const br = (ps: number[], ys: number[]) => ps.reduce((t, p, i) => t + (p - ys[i]) ** 2, 0) / ps.length
const BINS = [0.5, 0.6, 0.7, 0.8, 0.9, 1.01]
function rel(ps: number[], ys: number[]) {
  const o = BINS.slice(0, -1).map(() => ({ n: 0, sp: 0, hit: 0 }))
  ps.forEach((p, i) => { const s = Math.max(p, 1 - p), y = p >= 0.5 ? ys[i] : 1 - ys[i]; const b = BINS.findIndex((x, j) => s >= x && s < BINS[j + 1]); if (b >= 0) { o[b].n++; o[b].sp += s; o[b].hit += y } })
  return o.map((x, j) => `${Math.round(BINS[j] * 100)}+: n${x.n} said ${x.n ? (100 * x.sp / x.n).toFixed(0) : '-'} hit ${x.n ? (100 * x.hit / x.n).toFixed(0) : '-'}`).join(' | ')
}
const stats = [...new Set(recs.flatMap(r => r.players.map((p: any) => p.k)))].filter(k => k !== 'MIN')
const groups = [...new Set(recs.map(grp))].filter(g => recs.filter(r => grp(r) === g).length > 200).sort()
const out: any = {}
console.log(`games ${recs.length}, groups ${groups.join(',')}`)
for (const k of stats) {
  const P = recs.flatMap(r => r.players.filter((p: any) => p.k === k).map((p: any) => ({ ...p, g: grp(r) })))
  const n = P.length, res = P.map(p => p.actual - p.mean)
  const rmse = Math.sqrt(res.reduce((t, v) => t + v * v, 0) / n), msd = Math.sqrt(P.reduce((t, p) => t + (p.sd ?? 0) ** 2, 0) / n)
  const bias = res.reduce((t, v) => t + v, 0) / n
  const pits = P.map(p => p.pit), pm = pits.reduce((a, b) => a + b, 0) / n, psd = Math.sqrt(pits.reduce((t, v) => t + (v - pm) ** 2, 0) / n)
  const tails = pits.filter(v => v < 0.1 || v > 0.9).length / n
  const A = P.filter(p => p.anc), ap = A.map(p => p.anc[1]), ay = A.map(p => p.anc[2])
  const Q = P.flatMap(p => p.lines), qp = Q.map((l: any) => l[1]), qy = Q.map((l: any) => l[2])
  console.log(`\n## ${k}  n${n}  bias ${bias.toFixed(2)}  real resid SD ${rmse.toFixed(2)} vs sim SD ${msd.toFixed(2)} (ratio ${(rmse / msd).toFixed(3)})  PIT sd ${psd.toFixed(3)} (0.289 ideal) tails<10/>90 ${(100 * tails).toFixed(1)}% (20 ideal)`)
  console.log(`  L10-median lines n${A.length}: logloss ${ll(ap, ay).toFixed(4)} brier ${br(ap, ay).toFixed(4)} | ${rel(ap, ay)}`)
  console.log(`  sim-quantile lines n${Q.length}: logloss ${ll(qp, qy).toFixed(4)} brier ${br(qp, qy).toFixed(4)} | ${rel(qp, qy)}`)
  out[k] = { n, bias, rmse, simSd: msd, pitSd: psd, tails, anc: { ll: ll(ap, ay), br: br(ap, ay) }, cv: [] as any[] }
  for (const te of groups) {
    const tr = A.filter(p => p.g !== te), ts = A.filter(p => p.g === te)
    if (tr.length < 200 || ts.length < 200) continue
    const m = fit0(tr.map(p => p.anc[1]), tr.map(p => p.anc[2]))
    const raw = ts.map(p => p.anc[1]), y = ts.map(p => p.anc[2]), cal = raw.map(p => sig(m.a * logit(p) + m.b))
    console.log(`  held-out ${te}: map a ${m.a.toFixed(3)} b ${m.b.toFixed(3)} | logloss ${ll(raw, y).toFixed(4)} -> ${ll(cal, y).toFixed(4)} | brier ${br(raw, y).toFixed(4)} -> ${br(cal, y).toFixed(4)}`)
    console.log(`     after: ${rel(cal, y)}`)
    out[k].cv.push({ te, a: m.a, b: m.b, llB: ll(raw, y), llA: ll(cal, y), brB: br(raw, y), brA: br(cal, y) })
  }
  const all = fit0(ap, ay); out[k].fit = { a: +all.a.toFixed(4), b: +all.b.toFixed(4), n: A.length }
}
const j = argv.indexOf('--json'); if (j >= 0) fs.writeFileSync(argv[j + 1], JSON.stringify(out, null, 1))

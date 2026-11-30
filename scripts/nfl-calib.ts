/* NFL prop calibration report from nfl-backtest.ts --props rows. Usage: tsx scripts/nfl-calib.ts rows.json [--json out.json]
 * Fits per market logistic maps at the L8 median line on one season and scores them on the other. */
import fs from 'node:fs'
const rows: any[] = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const logit = (p: number) => { const q = Math.min(1 - 1e-4, Math.max(1e-4, p)); return Math.log(q / (1 - q)) }
const sig = (x: number) => 1 / (1 + Math.exp(-x))
function fit(ps: number[], ys: number[]) { let a = 1, b = 0; const xs = ps.map(logit)
  for (let it = 0; it < 50; it++) { let ga = 0, gb = 0, haa = 1e-9, hab = 0, hbb = 1e-9
    for (let i = 0; i < xs.length; i++) { const p = sig(a * xs[i] + b), e = p - ys[i], w = p * (1 - p); ga += e * xs[i]; gb += e; haa += w * xs[i] ** 2; hab += w * xs[i]; hbb += w }
    const det = haa * hbb - hab * hab, da = (hbb * ga - hab * gb) / det, db = (haa * gb - hab * ga) / det; a -= da; b -= db; if (Math.abs(da) + Math.abs(db) < 1e-9) break }
  return { a, b } }
function fit0(ps: number[], ys: number[]) { let a = 1; const xs = ps.map(logit)
  for (let it = 0; it < 50; it++) { let g = 0, h = 1e-9; for (let i = 0; i < xs.length; i++) { const p = sig(a * xs[i]), e = p - ys[i]; g += e * xs[i]; h += p * (1 - p) * xs[i] ** 2 } const d = g / h; a -= d; if (Math.abs(d) < 1e-10) break }
  return { a, b: 0 } }
const ll = (ps: number[], ys: number[]) => ps.reduce((t, p, i) => t - Math.log(Math.max(1e-4, ys[i] ? p : 1 - p)), 0) / ps.length
const br = (ps: number[], ys: number[]) => ps.reduce((t, p, i) => t + (p - ys[i]) ** 2, 0) / ps.length
const BINS = [0.5, 0.6, 0.7, 0.8, 0.9, 1.01]
const rel = (ps: number[], ys: number[]) => { const o = BINS.slice(0, -1).map(() => ({ n: 0, sp: 0, hit: 0 }))
  ps.forEach((p, i) => { const s = Math.max(p, 1 - p), y = p >= 0.5 ? ys[i] : 1 - ys[i]; const b = BINS.findIndex((x, j) => s >= x && s < BINS[j + 1]); if (b >= 0) { o[b].n++; o[b].sp += s; o[b].hit += y } })
  return o.map((x, j) => `${Math.round(BINS[j] * 100)}+: n${x.n} said ${x.n ? (100 * x.sp / x.n).toFixed(0) : '-'} hit ${x.n ? (100 * x.hit / x.n).toFixed(0) : '-'}`).join(' | ') }
const out: any = {}
// markets pooled by stat (the app's maps are per stat)
for (const m of [...new Set(rows.map(r => r.m))]) {
  const R = rows.filter(r => r.m === m), A = R.filter(r => r.anc)
  if (A.length < 300) continue
  const res = R.map(r => r.actual - r.mu), rmse = Math.sqrt(res.reduce((t, v) => t + v * v, 0) / R.length), sd = Math.sqrt(R.reduce((t, r) => t + r.sd ** 2, 0) / R.length)
  const Q = R.flatMap(r => r.lines), ap = A.map(r => r.anc[1]), ay = A.map(r => r.anc[2])
  console.log(`\n## ${m} n${R.length} resid SD ${rmse.toFixed(2)} sim SD ${sd.toFixed(2)} ratio ${(rmse / sd).toFixed(3)}`)
  console.log(`  L8-median lines n${A.length}: logloss ${ll(ap, ay).toFixed(4)} brier ${br(ap, ay).toFixed(4)} | ${rel(ap, ay)}`)
  console.log(`  sim lines n${Q.length}: logloss ${ll(Q.map((l: any) => l[1]), Q.map((l: any) => l[2])).toFixed(4)} | ${rel(Q.map((l: any) => l[1]), Q.map((l: any) => l[2]))}`)
  out[m] = { n: A.length, ratio: rmse / sd, ll: ll(ap, ay), br: br(ap, ay), cv: [] as any[] }
  for (const te of [2024, 2025]) {
    const tr = A.filter(r => r.season !== te), ts = A.filter(r => r.season === te)
    const f = fit0(tr.map(r => r.anc[1]), tr.map(r => r.anc[2])), raw = ts.map(r => r.anc[1]), y = ts.map(r => r.anc[2]), cal = raw.map(p => sig(f.a * logit(p) + f.b))
    console.log(`  held-out ${te}: a ${f.a.toFixed(3)} b ${f.b.toFixed(3)} | logloss ${ll(raw, y).toFixed(4)} -> ${ll(cal, y).toFixed(4)} | brier ${br(raw, y).toFixed(4)} -> ${br(cal, y).toFixed(4)}\n     after: ${rel(cal, y)}`)
    out[m].cv.push({ te, a: f.a, b: f.b, llB: ll(raw, y), llA: ll(cal, y), brB: br(raw, y), brA: br(cal, y) })
  }
  const f = fit0(ap, ay); out[m].fit = { a: +f.a.toFixed(4), b: +f.b.toFixed(4), n: A.length }
}
const j = process.argv.indexOf('--json'); if (j >= 0) fs.writeFileSync(process.argv[j + 1], JSON.stringify(out, null, 1))

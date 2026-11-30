// Scores NFL backtest outputs: node scripts/nflfix/eval.mjs file1.json [file2.json ...]
import fs from 'node:fs'
const imp = x => (x < 0 ? -x / (-x + 100) : 100 / (x + 100))
const dv = (h, a) => imp(h) / (imp(h) + imp(a))
const lgt = p => Math.log(p / (1 - p)), ex = x => 1 / (1 + Math.exp(-x))
const GAP = Number(process.env.GAP ?? 0.12), SPG = Number(process.env.SPG ?? 4)
const all = []
for (const f of process.argv.slice(2)) {
  const r = JSON.parse(fs.readFileSync(f, "utf8")).rows.filter(x => x.mkt.mlHome != null && x.mkt.mlAway != null && x.week >= Number(process.env.WMIN ?? 1))
  all.push([f, r])
}
const score = (rows, pf) => { let b = 0, l = 0; for (const x of rows) { const y = x.hs > x.as ? 1 : x.hs < x.as ? 0 : 0.5; const p = Math.min(0.99, Math.max(0.01, pf(x))); b += (p - y) ** 2; l += -(y * Math.log(p) + (1 - y) * Math.log(1 - p)) } return [b / rows.length, l / rows.length] }
for (const [f, r] of all) {
  const m = x => dv(x.mkt.mlHome, x.mkt.mlAway)
  const far = x => Math.abs(x.pHome - m(x)) > GAP || Math.abs(-x.simM - x.mkt.spreadHome) > SPG
  const out = { file: f.split('/').pop(), n: r.length }
  out.mae = +(r.reduce((s, x) => s + Math.abs(x.simM - (x.hs - x.as)), 0) / r.length).toFixed(3)
  out.maeMkt = +(r.reduce((s, x) => s + Math.abs(-x.mkt.spreadHome - (x.hs - x.as)), 0) / r.length).toFixed(3)
  const f3 = a => a.map(v => +v.toFixed(4))
  out.raw = f3(score(r, x => x.pHome)); out.mkt = f3(score(r, m))
  out.blend50 = f3(score(r, x => ex(0.5 * lgt(x.pHome) + 0.5 * lgt(m(x)))))
  out.blend25 = f3(score(r, x => ex(0.25 * lgt(x.pHome) + 0.75 * lgt(m(x)))))
  out.flagToMkt = f3(score(r, x => (far(x) ? m(x) : x.pHome)))
  out.flagBlend = f3(score(r, x => (far(x) ? ex(0.5 * lgt(x.pHome) + 0.5 * lgt(m(x))) : x.pHome)))
  const fl = r.filter(far), nf = r.filter(x => !far(x))
  out.flagged = fl.length
  out.flaggedRaw = fl.length ? f3(score(fl, x => x.pHome)) : null; out.flaggedMkt = fl.length ? f3(score(fl, m)) : null
  // ATS: sim side vs closing spread, pushes out. All games and games with a 2+ point disagreement
  const ats = (rows, th) => { let w = 0, n = 0; for (const x of rows) { const line = -x.mkt.spreadHome, d = x.simM - line; if (Math.abs(d) < th) continue; const res = x.hs - x.as - line; if (res === 0) continue; n++; if ((d > 0) === (res > 0)) w++ } return `${w}/${n} ${n ? (100 * w / n).toFixed(1) : '-'}%` }
  out.ats = ats(r, 0); out.ats2 = ats(r, 2); out.atsFlagged = ats(fl, 0); out.atsUnflagged = ats(nf, 0)
  const sd = a => { const mu = a.reduce((s, x) => s + x, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - mu) ** 2, 0) / a.length) }
  out.sdSim = +sd(r.map(x => x.simM)).toFixed(2); out.sdMkt = +sd(r.map(x => -x.mkt.spreadHome)).toFixed(2)
  out.corr = (() => { const a = r.map(x => x.simM), b = r.map(x => -x.mkt.spreadHome); const ma = a.reduce((s, x) => s + x) / a.length, mb = b.reduce((s, x) => s + x) / b.length; let c = 0, va = 0, vb = 0; a.forEach((x, i) => { c += (x - ma) * (b[i] - mb); va += (x - ma) ** 2; vb += (b[i] - mb) ** 2 }); return +(c / Math.sqrt(va * vb)).toFixed(3) })()
  out.meanAbsGapPP = +(100 * r.reduce((s, x) => s + Math.abs(x.pHome - m(x)), 0) / r.length).toFixed(1)
  console.log(JSON.stringify(out))
}

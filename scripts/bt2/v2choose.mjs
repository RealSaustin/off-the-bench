// Picks, per sport, stat and role, the v2 variant with the best out of sample score (|median gap| + ECE over the offset lines), summed over folds
import fs from 'node:fs'
const R = JSON.parse(fs.readFileSync('.cache/bt2/v2/report.json', 'utf8'))
const V = ['base', 'ratio', 'cdf', 'both'], sc = s => Math.abs(s.med.gap) + s.ece
const out = {}
for (const k of Object.keys(R)) {
  const [sport, fold, stat, role] = k.split('|')
  if (sport !== 'nfl' && !role) continue
  const key = [sport, stat, role].filter(Boolean).join('|')
  ;(out[key] ??= Object.fromEntries(V.map(v => [v, 0])))
  for (const v of V) out[key][v] += sc(R[k][v]) * (fold === 'fwd' ? 1 : 1)
}
const pick = {}
for (const [k, s] of Object.entries(out)) { const best = V.reduce((a, b) => (s[b] < s[a] ? b : a)); pick[k] = best; console.log(k.padEnd(16), best.padEnd(6), V.map(v => v + ' ' + s[v].toFixed(2)).join('  ')) }
fs.writeFileSync('.cache/bt2/v2/pick.json', JSON.stringify(pick, null, 1))

import { loadDataset } from '../../pipeline/nfl/load'
const ds = await loadDataset([2023, 2024, 2025, 2026])
const asOf = { season: 2026, week: 9 }
const w = (p: any) => Math.pow(0.5, Math.max(0, (asOf.season - p.season) * 26 + (asOf.week - p.week)) / 17)
const T = ['BAL', 'JAX', 'IND', 'DAL', 'ATL', 'CIN']
let tw = 0, w26 = 0; for (const p of ds.plays) if (p.off === 'IND' && p.kind > 0 && p.season * 100 + p.week < 202609) { tw += w(p); if (p.season === 2026) w26 += w(p) }
console.log('share of recency weight on 2026 plays (IND offense):', (w26 / tw).toFixed(2))
for (const t of T) {
  const r: any = {}
  for (const s of [2025, 2026]) { let oe = 0, on = 0, de = 0, dn = 0; for (const p of ds.plays) { if (p.season !== s || p.kind === 0) continue; if (p.off === t) { oe += p.epa || 0; on++ } if (p.def === t) { de += p.epa || 0; dn++ } } r[s] = `off ${(oe / on).toFixed(3)} def ${(de / dn).toFixed(3)} net ${((oe / on) - (de / dn)).toFixed(3)}` }
  console.log(t, '2025', r[2025], '| 2026', r[2026])
}

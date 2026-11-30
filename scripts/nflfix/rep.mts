// Replacement level: pooled rates of low sample players vs the league, nflverse 2023-2026 regular season
import { loadDataset } from '../../pipeline/nfl/load'
import { loadPlayers } from '../../pipeline/nfl/players'
const ds = await loadDataset([2023, 2024, 2025, 2026]); const pl = await loadPlayers()
const pos = (id: string) => pl.get(id)?.pos ?? ''
const qdb = new Map<string, number>(), rcar = new Map<string, number>(), rtg = new Map<string, number>()
for (const p of ds.plays) { if (p.kind === 2 && p.passer) qdb.set(p.passer, (qdb.get(p.passer) ?? 0) + 1); if (p.kind === 1 && p.rusher && pos(p.rusher) !== 'QB') rcar.set(p.rusher, (rcar.get(p.rusher) ?? 0) + 1); if (p.kind === 2 && p.receiver) rtg.set(p.receiver, (rtg.get(p.receiver) ?? 0) + 1) }
type Q = { db: number; thr: number; comp: number; cy: number; int: number; sack: number; scr: number; epa: number }
const z = (): Q => ({ db: 0, thr: 0, comp: 0, cy: 0, int: 0, sack: 0, scr: 0, epa: 0 })
const bins: [string, (n: number) => boolean][] = [['<150', n => n < 150], ['150-400', n => n >= 150 && n < 400], ['400-1000', n => n >= 400 && n < 1000], ['1000+', n => n >= 1000]]
const lg = z(); const B: Record<string, Q> = Object.fromEntries(bins.map(([k]) => [k, z()]))
const add = (q: Q, p: any) => { q.db++; q.epa += p.epa || 0; if (p.sack) q.sack++; else if (p.scramble) q.scr++; else { q.thr++; if (p.comp) { q.comp++; q.cy += p.yds } if (p.int) q.int++ } }
for (const p of ds.plays) if (p.kind === 2 && p.passer && pos(p.passer) === 'QB') { add(lg, p); const n = qdb.get(p.passer)!; for (const [k, f] of bins) if (f(n)) add(B[k], p) }
const r = (q: Q) => ({ db: q.db, comp: +(q.comp / q.thr / (lg.comp / lg.thr)).toFixed(3), yc: +(q.cy / q.comp / (lg.cy / lg.comp)).toFixed(3), int: +(q.int / q.thr / (lg.int / lg.thr)).toFixed(3), sack: +(q.sack / q.db / (lg.sack / lg.db)).toFixed(3), scr: +(q.scr / q.db / (lg.scr / lg.db)).toFixed(3), epa: +(q.epa / q.db).toFixed(3) })
console.log('QB league', r(lg)); for (const [k] of bins) console.log('QB career db', k, r(B[k]))
// RB
let ln = 0, ly = 0; const rb: Record<string, [number, number]> = { '<100': [0, 0], '100-300': [0, 0], '300+': [0, 0] }
for (const p of ds.plays) if (p.kind === 1 && p.rusher && pos(p.rusher) === 'RB') { ln++; ly += p.yds; const n = rcar.get(p.rusher)!; const k = n < 100 ? '<100' : n < 300 ? '100-300' : '300+'; rb[k][0]++; rb[k][1] += p.yds }
for (const [k, [n, y]] of Object.entries(rb)) console.log('RB car', k, n, 'ypc ratio', (y / n / (ly / ln)).toFixed(3))
// receivers
for (const ps of ['WR', 'TE', 'RB']) { let t = 0, c = 0, y = 0; const b: Record<string, number[]> = { '<60': [0, 0, 0], '60-200': [0, 0, 0], '200+': [0, 0, 0] }
  for (const p of ds.plays) if (p.kind === 2 && !p.sack && !p.scramble && p.receiver && pos(p.receiver) === ps) { t++; if (p.comp) { c++; y += p.yds } const n = rtg.get(p.receiver)!; const k = n < 60 ? '<60' : n < 200 ? '60-200' : '200+'; b[k][0]++; if (p.comp) { b[k][1]++; b[k][2] += p.yds } }
  for (const [k, v] of Object.entries(b)) console.log(ps, 'tgt', k, v[0], 'catch', (v[1] / v[0] / (c / t)).toFixed(3), 'yc', (v[2] / v[1] / (y / c)).toFixed(3)) }

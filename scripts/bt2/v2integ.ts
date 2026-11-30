import fs from 'fs'
import { biasHoopsSummary } from '../../src/calibration/propBias'
import { toDist, distMean, distOver } from '../../src/calibration/propBiasV2'
const pk = (p: any) => p && ({ n: p.c.reduce((a: number, b: number) => a + b, 0), scale: p.s, min: p.m, c: Uint16Array.from(p.c) })
for (const [pre, lg] of [['nba27', 'NBA'], ['cbb', 'CBB']] as const) {
  let n = 0, ov = 0, ovB = 0, t = 0, ms = 0
  for (const f of fs.readdirSync('/workspace/propedge/.cache/bt2/v2').filter(f => f.startsWith(pre + '-'))) for (const r of JSON.parse(fs.readFileSync('/workspace/propedge/.cache/bt2/v2/' + f, 'utf8')).recs) {
    const ps = r.v2.filter((p: any) => distMean(toDist(pk(p.d.MIN))) >= 12)
    const s: any = { total: {}, home: {}, away: {}, players: ps.map((p: any) => ({ id: p.id, stats: { PTS: pk(p.d.PTS), REB: pk(p.d.REB), AST: pk(p.d.AST), '3PM': pk(p.d['3PM']) } })) }
    const base = ps.map((p: any) => toDist(pk(p.d.PTS)))
    const prof = (tm: number) => ({ players: ps.filter((p: any) => p.tm === tm).map((p: any) => ({ id: p.id, pos: p.pos, starter: p.st, gpCur: p.gp ?? undefined })) })
    const t0 = performance.now(); biasHoopsSummary(s, lg, prof(0), prof(1), r.odds?.spreadHome); ms += performance.now() - t0
    ps.forEach((p: any, i: number) => { const L = Math.floor(quant(base[i])) + 0.5; n++; ov += distOver(toDist(s.players[i].stats.PTS), L); ovB += distOver(base[i], L); t += p.a.PTS > L ? 1 : 0 })
  }
  console.log(lg, 'n', n, 'PTS over at base median line: actual', (100 * t / n).toFixed(1), 'pred base', (100 * ovB / n).toFixed(1), 'pred v2', (100 * ov / n).toFixed(1), 'ms/game', (ms / 1).toFixed(0))
}
function quant(d: any) { let c = 0; for (let i = 0; i < d.p.length; i++) { c += d.p[i]; if (c >= 0.5) return (d.min + i) / d.scale } return 0 }

// Weekly check: over-median gap of raw vs active v2 calibration on dumps in .cache/bt2/v2new (games after cutoff)
import fs from 'node:fs'
import { posGroup } from '../../src/data/espnProfiles'
import { type Dist, hoopsTier, scriptOf, hoopsPool, hoopsGroup, hoopsPhase, distMean, distQuantile, correctDist } from '../../src/calibration/propBiasV2'
import { V2_TABLES } from '../../src/calibration/propBiasV2.data'
const CUT = process.argv[2] ?? '2026-11-03T12:00Z'
const unpack = (o: any): Dist => { const n = o.c.reduce((a: number, b: number) => a + b, 0); return { min: o.m, scale: o.s, p: Float64Array.from(o.c, (v: number) => v / n) } }
const t = (V2_TABLES as any).nba
const acc: Record<string, { n: number; raw: number; cor: number; rawE: number }> = {}
const D = '.cache/bt2/v2new'
for (const f of fs.readdirSync(D).filter(f => f.endsWith('.json'))) for (const r of JSON.parse(fs.readFileSync(`${D}/${f}`, 'utf8')).recs) {
  if (r.date < CUT) continue
  const sh = r.odds?.spreadHome
  for (const p of r.v2) {
    const smin = distMean(unpack(p.d.MIN)); if (smin < 12) continue
    const tier = hoopsTier('NBA', distMean(unpack(p.d.PTS)))
    const spr = Number.isFinite(sh) ? (p.tm === 0 ? sh : -sh) : undefined
    const script = scriptOf(Math.abs(spr ?? 0) >= 10 ? spr : 0, 10)
    for (const k of ['PTS', 'REB', 'AST', '3PM']) {
      const d = unpack(p.d[k]), ph = hoopsPhase(p.gp ?? undefined)
      const c = correctDist(d, t, hoopsPool(k, p.st, ph), hoopsGroup(k, p.st, ph, tier, posGroup(p.pos || 'G'), script))
      // over-median score: P(X<actual)-ish, midrank: 1 if actual>median, .5 if equal
      const sc = (dd: Dist) => { const m = distQuantile(dd, 0.5); return p.a[k] > m ? 1 : p.a[k] === m ? 0.5 : 0 }
      const a = (acc[k] ??= { n: 0, raw: 0, cor: 0, rawE: 0 }); a.n++; a.raw += sc(d); a.cor += sc(c)
    }
  }
}
for (const [k, a] of Object.entries(acc)) console.log(k, 'n', a.n, 'raw gap', ((a.raw / a.n - .5) * 100).toFixed(1) + '%', 'calibrated gap', ((a.cor / a.n - .5) * 100).toFixed(1) + '%')

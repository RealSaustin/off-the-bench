/* Prop calibration v2 fitting and out of sample evaluation, from the raw pmf dumps in .cache/bt2/v2 (DUMP=1 runs).
   npx tsx scripts/bt2/v2fit.ts  -> .cache/bt2/v2/report.json and .cache/bt2/v2/table.json */
import fs from 'node:fs'
import { posGroup } from '../../src/data/espnProfiles'
import { type Dist, type V2Table, scaleDist, mapCdf, distMean, distOver, distQuantile, hoopsTier, scriptOf, hoopsPool, hoopsGroup, hoopsParent, hoopsPhase, nflPool, nflGroup } from '../../src/calibration/propBiasV2'

type Sport = 'nba' | 'cbb' | 'nfl'
interface Item { sport: Sport; t: number; stat: string; parent: string; pool: string; group: string; d: Dist; x: number; mean: number; smin?: number; amin?: number; st?: boolean; spr?: number; season?: number; b2b?: boolean; id: string; tier?: string }
const D = process.env.V2DIR ?? '.cache/bt2/v2'
const ld = (f: string) => JSON.parse(fs.readFileSync(`${D}/${f}`, 'utf8'))
const unpack = (o: any): Dist => { const n = o.c.reduce((a: number, b: number) => a + b, 0); return { min: o.m, scale: o.s, p: Float64Array.from(o.c, (v: number) => v / n) } }
const tnum = (iso: string) => Date.parse(iso)
const items: Item[] = []
function loadHoops(sport: 'nba' | 'cbb', prefix: string, season: number) {
  const recs = fs.readdirSync(D).filter(f => f.startsWith(prefix + '-')).flatMap(f => ld(f).recs).sort((a: any, b: any) => (a.date < b.date ? -1 : 1))
  const lastDay = new Map<string, number>()
  for (const r of recs) {
    const day = Math.floor((tnum(r.date) - 5 * 3600e3) / 864e5)
    const b2b = [r.home, r.away].map(t => lastDay.get(t) === day - 1)
    lastDay.set(r.home, day); lastDay.set(r.away, day)
    const sh = r.odds?.spreadHome
    for (const p of r.v2) {
      const min = unpack(p.d.MIN), smin = distMean(min)
      if (smin < 12) continue
      const pts = distMean(unpack(p.d.PTS)), tier = hoopsTier(sport === 'cbb' ? 'CBB' : 'NBA', pts)
      const spr = Number.isFinite(sh) ? (p.tm === 0 ? sh : -sh) : undefined
      const script = scriptOf(Math.abs(spr ?? 0) >= 10 ? spr : 0, 10) // blowout risk: 10+ point spread
      for (const stat of ['PTS', 'REB', 'AST', '3PM']) {
        const d = unpack(p.d[stat])
        const ph = hoopsPhase(p.gp ?? undefined)
        items.push({ sport, t: tnum(r.date), season, stat, parent: hoopsParent(stat, p.st), pool: hoopsPool(stat, p.st, ph), group: hoopsGroup(stat, p.st, ph, tier, posGroup(p.pos || 'G'), script), d, x: p.a[stat], mean: distMean(d), smin, amin: p.a.MIN, st: p.st, spr, b2b: b2b[p.tm], id: p.id, tier })
      }
    }
  }
}
loadHoops('nba', 'nba26', 2026); loadHoops('nba', 'nba27', 2027); loadHoops('cbb', 'cbb', 2026)
for (const S of [2024, 2025, 2026]) for (const p of (fs.existsSync(`${D}/nfl-${S}.json`) ? ld(`nfl-${S}.json`).props : JSON.parse(fs.readFileSync(`.cache/bt2/v2/nfl-${S}.json`, 'utf8')).props)) {
  const spr = p.tm === 0 ? p.sh : -p.sh
  const d = unpack(p.d)
  items.push({ sport: 'nfl', t: S * 100 + p.week, season: S, stat: `${p.k}-${p.pos}`, parent: nflPool(p.k, p.pos), pool: nflPool(p.k, p.pos), group: nflGroup(p.k, p.pos, scriptOf(spr, 3.5)), d, x: p.actual, mean: distMean(d), spr, id: p.id })
}
console.log('items', items.length, Object.fromEntries(['nba', 'cbb', 'nfl'].map(s => [s, items.filter(i => i.sport === s).length])))

// ---------- fitting ----------
const G = 51
function fitRatios(tr: Item[]) {
  const by = (key: (i: Item) => string) => { const m = new Map<string, { M: number; A: number; SS: number; n: number }>(); for (const i of tr) { const k = key(i); let o = m.get(k); if (!o) m.set(k, (o = { M: 0, A: 0, SS: 0, n: 0 })); o.M += i.mean; o.A += i.x; o.SS += (i.x - i.mean) ** 2; o.n++ } return m }
  const pools = by(i => i.pool), groups = by(i => i.group)
  const pool: Record<string, number> = {}, ratio: Record<string, number> = {}
  for (const [k, o] of pools) pool[k] = o.A / o.M
  // Empirical Bayes per pool: log ratio of each group shrunk toward the pool by tau^2 / (tau^2 + its sampling variance)
  const poolOf = new Map(tr.map(i => [i.group, i.pool]))
  const byPool = new Map<string, [string, { M: number; A: number; SS: number; n: number }][]>()
  for (const [k, o] of groups) { const pk = poolOf.get(k)!; (byPool.get(pk) ?? byPool.set(pk, []).get(pk)!).push([k, o]) }
  for (const [pk, gs] of byPool) {
    const lp = Math.log(pool[pk])
    const est = gs.filter(([, o]) => o.M > 0 && o.A > 0).map(([k, o]) => ({ k, l: Math.log(o.A / o.M), v: o.SS / o.M ** 2, n: o.n }))
    if (!est.length) continue
    const W = est.reduce((a, e) => a + e.n, 0)
    const between = est.reduce((a, e) => a + e.n * (e.l - lp) ** 2, 0) / W, meanV = est.reduce((a, e) => a + e.n * e.v, 0) / W
    const tau2 = Math.max(0, between - meanV)
    for (const e of est) ratio[e.k] = Math.exp(lp + (tau2 / (tau2 + e.v)) * (e.l - lp))
  }
  return { pool, ratio }
}
const lineSet = (d: Dist) => { const out: number[] = []; for (let i = 0; i < d.p.length; i++) out.push((d.min + i) / d.scale + 0.5 / d.scale); return out }
function fitCdf(tr: Item[], withRatio: { pool: Record<string, number>; ratio: Record<string, number> } | null, n0 = 150) {
  const acc = new Map<string, { s: Float64Array; w: Float64Array; c: Float64Array; n: number }>()
  for (const i of tr) {
    const d = withRatio ? scaleDist(i.d, withRatio.ratio[i.group] ?? withRatio.pool[i.pool] ?? 1) : i.d
    const os = [...new Set([i.pool, 'P:' + i.parent])].map(key => { let o = acc.get(key); if (!o) acc.set(key, (o = { s: new Float64Array(G - 1), w: new Float64Array(G - 1), c: new Float64Array(G - 1), n: 0 })); o.n++; return o })
    let F = 0
    for (let k = 0; k < d.p.length; k++) {
      F += d.p[k]
      if (F < 0.003 || F > 0.997) continue
      const L = (d.min + k) / d.scale, y = i.x <= L ? 1 : 0, b = Math.min(G - 2, Math.floor(F * (G - 1)))
      for (const o of os) { o.s[b] += y; o.w[b]++; o.c[b] += F }
    }
  }
  const raw: Record<string, number[]> = {}, nOf: Record<string, number> = {}
  for (const [k, o] of acc) {
    // Pool adjacent violators on bin means, then read back on the grid; shrink toward identity for thin pools
    const blocks: { y: number; c: number; w: number }[] = []
    for (let b = 0; b < G - 1; b++) { if (!o.w[b]) continue; blocks.push({ y: o.s[b] / o.w[b], c: o.c[b] / o.w[b], w: o.w[b] }); while (blocks.length > 1 && blocks[blocks.length - 2].y > blocks[blocks.length - 1].y) { const q = blocks.pop()!, p = blocks.pop()!; blocks.push({ y: (p.y * p.w + q.y * q.w) / (p.w + q.w), c: (p.c * p.w + q.c * q.w) / (p.w + q.w), w: p.w + q.w }) } }
    const xs = [0, ...blocks.map(b => b.c), 1], ys = [0, ...blocks.map(b => b.y), 1]
    nOf[k] = o.n
    raw[k] = Array.from({ length: G }, (_, g) => { const c = g / (G - 1); let j = 1; while (j < xs.length - 1 && xs[j] < c) j++; const f = (c - xs[j - 1]) / Math.max(1e-9, xs[j] - xs[j - 1]); return ys[j - 1] + Math.min(1, Math.max(0, f)) * (ys[j] - ys[j - 1]) })
  }
  // Parent (stat and role) shrinks toward no change; each phase pool shrinks toward its parent
  const parentOf = new Map(tr.map(i => [i.pool, i.parent]))
  const cdf: Record<string, number[]> = {}
  const mix = (a: number[], b: number[], w: number) => a.map((x, g) => w * x + (1 - w) * b[g])
  const ident = Array.from({ length: G }, (_, g) => g / (G - 1))
  for (const [pool, par] of parentOf) {
    const P = raw['P:' + par] ? mix(raw['P:' + par], ident, nOf['P:' + par] / (nOf['P:' + par] + n0)) : ident
    const H = pool === par ? P : raw[pool] ? mix(raw[pool], P, nOf[pool] / (nOf[pool] + 2 * n0)) : P
    for (let g = 1; g < G; g++) H[g] = Math.max(H[g], H[g - 1])
    cdf[pool] = H.map(x => +x.toFixed(4))
  }
  return cdf
}
type Variant = 'base' | 'ratio' | 'cdf' | 'both'
function fit(tr: Item[], v: Variant): V2Table {
  const R = v === 'ratio' || v === 'both' ? fitRatios(tr) : { pool: {}, ratio: {} }
  const cdf = v === 'cdf' || v === 'both' ? fitCdf(tr, v === 'both' ? R : null) : {}
  return { ...R, cdf }
}
const apply = (i: Item, t: V2Table) => mapCdf(scaleDist(i.d, t.ratio[i.group] ?? t.pool[i.pool] ?? 1), t.cdf[i.pool])

// ---------- evaluation at fixed lines (base median plus offsets) ----------
const OFF: Record<string, number[]> = { PTS: [-4, -2, 0, 2, 4], REB: [-2, -1, 0, 1, 2], AST: [-2, -1, 0, 1, 2], '3PM': [-1, 0, 1], 'PASS-QB': [-30, -15, 0, 15, 30], 'RUSH-RB': [-15, 0, 15], 'REC-WR': [-15, 0, 15], 'REC-TE': [-15, 0, 15], 'REC-RB': [-15, 0, 15] }
interface Rec { stat: string; off: number; p: number; y: number; st?: boolean }
function score(test: Item[], t: V2Table): Rec[] {
  const out: Rec[] = []
  for (const i of test) {
    const L0 = Math.floor(distQuantile(i.d, 0.5)) + 0.5, d = apply(i, t)
    for (const o of OFF[i.stat]) { const L = L0 + o; if (L < 0) continue; out.push({ stat: i.stat, off: o, p: distOver(d, L), y: i.x > L ? 1 : 0, st: i.st }) }
  }
  return out
}
const BINS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0001]
function summarize(rs: Rec[]) {
  const m = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
  const byOff: Record<string, { n: number; pred: number; act: number; gap: number }> = {}
  for (const o of [...new Set(rs.map(r => r.off))].sort((a, b) => a - b)) { const q = rs.filter(r => r.off === o); byOff[o] = { n: q.length, pred: +(100 * m(q.map(r => r.p))).toFixed(1), act: +(100 * m(q.map(r => r.y))).toFixed(1), gap: +(100 * (m(q.map(r => r.y)) - m(q.map(r => r.p)))).toFixed(1) } }
  const bins = BINS.slice(0, -1).map((lo, j) => { const q = rs.filter(r => r.p >= lo && r.p < BINS[j + 1]); return q.length ? { bin: `${lo * 100}-${Math.round(BINS[j + 1] * 100)}`, n: q.length, pred: +(100 * m(q.map(r => r.p))).toFixed(1), act: +(100 * m(q.map(r => r.y))).toFixed(1) } : null }).filter(Boolean) as any[]
  const N = rs.length, ece = bins.reduce((a, b) => a + (b.n / N) * Math.abs(b.pred - b.act), 0)
  const bigBins = bins.filter(b => b.n >= 200), maxBin = bigBins.reduce((a, b) => Math.max(a, Math.abs(b.pred - b.act)), 0)
  const n0 = byOff['0']?.n ?? 0, se = n0 ? 100 * Math.sqrt(0.25 / n0) : 0
  return { n: N, med: byOff['0'], se: +se.toFixed(1), byOff, maxOffGap: Math.max(...Object.values(byOff).map(x => Math.abs(x.gap))), ece: +ece.toFixed(2), maxBin: +maxBin.toFixed(1), bins }
}

// ---------- folds ----------
const mon = (y: number, mth: number) => Date.UTC(y, mth - 1, 1)
const folds: { sport: Sport; name: string; tr: (i: Item) => boolean; te: (i: Item) => boolean }[] = []
for (const [a, b] of [[mon(2026, 1), mon(2026, 2)], [mon(2026, 2), mon(2026, 3)], [mon(2026, 3), mon(2026, 4)], [mon(2026, 4), mon(2026, 7)]]) folds.push({ sport: 'nba', name: 'roll', tr: i => i.season === 2026 && i.t < a, te: i => i.season === 2026 && i.t >= a && i.t < b })
folds.push({ sport: 'nba', name: 'fwd', tr: i => i.season === 2026, te: i => i.season === 2027 })
for (const [a, b] of [[mon(2026, 1), mon(2026, 2)], [mon(2026, 2), mon(2026, 3)], [mon(2026, 3), mon(2026, 5)]]) folds.push({ sport: 'cbb', name: 'roll', tr: i => i.t < a, te: i => i.t >= a && i.t < b })
folds.push({ sport: 'nfl', name: 'roll', tr: i => i.season === 2024, te: i => i.season === 2025 })
folds.push({ sport: 'nfl', name: 'roll', tr: i => i.season <= 2025, te: i => i.season === 2026 })

const VARIANTS: Variant[] = ['base', 'ratio', 'cdf', 'both']
const report: any = {}
for (const sport of ['nba', 'cbb', 'nfl'] as Sport[]) {
  const S = items.filter(i => i.sport === sport)
  for (const name of ['roll', 'fwd']) {
    const fs_ = folds.filter(f => f.sport === sport && f.name === name); if (!fs_.length) continue
    const recs: Record<Variant, Rec[]> = { base: [], ratio: [], cdf: [], both: [] }
    for (const f of fs_) { const tr = S.filter(f.tr), te = S.filter(f.te); for (const v of VARIANTS) for (const r of score(te, fit(tr, v))) recs[v].push(r) }
    for (const stat of [...new Set(S.map(i => i.stat))]) for (const v of VARIANTS) {
      const key = `${sport}|${name}|${stat}`
      ;(report[key] ??= {})[v] = summarize(recs[v].filter(r => r.stat === stat))
      if (sport !== 'nfl') for (const st of [true, false]) ((report[`${key}|${st ? 'st' : 'bn'}`] ??= {})[v] = summarize(recs[v].filter(r => r.stat === stat && r.st === st)))
    }
  }
}
fs.writeFileSync(`${D}/report.json`, JSON.stringify(report))
const f = (s: any) => `${s.med.gap >= 0 ? '+' : ''}${s.med.gap} max${s.maxOffGap} ece${s.ece} bin${s.maxBin}`
for (const [k, v] of Object.entries<any>(report)) console.log(k.padEnd(26), 'n0', String(v.base.med.n).padStart(6), 'se', v.base.se, '|', VARIANTS.map(x => x + ' ' + f(v[x])).join(' | '))

// ---------- final tables: fit on everything ----------
const final: Record<string, V2Table> = {}
for (const sport of ['nba', 'cbb', 'nfl'] as Sport[]) final[sport] = fit(items.filter(i => i.sport === sport), 'both')
fs.writeFileSync(`${D}/table.json`, JSON.stringify(final))

// ---------- minutes decomposition (hoops) ----------
const varOf = (a: number[]) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length }
const mins: any = {}
for (const sport of ['nba', 'cbb'] as Sport[]) for (const stat of ['PTS', 'REB', 'AST']) {
  const S = items.filter(i => i.sport === sport && i.stat === stat)
  const err = S.map(i => i.x - i.mean), emin = S.map(i => (i.mean / i.smin!) * (i.amin! - i.smin!))
  mins[`${sport}|${stat}`] = { n: S.length, errVar: +varOf(err).toFixed(2), minPart: +varOf(emin).toFixed(2), ratePart: +varOf(err.map((e, j) => e - emin[j])).toFixed(2), shareFromMinutes: +(1 - varOf(err.map((e, j) => e - emin[j])) / varOf(err)).toFixed(3) }
}
const P = items.filter(i => i.stat === 'PTS' && i.sport !== 'nfl')
const cut = (sport: string, f: (i: Item) => boolean) => { const q = P.filter(i => i.sport === sport && f(i)); return { n: q.length, minErr: +(q.reduce((a, i) => a + i.amin! - i.smin!, 0) / q.length).toFixed(2) } }
for (const sport of ['nba', 'cbb']) for (const st of [true, false]) {
  const s = (f: (i: Item) => boolean) => cut(sport, i => i.st === st && f(i))
  mins[`${sport}|${st ? 'st' : 'bn'}|minutes`] = { all: s(() => true), bigFav: s(i => (i.spr ?? 0) <= -10), bigDog: s(i => (i.spr ?? 0) >= 10), close: s(i => Math.abs(i.spr ?? 0) < 5), b2b: s(i => !!i.b2b), rested: s(i => !i.b2b) }
}
fs.writeFileSync(`${D}/minutes.json`, JSON.stringify(mins, null, 1))
console.log(JSON.stringify(mins))

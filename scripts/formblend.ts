/**
 * Recent form and market blend backtest, strictly out of sample. Usage: tsx scripts/formblend.ts nba|nfl
 *
 * NBA reads .cache/backtest/out-form<w>-*.json (npm run backtest with --set TUNING.formW=<w>), NFL reads .cache/nfl-bt/rows-form<w>.json
 * (tsx scripts/nfl-backtest.ts --games-only --form <w> --rows ...). Every variant is the same games with the same random numbers.
 *
 * Folds are whole seasons. For each test season the form weight and the blend weights are chosen on the OTHER seasons only, then
 * scored on the test season. Differences against the market are paired by game and given with a 95% range. A feature ships only if the
 * pooled out of sample gain has a 95% range below zero and every season fold agrees. Results are merged into the sport's model report.
 */
import fs from 'node:fs'
import path from 'node:path'

const sport = process.argv[2] as 'nba' | 'nfl'
if (sport !== 'nba' && sport !== 'nfl') throw new Error('usage: formblend.ts nba|nfl')

interface Row { id: string; season: number; simM: number; simT: number; pSim: number; mktM: number; mktT: number; pMkt: number; actM: number; actT: number }
type Variants = Record<string, Row[]> // key = form weight as text

const ml2p = (ml: number) => (ml < 0 ? -ml / (-ml + 100) : 100 / (ml + 100))
const devig = (h: number, a: number) => { const x = ml2p(h), y = ml2p(a); return x / (x + y) }

function loadNba(): { variants: Variants; weights: number[] } {
  const dir = '.cache/backtest'
  const tags = fs.readdirSync(dir).map(f => /^out-form([\d.]+)-\d+\.json$/.exec(f)?.[1]).filter((x): x is string => !!x)
  const uniq = [...new Set(tags)].sort((a, b) => +a - +b)
  const variants: Variants = {}
  for (const w of uniq) {
    const files = fs.readdirSync(dir).filter(f => f.startsWith(`out-form${w}-`))
    const recs = files.flatMap(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).recs)
    variants[w] = recs.filter((r: any) => r.mkt && Number.isFinite(r.mkt.spreadHome) && Number.isFinite(r.mkt.total) && r.mkt.mlHome != null && r.mkt.mlAway != null).map((r: any): Row => ({
      id: r.id, season: r.season, simM: r.sim.mean, simT: r.sim.mt, pSim: r.sim.pHome, mktM: -r.mkt.spreadHome, mktT: r.mkt.total, pMkt: devig(r.mkt.mlHome, r.mkt.mlAway), actM: r.actual.hs - r.actual.as, actT: r.actual.hs + r.actual.as,
    })).sort((a: Row, b: Row) => (a.id < b.id ? -1 : 1))
  }
  return { variants, weights: uniq.map(Number) }
}
function loadNfl(): { variants: Variants; weights: number[] } {
  const dir = '.cache/nfl-bt'
  const tags = fs.readdirSync(dir).map(f => /^rows-form([\d.]+)\.json$/.exec(f)?.[1]).filter((x): x is string => !!x)
  const uniq = [...new Set(tags)].sort((a, b) => +a - +b)
  const variants: Variants = {}
  for (const w of uniq) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, `rows-form${w}.json`), 'utf8'))
    variants[w] = j.rows.filter((r: any) => Number.isFinite(r.spread) && Number.isFinite(r.line) && Number.isFinite(r.homeMl) && Number.isFinite(r.awayMl) && r.margin !== 0).map((r: any): Row => ({
      id: r.gid, season: r.season, simM: r.simMargin, simT: r.simTotal, pSim: r.pHome, mktM: r.spread, mktT: r.line, pMkt: devig(r.homeMl, r.awayMl), actM: r.margin, actT: r.total,
    })).sort((a: Row, b: Row) => (a.id < b.id ? -1 : 1))
  }
  return { variants, weights: uniq.map(Number) }
}

// ---------- statistics
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN)
const sdv = (a: number[]) => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, a.length - 1)) }
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const lg = (p: number) => { const q = clamp(p, 1e-4, 1 - 1e-4); return Math.log(q / (1 - q)) }
const sg = (x: number) => 1 / (1 + Math.exp(-x))
const brierOf = (p: number, y: number) => (p - y) ** 2
const llOf = (p: number, y: number) => -Math.log(clamp(y ? p : 1 - p, 1e-4, 1 - 1e-4))
/** Mean of a per game difference with a 95% range (paired, normal approximation) */
const paired = (d: number[]) => { const m = mean(d), se = sdv(d) / Math.sqrt(d.length); return { n: d.length, mean: m, lo: m - 1.96 * se, hi: m + 1.96 * se } }
const wilson = (k: number, n: number) => { if (!n) return [0, 1]; const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [(c - h) / d, (c + h) / d] }

/** Share of the sim's gap from the market that is kept, by least squares on the actual outcome, limited to 0 to 1 */
function fitShrink(rows: Row[], sim: (r: Row) => number, mkt: (r: Row) => number, act: (r: Row) => number): number {
  let nu = 0, de = 0
  for (const r of rows) { const g = sim(r) - mkt(r); nu += (act(r) - mkt(r)) * g; de += g * g }
  return de > 0 ? clamp(nu / de, 0, 1) : 0
}
/** The same fit before it is limited to 0 to 1. Below 0 means the sim's gaps from the line pointed the wrong way on average. */
function rawShrink(rows: Row[], sim: (r: Row) => number, mkt: (r: Row) => number, act: (r: Row) => number): number {
  let nu = 0, de = 0
  for (const r of rows) { const g = sim(r) - mkt(r); nu += (act(r) - mkt(r)) * g; de += g * g }
  return de > 0 ? nu / de : 0
}
/** Same idea on the log odds of the win probability, by a search on log loss */
function fitShrinkP(rows: Row[]): number {
  let best = 0, bl = Infinity
  for (let w = 0; w <= 1.0001; w += 0.01) {
    const l = mean(rows.map(r => llOf(sg(lg(r.pMkt) + w * (lg(r.pSim) - lg(r.pMkt))), r.actM > 0 ? 1 : 0)))
    if (l < bl - 1e-9) { bl = l; best = w }
  }
  return +best.toFixed(2)
}
const blendP = (r: Row, w: number) => sg(lg(r.pMkt) + w * (lg(r.pSim) - lg(r.pMkt)))
const win = (r: Row) => (r.actM > 0 ? 1 : 0)

interface Weights { m: number; t: number; p: number }
const fitAll = (rows: Row[]): Weights => ({ m: +fitShrink(rows, r => r.simM, r => r.mktM, r => r.actM).toFixed(3), t: +fitShrink(rows, r => r.simT, r => r.mktT, r => r.actT).toFixed(3), p: fitShrinkP(rows) })

function metrics(rows: Row[], w?: Weights) {
  const wt = w ?? { m: 0, t: 0, p: 0 }
  const bm = (r: Row) => r.mktM + wt.m * (r.simM - r.mktM), bt = (r: Row) => r.mktT + wt.t * (r.simT - r.mktT)
  return {
    n: rows.length,
    marginMae: { sim: mean(rows.map(r => Math.abs(r.simM - r.actM))), market: mean(rows.map(r => Math.abs(r.mktM - r.actM))), blend: mean(rows.map(r => Math.abs(bm(r) - r.actM))) },
    totalMae: { sim: mean(rows.map(r => Math.abs(r.simT - r.actT))), market: mean(rows.map(r => Math.abs(r.mktT - r.actT))), blend: mean(rows.map(r => Math.abs(bt(r) - r.actT))) },
    brier: { sim: mean(rows.map(r => brierOf(r.pSim, win(r)))), market: mean(rows.map(r => brierOf(r.pMkt, win(r)))), blend: mean(rows.map(r => brierOf(blendP(r, wt.p), win(r)))) },
    logloss: { sim: mean(rows.map(r => llOf(r.pSim, win(r)))), market: mean(rows.map(r => llOf(r.pMkt, win(r)))), blend: mean(rows.map(r => llOf(blendP(r, wt.p), win(r)))) },
  }
}

/** Side and over/under picks taken where the sim differs from the line by at least the threshold. The blend picks the same side as the sim by construction. */
function picks(rows: Row[], marginTh: number[], totalTh: number[]) {
  const side = marginTh.map(th => {
    let w = 0, n = 0
    for (const r of rows) { const e = r.simM - r.mktM; if (Math.abs(e) < th || Math.abs(e) === 0) continue; const res = r.actM - r.mktM; if (res === 0) continue; n++; if ((e > 0) === (res > 0)) w++ }
    const [lo, hi] = wilson(w, n); return { threshold: th, n, wins: w, rate: n ? w / n : 0, lo, hi }
  })
  const tot = totalTh.map(th => {
    let w = 0, n = 0
    for (const r of rows) { const e = r.simT - r.mktT; if (Math.abs(e) < th || Math.abs(e) === 0) continue; const res = r.actT - r.mktT; if (res === 0) continue; n++; if ((e > 0) === (res > 0)) w++ }
    const [lo, hi] = wilson(w, n); return { threshold: th, n, wins: w, rate: n ? w / n : 0, lo, hi }
  })
  return { side, total: tot }
}

// ---------- run
const { variants, weights: grid } = sport === 'nba' ? loadNba() : loadNfl()
if (!variants['0']) throw new Error('need the formW=0 run')
// Games present in every variant
const common = new Set(variants['0'].map(r => r.id))
for (const w of grid) { const s = new Set(variants[String(w)].map(r => r.id)); for (const id of [...common]) if (!s.has(id)) common.delete(id) }
const V: Variants = {}
for (const w of grid) V[String(w)] = variants[String(w)].filter(r => common.has(r.id))
const base = V['0']
const seasons = [...new Set(base.map(r => r.season))].sort()
const byId = (w: number) => new Map(V[String(w)].map(r => [r.id, r]))
const maps = Object.fromEntries(grid.map(w => [String(w), byId(w)]))
const SEASON_NAME = (s: number) => (sport === 'nba' ? `${s - 1}-${String(s).slice(2)}` : String(s))
const log = (s: string) => console.log(`[formblend ${sport}] ${s}`)
log(`${base.length} games with lines in every variant, seasons ${seasons.join(', ')}, form weights ${grid.join(', ')}`)

// 1. Form: for each test season, the weight is picked on the other seasons by sim margin error, then used on the test season
const minSeasonGames = 100
const trainOf = (test: number) => base.filter(r => r.season !== test)
const chosenFor: Record<number, number> = {}
const formGrid = grid.map(w => {
  const rows = V[String(w)]
  return { w, bySeason: seasons.map(s => { const x = rows.filter(r => r.season === s); return { season: s, n: x.length, marginMae: mean(x.map(r => Math.abs(r.simM - r.actM))), totalMae: mean(x.map(r => Math.abs(r.simT - r.actT))), brier: mean(x.map(r => brierOf(r.pSim, win(r)))), logloss: mean(x.map(r => llOf(r.pSim, win(r)))) } }), all: { n: rows.length, marginMae: mean(rows.map(r => Math.abs(r.simM - r.actM))), totalMae: mean(rows.map(r => Math.abs(r.simT - r.actT))), brier: mean(rows.map(r => brierOf(r.pSim, win(r)))), logloss: mean(rows.map(r => llOf(r.pSim, win(r)))) } }
})
for (const s of seasons) {
  const train = new Set(trainOf(s).map(r => r.id))
  let best = 0, bl = Infinity
  for (const w of grid) { const l = mean(V[String(w)].filter(r => train.has(r.id)).map(r => llOf(r.pSim, win(r)) + Math.abs(r.simM - r.actM) / 20)); if (l < bl - 1e-9) { bl = l; best = w } }
  chosenFor[s] = best
}
const formDiff = { margin: [] as number[], total: [] as number[], brier: [] as number[], logloss: [] as number[] }
const formFold = seasons.map(s => {
  const w = chosenFor[s]
  const a = base.filter(r => r.season === s), b = a.map(r => maps[String(w)].get(r.id)!)
  const d = { margin: a.map((r, i) => Math.abs(b[i].simM - r.actM) - Math.abs(r.simM - r.actM)), total: a.map((r, i) => Math.abs(b[i].simT - r.actT) - Math.abs(r.simT - r.actT)), brier: a.map((r, i) => brierOf(b[i].pSim, win(r)) - brierOf(r.pSim, win(r))), logloss: a.map((r, i) => llOf(b[i].pSim, win(r)) - llOf(r.pSim, win(r))) }
  if (w !== 0) { formDiff.margin.push(...d.margin); formDiff.total.push(...d.total); formDiff.brier.push(...d.brier); formDiff.logloss.push(...d.logloss) }
  else { formDiff.margin.push(...a.map(() => 0)); formDiff.total.push(...a.map(() => 0)); formDiff.brier.push(...a.map(() => 0)); formDiff.logloss.push(...a.map(() => 0)) }
  return { season: s, name: SEASON_NAME(s), n: a.length, chosenW: w, margin: paired(d.margin).mean, total: paired(d.total).mean, brier: paired(d.brier).mean, logloss: paired(d.logloss).mean }
})
const formPooled = { margin: paired(formDiff.margin), total: paired(formDiff.total), brier: paired(formDiff.brier), logloss: paired(formDiff.logloss) }
const bigFolds = formFold.filter(f => f.n >= minSeasonGames)
// Which variant the final app would use: the weight with the best pooled score on all seasons
let finalW = 0, fbl = Infinity
for (const w of grid) { const rows = V[String(w)]; const l = mean(rows.map(r => llOf(r.pSim, win(r)) + Math.abs(r.simM - r.actM) / 20)); if (l < fbl - 1e-9) { fbl = l; finalW = w } }
const formShips = finalW > 0 && formPooled.margin.hi < 0 && formPooled.logloss.hi < 0 && bigFolds.every(f => f.chosenW > 0 && f.margin < 0 && f.logloss < 0)
log(`form: chosen per fold ${JSON.stringify(chosenFor)}, pooled margin diff ${formPooled.margin.mean.toFixed(3)} [${formPooled.margin.lo.toFixed(3)}, ${formPooled.margin.hi.toFixed(3)}], logloss diff ${formPooled.logloss.mean.toFixed(4)} [${formPooled.logloss.lo.toFixed(4)}, ${formPooled.logloss.hi.toFixed(4)}] ships=${formShips}`)

// 2. Blend on top of the variant that would ship (the plain sim if form does not ship). Weights fitted on the other seasons only.
const simW = formShips ? finalW : 0
const simRows = V[String(simW)]
const folds = seasons.map(s => {
  const train = simRows.filter(r => r.season !== s), test = simRows.filter(r => r.season === s)
  const w = fitAll(train)
  return { season: s, name: SEASON_NAME(s), trainGames: train.length, weights: w, metrics: metrics(test, w) }
})
const oos: { r: Row; w: Weights }[] = []
for (const s of seasons) { const w = folds.find(f => f.season === s)!.weights; for (const r of simRows.filter(x => x.season === s)) oos.push({ r, w }) }
const pooledMetrics = (() => {
  const n = oos.length
  const bm = ({ r, w }: { r: Row; w: Weights }) => r.mktM + w.m * (r.simM - r.mktM), bt = ({ r, w }: { r: Row; w: Weights }) => r.mktT + w.t * (r.simT - r.mktT), bp = ({ r, w }: { r: Row; w: Weights }) => blendP(r, w.p)
  const avg = (f: (o: { r: Row; w: Weights }) => number) => mean(oos.map(f))
  return {
    n,
    marginMae: { sim: avg(o => Math.abs(o.r.simM - o.r.actM)), market: avg(o => Math.abs(o.r.mktM - o.r.actM)), blend: avg(o => Math.abs(bm(o) - o.r.actM)) },
    totalMae: { sim: avg(o => Math.abs(o.r.simT - o.r.actT)), market: avg(o => Math.abs(o.r.mktT - o.r.actT)), blend: avg(o => Math.abs(bt(o) - o.r.actT)) },
    brier: { sim: avg(o => brierOf(o.r.pSim, win(o.r))), market: avg(o => brierOf(o.r.pMkt, win(o.r))), blend: avg(o => brierOf(bp(o), win(o.r))) },
    logloss: { sim: avg(o => llOf(o.r.pSim, win(o.r))), market: avg(o => llOf(o.r.pMkt, win(o.r))), blend: avg(o => llOf(bp(o), win(o.r))) },
    diffVsMarket: {
      marginMae: paired(oos.map(o => Math.abs(bm(o) - o.r.actM) - Math.abs(o.r.mktM - o.r.actM))),
      totalMae: paired(oos.map(o => Math.abs(bt(o) - o.r.actT) - Math.abs(o.r.mktT - o.r.actT))),
      brier: paired(oos.map(o => brierOf(bp(o), win(o.r)) - brierOf(o.r.pMkt, win(o.r)))),
      logloss: paired(oos.map(o => llOf(bp(o), win(o.r)) - llOf(o.r.pMkt, win(o.r)))),
    },
    diffSimVsMarket: {
      marginMae: paired(oos.map(o => Math.abs(o.r.simM - o.r.actM) - Math.abs(o.r.mktM - o.r.actM))),
      totalMae: paired(oos.map(o => Math.abs(o.r.simT - o.r.actT) - Math.abs(o.r.mktT - o.r.actT))),
      logloss: paired(oos.map(o => llOf(o.r.pSim, win(o.r)) - llOf(o.r.pMkt, win(o.r)))),
    },
  }
})()
const foldBetter = (k: 'marginMae' | 'totalMae' | 'logloss' | 'brier') => folds.filter(f => f.metrics.n >= minSeasonGames).every(f => f.metrics[k].blend < f.metrics[k].market)
const D = pooledMetrics.diffVsMarket
const ships = {
  margin: D.marginMae.hi < 0 && foldBetter('marginMae'),
  total: D.totalMae.hi < 0 && foldBetter('totalMae'),
  win: D.logloss.hi < 0 && D.brier.hi < 0 && foldBetter('logloss') && foldBetter('brier'),
}
const finalWeights = fitAll(simRows)
const finalRaw = { m: +rawShrink(simRows, r => r.simM, r => r.mktM, r => r.actM).toFixed(3), t: +rawShrink(simRows, r => r.simT, r => r.mktT, r => r.actT).toFixed(3) }
const th = sport === 'nba' ? { m: [0, 1, 2, 3, 4], t: [0, 2, 4, 6] } : { m: [0, 1, 2, 3], t: [0, 1, 2, 3] }
const pk = picks(simRows, th.m, th.t)
const pkSeason = seasons.map(s => ({ season: s, name: SEASON_NAME(s), ...picks(simRows.filter(r => r.season === s), [0, th.m[2]], [0, th.t[2]]) }))
const pkBase = picks(base, th.m, th.t)
const BE = 0.5238
const clearEdge = pk.side.some(x => x.n >= 150 && x.lo > BE) || pk.total.some(x => x.n >= 150 && x.lo > BE)

const f2 = (x: number, d = 2) => x.toFixed(d)
const verdict: string[] = []
verdict.push(formShips
  ? `Recent form helped out of sample and is on: weight ${finalW}. Pooled held out margin error changed by ${f2(formPooled.margin.mean, 3)} points (95% range ${f2(formPooled.margin.lo, 3)} to ${f2(formPooled.margin.hi, 3)}).`
  : `Recent form did not measurably help out of sample, so it is off. Pooled held out margin error changed by ${f2(formPooled.margin.mean, 3)} points (95% range ${f2(formPooled.margin.lo, 3)} to ${f2(formPooled.margin.hi, 3)}) and win log loss by ${f2(formPooled.logloss.mean, 4)} (${f2(formPooled.logloss.lo, 4)} to ${f2(formPooled.logloss.hi, 4)}).`)
verdict.push(`Market blend, held out: margin error ${f2(pooledMetrics.marginMae.blend, 3)} against ${f2(pooledMetrics.marginMae.market, 3)} for the line alone (${f2(D.marginMae.mean, 3)}, range ${f2(D.marginMae.lo, 3)} to ${f2(D.marginMae.hi, 3)}); win log loss ${f2(pooledMetrics.logloss.blend, 4)} against ${f2(pooledMetrics.logloss.market, 4)} (${f2(D.logloss.mean, 4)}, range ${f2(D.logloss.lo, 4)} to ${f2(D.logloss.hi, 4)}).`)
verdict.push(ships.margin || ships.total || ships.win ? 'The blend improved on the line out of sample for: ' + [ships.margin && 'margin', ships.total && 'total', ships.win && 'win probability'].filter(Boolean).join(', ') + '.' : 'The blend did not measurably beat the closing line on margin, total or win probability, so it is not shown in the app.')
verdict.push(clearEdge ? 'A pick rate with a 95% range above 52.4% appeared at some threshold, but with this many looks that needs a fresh season to confirm.' : 'Against the spread and totals no threshold had a 95% range above the 52.4% break even, so there is no evidence of a betting edge.')

const out = {
  sport, builtAt: Date.now(), games: base.length, seasons: seasons.map(s => ({ season: s, name: SEASON_NAME(s), n: base.filter(r => r.season === s).length })),
  method: [
    'Every game is replayed from information that existed before it, then scored against the closing line. Games without a spread, total and moneyline are left out.',
    sport === 'nba' ? 'Recent form is the last 10 games average margin minus the season average margin, added to the sim as a shooting adjustment in the same way as the season rating.' : 'Recent form is the last 5 games average margin minus the season average margin (this season only), added to the sim as an efficiency adjustment through the same lever as home field.',
    'The form weight and the blend weights are always fitted on the other seasons and scored on the held out season. Folds are seasons.',
    'The blend moves the closing line toward the sim by a weight between 0 and 1 (margin, total) and pools the log odds of the win probability the same way. A weight of 0 is the line itself.',
    'A feature ships only if the pooled held out gain has a 95% range entirely on the better side and every season with 100 or more games agrees.',
  ],
  grid: formGrid, chosenForm: seasons.map(s => ({ season: s, name: SEASON_NAME(s), w: chosenFor[s] })), formFold, formPooled, formShips, finalFormW: formShips ? finalW : 0, bestGridW: finalW,
  folds, pooled: pooledMetrics, ships, finalWeights, finalRaw, picks: pk, picksBySeason: pkSeason, picksNoForm: pkBase, breakeven: BE, verdict,
}
const reportFile = sport === 'nba' ? 'data/model-report.json' : 'data/nfl-model-report.json'
fs.mkdirSync('data', { recursive: true })
fs.writeFileSync(`data/${sport}-formblend.json`, JSON.stringify(out, null, 1))
if (fs.existsSync(reportFile)) { const rep = JSON.parse(fs.readFileSync(reportFile, 'utf8')); rep.formBlend = out; fs.writeFileSync(reportFile, JSON.stringify(rep, sport === 'nba' ? undefined : 1)) }
// Keep the copy the app reads in step, so no network bake is needed after this
const pub = sport === 'nba' ? 'public/data/model-report.json' : 'public/data/nfl/model-report.json'
if (fs.existsSync(reportFile) && fs.existsSync(path.dirname(pub))) fs.copyFileSync(reportFile, pub)
log(`wrote data/${sport}-formblend.json and merged into ${reportFile}`)
for (const v of verdict) log(v)
log(`final weights (fit on all seasons) ${JSON.stringify(finalWeights)} ships ${JSON.stringify(ships)}`)

/* Residual analysis. For every simulated game it rebuilds the pre game context (schedule, splits, position allowed rates, form, ...) and asks whether
 * the sim's miss (actual minus sim mean) lines up with that feature, season by season. A feature only goes into the model when its coefficient has the
 * same sign in separate seasons. Usage: tsx scripts/backtest/analyze.ts <tag> */
import fs from 'node:fs'
import { loadIndex, readGame, type GameRec } from './lib'
import { ContextState, localDay } from '../../src/data/context'
import { VENUES } from '../../src/data/venues'
import { posGroup } from '../../src/data/espnProfiles'

const tag = process.argv[2] ?? 'base'
const files = fs.readdirSync('.cache/backtest').filter(f => f.startsWith(`out-${tag}-`))
const recs = new Map<string, GameRec>()
for (const f of files) for (const r of JSON.parse(fs.readFileSync('.cache/backtest/' + f, 'utf8')).recs as GameRec[]) recs.set(r.id, r)

/** OLS with intercept. Returns coefficients with standard errors. */
function ols(X: number[][], y: number[]): { b: number[]; se: number[]; n: number; r2: number } {
  const n = y.length, k = X[0].length + 1
  const A = Array.from({ length: k }, () => new Array(k).fill(0)), c = new Array(k).fill(0)
  for (let i = 0; i < n; i++) { const row = [1, ...X[i]]; for (let a = 0; a < k; a++) { c[a] += row[a] * y[i]; for (let b = 0; b < k; b++) A[a][b] += row[a] * row[b] } }
  // invert A by Gauss Jordan
  const M = A.map((r, i) => [...r, ...Array.from({ length: k }, (_, j) => (i === j ? 1 : 0))])
  for (let i = 0; i < k; i++) {
    let p = i; for (let r = i + 1; r < k; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r
    ;[M[i], M[p]] = [M[p], M[i]]
    const d = M[i][i] || 1e-12
    for (let j = 0; j < 2 * k; j++) M[i][j] /= d
    for (let r = 0; r < k; r++) if (r !== i) { const f = M[r][i]; for (let j = 0; j < 2 * k; j++) M[r][j] -= f * M[i][j] }
  }
  const inv = M.map(r => r.slice(k))
  const b = inv.map(r => r.reduce((s, v, j) => s + v * c[j], 0))
  let sse = 0, sst = 0; const my = y.reduce((a, v) => a + v, 0) / n
  for (let i = 0; i < n; i++) { const row = [1, ...X[i]]; const p = row.reduce((s, v, j) => s + v * b[j], 0); sse += (y[i] - p) ** 2; sst += (y[i] - my) ** 2 }
  const s2 = sse / Math.max(1, n - k)
  return { b, se: inv.map((r, i) => Math.sqrt(Math.max(0, r[i]) * s2)), n, r2: 1 - sse / sst }
}
const show = (title: string, names: string[], rows: { x: number[]; y: number; season: number }[]) => {
  console.log(`\n## ${title}`)
  const seasons = [...new Set(rows.map(r => r.season))].sort()
  const groups: [string, typeof rows][] = [['ALL', rows], ...seasons.map(s => [String(s), rows.filter(r => r.season === s)] as [string, typeof rows])]
  for (const [name, rs] of groups) {
    if (rs.length < names.length * 15) continue
    const fit = ols(rs.map(r => r.x), rs.map(r => r.y))
    console.log(`${name.padEnd(5)} n${String(fit.n).padEnd(6)} r2 ${fit.r2.toFixed(4)} | ` + names.map((nm, i) => `${nm} ${fit.b[i + 1].toFixed(3)} (t ${(fit.b[i + 1] / (fit.se[i + 1] || 1)).toFixed(1)})`).join(' | '))
  }
}

const K_SPLIT = 12
type Row = { x: number[]; y: number; season: number }
const gM: Record<string, { names: string[]; rows: Row[] }> = {}
const add = (key: string, names: string[], x: number[], y: number, season: number) => { (gM[key] ??= { names, rows: [] }).rows.push({ x, y, season }) }

let ctx = new ContextState(), season = 0
const idx = loadIndex()
for (const row of idx) {
  const g = readGame(row.id)
  if (g.season !== season) { ctx = new ContextState(); season = g.season }
  const r = recs.get(g.id)
  if (r) {
    const H = g.home.abbr, A = g.away.abbr, day = localDay(g)
    const rh = ctx.rest(H, day), ra = ctx.rest(A, day)
    const known = rh !== undefined && ra !== undefined && ctx.gamesPlayed(H) >= 5 && ctx.gamesPlayed(A) >= 5
    const rm = g.home.score - g.away.score - r.sim.mean
    const rt = g.home.score + g.away.score - r.sim.mt
    if (known) {
      const b2bH = rh === 0 ? 1 : 0, b2bA = ra === 0 ? 1 : 0
      const l3H = ctx.recentLoad(H, day) >= 2 ? 1 : 0, l3A = ctx.recentLoad(A, day) >= 2 ? 1 : 0
      const trH = ctx.travel(H, H), trA = ctx.travel(A, H)
      const altHome = VENUES[H].alt >= 4000 ? 1 : 0
      const vh = ctx.venueSplit(H, true, K_SPLIT), va = ctx.venueSplit(A, false, K_SPLIT)
      const h2h = ctx.headToHead(H, A, 4).margin
      const form = (t: string, k: number) => { const f = ctx.recentMargin(t, k), s = ctx.seasonMargin(t); return f.margin - s.margin }
      const mk = r.mkt
      add('rest', ['b2bHome', 'b2bAway', 'rest2plusH', 'rest2plusA'], [b2bH, b2bA, (rh ?? 0) >= 2 ? 1 : 0, (ra ?? 0) >= 2 ? 1 : 0], rm, g.season)
      add('3in4', ['3in4Home', '3in4Away'], [l3H, l3A], rm, g.season)
      add('travel', ['awayTravel1000km', 'awayTzEast', 'awayTzWest', 'homeTravel1000km'], [trA.km / 1000, trA.tz > 0 ? trA.tz : 0, trA.tz < 0 ? -trA.tz : 0, trH.km / 1000], rm, g.season)
      add('altitude', ['highAltHome', 'highAltHome*awayB2B'], [altHome, altHome * b2bA], rm, g.season)
      add('split', ['homeSplit(off-def)', 'awaySplit(off-def)'], [vh.off - vh.def, va.off - va.def], rm, g.season)
      add('h2h', ['h2hMargin'], [h2h], rm, g.season)
      add('form5', ['formDiffL5'], [form(H, 5) - form(A, 5)], rm, g.season)
      add('form10', ['formDiffL10'], [form(H, 10) - form(A, 10)], rm, g.season)
      add('simslope', ['simMargin'], [r.sim.mean], rm, g.season)
      add('t.split', ['homeTotalSplit', 'awayTotalSplit'], [vh.off + vh.def, va.off + va.def], rt, g.season)
      add('t.rest', ['b2bHome', 'b2bAway'], [b2bH, b2bA], rt, g.season)
      add('t.alt', ['highAltHome'], [altHome], rt, g.season)
      add('t.simslope', ['simTotal-220'], [r.sim.mt - 220], rt, g.season)
      add('t.h2h', ['h2hAbs'], [Math.abs(h2h)], rt, g.season)
      if (mk && Number.isFinite(mk.spreadHome)) {
        add('m.market', ['simMargin', 'mktMargin'], [r.sim.mean, -mk.spreadHome], g.home.score - g.away.score - 0.0, g.season)
        add('t.market', ['simTotal-220', 'mktTotal-220'], [r.sim.mt - 220, mk.total - 220], g.home.score + g.away.score, g.season)
      }
    }
    // stage: first 20 games of a team's season
    const stage = Math.min(ctx.gamesPlayed(H), ctx.gamesPlayed(A))
    add('stage', ['early(<10)', 'mid(10..24)'], [stage < 10 ? 1 : 0, stage >= 10 && stage < 25 ? 1 : 0], rm, g.season)
    add('t.stage', ['early(<10)', 'mid(10..24)'], [stage < 10 ? 1 : 0, stage >= 10 && stage < 25 ? 1 : 0], rt, g.season)
  }
  ctx.add(g)
}
for (const [k, v] of Object.entries(gM)) show(`game ${k}`, v.names, v.rows)

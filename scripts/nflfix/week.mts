// Sims every game of a baked slate the way the app does: node tsx scripts/nflfix/week.mts slate.json league.json out.json
import fs from 'node:fs'
import { simulateGame } from '../../src/nfl/engine'
import { summarize } from '../../src/nfl/summary'
import { pmfMean } from '../../src/sim/pmf'
import { hashString } from '../../src/sim/rng'
import { marketCheck } from '../../src/nfl/marketCheck'
const [sf, lf, of] = process.argv.slice(2)
const slate = JSON.parse(fs.readFileSync(sf, 'utf8')), L = JSON.parse(fs.readFileSync(lf, 'utf8')).league
const out: any[] = []
for (const g of slate.games) {
  if (g.week !== 9) continue
  const ctx = { id: g.id, home: g.homeSim, away: g.awaySim, league: L, roof: g.roof, wind: g.weather?.wind ?? 0, temp: g.weather?.temp ?? 60, neutral: g.neutral, spreadHome: g.odds?.spreadHome, total: g.odds?.total }
  const s = summarize(simulateGame(ctx as any, Number(process.env.N ?? 10000), hashString(g.id)), g.homeSim, g.awaySim)
  const hw = s.homeWin + 0 // app uses homeWin
  const sp = -pmfMean(s.margin.G)
  const mc = marketCheck(hw, sp, g.odds)
  out.push({ g: `${g.away.abbr} @ ${g.home.abbr}`, hw, sp, tot: pmfMean(s.total.G), mkt: mc?.mkt, dkSp: g.odds?.spreadHome, dkTot: g.odds?.total, far: mc?.far, blend: mc?.blended, qbH: g.homeSim.qb.name + (g.homeSim.qb.generic ? '*' : ''), qbA: g.awaySim.qb.name + (g.awaySim.qb.generic ? '*' : ''), rbH: g.homeSim.rbs.map((r: any) => r.name).join('/'), rbA: g.awaySim.rbs.map((r: any) => r.name).join('/'), notes: g.notes })
}
fs.writeFileSync(of, JSON.stringify(out, null, 1))
for (const r of out) console.log(r.g.padEnd(11), 'sim', (100 * r.hw).toFixed(1).padStart(5), 'DK', (100 * r.mkt).toFixed(1).padStart(5), 'gap', (100 * (r.hw - r.mkt)).toFixed(1).padStart(6), 'simSp', r.sp.toFixed(1).padStart(5), 'dkSp', String(r.dkSp).padStart(5), 'tot', r.tot.toFixed(1), r.dkTot, r.far ? 'FAR' : '   ', r.qbA, '@', r.qbH)

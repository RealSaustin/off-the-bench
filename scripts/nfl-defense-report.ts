/**
 * Checks the defender credits against what defenders really did and writes data/nfl-def-report.json and merges it into data/nfl-model-report.json (and the copy the app reads).
 * Run `npx tsx scripts/nfl-defense-report.ts`. Needs public/data/nfl/slate.json with defenders (scripts/nfl-defense.ts) and the raw nflverse files.
 *   1. Coverage: how many defenders on the slate have charted history, and how many starters do not.
 *   2. Holdout: rates built only from 2023 and 2024, then used to predict each defender's 2025 season totals, against a position average baseline.
 *   3. Distribution: the sim's per game numbers for starters on this week's slate against what 2025 starters at the same position really did game by game.
 */
import fs from 'node:fs'
import path from 'node:path'
import { loadPlayers } from '../pipeline/nfl/players'
import { detailOf, groupOf, loadDefTable, priors, profile } from '../pipeline/nfl/defense'
import { simulateGame } from '../src/nfl/engine'
import { summarize } from '../src/nfl/summary'
import { pOver, pmfMean } from '../src/sim/pmf'
import type { NflLeagueBundle, NflSlateBundle } from '../src/nfl/bundle'
import { DR } from '../src/nfl/types'

const log = (s: string) => console.log(`[def-report] ${s}`)
const corr = (a: number[], b: number[]) => {
  const n = a.length, ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n
  let sab = 0, sa = 0, sb = 0
  for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2 }
  return sab / Math.sqrt(sa * sb || 1)
}

async function main() {
  const slate = JSON.parse(fs.readFileSync('public/data/nfl/slate.json', 'utf8')) as NflSlateBundle
  const league = (JSON.parse(fs.readFileSync('public/data/nfl/league.json', 'utf8')) as NflLeagueBundle).league
  const info = await loadPlayers()
  const T = await loadDefTable()

  // 1. Coverage
  let teams = 0, players = 0, generic = 0, starters = 0, startersGeneric = 0, missingTeams = 0
  for (const g of slate.games) for (const t of [g.homeSim, g.awaySim]) {
    if (!t.dp) { missingTeams++; continue }
    teams++
    for (const p of t.dp) { players++; if (p.generic) generic++; if (p.sn >= 0.6) { starters++; if (p.generic) startersGeneric++ } }
  }

  // 2. Holdout: 2023 and 2024 only, predict 2025
  const T24 = { ...T, players: Object.fromEntries(Object.entries(T.players).map(([id, P]) => [id, { ...P, s: Object.fromEntries(Object.entries(P.s).filter(([s]) => Number(s) <= 2024)), g26: [] }])), plays26: {} }
  const w24 = { 2023: 0.5, 2024: 1 }
  const pri24 = priors(T24, info, w24)
  const stats = [
    { id: 'sacks', label: 'Sacks', ks: [DR.sack], ev: (a: number[]) => a[DR.sack] },
    { id: 'tkl', label: 'Tackles plus assists', ks: [DR.solRun, DR.astRun, DR.solPass, DR.astPass], ev: (a: number[]) => a[DR.solRun] + a[DR.astRun] + a[DR.solPass] + a[DR.astPass] },
    { id: 'tfl', label: 'Tackles for loss', ks: [DR.tfl], ev: (a: number[]) => a[DR.tfl] },
    { id: 'int', label: 'Interceptions', ks: [DR.int], ev: (a: number[]) => a[DR.int] },
    { id: 'pd', label: 'Passes defended', ks: [DR.pd], ev: (a: number[]) => a[DR.pd] },
  ]
  const acc = stats.map(() => ({ pred: [] as number[], base: [] as number[], act: [] as number[] }))
  let nHold = 0
  for (const [gsis, P] of Object.entries(T.players)) {
    const a24 = P.s['2024'], a25 = P.s['2025']
    if (!a24 || !a25 || a24.snaps < 300 || a25.snaps < 300) continue
    const d = detailOf(info.get(gsis)?.pos ?? '')
    if (!d) continue
    nHold++
    const prof = profile({ id: gsis, name: gsis, pos: info.get(gsis)!.pos, gsis }, T24 as typeof T, info, pri24, a24.team, 0.5, w24)
    stats.forEach((st, i) => {
      const pred = st.ks.reduce((t, k) => t + prof.r[k], 0) * a25.snaps
      const base = st.ks.reduce((t, k) => t + pri24.r0[d][k], 0) * a25.snaps
      acc[i].pred.push(pred); acc[i].base.push(base); acc[i].act.push(st.ev(a25.ev))
    })
  }
  const holdout = stats.map((st, i) => {
    const { pred, base, act } = acc[i]
    const mae = (x: number[]) => x.reduce((t, v, j) => t + Math.abs(v - act[j]), 0) / x.length
    const sum = (x: number[]) => x.reduce((t, v) => t + v, 0)
    return { stat: st.id, label: st.label, n: nHold, corr: +corr(pred, act).toFixed(3), corrBase: +corr(base, act).toFixed(3), mae: +mae(pred).toFixed(2), maeBase: +mae(base).toFixed(2), bias: +(sum(pred) / Math.max(1e-9, sum(act))).toFixed(3) }
  })

  // 3. Distribution: 2025 starters game by game against the sim's starters this week
  const real: Record<string, { n: number; sk1: number; tk: number; tk5: number; int1: number }> = {}
  for (const [gsis, P] of Object.entries(T.players)) {
    const a = P.s['2025']
    const d = detailOf(info.get(gsis)?.pos ?? '')
    if (!a || !d || a.share < 0.6 || a.snaps < 400) continue
    const grp = groupOf(d)
    for (const row of Object.values(T.pg25[gsis] ?? {})) {
      if (row[3] < 15) continue
      const z = (real[grp] ??= { n: 0, sk1: 0, tk: 0, tk5: 0, int1: 0 })
      z.n++; z.tk += row[0]; z.sk1 += row[1] >= 0.5 ? 1 : 0; z.tk5 += row[0] >= 5 ? 1 : 0; z.int1 += row[2] >= 1 ? 1 : 0
    }
  }
  const sim: Record<string, { n: number; sk1: number; tk: number; tk5: number; int1: number }> = {}
  for (const g of slate.games) {
    const ctx = { id: g.id, home: g.homeSim, away: g.awaySim, league, roof: g.roof, wind: g.weather?.wind ?? 0, temp: g.weather?.temp ?? 60, neutral: g.neutral }
    if (!g.homeSim.dp || !g.awaySim.dp) continue
    const s = summarize(simulateGame(ctx, 4000, 99), g.homeSim, g.awaySim)
    for (const p of s.players) {
      const dp = [...(g.homeSim.dp ?? []), ...(g.awaySim.dp ?? [])].find(x => x.id === p.id)
      if (!dp || dp.sn < 0.6 || !p.stats.dtk) continue
      const z = (sim[dp.g] ??= { n: 0, sk1: 0, tk: 0, tk5: 0, int1: 0 })
      z.n++; z.tk += pmfMean(p.stats.dtk); z.sk1 += pOver(p.stats.dsk!, 0.5); z.tk5 += pOver(p.stats.dtk, 4.5); z.int1 += pOver(p.stats.dint!, 0.5)
    }
  }
  const dist = (['DL', 'LB', 'CB', 'S'] as const).filter(k => real[k] && sim[k]).map(k => ({
    group: k, realGames: real[k].n, simStarters: sim[k].n,
    real: { tkl: +(real[k].tk / real[k].n).toFixed(2), tkl5: +(real[k].tk5 / real[k].n).toFixed(3), sack1: +(real[k].sk1 / real[k].n).toFixed(3), int1: +(real[k].int1 / real[k].n).toFixed(3) },
    sim: { tkl: +(sim[k].tk / sim[k].n).toFixed(2), tkl5: +(sim[k].tk5 / sim[k].n).toFixed(3), sack1: +(sim[k].sk1 / sim[k].n).toFixed(3), int1: +(sim[k].int1 / sim[k].n).toFixed(3) },
  }))
  const out = {
    builtAt: Date.now(), seasons: T.cal.seasons, slate: { teams, missingTeams, defenders: players, noHistory: generic, starters, startersNoHistory: startersGeneric },
    holdout, dist,
    notes: [
      'Defender credits are allocated from the engine team level events, so the sim\'s team sacks, interceptions and tackles are unchanged and the backtest numbers are the same.',
      'Half sacks (12% of sack plays in nflverse) are credited as whole sacks to one player. Forced fumbles are credited only on fumbles the engine loses, so game level forced fumbles run below real life and there is no forced fumble market.',
      'The current season has credits but no charted snaps yet (nflverse publishes participation after a season ends), so its snaps are estimated from last season\'s snap share or the depth chart.',
    ],
  }
  fs.mkdirSync('data', { recursive: true })
  fs.writeFileSync(path.resolve('data/nfl-def-report.json'), JSON.stringify(out, null, 1))
  const repFile = path.resolve('data/nfl-model-report.json'), pub = path.resolve('public/data/nfl/model-report.json')
  if (fs.existsSync(repFile)) {
    const rep = JSON.parse(fs.readFileSync(repFile, 'utf8')); rep.defense = out
    fs.writeFileSync(repFile, JSON.stringify(rep, null, 1))
    if (fs.existsSync(path.dirname(pub))) fs.copyFileSync(repFile, pub)
  }
  log(JSON.stringify(out.slate)); for (const h of holdout) log(JSON.stringify(h)); for (const d of dist) log(JSON.stringify(d))
}
main().catch(e => { console.error(e); process.exit(1) })

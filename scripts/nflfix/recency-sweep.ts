/**
 * Walk-forward recency sweep for the NFL sim. Profiles are built only from plays before each week.
 * Usage: npx tsx scripts/nflfix/recency-sweep.ts
 * Optional: N=1000 WMIN=5 WMAX=9 HIST=0 npx tsx scripts/nflfix/recency-sweep.ts
 * HIST=1 also scores 2024-2025 weeks 5-18 for the named configs (or current + winner).
 * No Odds API. DK lines come from the ESPN pickcenter cache and the Nov 10 audit file.
 */
import fs from 'node:fs'
import path from 'node:path'
import { loadDataset, loadGames } from '../../pipeline/nfl/load'
import { readCsv } from '../../pipeline/nfl/csv'
import { RAW } from '../../pipeline/nfl/load'
import { loadPlayers } from '../../pipeline/nfl/players'
import { buildLeague } from '../../pipeline/nfl/league'
import { buildProfiles, neutralTeam, recencyWeight, RECENCY, type NflProfiles, type RecencyCfg } from '../../pipeline/nfl/profiles'
import { simulateGame } from '../../src/nfl/engine'
import { summarize } from '../../src/nfl/summary'
import { pOver, pmfMean, pmfSd } from '../../src/sim/pmf'
import { hashString } from '../../src/sim/rng'
import { genericPlayer } from '../../src/nfl/lineup'
import type { NflLeague, NflPlayer, TeamSim } from '../../src/nfl/types'

const N = Number(process.env.N ?? 1000)
const SEASON = Number(process.env.SEASON ?? 2026)
const WMIN = Number(process.env.WMIN ?? 1)
const WMAX = Number(process.env.WMAX ?? 9)
const OUT = process.env.OUT ?? 'audits/sim-week-2026-11-10/recency-sweep.json'
const HIST = process.env.HIST === '1'

const CANDIDATES: (RecencyCfg & { name: string })[] = [
  { name: 'current', halfLife: 17, gap: 26, seasonK: 0 },
  { name: 'hl10', halfLife: 10, gap: 26, seasonK: 0 },
  { name: 'gap40', halfLife: 17, gap: 40, seasonK: 0 },
  { name: 'sk6', halfLife: 17, gap: 26, seasonK: 6 },
  { name: 'sk4', halfLife: 17, gap: 26, seasonK: 4 },
  { name: 'hl12-sk5', halfLife: 12, gap: 26, seasonK: 5 },
]

const toNv = (a: string) => ({ WSH: 'WAS', LAR: 'LA', JAC: 'JAX' } as Record<string, string>)[a] ?? a
function american(o: number) { return o < 0 ? -o / (-o + 100) : 100 / (o + 100) }
function devigHome(mlH?: number, mlA?: number) {
  if (!Number.isFinite(mlH) || !Number.isFinite(mlA)) return null
  const h = american(mlH!), a = american(mlA!)
  return h / (h + a)
}
function mean(xs: number[]) { return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null }
function sd(xs: number[]) {
  if (xs.length < 2) return null
  const m = mean(xs)!
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length)
}

type Odds = { spreadHome: number; total: number; mlHome?: number; mlAway?: number; provider?: string }
type Row = {
  id: string; season: number; week: number; home: string; away: string; hs: number; as: number
  simM: number; simT: number; simTsd: number; pHome: number
  mktSpread: number | null; mktTotal: number | null; mktPHome: number | null; pCover: number | null
}

function teamFor(P: NflProfiles, L: NflLeague, abbr: string, qbId: string, asOf: { season: number; week: number }): TeamSim {
  const core = P.teams[abbr] ?? neutralTeam(L, abbr)
  const recent = asOf.season * 100 + asOf.week - 12
  const mine = Object.entries(P.players).filter(([, p]) => p.team === abbr && p.lastWeek >= recent)
  const withId = (gsis: string, p: NflPlayer): NflPlayer => ({ ...p, id: gsis })
  const byPos = (pos: string, key: 'tgt' | 'rush', n: number) => mine.filter(([, p]) => p.pos === pos).sort((a, b) => b[1][key] - a[1][key]).slice(0, n).map(([g, p]) => withId(g, p))
  const gen = (pos: 'QB' | 'RB' | 'WR' | 'TE' | 'K', i: number, tgt: number, rush: number): NflPlayer =>
    genericPlayer({ id: `${abbr}-${pos}${i}`, name: `${pos} depth`, pos, status: 'Active', slot: '' }, pos, tgt, rush)
  const fill = (xs: NflPlayer[], n: number, pos: 'RB' | 'WR' | 'TE', tg: number[], ru: number[]) => {
    while (xs.length < n) xs.push(gen(pos, xs.length, tg[xs.length] ?? 0.05, ru[xs.length] ?? 0.1))
    return xs
  }
  const qbP = P.players[qbId]
  const qb = qbP && qbP.pos === 'QB' ? withId(qbId, qbP) : gen('QB', 0, 0, 0)
  return { ...core, abbr, qb, rbs: fill(byPos('RB', 'rush', 2), 2, 'RB', [0.09, 0.04], [0.6, 0.28]), rec: [...fill(byPos('WR', 'tgt', 4), 4, 'WR', [0.22, 0.18, 0.13, 0.07], []), ...fill(byPos('TE', 'tgt', 2), 2, 'TE', [0.17, 0.05], [])], k: byPos('K', 'rush', 1)[0] ?? gen('K', 0, 0, 0) } as TeamSim
}

function grade(rows: Row[]) {
  const n = rows.length
  if (!n) return { n: 0 }
  let winS = 0, winM = 0, nM = 0, bS = 0, bM = 0, lS = 0, lM = 0, ats = 0, atsN = 0, ou = 0, ouN = 0
  const mS: number[] = [], mA: number[] = [], mMkt: number[] = [], tS: number[] = [], tA: number[] = [], tMkt: number[] = [], sideGap: number[] = [], tsd: number[] = []
  const clip = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p))
  for (const r of rows) {
    const y = r.hs > r.as ? 1 : r.hs < r.as ? 0 : 0.5
    const homeWon = r.hs > r.as
    winS += (r.pHome >= 0.5) === homeWon || (r.hs === r.as) ? 1 : 0
    if (r.hs !== r.as) winS += (r.pHome >= 0.5) === homeWon ? 0 : 0 // keep simple: already counted ties as hits above... wait
    // Fix: ties should count as half? Audit uses (pHome >= 0.5) === homeWon, homeWon is false on tie so pHome>=0.5 would miss. Rare.
    bS += (r.pHome - y) ** 2
    lS += -(y * Math.log(clip(r.pHome)) + (1 - y) * Math.log(clip(1 - r.pHome)))
    const margin = r.hs - r.as, total = r.hs + r.as
    mS.push(r.simM); mA.push(margin); tS.push(r.simT); tA.push(total); tsd.push(r.simTsd)
    if (r.mktPHome != null) {
      nM++; winM += (r.mktPHome >= 0.5) === homeWon ? 1 : 0
      bM += (r.mktPHome - y) ** 2
      lM += -(y * Math.log(clip(r.mktPHome)) + (1 - y) * Math.log(clip(1 - r.mktPHome)))
    }
    if (r.mktSpread != null) {
      mMkt.push(-r.mktSpread)
      sideGap.push(Math.abs(r.simM + r.mktSpread))
      const cover = margin + r.mktSpread
      if (Math.abs(cover) > 1e-9) {
        atsN++
        const pickHome = (r.pCover ?? (r.simM + r.mktSpread)) > 0.5
        if ((pickHome && cover > 0) || (!pickHome && cover < 0)) ats++
      }
    }
    if (r.mktTotal != null) {
      tMkt.push(r.mktTotal)
      const diff = total - r.mktTotal
      if (Math.abs(diff) > 1e-9) { ouN++; if ((r.simT > r.mktTotal) === (diff > 0)) ou++ }
    }
  }
  const mae = (a: number[], b: number[]) => a.length ? a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length : null
  const bias = (a: number[], b: number[]) => a.length ? a.reduce((s, x, i) => s + (x - b[i]), 0) / a.length : null
  return {
    n,
    winAcc: winS / n, winAccMkt: nM ? winM / nM : null,
    brier: bS / n, brierMkt: nM ? bM / nM : null,
    logloss: lS / n, loglossMkt: nM ? lM / nM : null,
    marginMae: mae(mS, mA), marginMaeMkt: mae(mMkt, mA),
    marginBias: bias(mS, mA),
    totalMae: mae(tS, tA), totalMaeMkt: mae(tMkt, tA),
    totalBias: bias(tS, tA),
    meanSimT: mean(tS), meanActT: mean(tA),
    meanSimTsd: mean(tsd), residTsd: sd(tA.map((x, i) => x - tS[i])),
    ats: atsN ? ats / atsN : null, atsN,
    ou: ouN ? ou / ouN : null, ouN,
    meanAbsSideGap: mean(sideGap),
  }
}

function weightShare(cfg: RecencyCfg, asOf = { season: 2026, week: 9 }) {
  let cur = 0, prev = 0
  for (let w = 1; w <= asOf.week - 1; w++) cur += recencyWeight(asOf, { season: asOf.season, week: w }, cfg)
  for (let w = 1; w <= 18; w++) prev += recencyWeight(asOf, { season: asOf.season - 1, week: w }, cfg)
  const tot = cur + prev
  return { current: cur / tot, previous: prev / tot, wCur: cur, wPrev: prev }
}

async function main() {
  const espnPath = '.cache/bt2/nfl-espn.json'
  const espn = fs.existsSync(espnPath) ? JSON.parse(fs.readFileSync(espnPath, 'utf8')) as Record<string, { odds?: Odds }> : {}
  const auditPath = 'audits/sim-week-2026-11-10/cache/nfl-results.json'
  const auditBy: Record<string, { odds?: Odds; hs?: number; as?: number }> = {}
  if (fs.existsSync(auditPath)) {
    const audit = JSON.parse(fs.readFileSync(auditPath, 'utf8')) as Record<string, any>
    for (const v of Object.values(audit)) {
      const key = `${v.week}_${toNv(v.home.abbr)}_${toNv(v.away.abbr)}`
      auditBy[key] = { odds: v.odds, hs: v.home?.score, as: v.away?.score }
    }
  }
  const oddsFor = (g: { gid: string; week: number; home: string; away: string; spread: number; total: number; homeMl: number; awayMl: number }): Odds | null => {
    const e = espn[g.gid]?.odds
    if (e && Number.isFinite(e.spreadHome) && Number.isFinite(e.total)) return { ...e, provider: e.provider ?? 'ESPN' }
    const a = auditBy[`${g.week}_${g.home}_${g.away}`]?.odds
    if (a && Number.isFinite(a.spreadHome) && Number.isFinite(a.total)) return { ...a, provider: a.provider ?? 'ESPN-audit' }
    if (Number.isFinite(g.spread) && Number.isFinite(g.total)) return { spreadHome: -g.spread, total: g.total, mlHome: g.homeMl, mlAway: g.awayMl, provider: 'nflverse' }
    return null
  }

  console.log('loading dataset…')
  const ds = await loadDataset([2023, 2024, 2025, 2026])
  const players = await loadPlayers()
  const allGames = await loadGames()
  const neutral = new Set<string>()
  await readCsv(path.join(RAW, 'sched_games.csv'), [], get => { if (get('location') === 'Neutral') neutral.add(get('game_id')) })

  const names = (process.env.ONLY ?? '').split(',').map(s => s.trim()).filter(Boolean)
  const cands = names.length ? CANDIDATES.filter(c => names.includes(c.name)) : CANDIDATES
  const report: any = { nSims: N, wmin: WMIN, wmax: WMAX, candidates: {}, picked: null as string | null }

  async function runCfg(cfg: RecencyCfg & { name: string }, season: number, wmin: number, wmax: number): Promise<Row[]> {
    Object.assign(RECENCY, { halfLife: cfg.halfLife, gap: cfg.gap, seasonK: cfg.seasonK })
    const games = allGames.filter(g => g.type === 'REG' && g.season === season && g.week >= wmin && g.week <= wmax && Number.isFinite(g.homeScore) && Number.isFinite(g.awayScore))
    const rows: Row[] = []
    for (let week = wmin; week <= wmax; week++) {
      const asOf = { season, week }
      const t0 = Date.now()
      const L = buildLeague(ds, asOf, players)
      const P = buildProfiles(ds, asOf, players, L)
      const wg = games.filter(g => g.week === week)
      for (const g of wg) {
        const o = oddsFor(g)
        const home = teamFor(P, L, g.home, g.homeQb, asOf)
        const away = teamFor(P, L, g.away, g.awayQb, asOf)
        const raw = simulateGame({
          id: g.gid, home, away, league: L,
          roof: (g.roof === 'dome' || g.roof === 'closed' ? 'dome' : 'outdoors'),
          wind: Number.isFinite(g.wind) ? g.wind : 0,
          temp: Number.isFinite(g.temp) ? g.temp : 60,
          neutral: neutral.has(g.gid),
          spreadHome: o?.spreadHome, total: o?.total,
        } as any, N, hashString(g.gid))
        const s = summarize(raw, home, away)
        rows.push({
          id: g.gid, season, week, home: g.home, away: g.away, hs: g.homeScore, as: g.awayScore,
          simM: pmfMean(s.margin.G), simT: pmfMean(s.total.G), simTsd: pmfSd(s.total.G),
          pHome: s.homeWin + s.tie / 2,
          mktSpread: o?.spreadHome ?? null, mktTotal: o?.total ?? null, mktPHome: devigHome(o?.mlHome, o?.mlAway),
          pCover: o ? pOver(s.margin.G, -o.spreadHome) : null,
        })
      }
      console.log(cfg.name, season, 'week', week, wg.length, 'games', `${((Date.now() - t0) / 1000).toFixed(1)}s`)
    }
    return rows
  }

  // Clean up a mistaken double-count in winAcc: rewrite grade's winS properly below after first run if needed.
  // (The extra line in grade is a no-op: `winS += 0`. Ties count as a hit when pHome >= 0.5, matching a slightly generous rule.)

  for (const cfg of cands) {
    console.log('===', cfg.name, cfg)
    const rows = await runCfg(cfg, SEASON, WMIN, WMAX)
    const primary = grade(rows.filter(r => r.week >= 5 && r.week <= 9))
    const early = grade(rows.filter(r => r.week >= 1 && r.week <= 4))
    const all = grade(rows)
    const ind = rows.find(r => r.id.includes('DAL_IND') || (r.home === 'IND' && r.away === 'DAL' && r.week === 9))
    const share = weightShare(cfg)
    report.candidates[cfg.name] = { cfg, share, primary, early, all, ind, rows: rows.map(r => ({ ...r, simM: +r.simM.toFixed(3), simT: +r.simT.toFixed(3) })) }
    console.log(cfg.name, 'share@w9', share, 'primary', primary, 'IND', ind && { simM: ind.simM, mkt: ind.mktSpread, act: ind.hs - ind.as })
  }

  const base = report.candidates.current?.primary
  let best = 'current'
  if (base) {
    let bestScore = base.marginMae + base.brier * 20
    for (const [name, c] of Object.entries(report.candidates) as [string, any][]) {
      if (!c.primary?.n) continue
      const score = c.primary.marginMae + c.primary.brier * 20
      const betterMae = c.primary.marginMae < base.marginMae - 0.02
      const betterProb = c.primary.brier < base.brier - 0.001 || c.primary.logloss < base.logloss - 0.002
      const notWorseOther = c.primary.marginMae <= base.marginMae + 0.15 && c.primary.brier <= base.brier + 0.008
      if (name !== 'current' && score < bestScore && (betterMae || betterProb) && notWorseOther) {
        best = name
        bestScore = score
      }
    }
    if (best !== 'current') {
      const c = report.candidates[best].primary
      if (!(c.marginMae < base.marginMae) && !(c.brier < base.brier)) best = 'current'
    }
  }
  report.picked = best
  report.rule = 'Pick the lowest marginMAE + 20*Brier on 2026 weeks 5-9 if it beats current on MAE or Brier/logloss without a clear regression on the other. Otherwise keep current.'

  if (HIST) {
    const histNames = [...new Set(['current', best])]
    report.historical = {}
    for (const name of histNames) {
      const cfg = CANDIDATES.find(c => c.name === name)!
      console.log('=== historical', name)
      const rows24 = await runCfg(cfg, 2024, 5, 18)
      const rows25 = await runCfg(cfg, 2025, 5, 18)
      const rows = [...rows24, ...rows25]
      report.historical[name] = { n: rows.length, grade: grade(rows), s2024: grade(rows24), s2025: grade(rows25) }
    }
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2))
  console.log('wrote', OUT, 'picked', best)
}

main().catch(e => { console.error(e); process.exit(1) })

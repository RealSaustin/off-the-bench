/**
 * Walk-forward CFB sim grades. For each week, profiles use only boxes from before that week.
 * Compares predicted margins, totals and win rates with the actual score and, when ESPN still
 * carries it, the DraftKings line from the game summary pickcenter. Does not call any odds API.
 *
 *   npx tsx scripts/cfb-validate.ts
 *   npx tsx scripts/cfb-validate.ts --sims=250 --also-2025
 */
import fs from 'node:fs'
import path from 'node:path'
import { discoverFbsIds } from '../pipeline/cfb/espn'
import { loadSeason } from '../pipeline/cfb/load'
import { assembleTeam, buildProfiles, depthFromUsage } from '../pipeline/cfb/profiles'
import { cfbLeagueFromNfl, loadNflLeagueTemplate } from '../pipeline/cfb/league'
import { playedFinal, type CfbParsedGame } from '../pipeline/cfb/box'
import { simulateGame } from '../src/nfl/engine'
import { summarize } from '../src/nfl/summary'
import { pmfMean, pmfQuantile } from '../src/sim/pmf'
import { hashString } from '../src/sim/rng'

const arg = (n: string, d: number) => {
  const a = process.argv.find(x => x.startsWith(`${n}=`))
  return a ? Number(a.slice(n.length + 1)) : d
}
const NSIMS = arg('--sims', 400)
const MIN_WEEK = arg('--min-week', 4)
const MAX_WEEK = arg('--max-week', 10)
const ALSO_2025 = process.argv.includes('--also-2025')
const log = (s: string) => console.log(`[cfb-val] ${s}`)

interface Row {
  season: number
  week: number
  id: string
  home: string
  away: string
  hs: number
  as: number
  simM: number
  simT: number
  simHw: number
  spreadHome?: number
  total?: number
  props: { stat: string; pred: number; act: number }[]
}

function leagueOf(parsed: CfbParsedGame[], season: number, fbsIds: Set<string>, asOf: string) {
  const nflL = loadNflLeagueTemplate()
  const tmp = buildProfiles(parsed, nflL, season, fbsIds)
  return cfbLeagueFromNfl(nflL, {
    asOf, seasons: asOf,
    comp: tmp.leagueRates.comp, int: tmp.leagueRates.int, sack: tmp.leagueRates.sack,
    ppg: tmp.leagueRates.ppg, snaps: tmp.leagueRates.snaps, passRate: tmp.leagueRates.passRate, hca: tmp.hca,
  })
}

function predictWeek(hist: CfbParsedGame[], games: CfbParsedGame[], season: number, fbsIds: Set<string>, nSims: number): Row[] {
  if (!games.length) return []
  const L = leagueOf(hist, season, fbsIds, `${season} before week ${games[0].game.week}`)
  const P = buildProfiles(hist, L, season, fbsIds)
  const out: Row[] = []
  for (const g of games) {
    const game = g.game
    if (game.hs === undefined || game.as === undefined) continue
    if (!game.home.fbs && !game.away.fbs) continue
    const dh = depthFromUsage(game.home.id, Object.values(P.players))
    const da = depthFromUsage(game.away.id, Object.values(P.players))
    const H = assembleTeam(game.home.abbr, game.home.id, P, L, dh, game.home.fbs)
    const A = assembleTeam(game.away.abbr, game.away.id, P, L, da, game.away.fbs)
    const ctx = { id: game.id, home: H.sim, away: A.sim, league: L, roof: (game.indoor ? 'dome' : 'outdoors') as const, wind: game.weather?.wind ?? 0, temp: game.weather?.temp ?? 70, neutral: game.neutral }
    const raw = simulateGame(ctx, nSims, hashString(game.id))
    const sum = summarize(raw, H.sim, A.sim)
    const props: Row['props'] = []
    const boxById = new Map(g.players.map(p => [p.playerId, p]))
    for (const pl of sum.players) {
      const act = boxById.get(pl.id)
      if (!act) continue
      const add = (stat: string, pred: number | undefined, actual: number) => {
        if (pred == null || pred < 15) return
        props.push({ stat, pred, act: actual })
      }
      if (pl.stats.pyds) add('pyds', pmfQuantile(pl.stats.pyds, 0.5), act.passYds)
      if (pl.pos === 'RB' && pl.stats.ryds) add('ryds', pmfQuantile(pl.stats.ryds, 0.5), act.rushYds)
      if ((pl.pos === 'WR' || pl.pos === 'TE') && pl.stats.ryd) add('ryd', pmfQuantile(pl.stats.ryd, 0.5), act.recYds)
    }
    out.push({
      season, week: game.week, id: game.id, home: game.home.abbr, away: game.away.abbr,
      hs: game.hs, as: game.as,
      simM: pmfMean(sum.margin.G), simT: pmfMean(sum.total.G), simHw: sum.homeWin,
      spreadHome: game.odds?.spreadHome, total: game.odds?.total, props,
    })
  }
  return out
}

interface Split {
  label: string
  games: number
  winAcc?: number
  dkWinAcc?: number
  brier?: number
  marginMAE?: number
  totalMAE?: number
  totalBias?: number
  ats?: number
  nWithLine?: number
  propOver?: Record<string, { over: number; n: number }>
}

function applyBlend(r: Row, kM: number, kT: number, shift: number) {
  const m = (r.spreadHome != null && Number.isFinite(r.spreadHome)) ? (1 - kM) * r.simM + kM * (-r.spreadHome) : r.simM
  const t = (r.total != null && Number.isFinite(r.total)) ? (1 - kT) * r.simT + kT * r.total + shift : r.simT + shift
  return { m, t }
}

function grade(rows: Row[], label: string, kM = 0, kT = 0, shift = 0): Split {
  let win = 0, winN = 0, brier = 0, bN = 0
  let maeM = 0, mN = 0, maeT = 0, tN = 0, biasT = 0
  let ats = 0, atsN = 0, dkWin = 0, dkN = 0
  const lined = rows.filter(r => r.spreadHome != null && r.total != null)
  for (const r of rows) {
    const { m, t } = applyBlend(r, kM, kT, shift)
    const actM = r.hs - r.as
    const actT = r.hs + r.as
    if (r.hs !== r.as) { winN++; if ((m > 0) === (actM > 0)) win++ }
    brier += (r.simHw - (r.hs > r.as ? 1 : r.hs === r.as ? 0.5 : 0)) ** 2
    bN++
    maeM += Math.abs(m - actM); mN++
    maeT += Math.abs(t - actT); biasT += t - actT; tN++
    if (r.spreadHome != null && Number.isFinite(r.spreadHome)) {
      const cover = actM + r.spreadHome
      if (Math.abs(cover) > 1e-9) { atsN++; if ((m + r.spreadHome > 0) === (cover > 0)) ats++ }
      if (r.spreadHome !== 0 && r.hs !== r.as) { dkN++; if ((r.spreadHome < 0) === (actM > 0)) dkWin++ }
    }
  }
  const propOver: Record<string, { over: number; n: number }> = {}
  for (const r of rows) for (const p of r.props) {
    const sl = propOver[p.stat] ?? (propOver[p.stat] = { over: 0, n: 0 })
    sl.n++
    if (p.act > p.pred) sl.over++
  }
  return {
    label, games: rows.length, nWithLine: lined.length,
    winAcc: winN ? win / winN : undefined,
    dkWinAcc: dkN ? dkWin / dkN : undefined,
    brier: bN ? brier / bN : undefined,
    marginMAE: mN ? maeM / mN : undefined,
    totalMAE: tN ? maeT / tN : undefined,
    totalBias: tN ? biasT / tN : undefined,
    ats: atsN ? ats / atsN : undefined,
    propOver,
  }
}

function fmt(s: Split) {
  const p = (x?: number) => x == null ? '—' : `${(x * 100).toFixed(1)}%`
  const n = (x?: number, d = 2) => x == null ? '—' : x.toFixed(d)
  const props = s.propOver ? Object.entries(s.propOver).map(([k, v]) => `${k} ${v.n ? (100 * v.over / v.n).toFixed(1) : '0'}%(n=${v.n})`).join(', ') : ''
  return `${s.label}: n=${s.games} lined=${s.nWithLine} win ${p(s.winAcc)} (DK ${p(s.dkWinAcc)}) Brier ${n(s.brier, 3)} MAE-m ${n(s.marginMAE)} MAE-t ${n(s.totalMAE)} bias-t ${n(s.totalBias)} ATS ${p(s.ats)}${props ? ` props ${props}` : ''}`
}

async function walk(season: number, prior: CfbParsedGame[], cur: CfbParsedGame[], fbsIds: Set<string>, weeks: number[], nSims: number): Promise<Row[]> {
  const rows: Row[] = []
  for (const w of weeks) {
    const hist = [...prior, ...cur.filter(g => g.game.week < w && g.game.seasontype === 2)]
    // 2025 bowls (seasontype 3) belong in the prior for a later season, already in `prior`
    const games = cur.filter(g => g.game.week === w && g.game.seasontype === 2 && playedFinal(g.game) && (g.game.home.fbs || g.game.away.fbs))
    const t0 = Date.now()
    const part = predictWeek(hist, games, season, fbsIds, nSims)
    rows.push(...part)
    log(`${season} week ${w}: ${part.length} games in ${((Date.now() - t0) / 1000).toFixed(1)}s`)
  }
  return rows
}

function pickBlend(fit: Row[]) {
  const kMs = [0, 0.25, 0.35, 0.5, 0.65]
  const kTs = [0, 0.25, 0.4, 0.55]
  let bestM = { k: 0, mae: Infinity }
  let bestT = { k: 0, mae: Infinity }
  for (const k of kMs) {
    const g = grade(fit, 'fit', k, 0, 0)
    if ((g.marginMAE ?? Infinity) < bestM.mae) bestM = { k, mae: g.marginMAE ?? Infinity }
  }
  for (const k of kTs) {
    const g = grade(fit, 'fit', 0, k, 0)
    if ((g.totalMAE ?? Infinity) < bestT.mae) bestT = { k, mae: g.totalMAE ?? Infinity }
  }
  const blended = grade(fit, 'fit', bestM.k, bestT.k, 0)
  const rawBias = blended.totalBias ?? 0
  const shifts = [0]
  if (Math.abs(rawBias) >= 0.5) {
    const cand = Math.round(-rawBias * 4) / 4
    shifts.push(cand, cand / 2, -cand / 2)
  }
  let bestS = { k: 0, mae: blended.totalMAE ?? Infinity }
  for (const s of shifts) {
    const g = grade(fit, 'fit', bestM.k, bestT.k, s)
    if ((g.totalMAE ?? Infinity) < bestS.mae) bestS = { k: s, mae: g.totalMAE ?? Infinity }
  }
  return { margin: bestM.k, total: bestT.k, shift: bestS.k }
}

async function main() {
  const fbsIds = await discoverFbsIds([2025, 2026])
  log(`${fbsIds.size} FBS teams, ${NSIMS} sims/game`)
  log('loading boxes')
  const y25 = await loadSeason(2025, fbsIds, { seasontypes: [2, 3], log })
  const y26 = await loadSeason(2026, fbsIds, { throughWeek: MAX_WEEK + 1, seasontypes: [2], log })
  log(`loaded ${y25.length} 2025 boxes, ${y26.length} 2026 boxes`)

  const weeks = []
  for (let w = MIN_WEEK; w <= MAX_WEEK; w++) weeks.push(w)
  const rows26 = await walk(2026, y25, y26, fbsIds, weeks, NSIMS)
  let rows25: Row[] = []
  if (ALSO_2025) {
    const w25 = [8, 9, 10, 11, 12, 13, 14, 15]
    rows25 = await walk(2025, [], y25.filter(g => g.game.seasontype === 2), fbsIds, w25, Math.min(NSIMS, 300))
  }

  const fit = rows26.filter(r => r.week <= 7)
  const test = rows26.filter(r => r.week >= 8)
  const pick = fit.length >= 40 ? pickBlend(fit) : pickBlend(rows26)
  log(`picked blend margin=${pick.margin} total=${pick.total} shift=${pick.shift} (fit n=${fit.length})`)

  const splits: Split[] = [
    grade(rows26, `2026 weeks ${MIN_WEEK}–${MAX_WEEK} raw`),
    grade(rows26, `2026 weeks ${MIN_WEEK}–${MAX_WEEK} blended`, pick.margin, pick.total, pick.shift),
  ]
  if (fit.length) {
    splits.push(grade(fit, '2026 weeks 4–7 raw (fit)'))
    splits.push(grade(fit, '2026 weeks 4–7 blended (fit)', pick.margin, pick.total, pick.shift))
  }
  if (test.length) {
    splits.push(grade(test, '2026 weeks 8–10 raw (held out)'))
    splits.push(grade(test, '2026 weeks 8–10 blended (held out)', pick.margin, pick.total, pick.shift))
  }
  if (rows25.length) {
    splits.push(grade(rows25, '2025 weeks 8–15 raw (no 2024 prior)'))
    splits.push(grade(rows25, '2025 weeks 8–15 blended', pick.margin, pick.total, pick.shift))
  }
  for (const s of splits) log(fmt(s))

  const report = {
    builtAt: Date.now(),
    method: `Walk-forward on ${NSIMS} sims per game. Profiles use only ESPN box scores from before each week (2026 uses a shrunk 2025 prior). Player lineups are usage-based, not historical depth charts. DK/ESPN lines come from the summary pickcenter when ESPN still publishes them.`,
    n: NSIMS,
    blend: { margin: pick.margin, total: pick.total },
    totalShift: pick.shift,
    splits,
    notes: [
      'Brier uses the raw sim home-win probability, not the blended margin.',
      'FCS vs FCS games are omitted. Usage-based starters can miss a late announced backup.',
      'Coverage and college overtime are not modeled.',
    ],
    pick,
  }
  const out = path.resolve('data/cfb-model-report.json')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, JSON.stringify(report, null, 2))
  const raw = path.resolve('data/cfb-validate-rows.json')
  fs.writeFileSync(raw, JSON.stringify({ rows26, rows25, pick }))
  log(`wrote ${out}`)
}

main().catch(e => { console.error(e); process.exit(1) })

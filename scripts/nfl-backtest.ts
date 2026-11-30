/**
 * NFL backtest. Run: npx tsx scripts/nfl-backtest.ts [--quick] [--no-tune]
 * Replays regular season games of 2024 and 2025 with only the information available before each week (as of profiles built from earlier plays),
 * and compares the sim with the closing spread, total and moneyline stored in the nflverse schedule file.
 * Lineups are the quarterback who started (named in the schedule file), the top skill players of the team by recent usage, and the kicker. Props are scored on
 * players who were on the field for at least one offensive snap (or kicked), because inactive players are not known from the files alone.
 * Writes data/nfl-model-report.json, which the Model report page reads.
 */
import fs from 'node:fs'
import path from 'node:path'
import { loadDataset, loadGames, RAW, type Play } from '../pipeline/nfl/load'
import { readCsv } from '../pipeline/nfl/csv'
import { loadPlayers } from '../pipeline/nfl/players'
import { buildLeague } from '../pipeline/nfl/league'
import { buildProfiles, neutralTeam, type NflProfiles } from '../pipeline/nfl/profiles'
import { simulateGame, NFL_FORM, NFL_VAR } from '../src/nfl/engine'
import { summarize, type NflSummary } from '../src/nfl/summary'
import { pOver, pmfMean, pEq, pAtLeast, pmfQuantile, pmfSd } from '../src/sim/pmf'
import { hashString } from '../src/sim/rng'
import { startLine } from '../src/nfl/markets'
import type { NflLeague, NflPlayer, TeamSim } from '../src/nfl/types'

const QUICK = process.argv.includes('--quick')
const GAMES_ONLY = process.argv.includes('--games-only')
const TUNE = !process.argv.includes('--no-tune') && !GAMES_ONLY
const argv = (k: string, d: string) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? process.argv[i + 1] : d }
const FORM_W = Number(argv('form', '0'))
const ROWS_OUT = argv('rows', '')
const PROPS_OUT = argv('props', '')
const NO_NC = process.argv.includes('--no-nc')
const calRows: any[] = []
const SIMS = Number(argv('sims', ''))
const N = SIMS || (QUICK ? 1500 : 4000)
const WEEKS = QUICK ? [8, 12] : Array.from({ length: 14 }, (_, i) => i + 5) // weeks 5 to 18: profiles need a few games of the new season
const log = (s: string) => console.log(`[backtest] ${s}`)

const asNum = (x: number) => (Number.isFinite(x) ? x : 0)
const american = (o: number) => (o < 0 ? -o / (-o + 100) : 100 / (o + 100))
const bins = (pairs: { p: number; y: number }[], k = 10) => {
  const out = Array.from({ length: k }, (_, i) => ({ lo: i / k, hi: (i + 1) / k, n: 0, p: 0, y: 0 }))
  for (const r of pairs) { const b = out[Math.min(k - 1, Math.floor(r.p * k))]; b.n++; b.p += r.p; b.y += r.y }
  return out.filter(b => b.n > 0).map(b => ({ lo: +b.lo.toFixed(2), hi: +b.hi.toFixed(2), n: b.n, pred: +(b.p / b.n).toFixed(4), act: +(b.y / b.n).toFixed(4) }))
}
const brier = (pairs: { p: number; y: number }[]) => pairs.reduce((a, r) => a + (r.p - r.y) ** 2, 0) / Math.max(1, pairs.length)
const logloss = (pairs: { p: number; y: number }[]) => pairs.reduce((a, r) => { const p = Math.min(0.999, Math.max(0.001, r.p)); return a - (r.y ? Math.log(p) : Math.log(1 - p)) }, 0) / Math.max(1, pairs.length)
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)
const wilson = (k: number, n: number) => { if (!n) return [0, 1]; const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [(c - h) / d, (c + h) / d] }

interface PG { gid: string; season: number; week: number; team: string; pos: string; snaps: number; st: Record<string, number> }

/** Last 5 games average margin minus season average margin, using only games of this season before the week (zero with 5 or fewer games) */
function formOf(all: { season: number; week: number; home: string; away: string; homeScore: number; awayScore: number }[], abbr: string, season: number, week: number, last = 5): number {
  const m = all.filter(g => g.season === season && g.week < week && (g.home === abbr || g.away === abbr)).sort((a, b) => a.week - b.week).map(g => (g.home === abbr ? g.homeScore - g.awayScore : g.awayScore - g.homeScore))
  if (m.length <= last) return 0
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
  return avg(m.slice(-last)) - avg(m)
}

async function main() {
  NFL_FORM.w = FORM_W
  if (process.argv.includes('--share')) NFL_VAR.share = Number(argv('share', '0'))
  if (process.argv.includes('--pass')) NFL_VAR.pass = Number(argv('pass', '0'))
  const ds = await loadDataset([2023, 2024, 2025, 2026])
  const players = await loadPlayers()
  const games = (await loadGames()).filter(g => g.type === 'REG' && (g.season === 2024 || g.season === 2025) && Number.isFinite(g.homeScore))
  const neutral = new Set<string>()
  await readCsv(path.join(RAW, 'sched_games.csv'), [], get => { if (get('location') === 'Neutral') neutral.add(get('game_id')) })

  // Who was on the field in each game (offense), from the participation file
  const onField = new Map<string, Set<string>>()
  for (const s of [2024, 2025]) {
    await readCsv(path.join(RAW, `part_${s}.csv`), ['nflverse_game_id', 'offense_players'], get => {
      const gid = get('nflverse_game_id')
      let set = onField.get(gid)
      if (!set) onField.set(gid, (set = new Set()))
      for (const id of get('offense_players').split(';')) if (id) set.add(id)
    })
  }

  // Player game lines from play by play
  const pg = new Map<string, PG>()
  const key = (gid: string, id: string) => gid + '|' + id
  const line = (p: Play, id: string, team: string) => {
    const k = key(p.gid, id)
    let r = pg.get(k)
    if (!r) pg.set(k, (r = { gid: p.gid, season: p.season, week: p.week, team, pos: '', snaps: 0, st: { pyds: 0, cmp: 0, att: 0, ptd: 0, int: 0, ryds: 0, ratt: 0, rec: 0, ryd: 0, tgt: 0, lrec: 0, lrush: 0, tds: 0 } }))
    return r
  }
  const firstTd = new Map<string, string>()
  for (const p of ds.plays) {
    if (p.kind === 0 || p.noPlay) continue
    if (p.kind === 2 && !p.scramble) {
      if (p.passer) { const r = line(p, p.passer, p.off); if (!p.sack) { r.st.att++; if (p.comp) { r.st.cmp++; r.st.pyds += p.yds; if (p.td) r.st.ptd++ } if (p.int) r.st.int++ } else r.st.att += 0 }
      if (p.receiver && !p.sack) { const r = line(p, p.receiver, p.off); r.st.tgt++; if (p.comp) { r.st.rec++; r.st.ryd += p.yds; r.st.lrec = Math.max(r.st.lrec, p.yds); if (p.td) { r.st.tds++; if (!firstTd.has(p.gid)) firstTd.set(p.gid, p.receiver) } } }
    } else {
      const id = p.rusher || p.passer
      if (id) { const r = line(p, id, p.off); r.st.ratt++; r.st.ryds += p.yds; r.st.lrush = Math.max(r.st.lrush, p.yds); if (p.td) { r.st.tds++; if (!firstTd.has(p.gid)) firstTd.set(p.gid, id) } }
    }
  }
  const kickPts = new Map<string, number>(), kickFgm = new Map<string, number>(), kickTeam = new Map<string, string>()
  for (const k of ds.kicks) { const kk = key(k.gid, k.kicker); kickPts.set(kk, (kickPts.get(kk) ?? 0) + (k.made ? (k.xp ? 1 : 3) : 0)); if (!k.xp && k.made) kickFgm.set(kk, (kickFgm.get(kk) ?? 0) + 1); kickTeam.set(kk, k.team) }
  const logs = new Map<string, PG[]>()
  for (const r of pg.values()) for (const id of [...pg.keys()].length ? [] : []) void id
  for (const [k, r] of pg) { const id = k.split('|')[1]; (logs.get(id) ?? logs.set(id, []).get(id)!).push(r) }
  for (const a of logs.values()) a.sort((x, y) => x.season * 100 + x.week - (y.season * 100 + y.week))

  const results: Row[] = []
  const propRows: PropRow[] = []
  const tdRows: { p: number; y: number; base: number; pos: string }[] = []
  const firstRows: { p: number; avg: number }[] = []
  const hfaGrid = [0, 0.01, 0.02, 0.03, 0.04]
  const tuneRows: Record<string, { margin: number; actual: number }[]> = Object.fromEntries(hfaGrid.map(h => [h, []]))
  const tuneN = QUICK ? 0 : 3

  for (const season of [2024, 2025]) {
    for (const week of WEEKS) {
      const wk = games.filter(g => g.season === season && g.week === week && Number.isFinite(g.spread))
      if (!wk.length) continue
      const t0 = Date.now()
      const asOf = { season, week }
      const L = buildLeague(ds, asOf, players)
      const P = buildProfiles(ds, asOf, players, L)
      for (const g of wk) {
        const lineup = (abbr: string, qbId: string): TeamSim => ({ ...teamFor(P, L, abbr, qbId, asOf), form: formOf(games, abbr, season, week) })
        const home = lineup(g.home, g.homeQb), away = lineup(g.away, g.awayQb)
        const mk = (L2: NflLeague, h: TeamSim, a: TeamSim) => ({ id: g.gid, home: h, away: a, league: L2, roof: (g.roof === 'dome' || g.roof === 'closed' ? 'dome' : 'outdoors') as 'dome' | 'outdoors', wind: asNum(g.wind), temp: Number.isFinite(g.temp) ? g.temp : 60, neutral: neutral.has(g.gid) })
        const seed = hashString(g.gid)
        const raw = simulateGame(mk(L, home, away), N, seed)
        const s = summarize(raw, home, away)
        const nc = !GAMES_ONLY && !NO_NC ? simulateGame(mk(L, stripCov(home, L), stripCov(away, L)), N, seed) : null
        const sn = nc ? summarize(nc, home, away) : null
        results.push({
          gid: g.gid, season, week, home: g.home, away: g.away,
          simMargin: pmfMean(s.margin.G), simTotal: pmfMean(s.total.G), pHome: s.homeWin + s.tie / 2,
          nc: sn ? { margin: pmfMean(sn.margin.G), total: pmfMean(sn.total.G), pHome: sn.homeWin + sn.tie / 2 } : undefined,
          margin: g.homeScore - g.awayScore, total: g.homeScore + g.awayScore, spread: g.spread, line: g.total, homeMl: g.homeMl, awayMl: g.awayMl,
          pCoverHome: pOver(s.margin.G, -g.spread), pOver: pOver(s.total.G, g.total),
        })
        if (!GAMES_ONLY) collectProps(s, g.gid, season, week, g.home, g.away, home, away)
        if (tuneN && season === 2024 && wk.indexOf(g) < tuneN) {
          for (const h of hfaGrid) { const L2 = { ...L, hfa: h }; const rr = simulateGame(mk(L2, home, away), Math.min(N, 2000), seed); tuneRows[h].push({ margin: pmfMean(summarize(rr, home, away).margin.G), actual: g.homeScore - g.awayScore }) }
        }
      }
      log(`${season} week ${week}: ${wk.length} games, ${Math.round((Date.now() - t0) / 1000)} s`)
    }
  }

  function collectProps(s: NflSummary, gid: string, season: number, week: number, homeAbbr: string, awayAbbr: string, h: TeamSim, a: TeamSim) {
    const field = onField.get(gid)
    const prior = (id: string) => (logs.get(id) ?? []).filter(r => r.season * 100 + r.week < season * 100 + week).slice(-8)
    const ids = new Map<string, TeamSim>()
    for (const t of [h, a]) for (const p of [t.qb, ...t.rbs, ...t.rec, t.k]) ids.set(p.id, t)
    const anyTdP: number[] = []
    for (const sp of s.players) {
      const gsis = sp.id
      const isK = sp.pos === 'K'
      const played = isK ? kickTeam.has(key(gid, gsis)) : !!field?.has(gsis)
      if (!played) continue
      const act = pg.get(key(gid, gsis))
      const A = act?.st ?? { pyds: 0, cmp: 0, att: 0, ptd: 0, int: 0, ryds: 0, ratt: 0, rec: 0, ryd: 0, tgt: 0, lrec: 0, lrush: 0, tds: 0 }
      const actual: Record<string, number> = { ...A, scrim: A.ryds + A.ryd, kpts: kickPts.get(key(gid, gsis)) ?? 0, fgm: kickFgm.get(key(gid, gsis)) ?? 0 }
      const hist = prior(gsis)
      const markets: [string, string, boolean][] = [
        ['pyds', 'QB', true], ['cmp', 'QB', true], ['att', 'QB', true], ['ptd', 'QB', true], ['int', 'QB', true], ['ryds', 'RB', true], ['ratt', 'RB', true], ['rec', 'RB', true], ['ryd', 'RB', true], ['lrec', 'RB', true],
        ['rec', 'WR', true], ['ryd', 'WR', true], ['lrec', 'WR', true], ['rec', 'TE', true], ['ryd', 'TE', true], ['kpts', 'K', true],
      ]
      for (const [m, pos] of markets) {
        if (sp.pos !== pos) continue
        const pm = sp.stats[m as 'pyds']
        if (!pm) continue
        const mu = pmfMean(pm)
        const minMu = { pyds: 50, cmp: 3, att: 5, ptd: 0.3, int: 0.15, ryds: 8, ratt: 3, rec: 1, ryd: 12, lrec: 6, kpts: 1 }[m] ?? 1
        if (mu < minMu) continue
        const hv = hist.map(r => (m === 'kpts' ? (kickPts.get(key(r.gid, gsis)) ?? 0) : r.st[m])).filter(x => x !== undefined)
        const naive = hv.length >= 3 ? mean(hv) : null
        const lines = [startLine(pm, 1)]
        const q25 = Math.max(0.5, Math.floor(pmfQuantile(pm, 0.25)) + 0.5), q75 = Math.floor(pmfQuantile(pm, 0.75)) + 0.5
        if (q25 !== lines[0]) lines.push(q25)
        if (q75 !== lines[0] && q75 !== q25) lines.push(q75)
        if (PROPS_OUT) {
          const v8 = [...hv].sort((x, y) => x - y), k8 = v8.length
          let anc: number[] | null = null
          if (k8 >= 4) { const med = k8 % 2 ? v8[(k8 - 1) / 2] : (v8[k8 / 2 - 1] + v8[k8 / 2]) / 2; const al = Math.max(0.5, Math.floor(med) + 0.5); anc = [al, pOver(pm, al), (actual[m] ?? 0) > al ? 1 : 0] }
          calRows.push({ season, week, m, pos, mu, sd: pmfSd(pm), actual: actual[m] ?? 0, anc, l8: naive, lines: lines.map(ln => [ln, pOver(pm, ln), (actual[m] ?? 0) > ln ? 1 : 0]) })
        }
        for (const ln of lines) {
          const po = pOver(pm, ln)
          const nb = hv.length >= 3 ? (hv.filter(x => x > ln).length + 1) / (hv.length + 2) : null
          propRows.push({ m, pos, mu, actual: actual[m] ?? 0, naive, ln, p: po, y: (actual[m] ?? 0) > ln ? 1 : 0, nb, n: hv.length })
        }
      }
      if (!isK) {
        const t = pAtLeast(sp.stats.tds!, 1)
        const rate = hist.length >= 3 ? (hist.filter(r => r.st.tds > 0).length + 0.2) / (hist.length + 1) : null
        tdRows.push({ p: t, y: A.tds > 0 ? 1 : 0, base: rate ?? { QB: 0.06, RB: 0.3, WR: 0.28, TE: 0.18 }[sp.pos as 'QB'] ?? 0.2, pos: sp.pos })
        anyTdP.push(sp.id === firstTd.get(gid) ? (s.firstTd[sp.id] ?? 0) / s.n : -1)
      }
    }
    const f = firstTd.get(gid)
    if (f && s.players.some(p => p.id === f)) {
      const cands = s.players.filter(p => p.pos !== 'K')
      firstRows.push({ p: (s.firstTd[f] ?? 0) / s.n, avg: mean(cands.map(p => (s.firstTd[p.id] ?? 0) / s.n)) })
    }
  }

  if (PROPS_OUT) { fs.writeFileSync(PROPS_OUT, JSON.stringify(calRows)); log(`wrote ${calRows.length} prop rows to ${PROPS_OUT}`) }
  if (ROWS_OUT) {
    fs.mkdirSync(path.dirname(ROWS_OUT), { recursive: true })
    fs.writeFileSync(ROWS_OUT, JSON.stringify({ formW: FORM_W, sims: N, rows: results }))
    log(`wrote ${ROWS_OUT}`)
  }
  if (GAMES_ONLY) return
  const rep = report(results, propRows, tdRows, firstRows, tuneRows, hfaGrid, ds)
  fs.mkdirSync('data', { recursive: true })
  // Keep the defender section written by scripts/nfl-defense-report.ts
  try { const old = JSON.parse(fs.readFileSync('data/nfl-model-report.json', 'utf8')); if (old.defense) (rep as Record<string, unknown>).defense = old.defense } catch { /* first run */ }
  fs.writeFileSync('data/nfl-model-report.json', JSON.stringify(rep, null, 1))
  log(`wrote data/nfl-model-report.json (${results.length} games, ${propRows.length} prop rows)`)
}

interface Row { gid: string; season: number; week: number; home: string; away: string; simMargin: number; simTotal: number; pHome: number; nc?: { margin: number; total: number; pHome: number }; margin: number; total: number; spread: number; line: number; homeMl: number; awayMl: number; pCoverHome: number; pOver: number }
interface PropRow { m: string; pos: string; mu: number; actual: number; naive: number | null; ln: number; p: number; y: number; nb: number | null; n: number }

/** Strip coverage, blitz and pressure information from a team so the same game can be run with those inputs off. */
function stripCov(t: TeamSim, L: NflLeague): TeamSim {
  const rm = (p: NflPlayer): NflPlayer => ({ ...p, cov: undefined, tgtMan: undefined, tgtZone: undefined })
  return { ...t, tend: { ...t.tend, man: L.man, zone: 1 - L.man, blitz: L.blitz, press: L.press, shells: {} }, off: { ...t.off, press: 1 }, def: { ...t.def, press: 1 }, qb: rm(t.qb), rbs: t.rbs.map(rm), rec: t.rec.map(rm), k: t.k }
}

function teamFor(P: NflProfiles, L: NflLeague, abbr: string, qbId: string, asOf: { season: number; week: number }): TeamSim {
  const core = P.teams[abbr] ?? neutralTeam(L, abbr)
  const recent = asOf.season * 100 + asOf.week - 12
  const mine = Object.entries(P.players).filter(([, p]) => p.team === abbr && p.lastWeek >= recent - (asOf.season > 2023 ? 0 : 0))
  const withId = (gsis: string, p: NflPlayer): NflPlayer => ({ ...p, id: gsis })
  const byPos = (pos: string, key: 'tgt' | 'rush', n: number) => mine.filter(([, p]) => p.pos === pos).sort((a, b) => b[1][key] - a[1][key]).slice(0, n).map(([g, p]) => withId(g, p))
  const gen = (pos: 'QB' | 'RB' | 'WR' | 'TE' | 'K', i: number, tgt: number, rush: number): NflPlayer => ({ id: `${abbr}-${pos}${i}`, name: `${pos} depth`, pos, tgt, rush, rzTgt: tgt, glRush: rush, catchMult: 1, ycMult: 1, ypcMult: 1, compMult: 1, intMult: 1, sackMult: 1, scramMult: 1, qbRush: pos === 'QB' ? 0.04 : undefined, fgMult: 1, gp: 0, nDb: 0, nTgt: 0, nCar: 0, generic: true })
  const fill = (xs: NflPlayer[], n: number, pos: 'RB' | 'WR' | 'TE', tg: number[], ru: number[]) => { while (xs.length < n) xs.push(gen(pos, xs.length, tg[xs.length] ?? 0.05, ru[xs.length] ?? 0.1)); return xs }
  const qbP = P.players[qbId]
  const qb = qbP && qbP.pos === 'QB' ? withId(qbId, qbP) : gen('QB', 0, 0, 0)
  const rbs = fill(byPos('RB', 'rush', 2), 2, 'RB', [0.09, 0.04], [0.6, 0.28])
  const wrs = fill(byPos('WR', 'tgt', 4), 4, 'WR', [0.22, 0.18, 0.13, 0.07], [])
  const tes = fill(byPos('TE', 'tgt', 2), 2, 'TE', [0.17, 0.05], [])
  const k = (byPos('K', 'rush', 1)[0]) ?? gen('K', 0, 0, 0)
  return { ...core, abbr, qb, rbs, rec: [...wrs, ...tes], k } as TeamSim
}

function report(rs: Row[], props: PropRow[], tds: { p: number; y: number; base: number; pos: string }[], firsts: { p: number; avg: number }[], tune: Record<string, { margin: number; actual: number }[]>, hfaGrid: number[], ds: Awaited<ReturnType<typeof loadDataset>>) {
  const by = (f: (r: Row) => boolean) => rs.filter(f)
  const mae = (a: number[], b: number[]) => mean(a.map((x, i) => Math.abs(x - b[i])))
  const block = (rows: Row[]) => {
    const act = rows.map(r => r.margin), tot = rows.map(r => r.total)
    const mkt = rows.map(r => r.spread), mkTot = rows.map(r => r.line)
    const sim = rows.map(r => r.simMargin), simT = rows.map(r => r.simTotal)
    const dec = rows.filter(r => r.margin !== 0 && Number.isFinite(r.homeMl) && Number.isFinite(r.awayMl))
    const pm = dec.map(r => { const h = american(r.homeMl), a = american(r.awayMl); return { p: h / (h + a), y: r.margin > 0 ? 1 : 0 } })
    const ps = dec.map(r => ({ p: r.pHome, y: r.margin > 0 ? 1 : 0 }))
    const blend = dec.map((r, i) => ({ p: (pm[i].p + r.pHome) / 2, y: r.margin > 0 ? 1 : 0 }))
    // Least squares of the actual margin on market and sim margin
    const sxx = [0, 0, 0], det = (() => { let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0; rows.forEach(r => { a += r.spread * r.spread; b += r.spread * r.simMargin; c += r.simMargin * r.simMargin; d += r.spread * r.margin; e += r.simMargin * r.margin; f++ }); const D = a * c - b * b; return { bm: (d * c - e * b) / D, bs: (a * e - b * d) / D } })()
    void sxx
    const sd = (a: number[]) => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))) }
    return {
      games: rows.length,
      margin: { maeSim: mae(sim, act), maeMarket: mae(mkt, act), maeBlend: mae(sim.map((s, i) => (s + mkt[i]) / 2), act), biasSim: mean(sim.map((s, i) => s - act[i])), biasMarket: mean(mkt.map((s, i) => s - act[i])), sdActualMinusMarket: sd(act.map((a, i) => a - mkt[i])), weightMarket: det.bm, weightSim: det.bs, corrSimMarket: corr(sim, mkt) },
      total: { maeSim: mae(simT, tot), maeMarket: mae(mkTot, tot), maeBlend: mae(simT.map((s, i) => (s + mkTot[i]) / 2), tot), biasSim: mean(simT.map((s, i) => s - tot[i])), biasMarket: mean(mkTot.map((s, i) => s - tot[i])), meanActual: mean(tot), meanSim: mean(simT), corrSimMarket: corr(simT, mkTot) },
      moneyline: { n: dec.length, brierSim: brier(ps), brierMarket: brier(pm), brierBlend: brier(blend), loglossSim: logloss(ps), loglossMarket: logloss(pm), loglossBlend: logloss(blend), accuracySim: mean(dec.map(r => (r.pHome > 0.5) === (r.margin > 0) ? 1 : 0)), accuracyMarket: mean(pm.map(r => (r.p > 0.5) === (r.y === 1) ? 1 : 0)) },
    }
  }
  const ats = (rows: Row[], kind: 'spread' | 'total', thr: number) => {
    let w = 0, n = 0
    for (const r of rows) {
      if (kind === 'spread') { const e = r.simMargin - r.spread; if (Math.abs(e) < thr) continue; const res = r.margin - r.spread; if (res === 0) continue; n++; if ((e > 0) === (res > 0)) w++ }
      else { const e = r.simTotal - r.line; if (Math.abs(e) < thr) continue; const res = r.total - r.line; if (res === 0) continue; n++; if ((e > 0) === (res > 0)) w++ }
    }
    const [lo, hi] = wilson(w, n)
    return { threshold: thr, n, wins: w, rate: n ? w / n : 0, lo, hi }
  }
  const calibration = bins(rs.filter(r => r.margin !== 0).map(r => ({ p: r.pHome, y: r.margin > 0 ? 1 : 0 })))
  const marketCal = bins(rs.filter(r => r.margin !== 0 && Number.isFinite(r.homeMl)).map(r => { const h = american(r.homeMl), a = american(r.awayMl); return { p: h / (h + a), y: r.margin > 0 ? 1 : 0 } }))
  const covNc = rs.filter(r => r.nc)
  const ab = (f: (r: Row) => number, g: (r: Row) => number) => mean(covNc.map(f)) - mean(covNc.map(g))
  const ablation = {
    games: covNc.length,
    marginMaeWith: mean(covNc.map(r => Math.abs(r.simMargin - r.margin))), marginMaeWithout: mean(covNc.map(r => Math.abs(r.nc!.margin - r.margin))),
    totalMaeWith: mean(covNc.map(r => Math.abs(r.simTotal - r.total))), totalMaeWithout: mean(covNc.map(r => Math.abs(r.nc!.total - r.total))),
    loglossWith: logloss(covNc.filter(r => r.margin !== 0).map(r => ({ p: r.pHome, y: r.margin > 0 ? 1 : 0 }))), loglossWithout: logloss(covNc.filter(r => r.margin !== 0).map(r => ({ p: r.nc!.pHome, y: r.margin > 0 ? 1 : 0 }))),
    meanAbsMarginShift: mean(covNc.map(r => Math.abs(r.simMargin - r.nc!.margin))), meanAbsTotalShift: mean(covNc.map(r => Math.abs(r.simTotal - r.nc!.total))),
  }
  void ab
  // Props
  const marks: Record<string, string> = { pyds: 'Passing yards', cmp: 'Completions', att: 'Pass attempts', ptd: 'Passing TDs', int: 'Interceptions', ryds: 'Rushing yards', ratt: 'Rush attempts', rec: 'Receptions', ryd: 'Receiving yards', lrec: 'Longest reception', kpts: 'Kicker points' }
  const keys = [...new Set(props.map(r => `${r.m}|${r.pos}`))]
  const propOut = keys.map(k => {
    const [m, pos] = k.split('|')
    const rows = props.filter(r => r.m === m && r.pos === pos)
    const one = [...new Map(rows.map(r => [r, r])).values()]
    const uniq = new Map<string, PropRow>()
    one.forEach(r => { const kk = `${r.mu}|${r.actual}`; if (!uniq.has(kk)) uniq.set(kk, r) })
    const mu = [...uniq.values()]
    const pairs = rows.map(r => ({ p: r.p, y: r.y }))
    const nbRows = rows.filter(r => r.nb !== null)
    const naiveMu = mu.filter(r => r.naive !== null)
    return {
      id: m, pos, label: `${marks[m] ?? m} (${pos})`, n: mu.length, meanSim: mean(mu.map(r => r.mu)), meanActual: mean(mu.map(r => r.actual)),
      maeSim: mean(mu.map(r => Math.abs(r.mu - r.actual))), maeNaive: naiveMu.length ? mean(naiveMu.map(r => Math.abs(r.naive! - r.actual))) : null, maeSimOnNaive: naiveMu.length ? mean(naiveMu.map(r => Math.abs(r.mu - r.actual))) : null,
      brierSim: brier(pairs), brierNaive: nbRows.length ? brier(nbRows.map(r => ({ p: r.nb!, y: r.y }))) : null, brierSimOnNaive: nbRows.length ? brier(nbRows.map(r => ({ p: r.p, y: r.y }))) : null,
      overRateActual: mean(pairs.map(r => r.y)), overRatePred: mean(pairs.map(r => r.p)), lines: pairs.length,
    }
  }).sort((a, b) => b.n - a.n)
  const allPairs = props.map(r => ({ p: r.p, y: r.y }))
  const tdPairs = tds.map(r => ({ p: r.p, y: r.y }))
  const tdByPos = ['QB', 'RB', 'WR', 'TE'].map(pos => { const x = tds.filter(r => r.pos === pos); return { pos, n: x.length, pred: mean(x.map(r => r.p)), act: mean(x.map(r => r.y)), brierSim: brier(x), brierBase: brier(x.map(r => ({ p: r.base, y: r.y }))) } })
  const covBy = [2023, 2024, 2025, 2026].map(season => {
    const d = ds.plays.filter(p => p.season === season && p.kind === 2 && p.man >= 0)
    return { season: String(season), plays: d.length, man: d.length ? d.filter(p => p.man === 1).length / d.length : 0, blitz: d.length ? d.filter(p => p.rushers >= 5).length / d.length : 0, press: d.length ? d.filter(p => p.press === 1).length / d.length : 0 }
  })
  const tuneOut = hfaGrid.map(h => { const rows = tune[h]; return { hfa: h, n: rows.length, bias: mean(rows.map(r => r.margin - r.actual)), mae: mean(rows.map(r => Math.abs(r.margin - r.actual))) } })
  const y24 = by(r => r.season === 2024), y25 = by(r => r.season === 2025)
  return {
    builtAt: Date.now(), n: N, weeks: WEEKS, seasons: [2024, 2025], quick: QUICK,
    method: 'Each week is replayed with league and team profiles built only from earlier plays (2023 onward), the quarterback who started, the top skill players by recent usage, the kicker, the real roof, wind and temperature, and thousands of sims per game. Closing lines are from the nflverse schedule file.',
    all: block(rs), s2024: block(y24), s2025: block(y25),
    ats: { spread: [0, 1, 2, 3].map(t => ats(rs, 'spread', t)), total: [0, 1, 2, 3].map(t => ats(rs, 'total', t)) },
    calibration, marketCalibration: marketCal, ablation,
    hfaTune: { used: 0.02, best: tuneOut.filter(r => r.n).sort((a, b) => Math.abs(a.bias) - Math.abs(b.bias))[0]?.hfa ?? null, rows: tuneOut, note: 'Tuned on the first three games of each 2024 week only; 2025 is out of sample for it.' },
    props: propOut, propCalibration: bins(allPairs), propBrier: brier(allPairs),
    anytimeTd: { n: tds.length, calibration: bins(tdPairs), brierSim: brier(tdPairs), brierBase: brier(tds.map(r => ({ p: r.base, y: r.y }))), loglossSim: logloss(tdPairs), loglossBase: logloss(tds.map(r => ({ p: r.base, y: r.y }))), byPos: tdByPos },
    firstTd: { n: firsts.length, meanProbOnActual: mean(firsts.map(r => r.p)), meanProbAll: mean(firsts.map(r => r.avg)), lift: mean(firsts.map(r => r.p)) / mean(firsts.map(r => r.avg)) },
    coverage: covBy,
    notes: [
      'Lineups use the quarterback named in the schedule file and the top skill players by usage up to the week before. Injured players and late scratches are not known, so props are scored only on players who were on the field.',
      'Roof, wind and temperature are what happened, not a forecast.',
      'Player prop closing lines are not freely available, so props are checked for calibration and against a naive recent form baseline, not for profit.',
      'The market closing line is the sharpest benchmark available. A sim without information the market lacks should not beat it; it is shown to measure how far behind it is.',
    ],
  }
}

function corr(a: number[], b: number[]) {
  const ma = mean(a), mb = mean(b)
  let sab = 0, saa = 0, sbb = 0
  a.forEach((x, i) => { sab += (x - ma) * (b[i] - mb); saa += (x - ma) ** 2; sbb += (b[i] - mb) ** 2 })
  return sab / Math.sqrt(saa * sbb)
}
void pEq

main().catch(e => { console.error(e); process.exit(1) })

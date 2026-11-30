/* Wrapper NFL backtest, 2026 weeks 1-8 (week 9 not played yet). Engine untouched. Profiles as of each week from earlier plays (buildProfiles asOf).
   Lines: ESPN summary pickcenter (DraftKings) from .cache/bt2/nfl-espn.json, not the nflverse schedule lines. */
import fs from 'node:fs'
import path from 'node:path'
import { loadDataset, loadGames, RAW } from '../../pipeline/nfl/load'
import { readCsv } from '../../pipeline/nfl/csv'
import { loadPlayers } from '../../pipeline/nfl/players'
import { buildLeague } from '../../pipeline/nfl/league'
import { buildProfiles, neutralTeam, type NflProfiles } from '../../pipeline/nfl/profiles'
import { simulateGame } from '../../src/nfl/engine'
import { summarize } from '../../src/nfl/summary'
import { pOver, pmfMean, pmfQuantile } from '../../src/sim/pmf'
import { hashString } from '../../src/sim/rng'
import type { NflLeague, NflPlayer, TeamSim } from '../../src/nfl/types'
import { genericPlayer } from '../../src/nfl/lineup'
const N = Number(process.argv[2] ?? 2000)
const SEASON = Number(process.env.SEASON ?? 2026), WMAX = Number(process.env.WMAX ?? (SEASON === 2026 ? 8 : 18))
const packPmf = (p: any) => p && { m: p.min, s: p.scale, c: Array.from(p.c as Uint16Array) }
const espn = JSON.parse(fs.readFileSync('.cache/bt2/nfl-espn.json', 'utf8'))
function teamFor(P: NflProfiles, L: NflLeague, abbr: string, qbId: string, asOf: { season: number; week: number }): TeamSim {
  const core = P.teams[abbr] ?? neutralTeam(L, abbr)
  const recent = asOf.season * 100 + asOf.week - 12
  const mine = Object.entries(P.players).filter(([, p]) => p.team === abbr && p.lastWeek >= recent)
  const withId = (gsis: string, p: NflPlayer): NflPlayer => ({ ...p, id: gsis })
  const byPos = (pos: string, key: 'tgt' | 'rush', n: number) => mine.filter(([, p]) => p.pos === pos).sort((a, b) => b[1][key] - a[1][key]).slice(0, n).map(([g, p]) => withId(g, p))
  const gen = (pos: 'QB' | 'RB' | 'WR' | 'TE' | 'K', i: number, tgt: number, rush: number): NflPlayer => process.env.NFL_NOPRIOR === '1' ? ({ id: `${abbr}-${pos}${i}`, name: `${pos} depth`, pos, tgt, rush, rzTgt: tgt, glRush: rush, catchMult: 1, ycMult: 1, ypcMult: 1, compMult: 1, intMult: 1, sackMult: 1, scramMult: 1, qbRush: pos === 'QB' ? 0.04 : undefined, fgMult: 1, gp: 0, nDb: 0, nTgt: 0, nCar: 0, generic: true }) : genericPlayer({ id: `${abbr}-${pos}${i}`, name: `${pos} depth`, pos, status: 'Active', slot: '' }, pos, tgt, rush)
  const fill = (xs: NflPlayer[], n: number, pos: 'RB' | 'WR' | 'TE', tg: number[], ru: number[]) => { while (xs.length < n) xs.push(gen(pos, xs.length, tg[xs.length] ?? 0.05, ru[xs.length] ?? 0.1)); return xs }
  const qbP = P.players[qbId]
  const qb = qbP && qbP.pos === 'QB' ? withId(qbId, qbP) : gen('QB', 0, 0, 0)
  return { ...core, abbr, qb, rbs: fill(byPos('RB', 'rush', 2), 2, 'RB', [0.09, 0.04], [0.6, 0.28]), rec: [...fill(byPos('WR', 'tgt', 4), 4, 'WR', [0.22, 0.18, 0.13, 0.07], []), ...fill(byPos('TE', 'tgt', 2), 2, 'TE', [0.17, 0.05], [])], k: byPos('K', 'rush', 1)[0] ?? gen('K', 0, 0, 0) } as TeamSim
}
const ds = await loadDataset([2023, 2024, 2025, 2026])
const players = await loadPlayers()
const games = (await loadGames()).filter(g => g.type === 'REG' && g.season === SEASON && g.week <= WMAX && Number.isFinite(g.homeScore))
const neutral = new Set<string>()
await readCsv(path.join(RAW, 'sched_games.csv'), [], get => { if (get('location') === 'Neutral') neutral.add(get('game_id')) })
// Actual player lines for the 2026 games, from play by play
const act = new Map<string, { pyds: number; rush: number; recy: number; tg: number; car: number }>()
const A = (gid: string, id: string) => { const k = gid + '|' + id; let r = act.get(k); if (!r) act.set(k, (r = { pyds: 0, rush: 0, recy: 0, tg: 0, car: 0 })); return r }
for (const p of ds.plays) {
  if (p.season !== SEASON || p.kind === 0 || p.noPlay) continue
  if (p.kind === 2 && !p.scramble) { if (p.passer && !p.sack) { const r = A(p.gid, p.passer); if (p.comp) r.pyds += p.yds } if (p.receiver && !p.sack) { const r = A(p.gid, p.receiver); r.tg++; if (p.comp) r.recy += p.yds } }
  else { const id = p.rusher || p.passer; if (id) { const r = A(p.gid, id); r.rush += p.yds; r.car++ } }
}
const rows: any[] = [], props: any[] = []
for (let week = 1; week <= WMAX; week++) {
  const asOf = { season: SEASON, week }
  const L = buildLeague(ds, asOf, players), P = buildProfiles(ds, asOf, players, L)
  for (const g of games.filter(x => x.week === week)) {
    const e = SEASON === 2026 ? espn[g.gid] : (Number.isFinite(g.spread) ? { odds: { spreadHome: -g.spread, total: g.total, mlHome: g.homeMl, mlAway: g.awayMl } } : null); if (!e?.odds) continue
    const home = teamFor(P, L, g.home, g.homeQb, asOf), away = teamFor(P, L, g.away, g.awayQb, asOf)
    const raw = simulateGame({ id: g.gid, home, away, league: L, roof: (g.roof === 'dome' || g.roof === 'closed' ? 'dome' : 'outdoors'), wind: Number.isFinite(g.wind) ? g.wind : 0, temp: Number.isFinite(g.temp) ? g.temp : 60, neutral: neutral.has(g.gid) } as any, N, hashString(g.gid))
    const s = summarize(raw, home, away)
    if (process.env.PB === '1') { const pb = await import('../../src/calibration/propBias'); if (process.env.PB_NFL) Object.assign(pb.NFL_BIAS, JSON.parse(process.env.PB_NFL)); pb.applyNflPropBias(s) }
    const o = e.odds
    rows.push({ id: g.gid, week, home: g.home, away: g.away, neutral: neutral.has(g.gid), hs: g.homeScore, as: g.awayScore, simM: pmfMean(s.margin.G), simT: pmfMean(s.total.G), pHome: s.homeWin + s.tie / 2,
      mkt: { spreadHome: o.spreadHome, total: o.total, mlHome: o.mlHome, mlAway: o.mlAway }, pCover: pOver(s.margin.G, -o.spreadHome), pOver: pOver(s.total.G, o.total) })
    const pinfo = new Map([home.qb, ...home.rbs, ...home.rec, away.qb, ...away.rbs, ...away.rec].map(p => [p.id, p]))
    const homeIds = new Set([home.qb, ...home.rbs, ...home.rec].map(p => p.id))
    for (const sp of s.players) {
      for (const [m, pos, k] of [['pyds', 'QB', 'pyds'], ['ryds', 'RB', 'rush'], ['ryd', 'WR', 'recy'], ['ryd', 'TE', 'recy'], ['ryd', 'RB', 'recy']] as const) {
        if (sp.pos !== pos) continue
        const pm = (sp.stats as any)[m]; if (!pm) continue
        const a = act.get(g.gid + '|' + sp.id); if (!a) continue // appeared in play by play (no 2026 participation file yet)
        const mu = pmfMean(pm); if (mu < ({ pyds: 50, ryds: 8, ryd: 12 } as any)[m]) continue
        const med = Math.floor(pmfQuantile(pm, 0.5)) + 0.5
        props.push({ week, k: m === 'pyds' ? 'PASS' : m === 'ryds' ? 'RUSH' : 'REC', pos, mean: +mu.toFixed(2), actual: a[k], med: [med, pOver(pm, med), a[k] > med ? 1 : 0], tm: homeIds.has(sp.id) ? 0 : 1, gid: g.gid, id: sp.id, atg: a.tg, acar: a.car, sh: o.spreadHome, tot: o.total, tgt: pinfo.get(sp.id)?.tgt, rsh: pinfo.get(sp.id)?.rush, gp: pinfo.get(sp.id)?.gp, d: process.env.DUMP === '1' ? packPmf(pm) : undefined })
      }
    }
  }
  console.log('week', week, rows.length)
}
fs.writeFileSync(process.env.OUT ?? '.cache/bt2/nfl.json', JSON.stringify({ meta: { n: N }, rows, props }))
console.log('games', rows.length, 'props', props.length)

/* Wrapper backtest for NBA 2026-27 and CBB 2025-26. Engines untouched: uses scripts/backtest/lib evalGame.
   Stricter than the stock shard loop: the season state only absorbs a day's games after that whole day is simulated (data through the prior day only).
   Usage: [BT_SPORT=cbb] tsx scripts/bt2/hoops.ts --n 1500 --shard 0/4 --out f.json */
import fs from 'node:fs'
import path from 'node:path'
import { setHoops } from '../../src/league'
const CBB = process.env.BT_SPORT === 'cbb'
if (CBB) setHoops('CBB')
const lib = await import('../backtest/lib')
const { SeasonState, evalGame, loadPrior } = lib
// DUMP=1: keep raw sim pmfs per player for offline fitting (v2 prop work)
const DUMP = process.env.DUMP === '1'
if (process.env.MINW || process.env.RFORM) { const ep = await import('../../src/data/espnProfiles'); if (process.env.MINW) ep.PARAMS.recentMinW = Number(process.env.MINW); if (process.env.RFORM) ep.PARAMS.recentForm = Number(process.env.RFORM) }
let lastPost: any = null
if (DUMP) lib.HOOK.post = (s: any, h: any, a: any) => { lastPost = { s, h, a } }
const packPmf = (p: any) => p && { m: p.min, s: p.scale, c: Array.from(p.c as Uint16Array) }
function dumpPlayers(g: any) {
  const { s, h, a } = lastPost
  const prof = new Map<string, any>([...h.players.map((p: any) => [p.id, { p, tm: 0 }]), ...a.players.map((p: any) => [p.id, { p, tm: 1 }])])
  const box = new Map<string, any>([...g.players[g.home.abbr], ...g.players[g.away.abbr]].map((p: any) => [p.id, p]))
  const out: any[] = []
  for (const ps of s.players) {
    const pr = prof.get(ps.id), b = box.get(ps.id)
    if (!pr || !b || b.dnp || !(b.min > 0)) continue
    out.push({ id: ps.id, pos: pr.p.pos, st: pr.p.starter, tm: pr.tm, pmin: +pr.p.minutes.toFixed(1), base: pr.p.baseMinutes != null ? +pr.p.baseMinutes.toFixed(1) : null, usage: +pr.p.usage.toFixed(3), gp: pr.p.gpCur ?? null,
      a: { PTS: b.pts, REB: b.reb, AST: b.ast, '3PM': b.tpm, MIN: b.min, PF: b.pf },
      d: { PTS: packPmf(ps.stats.PTS), REB: packPmf(ps.stats.REB), AST: packPmf(ps.stats.AST), '3PM': packPmf(ps.stats['3PM']), MIN: packPmf(ps.stats.MIN) } })
  }
  return out
}
if (process.env.PB === '1') {
  const pb = await import('../../src/calibration/propBias')
  if (process.env.PB_TABLE) Object.assign(pb.HOOPS_BIAS, JSON.parse(process.env.PB_TABLE))
  lib.HOOK.post = (s: any, h: any, a: any) => pb.applyHoopsPropBias(s, CBB ? 'CBB' : 'NBA', new Set([...h.players, ...a.players].filter((p: any) => p.starter).map((p: any) => p.id)))
}
const args = process.argv.slice(2)
const get = (k: string, d: string) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d }
const n = Number(get('n', '1500')), [sh, shN] = get('shard', '0/1').split('/').map(Number), out = get('out', '.cache/bt2/x.json')
const SEASON = Number(get('season', CBB ? '2026' : '2027'))
const DIR = path.resolve(CBB ? '.cache/backtest-cbb' : '.cache/backtest')
const t0 = Date.now()
let games = fs.readdirSync(DIR).filter(f => f.startsWith('game-')).map(f => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')))
games = games.filter(g => g.players?.[g.home.abbr] && g.players?.[g.away.abbr] && (CBB ? g.season === 2026 : g.season === SEASON && (g.seasonType ?? 2) === 2))
games.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1))
// US local game day (ET): ESPN dates are UTC, late tips roll past midnight UTC
const day = (g: any) => new Date(Date.parse(g.date) - 5 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '')
let ratingsBefore: (d: string) => Record<string, number> | undefined = () => undefined
let eligible: (g: any) => boolean = g => true
if (CBB) {
  const { registerCbbTeams } = await import('../../src/data/nbaTeams')
  const { d1Teams, results, chainRatings, priorWithNonD1 } = await import('../../pipeline/cbbService')
  const { fitRatings } = await import('../../src/data/ratings')
  const d1 = await d1Teams(); const d1Ids = new Set(d1.map(t => t.espnId))
  const extra = new Map<string, any>()
  for (const g of games) for (const s of [g.home, g.away]) if (!d1Ids.has(s.id) && !extra.has(s.id)) extra.set(s.id, { espnId: s.id, abbr: s.abbr, city: s.abbr, nick: '', color: '#555', name: s.abbr })
  registerCbbTeams([...d1, ...extra.values()])
  const r2425 = await results('20241104', '20250406', '20991231')
  const prior = chainRatings([r2425], d1Ids, 1, 1)
  const priorKeep = Object.fromEntries(Object.entries(prior).map(([k, v]) => [k, (v as number) * 0.6]))
  const cur = games.map(g => ({ date: day(g), home: g.home.id, away: g.away.id, hs: g.home.score, as: g.away.score, neutral: g.neutral }))
  const memo = new Map<string, Record<string, number>>()
  ratingsBefore = d => { let r = memo.get(d); if (!r) { const gs = cur.filter(x => x.date < d); r = fitRatings(gs, priorWithNonD1(gs, priorKeep, d1Ids), 6).ratings; memo.set(d, r) } return r }
  // Sample: every NCAA/postseason D1 game with a line, plus 1 in K regular season D1 games with a line from Nov 17 on
  const K = Number(get('k', '10'))
  let i = 0
  const pick = new Set<string>()
  for (const g of games) {
    if (!(d1Ids.has(g.home.id) && d1Ids.has(g.away.id) && g.odds && Number.isFinite(g.odds.spreadHome))) continue
    if (g.seasonType === 3) pick.add(g.id); else if (day(g) >= '20251117' && i++ % K === 0) pick.add(g.id)
  }
  eligible = g => pick.has(g.id)
}
const prior = await loadPrior(SEASON)
const state = new SeasonState(SEASON)
const recs: any[] = []; const skipped: string[] = []
let k = 0, pending: any[] = [], curDay = ''
for (const g of games) {
  const d = day(g)
  if (d !== curDay) { for (const p of pending) state.add(p); pending = []; curDay = d }
  if (eligible(g) && k++ % shN === sh) {
    const r = evalGame(g, state, prior, n, { injuries: 'inferred', ratings: ratingsBefore(d) })
    if (r) recs.push({ ...r, post: g.seasonType === 3, neutral: !!g.neutral, first: undefined, players: DUMP ? undefined : r.players.filter((p: any) => p.k !== 'MIN' && p.k !== 'PRA').map((p: any) => ({ k: p.k, mean: +p.mean.toFixed(2), actual: p.actual, med: p.lines[3], tm: p.tm, st: p.st })), v2: DUMP ? dumpPlayers(g) : undefined, odds: g.odds })
    else skipped.push(d + ' ' + g.away.abbr + '@' + g.home.abbr)
  }
  pending.push(g)
}
fs.writeFileSync(out, JSON.stringify({ meta: { n, games: recs.length, skipped, seconds: (Date.now() - t0) / 1000 }, recs }))
console.log(`${CBB ? 'cbb' : 'nba'} shard ${sh}/${shN}: ${recs.length} games, ${skipped.length} skipped, ${((Date.now() - t0) / 1000).toFixed(0)}s`)

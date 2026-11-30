import { clockState, fgBucket, passIdx, stateB } from '../../src/nfl/buckets'
import type { DefTendency, NflLeague, NflPlayer, NflPos, Split, Splits, TeamSim } from '../../src/nfl/types'
import { AsOf, before } from './league'
import type { Dataset, Play } from './load'
import type { PInfo } from './players'

const expit = (x: number) => 1 / (1 + Math.exp(-x))
const logit = (p: number) => Math.log(p / (1 - p))
const shrink = (raw: number, n: number, K: number) => 1 + (raw - 1) * (n / (n + K))
const clampM = (x: number, a = 0.5, b = 1.8) => Math.max(a, Math.min(b, x))
const ENV = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}
/** Recency: half life in weeks, how many weeks an offseason counts for, and an optional extra fade of prior seasons as the current one accumulates (seasonK = 0 keeps the legacy weighting). A 2026 weeks 5-9 walk-forward (n=72) plus early-season check did not beat 17/26/0 out of sample, so those remain the defaults. Env overrides are for sweeps and backtests. */
export interface RecencyCfg { halfLife: number; gap: number; seasonK: number }
export const RECENCY: RecencyCfg = {
  halfLife: Number(ENV.NFL_HL ?? 17),
  gap: Number(ENV.NFL_GAP ?? 26),
  seasonK: Number(ENV.NFL_SK ?? 0),
}
export const HALF_LIFE = RECENCY.halfLife
export function recencyWeight(asOf: { season: number; week: number }, p: { season: number; week: number }, cfg: RecencyCfg = RECENCY): number {
  const idx = (asOf.season - p.season) * cfg.gap + (asOf.week - p.week)
  let w = Math.pow(0.5, Math.max(0, idx) / cfg.halfLife)
  if (cfg.seasonK > 0 && p.season < asOf.season) {
    const nCurr = Math.max(0, asOf.week - 1)
    w *= Math.pow(cfg.seasonK / (cfg.seasonK + nCurr), asOf.season - p.season)
  }
  return w
}
/**
 * Replacement level, measured on nflverse 2023-26 regular season (scripts/nflfix/rep.mts): quarterbacks with under 150 career dropbacks
 * completed 0.914 of the league rate, gained 0.889 of its yards per catch, threw 1.67 times its interceptions and took 1.30 times its sacks
 * (EPA per dropback -0.32 against +0.01). 150 to 400 dropbacks: 0.958, 0.970, 1.30, 1.18. A quarterback's multipliers shrink toward a prior that
 * starts at that level and moves to the league as his career dropbacks grow (half way at QB_K0), so a backup with a few snaps is rated like a backup,
 * not like an average starter. Backs under 100 carries ran for 0.870 of the league yards per carry; receivers under 60 targets caught 0.95 and
 * gained 0.92 per catch. The same prior applies to them.
 */
export const QB_REP = { comp: 0.914, yc: 0.889, int: 1.67, sack: 1.3 }
export const SKILL_REP = { ypc: 0.87, catch: 0.955, yc: 0.92 }
const QB_K0 = Number(ENV.NFL_QBK0 ?? 265), SKILL_K0 = 120
const NO_PRIOR = ENV.NFL_NOPRIOR === '1'
const prior = (rep: number, n: number, k0: number) => (NO_PRIOR ? 1 : 1 + (rep - 1) * (k0 / (k0 + n)))
const shrinkTo = (raw: number, n: number, K: number, m0: number) => m0 + (raw - m0) * (n / (n + K))

export type TeamCore = Omit<TeamSim, 'qb' | 'rbs' | 'rec' | 'k'>
export interface NflProfiles { league: NflLeague; teams: Record<string, TeamCore>; players: Record<string, NflPlayer & { team: string; lastWeek: number }> }

interface Obs { o: string; d: string; y: number; w: number }
/** Multiplicative offense by defense fit with ridge toward 1. Returns offense and defense multipliers. */
export function fitOffDef(obs: Obs[], kappa: number, teams: string[], defOnly = false): { off: Record<string, number>; def: Record<string, number> } {
  const O: Record<string, number> = {}, D: Record<string, number> = {}
  for (const t of teams) { O[t] = 1; D[t] = 1 }
  for (let it = 0; it < 30; it++) {
    const nu: Record<string, number> = {}, de: Record<string, number> = {}
    for (const o of obs) { nu[o.o] = (nu[o.o] ?? 0) + o.w * o.y * D[o.d]; de[o.o] = (de[o.o] ?? 0) + o.w * D[o.d] * D[o.d] }
    for (const t of teams) O[t] = defOnly ? 1 : ((nu[t] ?? 0) + kappa) / ((de[t] ?? 0) + kappa)
    const nu2: Record<string, number> = {}, de2: Record<string, number> = {}
    for (const o of obs) { nu2[o.d] = (nu2[o.d] ?? 0) + o.w * o.y * O[o.o]; de2[o.d] = (de2[o.d] ?? 0) + o.w * O[o.o] * O[o.o] }
    for (const t of teams) D[t] = ((nu2[t] ?? 0) + kappa) / ((de2[t] ?? 0) + kappa)
  }
  return { off: O, def: D }
}

interface TG { off: string; def: string; w: number; db: number; sack: number; scr: number; hit: number; thr: number; comp: number; cyds: number; int: number; chDb: number; chPress: number; car: number; ryds: number; dtN: number; dtS: number }

export function buildProfiles(ds: Dataset, asOf: AsOf, players: Map<string, PInfo>, L: NflLeague): NflProfiles {
  const P = ds.plays.filter(p => before(p, asOf))
  const idx = (p: { season: number; week: number }) => (asOf.season - p.season) * RECENCY.gap + (asOf.week - p.week)
  const wOf = (p: { season: number; week: number }) => recencyWeight(asOf, p)
  const pos = (id: string) => players.get(id)?.pos ?? ''
  const teams = [...new Set(P.map(p => p.off))].filter(Boolean).sort()

  // Team game aggregates
  const tg = new Map<string, TG>()
  const get = (p: Play) => {
    const k = p.gid + '|' + p.off
    let t = tg.get(k)
    if (!t) tg.set(k, (t = { off: p.off, def: p.def, w: wOf(p), db: 0, sack: 0, scr: 0, hit: 0, thr: 0, comp: 0, cyds: 0, int: 0, chDb: 0, chPress: 0, car: 0, ryds: 0, dtN: 0, dtS: 0 }))
    return t
  }
  for (const p of P) {
    if (p.kind === 0) continue
    const t = get(p)
    if (p.kind === 2) {
      t.db++
      if (p.sack) t.sack++
      if (p.scramble) t.scr++
      if (p.sack || p.qbHit) t.hit++
      if (!p.sack && !p.scramble) { t.thr++; if (p.comp) { t.comp++; t.cyds += p.yds } if (p.int) t.int++ }
      if (p.press >= 0) { t.chDb++; if (p.press === 1) t.chPress++ }
    } else if (pos(p.rusher) !== 'QB') { t.car++; t.ryds += p.yds }
    if (p.dt > 0 && clockState(p.diff, p.secs) === 0) { t.dtN++; t.dtS += p.dt }
  }
  const TGs = [...tg.values()]
  const sum = (f: (t: TG) => number, w = false) => TGs.reduce((a, t) => a + f(t) * (w ? t.w : 1), 0)
  const lg = {
    sack: sum(t => t.sack) / sum(t => t.db), scr: sum(t => t.scr) / sum(t => t.db), hit: sum(t => t.hit) / sum(t => t.db), comp: sum(t => t.comp) / sum(t => t.thr),
    yc: sum(t => t.cyds) / sum(t => t.comp), int: sum(t => t.int) / sum(t => t.thr), press: sum(t => t.chPress) / sum(t => t.chDb), ypc: sum(t => t.ryds) / sum(t => t.car), dt: sum(t => t.dtS) / sum(t => t.dtN),
  }
  const mk = (f: (t: TG) => [number, number], base: number, kappa: number, defOnly = false) => {
    const obs: Obs[] = []
    for (const t of TGs) { const [num, den] = f(t); if (den > 0) obs.push({ o: t.off, d: t.def, y: num / den / base, w: den * t.w }) }
    return fitOffDef(obs, kappa, teams, defOnly)
  }
  const F = {
    sack: mk(t => [t.sack, t.db], lg.sack, 700), scr: mk(t => [t.scr, t.db], lg.scr, 140), comp: mk(t => [t.comp, t.thr], lg.comp, 380), yc: mk(t => [t.cyds, t.comp], lg.yc, 260),
    int: mk(t => [t.int, t.thr], lg.int, 800), rush: mk(t => [t.ryds, t.car], lg.ypc, 480), hit: mk(t => [t.hit, t.db], lg.hit, 500), press: mk(t => [t.chPress, t.chDb], lg.press, 260),
  }
  const pace = mk(t => [t.dtS, t.dtN], lg.dt, 200, false)
  void pace

  // Pass rate shift per team: solve a logit offset so the table plus state offset matches the weighted pass share
  const sel = P.filter(p => p.kind > 0 && p.down >= 1 && p.down <= 4 && p.ytg > 0 && p.yl > 0)
  const passShift: Record<string, number> = {}
  {
    const byTeam = new Map<string, { pred: number; obs: number; w: number }[]>()
    for (const p of sel) {
      const pr = expit(logit(Math.min(0.98, Math.max(0.02, L.passT[passIdx(p.down, p.ytg, p.yl)]))) + L.passOff[(p.down > 2 ? 1 : 0) * 72 + stateB(p.diff, p.secs, p.qtr >= 5)])
      const a = byTeam.get(p.off) ?? byTeam.set(p.off, []).get(p.off)!
      a.push({ pred: pr, obs: p.kind === 2 ? 1 : 0, w: wOf(p) })
    }
    for (const [t, arr] of byTeam) {
      const wsum = arr.reduce((a, r) => a + r.w, 0)
      let lo = -1.5, hi = 1.5
      const target = arr.reduce((a, r) => a + r.w * r.obs, 0)
      for (let i = 0; i < 28; i++) { const mid = (lo + hi) / 2; const m = arr.reduce((a, r) => a + r.w * expit(logit(r.pred) + mid), 0); if (m < target) lo = mid; else hi = mid }
      passShift[t] = ((lo + hi) / 2) * (wsum / (wsum + 350))
    }
  }

  // Coverage tendencies of each defense by charted season, kept relative to that season's league average
  const chart = P.filter(p => p.kind === 2 && p.man >= 0)
  const seasonsC = [...new Set(chart.map(p => p.season))].sort()
  const latest = seasonsC[seasonsC.length - 1]
  const lgS: Record<number, { man: number; blitz: number }> = {}
  for (const s of seasonsC) { const c = chart.filter(p => p.season === s); lgS[s] = { man: c.filter(p => p.man === 1).length / c.length, blitz: c.filter(p => p.rushers >= 5).length / c.length } }
  const tend: Record<string, DefTendency> = {}
  const tendSeasonW: Record<number, number> = {}
  for (const s of seasonsC) tendSeasonW[s] = Math.pow(0.5, (latest - s) / 1.2)
  const proxyN: Record<string, number> = {}
  for (const t of teams) {
    const c = chart.filter(p => p.def === t)
    let dm = 0, db = 0, wsum = 0, nsum = 0
    const shells: Record<string, number> = {}
    for (const s of seasonsC) {
      const cs = c.filter(p => p.season === s)
      if (cs.length < 40) continue
      const w = tendSeasonW[s] * cs.length
      const m = (cs.filter(p => p.man === 1).length + 5 * lgS[s].man) / (cs.length + 5), b = (cs.filter(p => p.rushers >= 5).length + 5 * lgS[s].blitz) / (cs.length + 5)
      dm += w * (logit(m) - logit(lgS[s].man)); db += w * (logit(b) - logit(lgS[s].blitz)); wsum += w; nsum += cs.length
    }
    const k = wsum ? wsum / (wsum + 450 * 0.6) : 0
    const man = expit(logit(L.man) + (wsum ? (dm / wsum) * k : 0)), bl = expit(logit(L.blitz) + (wsum ? (db / wsum) * k : 0))
    const cl = c.filter(p => p.season === latest)
    for (const p of cl) if (p.cov) shells[p.cov] = (shells[p.cov] ?? 0) + 1
    for (const key of Object.keys(shells)) shells[key] = +(shells[key] / (cl.length || 1)).toFixed(4)
    const runs = P.filter(p => p.kind === 1 && p.def === t && p.box === p.box && p.box != null && p.season >= asOf.season - 1)
    const hits = P.filter(p => p.kind === 2 && p.def === t && p.season === asOf.season)
    proxyN[t] = hits.length
    tend[t] = {
      man: +man.toFixed(4), zone: +(1 - man).toFixed(4), shells, blitz: +bl.toFixed(4), press: +Math.min(0.6, L.press * Math.sqrt(F.press.def[t] * F.hit.def[t])).toFixed(4),
      heavy: runs.length ? +(runs.filter(p => p.box >= 8).length / runs.length).toFixed(4) : 0.2, n: nsum, seasons: seasonsC.join(', '),
      proxy: hits.length ? +(hits.filter(p => p.sack || p.qbHit).length / hits.length).toFixed(4) : 0, nProxy: hits.length,
    }
  }

  // Games played per team in the current season
  const gp: Record<string, number> = {}
  for (const k of tg.keys()) { const [gid, t] = k.split('|'); if (gid.startsWith(String(asOf.season))) gp[t] = (gp[t] ?? 0) + 1 }

  const teamsOut: Record<string, TeamCore> = {}
  for (const t of teams) {
    const pm = (f: { off: Record<string, number>; def: Record<string, number> }, side: 'off' | 'def') => f[side][t]
    const press = (side: 'off' | 'def') => clampM(Math.sqrt(pm(F.press, side) * pm(F.hit, side)), 0.6, 1.6)
    const res = (f: 'sack', side: 'off' | 'def') => clampM(1 + 0.5 * (pm(F[f], side) / press(side) - 1), 0.7, 1.4)
    teamsOut[t] = {
      abbr: t, pace: +clampM(pace.off[t], 0.88, 1.12).toFixed(4), passLogit: +(passShift[t] ?? 0).toFixed(4),
      off: { comp: +pm(F.comp, 'off').toFixed(4), yc: +pm(F.yc, 'off').toFixed(4), int: +pm(F.int, 'off').toFixed(4), sack: +res('sack', 'off').toFixed(4), scram: +pm(F.scr, 'off').toFixed(4), rush: +pm(F.rush, 'off').toFixed(4), press: +press('off').toFixed(4) },
      def: { comp: +pm(F.comp, 'def').toFixed(4), yc: +pm(F.yc, 'def').toFixed(4), int: +pm(F.int, 'def').toFixed(4), sack: +res('sack', 'def').toFixed(4), scram: +pm(F.scr, 'def').toFixed(4), rush: +pm(F.rush, 'def').toFixed(4), press: +press('def').toFixed(4) },
      tend: tend[t], games: gp[t] ?? 0,
    }
  }
  void proxyN

  // ---- Players ----
  const recent = P.filter(p => p.season >= asOf.season - 1)
  interface Acc { team: string; lastIdx: number; lastWeek: number; games: Set<string>; w: number; db: number; thr: number; comp: number; cyds: number; ints: number; sacks: number; scr: number; ydbNet: number
    tgt: number; tgtW: number; tgtRz: number; rcomp: number; ryds: number; car: number; carW: number; carGl: number; rcy: number; qbCar: number; qbCarW: number
    c: Record<string, { n: number; y: number }>; tc: Record<string, number>; carYds: number; rcompW: number; rcydsW: number }
  const A = new Map<string, Acc>()
  const acc = (id: string, team: string, p: Play) => {
    let a = A.get(id)
    if (!a) A.set(id, (a = { team, lastIdx: -1e9, lastWeek: 0, games: new Set(), w: 0, db: 0, thr: 0, comp: 0, cyds: 0, ints: 0, sacks: 0, scr: 0, ydbNet: 0, tgt: 0, tgtW: 0, tgtRz: 0, rcomp: 0, ryds: 0, car: 0, carW: 0, carGl: 0, rcy: 0, qbCar: 0, qbCarW: 0, c: {}, tc: {}, carYds: 0, rcompW: 0, rcydsW: 0 }))
    const i = -idx(p)
    if (i >= a.lastIdx) { a.lastIdx = i; a.team = team; a.lastWeek = p.season * 100 + p.week }
    return a
  }
  const split = (a: Acc, k: string, y: number) => { const c = (a.c[k] ??= { n: 0, y: 0 }); c.n++; c.y += y }
  // League normalizers for coverage splits
  const lgQ: Record<string, { n: number; y: number }> = {}
  const lgR: Record<string, Record<string, { n: number; y: number }>> = { WR: {}, TE: {}, RB: {} }
  const addL = (m: Record<string, { n: number; y: number }>, k: string, y: number) => { const c = (m[k] ??= { n: 0, y: 0 }); c.n++; c.y += y }
  const covKeys = (p: Play) => [p.man === 1 ? 'man' : 'zone', p.rushers >= 5 ? 'blitz' : 'clean', p.press === 1 ? 'press' : 'nopress']
  // team throws and carries per team game (recency weighted)
  const teamThr = new Map<string, number>(), teamCar = new Map<string, number>(), teamThrCov = new Map<string, number>()
  for (const p of recent) {
    if (p.kind === 0) continue
    const w = wOf(p)
    const k = p.gid + '|' + p.off
    if (p.kind === 2 && !p.sack && !p.scramble) { teamThr.set(k, (teamThr.get(k) ?? 0) + w) }
    if (p.kind === 1 && pos(p.rusher) !== 'QB') teamCar.set(k, (teamCar.get(k) ?? 0) + w)
  }
  void teamThrCov
  const covTeamThr: Record<string, number> = {}
  for (const p of P) {
    if (p.kind === 0) continue
    const w = wOf(p)
    if (p.kind === 2) {
      const a = acc(p.passer, p.off, p)
      if (p.passer) {
        a.games.add(p.gid + '|' + p.off); a.w += w; a.db++
        if (!p.sack && !p.scramble) { a.thr += w; if (p.comp) { a.comp += w; a.cyds += w * p.yds } if (p.int) a.ints += w }
        if (p.sack) a.sacks += w
        if (p.scramble) a.scr += w
        a.ydbNet += p.yds
        if (p.man >= 0) { const y = p.sack ? p.yds : p.scramble ? p.yds : p.comp ? p.yds : 0; for (const k of covKeys(p)) split(a, k, y); addL(lgQ, 'all', y); for (const k of covKeys(p)) addL(lgQ, k, y) }
      }
      if (!p.sack && !p.scramble && p.receiver) {
        const r = acc(p.receiver, p.off, p)
        const k = p.gid + '|' + p.off
        r.games.add(k); r.tgt++; r.tgtW += w
        if (p.yl <= 20) r.tgtRz += w
        if (p.comp) { r.rcomp++; r.ryds += p.yds; r.rcompW += w; r.rcydsW += w * p.yds }
        const rp = pos(p.receiver)
        if (p.man >= 0) {
          const y = p.comp ? p.yds : 0
          for (const c of covKeys(p)) { split(r, c, y); if (lgR[rp]) addL(lgR[rp], c, y) }
          split(r, 'all', y); if (lgR[rp]) addL(lgR[rp], 'all', y)
          r.tc[p.man === 1 ? 'man' : 'zone'] = (r.tc[p.man === 1 ? 'man' : 'zone'] ?? 0) + 1
        }
      }
      if (p.man >= 0) { const key = p.off + '|' + (p.man === 1 ? 'man' : 'zone'); covTeamThr[key] = (covTeamThr[key] ?? 0) + (!p.sack && !p.scramble ? 1 : 0) }
    } else {
      if (!p.rusher) continue
      const rp = pos(p.rusher)
      const r = acc(p.rusher, p.off, p)
      r.games.add(p.gid + '|' + p.off)
      if (rp === 'QB') { r.qbCar++; r.qbCarW += w; r.games.add(p.gid + '|' + p.off) } else { r.car++; r.carW += w; r.carYds += w * p.yds; if (p.yl <= 3) r.carGl += w; r.rcy += p.yds }
    }
  }
  // Which games count for a player's team share: those where he logged a dropback, target or carry
  const teamGameThr = (a: Acc) => { let s = 0; for (const g of a.games) s += teamThr.get(g) ?? 0; return s }
  const teamGameCar = (a: Acc) => { let s = 0; for (const g of a.games) s += teamCar.get(g) ?? 0; return s }
  // League per position yards per catch, catch rate and yards per carry among active receivers / runners
  const lgPos: Record<string, { tgt: number; comp: number; y: number }> = { WR: { tgt: 0, comp: 0, y: 0 }, TE: { tgt: 0, comp: 0, y: 0 }, RB: { tgt: 0, comp: 0, y: 0 } }
  for (const a of A.values()) void a
  for (const p of P) { if (p.kind !== 2 || p.sack || p.scramble || !p.receiver) continue; const l = lgPos[pos(p.receiver)]; if (!l) continue; l.tgt += wOf(p); if (p.comp) { l.comp += wOf(p); l.y += wOf(p) * p.yds } }
  const lgRushW = (() => { let n = 0, y = 0; for (const p of P) if (p.kind === 1 && pos(p.rusher) !== 'QB') { n += wOf(p); y += wOf(p) * p.yds } return y / n })()
  const lgSplitY = (m: Record<string, { n: number; y: number }>, k: string) => (m[k].y / m[k].n) / (m['all'].y / m['all'].n)
  const mkSplit = (a: Acc, k: string, lgm: Record<string, { n: number; y: number }>, K: number): Split => {
    const c = a.c[k], all = a.c['all']
    if (!c || !lgm[k]) return { n: c?.n ?? 0, raw: 0, mult: 1 }
    const tot = Object.keys(a.c).filter(x => x === 'man' || x === 'zone').reduce((s, x) => s + a.c[x].y, 0)
    const totN = (a.c['man']?.n ?? 0) + (a.c['zone']?.n ?? 0)
    const own = (all?.y ?? tot) / Math.max(1, all?.n ?? totN) || tot / Math.max(1, totN)
    const ypt = c.y / c.n
    const raw = own > 0 ? (ypt / own) / lgSplitY(lgm, k) : 1
    const m = clampM(shrink(raw, c.n, K), 0.6, 1.5)
    return { n: c.n, raw: +ypt.toFixed(3), mult: +m.toFixed(4) }
  }
  const mkSplits = (a: Acc, lgm: Record<string, { n: number; y: number }>, K: number): Splits => {
    // QBs: own average over their charted dropbacks. Fill all keys.
    const s: Record<string, Split> = {}
    for (const k of ['man', 'zone', 'blitz', 'clean', 'press', 'nopress']) s[k] = mkSplit(a, k, lgm, K)
    return s as unknown as Splits
  }
  // QB charted "all" key: man+zone partition covers everything charted
  for (const [id, a] of A) if (pos(id) === 'QB' && (a.c['man'] || a.c['zone'])) { const m = a.c['man'] ?? { n: 0, y: 0 }, z = a.c['zone'] ?? { n: 0, y: 0 }; a.c['all'] = { n: m.n + z.n, y: m.y + z.y } }

  const out: Record<string, NflPlayer & { team: string; lastWeek: number }> = {}
  for (const [id, a] of A) {
    const info = players.get(id)
    if (!info) continue
    if (a.lastWeek < (asOf.season - 1) * 100) continue
    const isQb = info.pos === 'QB'
    const ppos = (isQb ? 'QB' : info.pos === 'FB' ? 'RB' : info.pos) as NflPos
    if (!['QB', 'RB', 'WR', 'TE'].includes(ppos)) continue
    const thrAll = teamGameThr(a), carAll = teamGameCar(a)
    const tgt = a.tgtW / (thrAll || 1), rush = a.carW / (carAll || 1)
    const lp = lgPos[ppos]
    const base: NflPlayer = {
      id: info.espn || id, gsis: id, name: info.name, pos: ppos, number: info.jersey || undefined,
      tgt: +tgt.toFixed(4), rush: +rush.toFixed(4), rzTgt: 0, glRush: 0, catchMult: 1, ycMult: 1, ypcMult: 1, compMult: 1, intMult: 1, sackMult: 1, scramMult: 1,
      gp: a.games.size, nDb: a.db, nTgt: a.tgt, nCar: a.car,
    }
    if (isQb) {
      const t = teamsOut[a.team]
      void t
      // Relative to the team average over the same plays: QBs have no teammate comparison so use the league as the base with heavy shrinkage
      const comp = a.comp / (a.thr || 1) / L.comp
      // Career dropbacks in the data (unweighted) set the prior; the recency weighted sample sets how far the data moves him from it
      const nc = a.db
      base.compMult = +clampM(shrinkTo(comp, a.thr, 380, prior(QB_REP.comp, nc, QB_K0)), 0.8, 1.2).toFixed(4)
      base.ycMult = +clampM(shrinkTo(a.cyds / (a.comp || 1) / lg.yc, a.comp, 260, prior(QB_REP.yc, nc, QB_K0)), 0.85, 1.15).toFixed(4)
      base.intMult = +clampM(shrinkTo(a.ints / (a.thr || 1) / L.int, a.thr, 800, prior(QB_REP.int, nc, QB_K0)), 0.6, 1.8).toFixed(4)
      base.sackMult = +clampM(shrinkTo(a.sacks / (a.w || 1) / L.sack, a.w, 700, prior(QB_REP.sack, nc, QB_K0)), 0.6, 1.5).toFixed(4)
      base.scramMult = +clampM(shrink(a.scr / (a.w || 1) / L.scram, a.w, 140), 0.4, ENV.NFL_OLDSCR === '1' ? 2.5 : 4).toFixed(4)
      base.qbRush = +(Math.min(0.4, (a.qbCarW + 3) / ((teamGameCar(a) + a.qbCarW) + 100))).toFixed(4)
      base.cov = mkSplits(a, lgQ, 260)
      base.tgt = 0; base.rush = 0
    } else {
      base.rzTgt = +(a.tgtRz / (a.tgtW || 1) * tgt).toFixed(4)
      base.glRush = +(a.carGl / (a.carW || 1) * rush).toFixed(4)
      const pr = lp ? (a.rcompW / (a.tgtW || 1)) / (lp.comp / lp.tgt) : 1
      base.catchMult = +clampM(shrinkTo(pr, a.tgtW, 70, prior(SKILL_REP.catch, a.tgt, SKILL_K0 / 2)), 0.7, 1.3).toFixed(4)
      const yr = lp ? (a.rcydsW / (a.rcompW || 1)) / (lp.y / lp.comp) : 1
      base.ycMult = +clampM(shrinkTo(yr, a.rcompW, 45, prior(SKILL_REP.yc, a.tgt, SKILL_K0 / 2)), 0.75, 1.35).toFixed(4)
      base.ypcMult = +clampM(shrinkTo((a.carYds / (a.carW || 1)) / lgRushW, a.carW, 140, prior(SKILL_REP.ypc, a.car, SKILL_K0)), 0.8, 1.25).toFixed(4)
      if (lgR[ppos] && lgR[ppos]['all']) {
        base.cov = mkSplits(a, lgR[ppos], 130)
        const mt = covTeamThr[a.team + '|man'] ?? 1, zt = covTeamThr[a.team + '|zone'] ?? 1
        const sm = (a.tc.man ?? 0) / (mt || 1), sz = (a.tc.zone ?? 0) / (zt || 1), so = ((a.tc.man ?? 0) + (a.tc.zone ?? 0)) / ((mt + zt) || 1)
        base.tgtMan = { n: a.tc.man ?? 0, raw: +sm.toFixed(4), mult: +clampM(shrink(so > 0 ? sm / so : 1, a.tc.man ?? 0, 70), 0.6, 1.5).toFixed(4) }
        base.tgtZone = { n: a.tc.zone ?? 0, raw: +sz.toFixed(4), mult: +clampM(shrink(so > 0 ? sz / so : 1, a.tc.zone ?? 0, 70), 0.6, 1.5).toFixed(4) }
      }
    }
    out[id] = { ...base, team: a.team, lastWeek: a.lastWeek }
  }
  // The team multipliers include the quarterback, so divide his own (shrunk) effect out and apply it again when a lineup is chosen
  {
    const acc2: Record<string, { w: number; comp: number; yc: number; int: number; sack: number; scram: number }> = {}
    for (const p of P) {
      if (p.kind !== 2) continue
      const q = out[p.passer]
      if (!q) continue
      const w = wOf(p)
      const a = (acc2[p.off] ??= { w: 0, comp: 0, yc: 0, int: 0, sack: 0, scram: 0 })
      a.w += w; a.comp += w * q.compMult; a.yc += w * q.ycMult; a.int += w * q.intMult; a.sack += w * q.sackMult; a.scram += w * q.scramMult
    }
    for (const [t, a] of Object.entries(acc2)) {
      const o = teamsOut[t]?.off
      if (!o || !a.w) continue
      o.comp = +(o.comp / (a.comp / a.w)).toFixed(4); o.yc = +(o.yc / (a.yc / a.w)).toFixed(4); o.int = +(o.int / (a.int / a.w)).toFixed(4); o.sack = +(o.sack / (a.sack / a.w)).toFixed(4); o.scram = +(ENV.NFL_OLDSCR === '1' ? o.scram / (a.scram / a.w) : clampM(o.scram / (a.scram / a.w), 0.7, 1.4)).toFixed(4)
    }
  }
  // Kickers
  const fgBy = new Map<string, { n: number; made: number; exp: number; team: string; last: number }>()
  for (const k of ds.kicks) {
    if (k.xp || !k.kicker || !before(k, asOf)) continue
    const e = fgBy.get(k.kicker) ?? fgBy.set(k.kicker, { n: 0, made: 0, exp: 0, team: k.team, last: 0 }).get(k.kicker)!
    e.n++; e.made += k.made ? 1 : 0; e.exp += L.fg[fgBucket(k.dist)]; e.team = k.team; e.last = k.season * 100 + k.week
  }
  for (const [id, e] of fgBy) {
    const info = players.get(id)
    if (!info || e.last < (asOf.season - 1) * 100) continue
    const kk = out[id] = {
      id: info.espn || id, gsis: id, name: info.name, pos: 'K', number: info.jersey || undefined, tgt: 0, rush: 0, rzTgt: 0, glRush: 0, catchMult: 1, ycMult: 1, ypcMult: 1, compMult: 1, intMult: 1, sackMult: 1, scramMult: 1,
      fgMult: +clampM(shrink(e.made / e.exp, e.n, 30), 0.88, 1.08).toFixed(4), gp: e.n, nDb: 0, nTgt: 0, nCar: e.n, team: e.team, lastWeek: e.last,
    } as NflPlayer & { team: string; lastWeek: number }
    void kk
  }
  return { league: L, teams: teamsOut, players: out }
}

function lgYc(L: NflLeague): number {
  // Completion weighted mean of the three position tables
  let s = 0
  for (const k of ['WR', 'TE', 'RB'] as const) { const q = L.q.comp[k]; s += L.posMix[k] * L.compByPos[k] * (q.reduce((a, b) => a + b, 0) / q.length) }
  return s / (L.posMix.WR * L.compByPos.WR + L.posMix.TE * L.compByPos.TE + L.posMix.RB * L.compByPos.RB)
}


/** A team with every multiplier at 1 and the league's own coverage mix, used to calibrate the engine */
export function neutralTeam(L: NflLeague, abbr = 'AVG'): TeamSim {
  const mkp = (id: string, pos: NflPos, tgt: number, rush: number): NflPlayer => ({ id: abbr + id, name: id, pos, tgt, rush, rzTgt: tgt, glRush: rush, catchMult: 1, ycMult: 1, ypcMult: 1, compMult: 1, intMult: 1, sackMult: 1, scramMult: 1, qbRush: 0.05, fgMult: 1, gp: 10, nDb: 0, nTgt: 0, nCar: 0, generic: true })
  const one = { comp: 1, yc: 1, int: 1, sack: 1, scram: 1, rush: 1, press: 1 }
  return {
    abbr, pace: 1, passLogit: 0, off: { ...one }, def: { ...one }, games: 0,
    tend: { man: L.man, zone: 1 - L.man, shells: {}, blitz: L.blitz, press: L.press, heavy: 0.2, n: 0, seasons: '', proxy: 0, nProxy: 0 },
    qb: mkp('qb', 'QB', 0, 0), rbs: [mkp('rb1', 'RB', 0.1, 0.6), mkp('rb2', 'RB', 0.04, 0.3)],
    rec: [mkp('w1', 'WR', 0.24, 0), mkp('w2', 'WR', 0.2, 0), mkp('w3', 'WR', 0.14, 0), mkp('t1', 'TE', 0.17, 0), mkp('t2', 'TE', 0.05, 0)], k: mkp('k', 'K', 0, 0),
  }
}

import { QN, clockState, diffC, dtIdx, fgBucket, FG_BUCKETS, fourthIdx, FOURTH_CELLS, passIdx, PASS_CELLS, quantiles, stateB, STATES, timeC, ylB, ytgB } from '../../src/nfl/buckets'
import type { Effect, NflLeague, Quant } from '../../src/nfl/types'
import type { Dataset, Play } from './load'
import type { PInfo } from './players'

export interface AsOf { season: number; week: number }
export const before = (p: { season: number; week: number }, a: AsOf) => p.season < a.season || (p.season === a.season && p.week < a.week)

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)
const logit = (p: number) => Math.log(p / (1 - p))
const expit = (x: number) => 1 / (1 + Math.exp(-x))

/** Rates over a set of dropbacks. throws = dropbacks that ended in a pass attempt. */
export function passRates(pl: Play[]) {
  const sack = pl.filter(p => p.sack).length
  const scram = pl.filter(p => p.scramble).length
  const th = pl.filter(p => !p.sack && !p.scramble)
  const comp = th.filter(p => p.comp)
  return {
    n: pl.length, nThrow: th.length, sack: sack / (pl.length || 1), scram: scram / (pl.length || 1), comp: comp.length / (th.length || 1),
    yc: mean(comp.map(p => p.yds)), int: th.filter(p => p.int).length / (th.length || 1),
  }
}

export function buildLeague(ds: Dataset, asOf: AsOf, players: Map<string, PInfo>): NflLeague {
  const P = ds.plays.filter(p => before(p, asOf))
  const pos = (id: string) => players.get(id)?.pos ?? ''
  const db = P.filter(p => p.kind === 2)
  const rush = P.filter(p => p.kind === 1)
  const base = passRates(db)
  const th = db.filter(p => !p.sack && !p.scramble)

  // Target position mix and completion rate by position
  const compByPos = { WR: 0, TE: 0, RB: 0 }, posMix = { WR: 0, TE: 0, RB: 0 }
  const compQ: Record<string, number[]> = { WR: [], TE: [], RB: [] }
  const compYlRaw: { yl: number; y: number }[] = [], rushYlRaw: { yl: number; y: number }[] = []
  const ylComp = new Array(8).fill(0), ylN = new Array(8).fill(0)
  let known = 0
  for (const p of th) {
    const k = pos(p.receiver) as 'WR' | 'TE' | 'RB'
    if (!(k in posMix)) continue
    known++
    posMix[k]++
    compByPos[k] += p.comp ? 1 : 0
    if (p.comp) { if (p.yl <= 20) compYlRaw.push({ yl: p.yl, y: Math.min(p.yds, p.yl) }); else compQ[k].push(p.yds) }
    ylN[ylB(p.yl)]++; if (p.comp) ylComp[ylB(p.yl)]++
  }
  for (const k of ['WR', 'TE', 'RB'] as const) { compByPos[k] = compByPos[k] / posMix[k]; posMix[k] = posMix[k] / known }
  // Throws with no listed receiver (throwaways, batted balls) are incompletions, so scale to the all throw completion rate
  const cscale = base.comp / (compByPos.WR * posMix.WR + compByPos.TE * posMix.TE + compByPos.RB * posMix.RB)
  for (const k of ['WR', 'TE', 'RB'] as const) compByPos[k] *= cscale
  const knownRate = ylComp.reduce((a, b) => a + b, 0) / ylN.reduce((a, b) => a + b, 0)
  const compYlRatio = ylComp.map((c, i) => (c / ylN[i]) / knownRate)

  // Run tables: designed runs by non QB carriers
  const runs = rush.filter(p => pos(p.rusher) !== 'QB')
  const qbRuns = rush.filter(p => pos(p.rusher) === 'QB')
    for (const p of runs) if (p.yl <= 20) rushYlRaw.push({ yl: p.yl, y: Math.min(p.yds, p.yl) })
  const scram = db.filter(p => p.scramble).map(p => p.yds)
  const sackY = db.filter(p => p.sack).map(p => p.yds)

  // Inside the 20 the chance of a touchdown on a completion or carry is read per yard line, and the yards of the plays that did not score are kept as a table
  const byYl = (raw: { yl: number; y: number }[]) => {
    const td: number[] = [], q: number[][] = []
    for (let yl = 1; yl <= 20; yl++) {
      const win = yl >= 12 ? 3 : yl >= 6 ? 2 : 1
      const near = raw.filter(r => Math.abs(r.yl - yl) <= win)
      // plays from yard lines other than yl: treat the gain as a touchdown when it reached the goal line from its own spot
      const tdN = near.filter(r => r.y >= r.yl).length
      td.push(+(tdN / (near.length || 1)).toFixed(4))
      q.push(quantiles(near.filter(r => r.y < r.yl).map(r => Math.min(r.y, yl - 1))))
    }
    return { td, q }
  }
  const cYl = byYl(compYlRaw), rYl = byYl(rushYlRaw)
  // Fumbles lost per touch
  const touches = rush.length + db.filter(p => p.comp).length + db.filter(p => p.sack).length
  const fumble = (rush.filter(p => p.fumLost).length + db.filter(p => (p.comp || p.sack) && p.fumLost).length) / touches

  // Charted coverage effects
  const ch = db.filter(p => p.man >= 0)
  const lastSeason = Math.max(...ch.map(p => p.season))
  const chLast = ch.filter(p => p.season === lastSeason)
  const eff = (set: Play[]): Effect => {
    const r = passRates(set)
    return { sack: r.sack / ovCh.sack, scram: r.scram / ovCh.scram, comp: r.comp / ovCh.comp, yc: r.yc / ovCh.yc, int: r.int / ovCh.int }
  }
  const ovCh = passRates(ch)
  const man = chLast.filter(p => p.man === 1).length / chLast.length
  const isBlitz = (p: Play) => p.rushers >= 5
  const blitz = chLast.filter(isBlitz).length / chLast.length
  const press = chLast.filter(p => p.press === 1).length / chLast.length
  const pb = ch.filter(isBlitz), pnb = ch.filter(p => !isBlitz(p) && p.rushers === p.rushers && p.rushers != null)
  const pressGivenBlitz = pb.filter(p => p.press === 1).length / (pb.length || 1)
  const pressGivenNoBlitz = pnb.filter(p => p.press === 1).length / (pnb.length || 1)
  const clean = ch.filter(p => p.press === 0)
  const cleanOv = passRates(clean)
  const blitzClean = passRates(clean.filter(isBlitz))
  const noBlitzClean = passRates(clean.filter(p => !isBlitz(p)))
  const rel = (r: ReturnType<typeof passRates>): Effect => ({ sack: 1, scram: r.scram / cleanOv.scram, comp: r.comp / cleanOv.comp, yc: r.yc / cleanOv.yc, int: r.int / cleanOv.int })

  // Clock tables
  const dtBuckets: number[][] = Array.from({ length: 16 }, () => [])
  for (const p of P) {
    if (p.dt <= 0 || p.noPlay || p.kind === 0) continue
    const cat = p.kind === 1 ? 0 : p.sack || p.scramble ? 3 : p.comp ? 1 : 2
    dtBuckets[dtIdx(cat, clockState(p.diff, p.secs))].push(p.dt)
  }
  const dt: Quant[] = dtBuckets.map((a, i) => (a.length >= 30 ? quantiles(a) : quantiles(dtBuckets[i - (i % 4)])))

  // Pass rate: table by down, distance and field position, then an additive logit by game state
  const sel = P.filter(p => p.kind > 0 && p.down >= 1 && p.down <= 4 && p.ytg > 0 && p.yl > 0)
  const cell = new Float64Array(PASS_CELLS), cellN = new Float64Array(PASS_CELLS)
  const dl = (d: number) => (d > 2 ? 1 : 0)
  for (const p of sel) { const i = passIdx(p.down, p.ytg, p.yl); cellN[i]++; if (p.kind === 2) cell[i]++ }
  const dwn = new Float64Array(4), dwnN = new Float64Array(4)
  for (const p of sel) { dwnN[p.down - 1]++; if (p.kind === 2) dwn[p.down - 1]++ }
  const passT: number[] = []
  const tPass = new Float64Array(PASS_CELLS)
  for (let i = 0; i < PASS_CELLS; i++) {
    const d = Math.floor(i / 48)
    const prior = dwn[d] / dwnN[d]
    const p = (cell[i] + 6 * prior) / (cellN[i] + 6)
    tPass[i] = p
    passT.push(+p.toFixed(4))
  }
  // Offsets by (down class, state): solve so the table's mean prediction matches the observed pass share
  const grp = new Map<number, Play[]>()
  for (const p of sel) { const k = dl(p.down) * STATES + stateB(p.diff, p.secs, p.qtr >= 5); (grp.get(k) ?? grp.set(k, []).get(k)!).push(p) }
  const passOff = new Array(2 * STATES).fill(0)
  for (const [k, arr] of grp) {
    const obs = arr.filter(p => p.kind === 2).length
    const prior = 4
    const preds = arr.map(p => tPass[passIdx(p.down, p.ytg, p.yl)])
    let lo = -3, hi = 3
    const target = (obs + prior * mean(preds)) / (arr.length + prior)
    for (let it = 0; it < 30; it++) { const mid = (lo + hi) / 2; const m = mean(preds.map(q => expit(logit(q) + mid))); if (m < target) lo = mid; else hi = mid }
    passOff[k] = +((lo + hi) / 2).toFixed(4)
  }

  // Fourth down decisions
  const f4 = new Float64Array(FOURTH_CELLS * 3)
  const f4n = new Float64Array(FOURTH_CELLS)
  const ylM = new Float64Array(8 * 3), ylMn = new Float64Array(8), ytM = new Float64Array(8 * 6 * 3), ytMn = new Float64Array(8 * 6)
  const F = ds.fourth.filter(f => f.yl > 0 && f.ytg > 0)
  for (const f of F) {
    // season filter: fourth rows have no season, so use the whole loaded set. The loader only keeps what the cache holds.
    const i = fourthIdx(f.yl, f.ytg, f.diff, f.secs, f.qtr >= 5)
    f4n[i]++; f4[i * 3 + f.act - 1]++
    const a = ylB(f.yl); ylMn[a]++; ylM[a * 3 + f.act - 1]++
    const b = a * 6 + ytgB(f.ytg); ytMn[b]++; ytM[b * 3 + f.act - 1]++
  }
  const fourth: number[] = []
  for (let i = 0; i < FOURTH_CELLS; i++) {
    const cellIdx = Math.floor(i / 12)  // yl*6+ytg
    const a = Math.floor(cellIdx / 6)
    for (let k = 0; k < 3; k++) {
      const pa = (ylM[a * 3 + k] + 1) / (ylMn[a] + 3)
      const pb = (ytM[cellIdx * 3 + k] + 6 * pa) / (ytMn[cellIdx] + 6)
      fourth.push(+((f4[i * 3 + k] + 8 * pb) / (f4n[i] + 8)).toFixed(4))
    }
  }

  // Field goal try share by single yard line, relative to the share in the yard line's fourth down bucket. The fourth down table has one cell
  // for the 36 to 50, so without this the sim tried 53 and 62 yard kicks equally often and never one longer than 62.
  const fgYl: number[] = []
  {
    const n = new Float64Array(61), k = new Float64Array(61)
    for (const f of F) if (f.yl <= 60 && f.qtr < 5) { n[f.yl]++; if (f.act === 2) k[f.yl]++ }
    const bn = new Float64Array(8), bk = new Float64Array(8)
    for (let y = 1; y <= 60; y++) { bn[ylB(y)] += n[y]; bk[ylB(y)] += k[y] }
    for (let y = 0; y <= 60; y++) {
      if (y === 0) { fgYl.push(1); continue }
      let sn = 0, sk = 0
      for (let d = -1; d <= 1; d++) { const z = y + d; if (z >= 1 && z <= 60 && ylB(z) === ylB(y)) { sn += n[z]; sk += k[z] } }
      const b = ylB(y), base = bk[b] / Math.max(1, bn[b])
      fgYl.push(base > 0 && sn > 0 ? +((sk / sn) / base).toFixed(3) : 0)
    }
  }

  // Kicking
  const K = ds.kicks.filter(k => k.season >= 2023 && before(k, asOf))
  const fgs = K.filter(k => !k.xp)
  const fg: number[] = []
  for (let b = 0; b < FG_BUCKETS; b++) { const s = fgs.filter(k => fgBucket(k.dist) === b); fg.push(+(((s.filter(k => k.made).length) + 4 * 0.5) / (s.length + 4)).toFixed(4)) }
  const xps = K.filter(k => k.xp)
  const windy = fgs.filter(k => k.wind >= 15 && k.roof !== 'dome' && k.roof !== 'closed')
  const fgWind = windy.length > 40 ? (windy.filter(k => k.made).length / windy.length) / (fgs.filter(k => k.made).length / fgs.length) : 0.95
  const windPlays = th.filter(p => false)
  void windPlays

  // Penalties
  const snaps = P.filter(p => p.kind > 0).length
  const nop = P.filter(p => p.noPlay && p.pt === 'no_play')
  const offP = nop.filter(p => p.penOff)
  const defP = nop.filter(p => !p.penOff)
  const pen = {
    rate: nop.length / (snaps + nop.length), off: offP.length / (nop.length || 1),
    yOff: mean(offP.map(p => Math.abs(p.penYds)).filter(v => v > 0)), yDef: mean(defP.map(p => Math.abs(p.penYds)).filter(v => v > 0)), fd: defP.filter(p => p.penFd).length / (defP.length || 1),
  }

  // Games
  const gm = ds.games.filter(g => g.type === 'REG' && typeof g.homeScore === 'number' && g.homeScore === g.homeScore && before(g, asOf))
  const ppg = mean(gm.map(g => (g.homeScore + g.awayScore) / 2))
  const twoAtt = ds.two.length
  const twoRate = twoAtt / (twoAtt + xps.length)

  return {
    asOf: `${asOf.season} week ${asOf.week}`, seasons: [...new Set(P.map(p => p.season))].join(', '),
    man: +man.toFixed(4), blitz: +blitz.toFixed(4), press: +press.toFixed(4), pressGivenBlitz: +pressGivenBlitz.toFixed(4), pressGivenNoBlitz: +pressGivenNoBlitz.toFixed(4),
    sack: base.sack, scram: base.scram, comp: base.comp, int: base.int, fumble,
    compByPos, posMix,
    covRatio: { man: eff(ch.filter(p => p.man === 1)), zone: eff(ch.filter(p => p.man === 0)) },
    pressRatio: { press: eff(ch.filter(p => p.press === 1)), clean: eff(clean) },
    blitzRatio: { blitz: rel(blitzClean), noBlitz: rel(noBlitzClean) },
    q: {
      comp: { WR: quantiles(compQ.WR), TE: quantiles(compQ.TE), RB: quantiles(compQ.RB) }, compYl: cYl.q,
      rush: quantiles(runs.filter(p => p.yl > 20).map(p => p.yds)), rushYl: rYl.q, qbRush: quantiles(qbRuns.filter(p => p.yl > 3).map(p => Math.min(p.yds, p.yl))), scram: quantiles(scram), sack: quantiles(sackY),
      punt: quantiles(ds.puntNet), kickStart: quantiles(ds.kickStart), dt,
    },
    rzTd: { comp: cYl.td, rush: rYl.td },
    passT, passOff, fourth, fgYl, fg, xp: +(xps.filter(k => k.made).length / xps.length).toFixed(4), pen, compYlRatio,
    wind: { passYds: 1, comp: 1, fg: +fgWind.toFixed(4) }, hfa: 0.02, cal: { pace: 1.0218, yc: 0.9925, rush: 1.0285, comp: 1, late: 0.8169, rz: 1.2155 },
    twoPt: { rate: +twoRate.toFixed(4), make: +mean(ds.two).toFixed(4) },
    ref: { ppg, passRate: db.length / (db.length + rush.length), snaps: snaps / (new Set(P.map(p => p.gid)).size * 2) },
  }
}
void QN; void diffC; void timeC

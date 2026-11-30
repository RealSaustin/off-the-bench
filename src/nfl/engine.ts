import { Rng } from '../sim/rng'
import { clockState, dtIdx, fgBucket, fourthIdx, passIdx, qSample, stateB, ylB } from './buckets'
import { DR, NflGameCtx, NflPlay, NflPlayKind, NflPlayer, NflSimResult, SI, STATS, TeamSim, type DefPlayer } from './types'

const NS = STATS.length
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)
const expit = (x: number) => 1 / (1 + Math.exp(-x))
const logit = (p: number) => Math.log(p / (1 - p))

interface Prep {
  T: TeamSim
  players: NflPlayer[]
  base: number
  rec: number[]
  cMan: number[]; cZone: number[]; cRz: number[]
  car: number[]; cCar: number[]; cGl: number[]
  /** Raw weights behind the cumulative tables above, so each game can redraw them with NFL_VAR.share */
  w: { man: number[]; zone: number[]; rz: number[]; car: number[]; gl: number[] }
  /** This game's pass rate lean (logit), drawn with NFL_VAR.pass */
  pAdj: number
  qbRush: number
  qb: number
  k: number
  hf: number
}

function cum(w: number[]) {
  const t = w.reduce((a, b) => a + Math.max(0, b), 0) || 1
  let s = 0
  return w.map(x => (s += Math.max(0, x) / t))
}

function prep(T: TeamSim, base: number, hf: number): Prep {
  const seen = new Set<string>()
  const players: NflPlayer[] = [T.qb]
  seen.add(T.qb.id)
  const skill: NflPlayer[] = []
  for (const p of [...T.rbs, ...T.rec]) if (!seen.has(p.id)) { seen.add(p.id); skill.push(p); players.push(p) }
  const k = players.length
  players.push(T.k)
  const rec = skill.filter(p => p.tgt > 0)
  const car = skill.filter(p => p.rush > 0)
  const w = { man: rec.map(p => p.tgt * (p.tgtMan?.mult ?? 1)), zone: rec.map(p => p.tgt * (p.tgtZone?.mult ?? 1)), rz: rec.map(p => 0.5 * p.rzTgt + 0.5 * p.tgt), car: car.map(p => p.rush), gl: car.map(p => 0.4 * p.rush + 0.6 * p.glRush) }
  return {
    T, players, base,
    rec: rec.map(p => players.indexOf(p)),
    cMan: cum(w.man), cZone: cum(w.zone), cRz: cum(w.rz),
    car: car.map(p => players.indexOf(p)), cCar: cum(w.car), cGl: cum(w.gl), w, pAdj: 0,
    qbRush: T.qb.qbRush ?? 0.05, qb: 0, k, hf,
  }
}
/** One team's defenders as cumulative weights for allocating the engine's team level events: snap share times the shrunk per snap rate */
interface DPrep { dp: DefPlayer[]; base: number; sack: number[]; solRun: number[]; astRun: number[]; solPass: number[]; astPass: number[]; tfl: number[]; int: number[]; pd: number[]; ff: number[] }
function dprep(T: TeamSim, base: number): DPrep | null {
  const dp = T.dp
  if (!dp || dp.length < 11) return null
  const c = (k: number) => cum(dp.map(p => p.sn * (p.r[k] ?? 0)))
  return { dp, base, sack: c(DR.sack), solRun: c(DR.solRun), astRun: c(DR.astRun), solPass: c(DR.solPass), astPass: c(DR.astPass), tfl: c(DR.tfl), int: c(DR.int), pd: c(DR.pd), ff: c(DR.ff) }
}
const pick = (c: number[], u: number) => { for (let i = 0; i < c.length; i++) if (u < c[i]) return i; return c.length - 1 }

/**
 * Recent form term. A team's form is its last 5 games' average margin minus its season average margin (points). It scales the team's
 * efficiency through the same lever as home field, which moves a team's margin by about 35 points per unit. w is the share of the
 * form gap that is passed to the margin: 0 is off. The backtest on the Model report decides the shipped value.
 */
/** Per game log sd of each offense's efficiency */
export const GAME_SD = 0.08
export const NFL_FORM = { w: 0, ptsPerUnit: 35 }
/**
 * Game to game spread of player roles. Real target shares, carry shares and pass rates swing from week to week (game plan, matchups, snaps, game script
 * set before kickoff), far more than play level randomness gives. Each game draws a log scale multiplier per receiver on his target weight and per
 * runner on his carry weight (share), and a logit lean on the team's pass rate (pass). Means are kept: the multipliers are mean one and renormalized.
 * Fit on 2024 and checked on 2025 by scripts/nfl-calib.ts: with both off, player outcomes landed outside the sim's typical range far too often
 * (real attempts and carries spread about 1.4 times the sim's).
 */
export const NFL_VAR = { share: 0.5, pass: 0.6 }

/**
 * Play by play Monte Carlo of one NFL game. Each snap draws a play call from the league's measured tables (down, distance,
 * field position, score and clock) shifted by the offense's pass rate, then a coverage look, a pass rush and a result whose
 * odds come from the league's measured effects of man or zone and of pressure, scaled by the offense and defense profiles and
 * by the player who gets the target or the carry. Punts, field goals, fourth down choices, penalties, the clock and overtime
 * are all drawn from tables built out of nflverse play by play.
 *
 * Pass `log` (with n = 1) to also get the snap by snap play by play of that game. Logging only reads state and never draws a random number, so
 * the result is identical with and without it.
 */
/**
 * Sack rate multiplier when the offense is backed up at its own 6 to 10 and its own 1 to 5. Quarterbacks throw the ball away near their own goal
 * line: on nflverse 2024-25 regular season dropbacks the sack rate is 6.9% elsewhere, 4.3% from the own 6 to 10 and 2.7% from the own 1 to 5.
 * Without it the sim gave up about four times the real number of sack safeties.
 */
export const SACK_DEEP = [0.62, 0.38] as const

export function simulateGame(ctx: NflGameCtx, n: number, seed: number, onProgress?: (done: number) => void, log?: NflPlay[]): NflSimResult {
  const L = ctx.league
  const rng = new Rng(seed)
  const hfa = ctx.neutral ? 0 : L.hfa
  const fu = (t: TeamSim) => 1 + (NFL_FORM.w * (t.form ?? 0)) / NFL_FORM.ptsPerUnit
  const P: Prep[] = [prep(ctx.home, 0, (1 + hfa) * fu(ctx.home)), prep(ctx.away, 0, (1 - hfa) * fu(ctx.away))]
  P[1].base = P[0].players.length
  const hf0 = [P[0].hf, P[1].hf]
  // Defenders come after both offenses in the player list. Each team's defenders are credited with the engine's team level events from a separate
  // random stream, so adding them never changes a game outcome or any other stat.
  const dOn = !!L.dcal
  const D2: (DPrep | null)[] = [null, null]
  let NP = P[0].players.length + P[1].players.length
  const nOff = NP
  if (dOn) for (const t of [0, 1] as const) { const d = dprep(t === 0 ? ctx.home : ctx.away, NP); if (d) { D2[t] = d; NP += d.dp.length } }
  const ids: string[] = [...P[0].players.map(p => p.id), ...P[1].players.map(p => p.id)]
  for (const d of D2) if (d) ids.push(...d.dp.map(p => p.id))
  const teamOf = new Uint8Array(NP)
  for (let i = P[0].players.length; i < nOff; i++) teamOf[i] = 1
  if (D2[0]) for (let i = 0; i < D2[0].dp.length; i++) teamOf[D2[0].base + i] = 0
  if (D2[1]) for (let i = 0; i < D2[1].dp.length; i++) teamOf[D2[1].base + i] = 1

  // Weather
  const outdoor = ctx.roof !== 'dome'
  const w = outdoor ? clamp((ctx.wind - 8) / 10, 0, 1) : 0
  const windComp = 1 + (L.wind.comp - 1) * w
  const windYc = 1 + (L.wind.passYds - 1) * w
  const windFg = 1 + (L.wind.fg - 1) * w

  const res: NflSimResult = {
    n, seed, ids, teamOf,
    home: new Int16Array(n), away: new Int16Array(n), per: Array.from({ length: 10 }, () => new Int16Array(n)), ot: new Uint8Array(n),
    stat: ids.map(() => new Array(NS).fill(null)),
    firstTeam: new Uint8Array(n), firstType: new Uint8Array(n), lastTeam: new Uint8Array(n), firstTd: new Int16Array(n), lastTd: new Int16Array(n), firstTdTeam: new Uint8Array(n),
    g: {},
  }
  const gKeys = ['tdH', 'tdA', 'fgH', 'fgA', 'snapH', 'snapA', 'passH', 'passA', 'toH', 'toA', 'sackH', 'sackA', 'drvH', 'drvA', 'intH', 'intA', 'pyd', 'ryd', 'd3a', 'd3c', 'd4a', 'd4c', 'rA', 'rY', 'rA20', 'rY20', 'd1a', 'd1c', 'd1y', 'd2a', 'd2c', 'd2y', 'd3y', 'tq0', 'tq1', 'tq2', 'tq3', 'sq0', 'sq1', 'sq2', 'sq3', 'rzSnap', 'rzTdPlay', 'gl', 'punt', 'tdd', 'fgd', 'stop']
  for (const k of gKeys) res.g[k] = new Int16Array(n)
  // Which stats each player can earn
  const wanted = (pos: string): string[] => pos === 'QB' ? ['att', 'cmp', 'pyds', 'ptd', 'int', 'sacks', 'ratt', 'ryds', 'rtd', 'lrush'] : pos === 'K' ? ['fgm', 'fga', 'xpm', 'pts'] : ['ratt', 'ryds', 'rtd', 'tgt', 'rec', 'ryd', 'rectd', 'lrec', 'lrush']
  for (let t = 0; t < 2; t++) P[t].players.forEach((p, i) => { for (const s of wanted(p.pos)) res.stat[P[t].base + i][SI[s as keyof typeof SI]] = new Int16Array(n) })
  for (const d of D2) if (d) d.dp.forEach((_, i) => { for (const s of ['dsk', 'dtk', 'dsol', 'dtfl', 'dint', 'dpd'] as const) res.stat[d.base + i][SI[s]] = new Int16Array(n) })

  const cur = new Int16Array(NP * NS)
  const dt = L.q.dt
  const gCur: Record<string, number> = {}

  // Game state
  let score = [0, 0], perQ = new Int16Array(10)
  let secs = 3600, off = 0, down = 1, ytg = 10, yl = 75, inOt = false
  let firstTeam = 2, firstType = 0, lastTeam = 2, firstTd = -1, lastTd = -1, firstTdTeam = 2
  let tdList: number[] = []
  let half = 0
  let lastConv: NflPlay['conv']
  const el = () => (inOt ? 3600 + clamp(600 - secs, 0, 600) : half === 0 ? clamp(3600 - secs, 0, 1800) : clamp(3600 - secs, 1800, 3600))
  // Snapshot of the state at the snap, for the play by play log
  const S0 = { o: 0 as 0 | 1, down: 1, ytg: 10, yl: 75, e0: 0, per: 0 }
  // Defenders credited on the current snap, merged into its log line
  let cr: Partial<NflPlay> = {}
  const emit = (k: NflPlayKind, x: Partial<NflPlay> = {}) => {
    log!.push({ k, o: S0.o, per: S0.per, e0: S0.e0, e1: el(), down: S0.down, ytg: S0.ytg, yl: S0.yl, yl2: S0.yl, yds: 0, hs: score[0], as: score[1], ...cr, ...x })
  }
  const drng = new Rng(((seed ^ 0x5bd1e995) + 0x9e3779b9) >>> 0)
  const dpick = (c: number[]) => pick(c, drng.next())
  const dother = (c: number[], not: number) => { let i = dpick(c); for (let t = 0; t < 6 && i === not; t++) i = dpick(c); return i }
  /** Allocates one snap's result to the defending team's players. Only the defenders' own stats and the log change. */
  const credit = (o: number, kind: 'run' | 'scram' | 'comp' | 'inc' | 'sack' | 'int', yds: number, td: boolean, fumLost: boolean) => {
    const d = D2[1 - o]
    if (!d) return
    const C = L.dcal!
    const add = (i: number, s: 'dsk' | 'dtk' | 'dsol' | 'dtfl' | 'dint' | 'dpd') => { cur[(d.base + i) * NS + SI[s]] += 1 }
    const nm = (i: number) => d.dp[i].name
    if (kind === 'sack') {
      const i = dpick(d.sack)
      add(i, 'dsk'); add(i, 'dtk'); add(i, 'dsol')
      if (log) { cr.dsack = nm(i); cr.dsolo = nm(i) }
      if (drng.next() < C.tfl.sack) { add(i, 'dtfl'); if (log) cr.dtfl = nm(i) }
    } else if (kind === 'inc') {
      if (drng.next() < C.pd) { const i = dpick(d.pd); add(i, 'dpd'); if (log) cr.dpd = nm(i) }
    } else {
      if (kind === 'int') { const i = dpick(d.int); add(i, 'dint'); add(i, 'dpd'); if (log) { cr.dint = nm(i); cr.dpd = nm(i) } }
      const tbl = C.tk[kind][td ? 1 : 0]
      const u = drng.next()
      let cls = u < tbl[0] ? 0 : u < tbl[0] + tbl[1] ? 1 : u < tbl[0] + tbl[1] + tbl[2] ? 2 : 3
      const run = kind === 'run' || kind === 'scram'
      let tfl = -1
      const pT = yds < 0 ? (run ? C.tfl.run : kind === 'comp' ? C.tfl.comp : 0) : 0
      if (pT > 0 && drng.next() < pT) { tfl = dpick(d.tfl); add(tfl, 'dtfl'); if (log) cr.dtfl = nm(tfl); if (cls === 3) cls = 0 }
      const so = run ? d.solRun : d.solPass, as = run ? d.astRun : d.astPass
      if (cls === 0) { const i = tfl >= 0 ? tfl : dpick(so); add(i, 'dsol'); add(i, 'dtk'); if (log) cr.dsolo = nm(i) }
      else if (cls === 1) { const a = tfl >= 0 ? tfl : dpick(as), b = dother(as, a); add(a, 'dtk'); add(b, 'dtk'); if (log) cr.dast = [nm(a), nm(b)] }
      else if (cls === 2) { const a = tfl >= 0 ? tfl : dpick(so), b = dother(as, a); add(a, 'dsol'); add(a, 'dtk'); add(b, 'dtk'); if (log) { cr.dsolo = nm(a); cr.dast = [nm(b)] } }
    }
    if (fumLost && drng.next() < C.ff) { const i = dpick(d.ff); if (log) cr.dff = nm(i) }
  }

  const period = () => (inOt ? 4 : secs > 2700 ? 0 : secs > 1800 ? 1 : secs > 900 ? 2 : 3)
  let curPer = 0
  const addScore = (team: number, pts: number, type: number, scorer = -1) => {
    score[team] += pts
    perQ[team * 5 + curPer] += pts
    if (firstTeam === 2) { firstTeam = team; firstType = type }
    lastTeam = team
    if (scorer >= 0) { if (firstTd < 0) { firstTd = scorer; firstTdTeam = team } lastTd = scorer; tdList.push(scorer) }
  }
  const stat = (team: number, local: number, s: string, v: number) => { cur[(P[team].base + local) * NS + SI[s as keyof typeof SI]] += v }
  const statMax = (team: number, local: number, s: string, v: number) => { const i = (P[team].base + local) * NS + SI[s as keyof typeof SI]; if (v > cur[i]) cur[i] = v }
  const gadd = (k: string, v = 1) => { gCur[k] = (gCur[k] || 0) + v }

  const drawKickStart = () => Math.round(qSample(L.q.kickStart, rng.next()))
  // A kickoff returned for a touchdown is folded into the same draw below via kickTd
  const burn = (cat: number) => {
    const s = clockState(score[off] - score[1 - off], secs)
    const q = dt[dtIdx(cat, s)]
    let d = qSample(q, rng.next())
    if (s === 0) d *= P[off].T.pace
    d *= L.cal.pace
    if (s === 1 || s === 3) d *= L.cal.late
    secs -= d
  }

  // Scoring: touchdown then conversion
  const touchdown = (team: number, scorerLocal: number, kind: 'rec' | 'rush' | 'def') => {
    const kid = P[team].k
    const idx = scorerLocal >= 0 ? P[team].base + scorerLocal : -1
    addScore(team, 6, 0, kind === 'def' ? -1 : idx)
    if (curPer < 4) gadd('tq' + curPer)
    gadd(team === 0 ? 'tdH' : 'tdA')
    // Late in the fourth quarter teams chase the score: down 2 after the touchdown they go for two to tie
    const dAfter = score[team] - score[1 - team]
    const chase = !inOt && half === 1 && secs <= 600 && dAfter === -2 ? 0.85 : 0
    if (rng.next() < Math.max(L.twoPt.rate, chase)) { if (rng.next() < L.twoPt.make) { addScore(team, 2, 3); lastConv = '2pt' } else lastConv = '2ptx' }
    else {
      const ok = rng.next() < L.xp
      stat(team, kid, 'xpm', ok ? 1 : 0)
      if (ok) addScore(team, 1, 3)
      lastConv = ok ? 'xp' : 'xpx'
    }
  }

  /** Runs one possession. Returns once the ball changes sides or time expires. */
  const drive = (endSecs: number) => {
    let first = true
    gadd(off === 0 ? 'drvH' : 'drvA')
    if (log) log.push({ k: 'start', o: off as 0 | 1, per: period(), e0: el(), e1: el(), down, ytg, yl, yl2: yl, yds: 0, hs: score[0], as: score[1] })
    while (secs > endSecs) {
      const o = off
      const me = P[o], opp = P[1 - o]
      const T = me.T, D = opp.T
      const diff = score[o] - score[1 - o]
      first = false
      if (log) { S0.o = o as 0 | 1; S0.down = down; S0.ytg = ytg; S0.yl = yl; S0.e0 = el(); S0.per = period(); cr = {} }
      // Clock killing kneels
      if (diff > 0 && secs <= 125 && endSecs === 0 && !inOt) {
        if (secs - 40 * (5 - down) <= 0) { secs = 0; if (log) emit('kneel', { who: T.qb.name, yds: -1, yl2: Math.min(99, yl + 1) }); return }
      }
      // Late in a half a team in field goal range takes the points with its timeouts and the spike
      const lateKick = !inOt && down < 4 && secs - endSecs <= 28 && yl + 17 <= 56 && (endSecs === 1800 || (diff >= -3 && diff <= 0))
      if (lateKick) down = 4
      if (log) S0.down = down
      // Fourth down decision
      if (down === 4) {
        const fi = fourthIdx(yl, ytg, diff, secs, inOt) * 3
        let pu = L.fourth[fi], fgp = L.fourth[fi + 1], go = L.fourth[fi + 2]
        if (L.fgYl) fgp = yl < L.fgYl.length ? fgp * L.fgYl[yl] : 0
        else if (yl + 17 > 62) fgp = 0
        // End of half or game: kick if in range, otherwise go
        const clockLeft = secs - endSecs
        if (lateKick) { pu = 0; go = 0; fgp = 1 }
        else if (clockLeft <= 6) { if (yl + 17 <= 58) { pu = 0; go = 0; fgp = 1 } else { pu = 0; fgp = 0; go = 1 } }
        const tot = pu + fgp + go
        const u = rng.next() * tot
        if (u < pu) {
          // Punt
          gadd('punt')
          const net = qSample(L.q.punt, rng.next())
          const spot = yl - net
          secs -= 6 + rng.next() * 3
          if (rng.next() < 0.006) { touchdown(1 - o, -1, 'def'); if (log) emit('punt', { yds: Math.round(net), yl2: spot, dtd: true, conv: lastConv }); off = 1 - o; yl = drawKickStart(); down = 1; ytg = 10; return }
          if (log) emit('punt', { yds: Math.round(net), yl2: spot })
          off = 1 - o
          // A negative net (a block) can put the spot behind the punting team's goal line: the return team starts at the 1, never past the goal
          yl = spot <= 0 ? 80 : clamp(Math.round(100 - spot), 1, 99); down = 1; ytg = Math.min(10, yl)
          return
        }
        if (u < pu + fgp) {
          const dist = yl + 17
          const k = T.k
          let pm = L.fg[fgBucket(dist)] * (k.fgMult ?? 1) * windFg
          pm = clamp(pm, 0.05, 0.995)
          secs -= 5
          stat(o, me.k, 'fga', 1)
          if (rng.next() < pm) {
            stat(o, me.k, 'fgm', 1)
            addScore(o, 3, 1)
            gadd(o === 0 ? 'fgH' : 'fgA')
            if (log) emit('fg', { who: k.name, dist, good: true })
            off = 1 - o; yl = drawKickStart(); down = 1; ytg = Math.min(10, yl)
            return
          }
          if (log) emit('fg', { who: k.name, dist, good: false })
          off = 1 - o; yl = Math.min(80, 93 - yl); down = 1; ytg = Math.min(10, yl)
          return
        }
      }
      // Penalty before the snap
      if (rng.next() < L.pen.rate) {
        secs -= 8 + rng.next() * 8
        let pOff = false, pY = 0, pFd = false
        if (rng.next() < L.pen.off) {
          const y = Math.min(Math.round(L.pen.yOff * (0.5 + rng.next())), 99 - yl)
          yl += y; ytg += y
          pOff = true; pY = -y
        } else {
          const y = Math.min(Math.round(L.pen.yDef * (0.5 + rng.next())), Math.max(1, Math.floor(yl / 2)))
          yl -= y
          if (rng.next() < L.pen.fd || y >= ytg) { down = 1; ytg = Math.min(10, yl); pFd = true } else ytg -= y
          if (yl <= 0) yl = 1
          pY = y
        }
        if (ytg < 1) ytg = 1
        if (log) emit('pen', { penOff: pOff, yds: pY, yl2: yl, auto: pFd })
        continue
      }
      // Play call
      const si = stateB(diff, secs, inOt)
      const pi = passIdx(down, ytg, yl)
      const dc = down > 2 ? 1 : 0
      const pPass = expit(logit(clamp(L.passT[pi], 0.02, 0.98)) + L.passOff[dc * 72 + si] + T.passLogit + P[o].pAdj)
      gadd(o === 0 ? 'snapH' : 'snapA')
      curPer = period()
      if (curPer < 4) gadd('sq' + curPer)
      if (yl <= 20) gadd('rzSnap')
      let yds = 0
      let turnover = false
      let isTd = false
      let scorer = -1
      let kind: 'rec' | 'rush' = 'rush'
      let cat = 0
      let lk: NflPlayKind = 'run', lWho = '', lTgt = '', lCmp = false, lMan = false, lBlitz = false, lPress = false
      const isPass = rng.next() < pPass
      if (isPass) {
        gadd(o === 0 ? 'passH' : 'passA')
        const qb = T.qb
        const man = rng.next() < L.man * 0 + D.tend.man / Math.max(0.01, D.tend.man + D.tend.zone)
        const blitzP = clamp(D.tend.blitz * (down >= 3 && ytg >= 6 ? 1.25 : down === 1 ? 0.9 : 1), 0, 0.9)
        const blitz = rng.next() < blitzP
        const pressP = clamp((blitz ? L.pressGivenBlitz : L.pressGivenNoBlitz) * T.off.press * D.def.press, 0, 0.85)
        const press = rng.next() < pressP
        lk = 'pass'; lWho = qb.name; lMan = man; lBlitz = blitz; lPress = press
        const cov = man ? L.covRatio.man : L.covRatio.zone
        const pr = press ? L.pressRatio.press : L.pressRatio.clean
        const br = press ? null : blitz ? L.blitzRatio.blitz : L.blitzRatio.noBlitz
        const rc = (k: 'sack' | 'scram' | 'comp' | 'yc' | 'int') => cov[k] * pr[k] * (br ? br[k] : 1)
        // Man or zone effect on this QB
        const qs = qb.cov
        let qm = 1
        if (qs) qm = (man ? qs.man.mult : qs.zone.mult) * (blitz ? qs.blitz.mult : qs.clean.mult) * (press ? qs.press.mult : qs.nopress.mult)
        const qmr = Math.sqrt(qm)
        const sackP = clamp(L.sack * rc('sack') * T.off.sack * D.def.sack * qb.sackMult * (yl >= 95 ? SACK_DEEP[1] : yl >= 90 ? SACK_DEEP[0] : 1), 0, 0.6)
        const scramP = clamp(L.scram * rc('scram') * T.off.scram * D.def.scram * qb.scramMult, 0, 0.3)
        const u = rng.next()
        if (u < sackP) {
          yds = Math.round(qSample(L.q.sack, rng.next()))
          if (yds > 0) yds = -yds
          cat = 3
          lk = 'sack'
          stat(o, 0, 'sacks', 1)
          gadd(o === 0 ? 'sackH' : 'sackA')
          if (rng.next() < L.fumble * 1.8) { turnover = true; gadd(o === 0 ? 'toH' : 'toA') }
        } else if (u < sackP + scramP) {
          yds = Math.round(qSample(L.q.scram, rng.next()) * qb.ypcMult * T.off.rush)
          cat = 3
          lk = 'scram'
          stat(o, 0, 'ratt', 1)
          if (yds >= yl) yds = yl
          stat(o, 0, 'ryds', yds)
          statMax(o, 0, 'lrush', yds)
          if (yds >= yl) { isTd = true; scorer = 0; kind = 'rush'; stat(o, 0, 'rtd', 1) }
          else if (rng.next() < L.fumble) { turnover = true; gadd(o === 0 ? 'toH' : 'toA') }
        } else {
          // Throw: target
          const rz = yl <= 20
          const ri = me.rec.length ? pick(rz ? me.cRz : man ? me.cMan : me.cZone, rng.next()) : -1
          const local = ri >= 0 ? me.rec[ri] : 0
          const R = me.players[local]
          lTgt = R.name
          const rpos = (R.pos === 'TE' || R.pos === 'RB' ? R.pos : 'WR') as 'WR' | 'TE' | 'RB'
          const rs = R.cov
          let rm = 1
          if (rs) rm = (man ? rs.man.mult : rs.zone.mult) * (blitz ? Math.sqrt(rs.blitz.mult) : 1) * (press ? Math.sqrt(rs.press.mult) : 1)
          const pInt = clamp(L.int * rc('int') * T.off.int * D.def.int * qb.intMult, 0, 0.25)
          const hf = me.hf
          const pc = clamp(L.compByPos[rpos] * L.compYlRatio[ylB(yl)] * rc('comp') * T.off.comp * D.def.comp * qb.compMult * R.catchMult * qmr * Math.sqrt(rm) * windComp * Math.sqrt(hf) * L.cal.comp, 0.2, 0.9)
          stat(o, 0, 'att', 1)
          stat(o, local, 'tgt', 1)
          const v = rng.next()
          if (v < pInt) {
            stat(o, 0, 'int', 1)
            turnover = true
            gadd(o === 0 ? 'toH' : 'toA'); gadd(o === 0 ? 'intH' : 'intA')
            if (dOn) credit(o, 'int', 0, false, false)
            cat = 2
            // Spot of the pick, return, and the rare pick six
            const air = clamp(13 + rng.normal() * 8, 2, Math.max(2, yl))
            const spot = yl - air
            if (rng.next() < 0.06) { touchdown(1 - o, -1, 'def'); if (log) emit('pass', { who: lWho, tgt: lTgt, int: true, dtd: true, conv: lastConv, yl2: Math.max(0, spot), man: lMan, blitz: lBlitz, press: lPress }); off = 1 - o; yl = drawKickStart(); down = 1; ytg = 10; secs -= 6; return }
            const ret = Math.round(-Math.log(1 - rng.next()) * 11)
            let ny = spot <= 0 ? 80 : Math.min(99, Math.round(100 - spot - ret))
            if (ny < 1) ny = 1
            secs -= 8
            if (log) emit('pass', { who: lWho, tgt: lTgt, int: true, yl2: Math.max(0, spot), man: lMan, blitz: lBlitz, press: lPress })
            off = 1 - o; yl = ny; down = 1; ytg = Math.min(10, yl)
            return
          } else if (v < pInt + pc) {
            const m = rc('yc') * T.off.yc * D.def.yc * qb.ycMult * R.ycMult * Math.sqrt(qm) * Math.sqrt(rm) * windYc * hf * L.cal.yc
            if (yl <= 20) {
              const yi = (yl < 1 ? 1 : Math.round(yl)) - 1
              if (rng.next() < clamp(L.rzTd.comp[yi] * L.cal.rz * (1 + (m - 1) * 2), 0, 0.97)) yds = yl
              else yds = Math.min(yl - 1, Math.round(qSample(L.q.compYl[yi], rng.next()) * (m > 0 ? m : 1)))
            } else {
              const y = qSample(L.q.comp[rpos], rng.next())
              yds = Math.round(y > 0 ? y * m : y)
              if (yds >= yl) yds = yl
            }
            cat = 1
            lCmp = true
            stat(o, 0, 'cmp', 1)
            stat(o, 0, 'pyds', yds)
            stat(o, local, 'rec', 1)
            stat(o, local, 'ryd', yds)
            statMax(o, local, 'lrec', yds)
            if (yds >= yl) { isTd = true; scorer = local; kind = 'rec'; stat(o, 0, 'ptd', 1); stat(o, local, 'rectd', 1) }
            else if (rng.next() < L.fumble) { turnover = true; gadd(o === 0 ? 'toH' : 'toA') }
          } else {
            cat = 2
            yds = 0
          }
        }
      } else {
        // Designed run
        const gl = yl <= 3
        const qbRun = rng.next() < me.qbRush * (down >= 3 && ytg <= 2 ? 1.6 : 1)
        let local = 0
        if (!qbRun && me.car.length) local = me.car[pick(gl ? me.cGl : me.cCar, rng.next())]
        const C = me.players[local]
        lWho = C.name
        const m = C.ypcMult * T.off.rush * D.def.rush * Math.sqrt(me.hf) * L.cal.rush
        if (yl <= 20 && !qbRun) {
          const yi = (yl < 1 ? 1 : Math.round(yl)) - 1
          if (rng.next() < clamp(L.rzTd.rush[yi] * L.cal.rz * (1 + (m - 1) * 2), 0, 0.97)) yds = yl
          else yds = Math.min(yl - 1, Math.round(qSample(L.q.rushYl[yi], rng.next()) * (m > 0 ? m : 1)))
        } else {
          const y = qSample(qbRun ? L.q.qbRush : L.q.rush, rng.next())
          yds = Math.round(y > 0 ? y * m : y)
          if (yds >= yl) yds = yl
        }
        stat(o, local, 'ratt', 1)
        stat(o, local, 'ryds', yds)
        statMax(o, local, 'lrush', yds)
        cat = 0
        gadd(yl > 20 ? 'rA' : 'rA20'); gadd(yl > 20 ? 'rY' : 'rY20', yds)
        if (yds >= yl) { isTd = true; scorer = local; kind = 'rush'; stat(o, local, 'rtd', 1) }
        else if (rng.next() < L.fumble) { turnover = true; gadd(o === 0 ? 'toH' : 'toA') }
      }
      if (isTd && kind === 'rush' && scorer >= 0) { /* tracked above */ }
      if (dOn) credit(o, lk === 'pass' ? (lCmp ? 'comp' : 'inc') : lk === 'sack' ? 'sack' : lk === 'scram' ? 'scram' : 'run', yds, isTd, turnover)
      burn(isTd || turnover ? 2 : cat)
      if (isPass) gadd('pyd', yds); else gadd('ryd', yds)
      if (down <= 2) { gadd('d' + down + 'a'); gadd('d' + down + 'y', yds); if (yds >= ytg) gadd('d' + down + 'c') }
      if (down === 3) { gadd('d3y', yds); gadd('d3a'); if (yds >= ytg) gadd('d3c') }
      if (down === 4) { gadd('d4a'); if (yds >= ytg) gadd('d4c') }
      if (isTd) {
        if (yl <= 20) gadd('rzTdPlay')
        touchdown(o, scorer, kind)
        if (log) emit(lk, { yds, yl2: 0, td: true, who: lWho, tgt: lTgt, cmp: lCmp, man: lMan, blitz: lBlitz, press: lPress, conv: lastConv })
        off = 1 - o; yl = drawKickStart(); down = 1; ytg = Math.min(10, yl)
        return
      }
      if (turnover) {
        // Fumble lost: opponent takes over at the spot
        const spot = yl - yds
        if (rng.next() < 0.07) { touchdown(1 - o, -1, 'def'); if (log) emit(lk, { yds, yl2: Math.max(0, spot), fum: true, dtd: true, who: lWho, tgt: lTgt, cmp: lCmp, man: lMan, blitz: lBlitz, press: lPress, conv: lastConv }); off = 1 - o; yl = drawKickStart(); down = 1; ytg = 10; return }
        if (log) emit(lk, { yds, yl2: Math.max(0, spot), fum: true, who: lWho, tgt: lTgt, cmp: lCmp, man: lMan, blitz: lBlitz, press: lPress })
        off = 1 - o; yl = clamp(Math.round(100 - spot), 1, 99); down = 1; ytg = Math.min(10, yl)
        return
      }
      if (yl - yds >= 100) {
        // Safety: the ball carrier (or the sacked passer) is down in his own end zone. Two points to the defense, then the offense free kicks.
        addScore(1 - o, 2, 2)
        if (log) emit(lk, { yds, yl2: 100, saf: true, who: lWho, tgt: lTgt, cmp: lCmp, man: lMan, blitz: lBlitz, press: lPress })
        off = 1 - o; yl = drawKickStart(); down = 1; ytg = Math.min(10, yl)
        return
      }
      yl -= yds
      if (log) emit(lk, { yds, yl2: yl, fd: yds >= ytg, tod: down === 4 && yds < ytg, who: lWho, tgt: lTgt, cmp: lCmp, man: lMan, blitz: lBlitz, press: lPress })
      if (yds >= ytg) { down = 1; ytg = Math.min(10, yl) }
      else { ytg -= yds; down++ }
      if (down > 4) { off = 1 - o; yl = clamp(100 - yl, 1, 99); down = 1; ytg = Math.min(10, yl); return }
    }
    void first
  }

  for (let g = 0; g < n; g++) {
    cur.fill(0)
    for (const k of gKeys) gCur[k] = 0
    score = [0, 0]; perQ = new Int16Array(10); tdList = []
    firstTeam = 2; firstType = 0; lastTeam = 2; firstTd = -1; lastTd = -1; firstTdTeam = 2
    inOt = false
    half = 0
    // Game day variance: each offense runs a little hot or cold for the whole game, which real margins show and play level noise alone misses
    for (const t of [0, 1]) { const z = Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next()); P[t].hf = hf0[t] * Math.exp(GAME_SD * z - GAME_SD * GAME_SD / 2) }
    if (NFL_VAR.share > 0 || NFL_VAR.pass > 0) for (const t of [0, 1]) {
      const pp = P[t], sd = NFL_VAR.share
      const mul = (k: number) => Array.from({ length: k }, () => sd > 0 ? Math.exp(sd * rng.normal() - sd * sd / 2) : 1)
      const mr = mul(pp.w.man.length), mc = mul(pp.w.car.length)
      pp.cMan = cum(pp.w.man.map((x, i) => x * mr[i])); pp.cZone = cum(pp.w.zone.map((x, i) => x * mr[i])); pp.cRz = cum(pp.w.rz.map((x, i) => x * mr[i]))
      pp.cCar = cum(pp.w.car.map((x, i) => x * mc[i])); pp.cGl = cum(pp.w.gl.map((x, i) => x * mc[i]))
      pp.pAdj = NFL_VAR.pass > 0 ? NFL_VAR.pass * rng.normal() : 0
    }
    const recvFirst = rng.next() < 0.5 ? 0 : 1
    secs = 3600
    off = recvFirst; yl = drawKickStart(); down = 1; ytg = Math.min(10, yl)
    while (secs > 1800) drive(1800)
    // Second half kickoff to the team that kicked first
    secs = 1800
    half = 1
    off = 1 - recvFirst; yl = drawKickStart(); down = 1; ytg = Math.min(10, yl)
    while (secs > 0) drive(0)
    let ot = 0
    if (score[0] === score[1]) {
      ot = 1; inOt = true; secs = 600
      off = rng.next() < 0.5 ? 0 : 1; yl = drawKickStart(); down = 1; ytg = Math.min(10, yl)
      let poss = 0
      while (secs > 0) {
        drive(0)
        poss++
        if (poss >= 2 && score[0] !== score[1]) break
      }
    }
    res.home[g] = score[0]; res.away[g] = score[1]; res.ot[g] = ot
    for (let i = 0; i < 10; i++) res.per[i][g] = perQ[i]
    res.firstTeam[g] = firstTeam; res.firstType[g] = firstType; res.lastTeam[g] = lastTeam; res.firstTd[g] = firstTd; res.lastTd[g] = lastTd; res.firstTdTeam[g] = firstTdTeam
    for (const k of gKeys) res.g[k][g] = gCur[k]
    for (let p = 0; p < NP; p++) {
      const arr = res.stat[p]
      for (let s = 0; s < NS; s++) { const a = arr[s]; if (a) a[g] = cur[p * NS + s] }
    }
    if (onProgress && (g & 511) === 511) onProgress(g + 1)
  }
  void tdList
  return res
}

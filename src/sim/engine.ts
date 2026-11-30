import type { Game, PlayerProfile, TeamProfile } from '../types'
import { Rng } from './rng'
import { F, FIRST_LEN, RACE_TO } from './consts'
import { VENUES } from '../data/venues'
import { summarize, type GameSeries, type PlayerSimSeries, type GameSummary } from './summary'

/**
 * Possession based NBA game simulator.
 *
 * One possession =
 *   steal turnover? -> other turnover? -> non shooting foul (no result) ->
 *   shot (block? -> foul? -> make/miss -> assist) or free throw trip ->
 *   rebound (offense keeps the ball or it flips).
 *
 * Game level randomness (team shooting form, pace, per player form and usage) is drawn once per game,
 * which is what gives realistic spread in totals and individual stat lines.
 * Player index convention in a game: home players are 0..H-1, away players are H..H+A-1.
 */

/**
 * Game level variance knobs. Tuned so that, for two even teams, the margin of victory has a standard deviation
 * near 13.5 and total points near 18, which is what closing lines look like in real NBA games.
 * Possession level outcomes alone give a margin sd near 17. Real games are tighter because trailing teams adjust and
 * leading teams coast, so a small pull back toward an even game is applied to shooting percentage.
 */
export const TUNING = {
  paceSd: 0.025,
  teamFormSd: 0.009,
  /** FG% points removed per point of lead (and added per point of deficit), capped at +-MARGIN_CAP points */
  marginRevert: 0.0006,
  marginCap: 25,
  /** FG% points removed per make above expectation, so a team cannot run hot for a whole game. Self calibrating. */
  makeRevert: 0.0055,
  makeCap: 8,
  /** Share of missed shots that end as team rebounds (dead ball, out of bounds): possession changes, no player is credited */
  teamRebRate: 0.10,
  /** Shot share goes with usage to this power. Above 1 means stars keep more of the ball than their raw rate gap suggests, which is how the real market prices them when a roster's rates add up to more than the team can supply. */
  usageGamma: 1.15,
  /** Home court: FG% added to the home team's shots and removed from the away team's. Worth about 2 points a game. */
  hca: 0.0045,
  /** FG% removed from a team playing the second night of a back to back (zero days of rest). Raised from 0.004 in round 2: better win Brier and margin error in both seasons. */
  b2b: 0.006,
  /** FG% added for a team with three or more days of rest */
  restBonus: 0.0015,
  /** Opening possession: extra usage exponent, because the first look of the game goes to the primary options */
  firstPossExtra: 0.35,
  /** Tip off: the team with the better rebounding big gets at most this much of an edge (probability points). It is close to a coin flip in real games. */
  tipEdge: 0.03,
  /** Shooting fouls drawn in the first six minutes of the game are scaled from this share up to normal. Real games open with few whistles. */
  earlyFoul: 0.4,
  /** Share of the season margin gap between the teams that is added on top of what the player rates imply (0 to 1) */
  netW: 0.5,
  /** Recent form: weight on (last 10 games margin minus season margin), applied like netW. 0 is off. Set by the form backtest. */
  formW: 0,
  /** FG% removed in the second half, so quarter by quarter scoring matches real games (defense tightens, fatigue, slower late possessions) */
  h2Fg: 0.015,
  /** Game to game spread in a player's minutes (log scale, one draw per player per game). Coaches' rotations, matchups and foul luck move real minutes by far more than the foul and blowout rules alone do. */
  minSd: 0.4,
  /** Share of minSd used when the draw is above the player's usual minutes. Real minutes are skewed: a starter loses minutes to foul trouble,
   * blowouts and knocks far more often than he plays far over his usual load. 1 is the old symmetric draw. */
  minUp: 1,
  /** Ceiling on a player's drawn regulation minutes target (0 is off). Real starters almost never play 44+ of 48 (0.75% of top-two player games), the uncapped draw gave 10% at 47+. */
  minCap: 0,
  /** Non shooting fouls per possession (reach ins, loose balls, off the ball). They change fouls and foul trouble only. */
  nsFoul: 0.085,
  /** Foul weight of a player on five fouls (four before the fourth quarter), relative to normal. Players in foul trouble avoid contact. */
  foulTrouble: 0.5,
  /** FG% added to both teams in games at Denver or Utah (about 4,300 and 4,200 feet). The backtest found totals there run about 6 points above the sim, in both seasons. */
  alt: 0.0135,
}

/**
 * Men's college basketball (league 'CBB'): the same possession engine with NCAA rules. 40 minutes in two 20 minute halves (the
 * engine still records four 10 minute segments so the per period tables keep their shape; possession and fouls carry across the
 * segment breaks inside a half), a 30 second shot clock, five fouls to foul out, and team fouls that reset each half with the bonus
 * (one and one) at the 7th and the double bonus at the 10th. Overtime carries the second half's team fouls, as in the rule book.
 * Knobs here were fit on 2025-26 games by scripts/cbb-backtest.ts.
 */
export const CBB_TUNING = {
  /** FG% home court, worth about 3 points a game in college */
  hca: 0.019,
  /** FG% per point of season margin gap (fewer possessions than the NBA, so a point costs more FG%) */
  netPt: 0.0033,
  netW: 1.5,
  /** Non shooting fouls per possession. NCAA teams commit about 17 to 18 fouls a game. */
  nsFoul: 0.12,
  /** Scales each player's shooting foul draw rate: his ESPN free throw rate includes bonus trips, which the engine now plays itself */
  foulDrawK: 0.85,
  bonus: 7,
  doubleBonus: 10,
  /** Garbage time: a lead this big with under 9 minutes left sends the starters to the bench more */
  garbage: 18,
  /** FG% added to both teams (negative removes). Total points level, set by the backtest. */
  eff: -0.032,
  /** Late game fouling: a team trailing by 1 to this many points in the last minute of regulation fouls on defense */
  lateFoulMax: 8,
  /** Game to game spread knobs for college (the NBA uses TUNING.paceSd, teamFormSd and the fixed 0.024 shooting and 0.14 usage draws).
   * College games swing more than the NBA ones: the Nov 2025 backtest had player outcomes landing outside the sim's 10 to 90 range 27% of the time against 20% ideal. */
  paceSd: 0.05,
  teamFormSd: 0.026,
  plFormSd: 0.036,
  usageSd: 0.26,
  /** Log scale spread of a player's minutes target, like TUNING.minSd (college rotations swing more) */
  minSd: 0.55,
}

/** Schedule inputs for one game. Days of rest: 0 means the team played yesterday. Undefined means unknown, treated as normal rest. */
export interface GameAdj { restHome?: number; restAway?: number; /** College: neutral site, no home court */ neutral?: boolean }

export { F, FIRST_LEN, RACE_TO }

export type GameEvent =
  | { k: 'poss'; t: number; per: number; team: 0 | 1; dur: number; hs: number; as: number }
  | { k: 'shot'; t: number; per: number; team: 0 | 1; a: number; three: boolean; made: boolean; pts: number; ast?: number; blk?: number; andOne: boolean; hs: number; as: number }
  | { k: 'ft'; t: number; per: number; team: 0 | 1; a: number; made: boolean; n: number; of: number; hs: number; as: number }
  | { k: 'reb'; t: number; per: number; team: 0 | 1; a: number; off: boolean; hs: number; as: number }
  | { k: 'tov'; t: number; per: number; team: 0 | 1; a: number; stl?: number; hs: number; as: number }
  | { k: 'foul'; t: number; per: number; team: 0 | 1; a: number; n: number; shooting: boolean; hs: number; as: number }
  | { k: 'lineup'; t: number; per: number; team: 0 | 1; ids: number[]; hs: number; as: number }
  | { k: 'end'; t: number; per: number; hs: number; as: number }

export interface SimContext {
  home: TeamProfile
  away: TeamProfile
  profiles: PlayerProfile[]
  teamOf: Uint8Array
  teamIdx: [number[], number[]]
  pace: number
  homeCount: number
  /** Minutes the substitution logic aims for. Starts at each profile's minutes, then is nudged so realized minutes match. */
  target: Float64Array
  /** Weight for who gets the assist. Starts at astPM, then is nudged so each player's realized assists follow his own rate. */
  astW: Float64Array
  /** FG% shift for team 0 (home) and team 1 (away): home court plus rest */
  shift: [number, number]
  /** Probability the home team wins the opening tip */
  tipHome: number
  /** NCAA rules (league 'CBB') */
  cbb: boolean
}

function restEffect(days: number | undefined): number {
  if (days === undefined) return 0
  return days <= 0 ? -TUNING.b2b : days >= 3 ? TUNING.restBonus : 0
}

/** FG% nudge from the gap in season margin. About 0.00225 of FG% per team is worth one point of margin, and netW says how much of the gap the sim does not already know. */
function netEdge(me: TeamProfile, other: TeamProfile): number {
  if (me.league === 'CBB') return CBB_TUNING.netW * CBB_TUNING.netPt * ((me.net ?? 0) - (other.net ?? 0))
  return TUNING.netW * 0.00225 * ((me.net ?? 0) - (other.net ?? 0)) + TUNING.formW * 0.00225 * ((me.form ?? 0) - (other.form ?? 0))
}

/** Best rebounder among the top rotation players, a rough stand in for the jump ball center (the data has no heights). */
function bigScore(t: TeamProfile): number {
  let best = 0
  for (const p of t.players.slice(0, 8)) best = Math.max(best, (p.orebPM + p.drebPM) * Math.min(p.minutes, 36))
  return best
}

export function buildContext(home: TeamProfile, away: TeamProfile, calibrate = true, adj: GameAdj = {}): SimContext {
  const profiles = [...home.players, ...away.players]
  const teamOf = new Uint8Array(profiles.length)
  const hi: number[] = [], ai: number[] = []
  profiles.forEach((_, i) => {
    if (i < home.players.length) { teamOf[i] = 0; hi.push(i) } else { teamOf[i] = 1; ai.push(i) }
  })
  const cbb = home.league === 'CBB'
  const hca = cbb ? (adj.neutral ? 0 : CBB_TUNING.hca) : TUNING.hca
  const ctx: SimContext = { home, away, profiles, teamOf, teamIdx: [hi, ai], pace: (home.pace + away.pace) / 2, homeCount: home.players.length, target: Float64Array.from(profiles, p => p.minutes), astW: Float64Array.from(profiles, p => p.astPM), shift: [hca + restEffect(adj.restHome) + netEdge(home, away) + (cbb ? CBB_TUNING.eff : 0), -hca + restEffect(adj.restAway) + netEdge(away, home) + (cbb ? CBB_TUNING.eff : 0)], tipHome: 0.5, cbb }
  if (!cbb && (VENUES[home.abbr]?.alt ?? 0) >= 4000) { ctx.shift[0] += TUNING.alt; ctx.shift[1] += TUNING.alt }
  const bh = bigScore(home), ba = bigScore(away)
  ctx.tipHome = 0.5 + (bh + ba > 0 ? Math.max(-TUNING.tipEdge, Math.min(TUNING.tipEdge, 0.25 * (bh - ba) / (bh + ba))) : 0)
  if (calibrate) calibrateMinutes(ctx)
  return ctx
}

/**
 * Foul trouble, blowouts and the substitution noise cost starters a couple of minutes, so a target of 35 would
 * realize about 33. A short pilot run nudges each target until the realized average matches the profile minutes.
 */
function calibrateMinutes(ctx: SimContext, games = 150, passes = 3): void {
  const n = ctx.profiles.length
  const rng = new Rng(7919)
  const st = newState(n)
  for (let pass = 0; pass < passes; pass++) {
    const tot = new Float64Array(n), ast = new Float64Array(n)
    for (let g = 0; g < games; g++) { playGame(ctx, rng, st); for (let i = 0; i < n; i++) { tot[i] += st.secs[i] / 60; ast[i] += st.ast[i] } }
    for (let i = 0; i < n; i++) {
      const real = tot[i] / games
      if (real > 1) ctx.target[i] = Math.min(ctx.cbb ? 39.5 : 46, Math.max(3, ctx.target[i] * Math.min(1.25, Math.max(0.8, ctx.profiles[i].minutes / real))))
    }
    // Assists: the shooter cannot pass to himself, so high usage playmakers lose assists. Re-weight toward each player's own rate,
    // keeping the team total where the engine puts it.
    for (const idx of ctx.teamIdx) {
      const realTeam = idx.reduce((a, i) => a + ast[i], 0) / games
      const wantRaw = idx.reduce((a, i) => a + ctx.profiles[i].astPM * (tot[i] / games), 0)
      if (realTeam <= 0 || wantRaw <= 0) continue
      for (const i of idx) {
        const real = ast[i] / games, want = ctx.profiles[i].astPM * (tot[i] / games) * (realTeam / wantRaw)
        if (real > 0.15 && want > 0.05) ctx.astW[i] *= Math.min(2.2, Math.max(0.5, Math.pow(want / real, 0.9)))
      }
    }
  }
}

export interface GameState {
  pts: Int16Array; reb: Int16Array; oreb: Int16Array; ast: Int16Array; stl: Int16Array; blk: Int16Array; tov: Int16Array
  fgm: Int16Array; fga: Int16Array; tpm: Int16Array; tpa: Int16Array; ftm: Int16Array; fta: Int16Array
  fouls: Int16Array; secs: Float64Array
  scores: [number, number]
  periods: number
  /** Player stats at the end of Q1 (suffix 1) and at halftime (suffix 2) */
  p1: Int16Array; r1: Int16Array; a1: Int16Array; p2: Int16Array; r2: Int16Array; a2: Int16Array
  /** Cumulative score at the end of periods 1 to 4, index 1 to 4 */
  cumH: Int16Array; cumA: Int16Array
  leadChanges: number
  maxLead: [number, number]
  /** First team to reach each RACE_TO threshold, -1 if none */
  race: Int8Array
  /** First events of the game, indexed by F */
  first: Int8Array
}
export function newState(n: number): GameState {
  const m = () => new Int16Array(n)
  return { pts: m(), reb: m(), oreb: m(), ast: m(), stl: m(), blk: m(), tov: m(), fgm: m(), fga: m(), tpm: m(), tpa: m(), ftm: m(), fta: m(), fouls: m(), secs: new Float64Array(n), scores: [0, 0], periods: 4, p1: m(), r1: m(), a1: m(), p2: m(), r2: m(), a2: m(), cumH: new Int16Array(5), cumA: new Int16Array(5), leadChanges: 0, maxLead: [0, 0], race: new Int8Array(3).fill(-1), first: new Int8Array(FIRST_LEN).fill(-1) }
}
function resetState(s: GameState) {
  for (const k of ['pts', 'reb', 'oreb', 'ast', 'stl', 'blk', 'tov', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'fouls'] as const) s[k].fill(0)
  s.secs.fill(0); s.scores[0] = 0; s.scores[1] = 0; s.periods = 4
  for (const k of ['p1', 'r1', 'a1', 'p2', 'r2', 'a2', 'cumH', 'cumA'] as const) s[k].fill(0)
  s.leadChanges = 0; s.maxLead[0] = 0; s.maxLead[1] = 0; s.race.fill(-1); s.first.fill(-1)
}

export function playGame(ctx: SimContext, rng: Rng, st: GameState, log?: GameEvent[]): void {
  resetState(st)
  const P = ctx.profiles
  const n = P.length
  const scores = st.scores

  // Game level randomness
  const cbb = ctx.cbb
  /** Regulation seconds, one regulation segment, shot clock, fouls to foul out */
  const G = cbb ? 2400 : 2880, SEG = cbb ? 600 : 720, SC = cbb ? 30 : 24, FO = cbb ? 5 : 6
  const teamFouls: [number, number] = [0, 0]
  const cbbG = ctx.cbb
  const paceF = 1 + (cbbG ? CBB_TUNING.paceSd : TUNING.paceSd) * rng.normal()
  const base = (G / (ctx.pace * paceF * 2)) * 1.1
  const tfSd = cbbG ? CBB_TUNING.teamFormSd : TUNING.teamFormSd, plSd = cbbG ? CBB_TUNING.plFormSd : 0.024, usSd = cbbG ? CBB_TUNING.usageSd : 0.14
  const teamForm = [tfSd * rng.normal() + 0.003, tfSd * rng.normal()]
  const plForm = new Float64Array(n)
  const usageW = new Float64Array(n)
  for (let i = 0; i < n; i++) { plForm[i] = plSd * rng.normal(); usageW[i] = Math.pow(P[i].usage, TUNING.usageGamma) * Math.exp(usSd * rng.normal()) }
  const defense = [ctx.away.defense, ctx.home.defense] // defense faced by team 0 and team 1
  const tgt = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const mSd = cbbG ? CBB_TUNING.minSd : TUNING.minSd
    if (mSd <= 0) { tgt[i] = ctx.target[i]; continue }
    const z = rng.normal()
    tgt[i] = ctx.target[i] * Math.exp(mSd * (z > 0 ? TUNING.minUp : 1) * z - 0.5 * mSd * mSd)
    if (TUNING.minCap > 0 && tgt[i] > TUNING.minCap) tgt[i] = TUNING.minCap
  }
  const streak = new Int16Array(n)
  const makeDev: [number, number] = [0, 0] // made shots minus the shots the model expected, per team
  const onCourt: [number[], number[]] = [[], []]

  let clock = 0, per = 1, periodEnd = SEG
  const tip: 0 | 1 = rng.next() < ctx.tipHome ? 0 : 1
  st.first[F.TIP] = tip
  let lastLeader = -1
  let firstPoss = true
  let offense: 0 | 1 = tip
  let nextSub = 120

  const ev = (e: GameEvent) => { if (log) log.push(e) }
  const pick = (idx: number[], w: (i: number) => number, skip = -1): number => {
    let sum = 0
    for (let k = 0; k < idx.length; k++) if (idx[k] !== skip) sum += w(idx[k])
    if (sum <= 0) return -1
    let r = rng.next() * sum
    for (let k = 0; k < idx.length; k++) {
      if (idx[k] === skip) continue
      r -= w(idx[k])
      if (r <= 0) return idx[k]
    }
    return idx[idx.length - 1]
  }

  const subTeam = (t: 0 | 1, first = false) => {
    const ids = ctx.teamIdx[t]
    const marg = scores[t] - scores[1 - t]
    const garbage = per === 4 && Math.abs(marg) >= (cbb ? CBB_TUNING.garbage : 20) && periodEnd - clock <= 540
    const scored: [number, number][] = ids.map(i => {
      const p = P[i]
      let sc = tgt[i] * Math.min(clock, G) / G - st.secs[i] / 60 + 1.3 * rng.normal()
      if (first || (clock < 150) || (per === 3 && clock - G / 2 < 150)) { if (p.starter) sc += 5 }
      if (per >= 5) sc += tgt[i] / 8
      if (garbage) sc += p.starter ? -12 : 4
      const f = st.fouls[i]
      if (f >= FO) sc = -1e9
      else if (f === FO - 1) sc -= 7
      else if (f === FO - 2 && per <= 3) sc -= 3.5
      else if (f === FO - 3 && per <= 2) sc -= 2.5
      return [sc, i] as [number, number]
    })
    scored.sort((a, b) => b[0] - a[0])
    const next = scored.slice(0, 5).map(x => x[1])
    const prev = onCourt[t]
    if (prev.length !== 5 || next.some(x => !prev.includes(x))) {
      onCourt[t] = next
      ev({ k: 'lineup', t: clock, per, team: t, ids: next.slice(), hs: scores[0], as: scores[1] })
    }
  }
  subTeam(0, true); subTeam(1, true)

  /** method: 0 two pointer, 1 three pointer, 2 free throw */
  const addPts = (o: 0 | 1, a: number, p: number, method: 0 | 1 | 2) => {
    st.pts[a] += p; scores[o] += p
    const f = st.first
    if (f[F.SCORER] < 0) { f[F.TEAM] = o; f[F.SCORER] = a; f[F.SCORER_TEAM] = o; f[F.SCORER_METHOD] = method }
    if (method < 2 && f[F.FG] < 0) { f[F.FG] = a; f[F.FG_TEAM] = o; f[F.FG_METHOD] = method }
    if (method === 1 && f[F.THREE] < 0) { f[F.THREE] = a; f[F.THREE_TEAM] = o }
    const h = scores[0], v = scores[1]
    const leader = h > v ? 0 : v > h ? 1 : -1
    if (leader >= 0) { if (lastLeader >= 0 && leader !== lastLeader) st.leadChanges++; lastLeader = leader }
    if (h - v > st.maxLead[0]) st.maxLead[0] = h - v
    if (v - h > st.maxLead[1]) st.maxLead[1] = v - h
    for (let k = 0; k < 3; k++) if (st.race[k] < 0 && scores[o] >= RACE_TO[k]) st.race[k] = o
  }

  const foulW = (i: number) => P[i].foulPM * (st.fouls[i] >= FO - 1 || (st.fouls[i] === FO - 2 && per <= 3) ? TUNING.foulTrouble : 1)

  /** Returns true if the offense keeps the ball (offensive rebound). */
  const possession = (o: 0 | 1, dur: number, opening: boolean): boolean => {
    const d = (1 - o) as 0 | 1
    const on = onCourt[o]
    // The defense can change inside the possession when a defender fouls out, so read it again after that substitution
    let dn = onCourt[d]
    for (let k = 0; k < 5; k++) { st.secs[on[k]] += dur; st.secs[dn[k]] += dur }
    const tEnd = clock + dur
    const dm = dur / 60
    const a = opening ? pick(on, i => usageW[i] * Math.pow(P[i].usage, TUNING.firstPossExtra)) : pick(on, i => usageW[i])
    const pa = P[a]

    // Steal turnover
    let sSum = 0
    for (let k = 0; k < 5; k++) sSum += P[dn[k]].stlPM
    if (rng.next() < 2 * sSum * dm * 1.25) {
      const b = pick(dn, i => P[i].stlPM)
      st.tov[a]++; st.stl[b]++
      streak[a] = 0
      ev({ k: 'tov', t: tEnd, per, team: o, a, stl: b, hs: scores[0], as: scores[1] })
      return false
    }
    if (rng.next() < pa.tov * 0.8) {
      st.tov[a]++
      ev({ k: 'tov', t: tEnd, per, team: o, a, hs: scores[0], as: scores[1] })
      return false
    }
    // Non shooting foul, no possession change. In college a team in the bonus sends the ball handler to the line instead.
    let lastMiss = false, bonusTrip = false
    // College late game: a team trailing by a few points in the last minute fouls on purpose
    const lateFoul = cbb && per === 4 && periodEnd - clock <= 60 && scores[d] < scores[o] && scores[o] - scores[d] <= CBB_TUNING.lateFoulMax
    if (lateFoul || rng.next() < (cbb ? CBB_TUNING.nsFoul : TUNING.nsFoul)) {
      const f = pick(dn, foulW)
      st.fouls[f]++
      if (cbb) teamFouls[d]++
      ev({ k: 'foul', t: tEnd - dur * 0.5, per, team: d, a: f, n: st.fouls[f], shooting: false, hs: scores[0], as: scores[1] })
      if (st.fouls[f] >= FO) { subTeam(d); dn = onCourt[d] }
      if (cbb && teamFouls[d] >= CBB_TUNING.bonus) {
        bonusTrip = true
        // Late fouls go to the best free throw shooter on the floor more often than not
        const shooter = lateFoul ? pick(on, i => Math.pow(P[i].ft, 6)) : a
        if (teamFouls[d] >= CBB_TUNING.doubleBonus) lastMiss = shootFts(o, shooter, 2, tEnd)
        else { lastMiss = shootFts(o, shooter, 1, tEnd); if (!lastMiss) lastMiss = shootFts(o, shooter, 1, tEnd) }
        if (!lastMiss) return false
      }
    }

    if (!bonusTrip) {
    const three = rng.next() < pa.threeRate
    let bSum = 0
    for (let k = 0; k < 5; k++) bSum += P[dn[k]].blkPM
    const pBlock = 2 * bSum * dm * 2.0 * (three ? 0.12 : 1)
    if (rng.next() < pBlock) {
      const b = pick(dn, i => P[i].blkPM)
      st.blk[b]++; st.fga[a]++; if (three) st.tpa[a]++
      streak[a] = 0
      ev({ k: 'shot', t: tEnd, per, team: o, a, three, made: false, pts: 0, blk: b, andOne: false, hs: scores[0], as: scores[1] })
      lastMiss = true
    } else {
      const earlyMult = clock < 360 ? TUNING.earlyFoul + (1 - TUNING.earlyFoul) * (clock / 360) : 1
      const foulP = (three ? pa.foulDraw * 0.12 : pa.foulDraw) * 1.3 * earlyMult * (cbb ? CBB_TUNING.foulDrawK : 1)
      const fouled = rng.next() < foulP
      let pm = (three ? pa.fg3 - 0.005 : pa.fg2 + 0.03) * defense[o] + ctx.shift[o] - (per >= 3 ? TUNING.h2Fg : 0) + teamForm[o] + plForm[a] + (streak[a] >= 3 ? 0.02 : 0) - TUNING.marginRevert * Math.max(-TUNING.marginCap, Math.min(TUNING.marginCap, scores[o] - scores[d])) - TUNING.makeRevert * Math.max(-TUNING.makeCap, Math.min(TUNING.makeCap, makeDev[o]))
      pm = Math.min(0.9, Math.max(0.05, pm))
      if (fouled) {
        const f = pick(dn, foulW)
        st.fouls[f]++
        if (cbb) teamFouls[d]++
        const made = rng.next() < pm * 0.2
        if (made) {
          st.fga[a]++; st.fgm[a]++
          if (three) { st.tpa[a]++; st.tpm[a]++ }
          const pts = three ? 3 : 2
          addPts(o, a, pts, three ? 1 : 0)
          const ast = rollAssist(o, a, three)
          ev({ k: 'shot', t: tEnd, per, team: o, a, three, made: true, pts, ast: ast < 0 ? undefined : ast, andOne: true, hs: scores[0], as: scores[1] })
          ev({ k: 'foul', t: tEnd, per, team: d, a: f, n: st.fouls[f], shooting: true, hs: scores[0], as: scores[1] })
          lastMiss = shootFts(o, a, 1, tEnd)
        } else {
          ev({ k: 'foul', t: tEnd, per, team: d, a: f, n: st.fouls[f], shooting: true, hs: scores[0], as: scores[1] })
          lastMiss = shootFts(o, a, three ? 3 : 2, tEnd)
        }
        if (st.fouls[f] >= FO) { subTeam(d); dn = onCourt[d] }
      } else {
        const made = rng.next() < pm
        makeDev[o] += (made ? 1 : 0) - pm
        st.fga[a]++; if (three) st.tpa[a]++
        if (made) {
          st.fgm[a]++; if (three) st.tpm[a]++
          streak[a]++
          const pts = three ? 3 : 2
          addPts(o, a, pts, three ? 1 : 0)
          const ast = rollAssist(o, a, three)
          ev({ k: 'shot', t: tEnd, per, team: o, a, three, made: true, pts, ast: ast < 0 ? undefined : ast, andOne: false, hs: scores[0], as: scores[1] })
          return false
        }
        streak[a] = 0
        ev({ k: 'shot', t: tEnd, per, team: o, a, three, made: false, pts: 0, andOne: false, hs: scores[0], as: scores[1] })
        lastMiss = true
      }
    }
    }
    if (!lastMiss) return false

    // Rebound
    let offOr = 0, defDr = 0
    for (let k = 0; k < 5; k++) { offOr += P[on[k]].orebPM; defDr += P[dn[k]].drebPM }
    offOr *= 1.15
    if (rng.next() < TUNING.teamRebRate) return rng.next() < offOr / (offOr + defDr)
    if (rng.next() < offOr / (offOr + defDr)) {
      const r = pick(on, i => P[i].orebPM)
      st.reb[r]++; st.oreb[r]++
      if (st.first[F.REB] < 0) { st.first[F.REB] = r; st.first[F.REB_TEAM] = o }
      ev({ k: 'reb', t: tEnd, per, team: o, a: r, off: true, hs: scores[0], as: scores[1] })
      return true
    }
    const r = pick(dn, i => P[i].drebPM)
    st.reb[r]++
    if (st.first[F.REB] < 0) { st.first[F.REB] = r; st.first[F.REB_TEAM] = d }
    ev({ k: 'reb', t: tEnd, per, team: d, a: r, off: false, hs: scores[0], as: scores[1] })
    return false
  }

  const rollAssist = (o: 0 | 1, a: number, three: boolean): number => {
    if (rng.next() >= P[a].assistedPct * (three ? 1.15 : 1.0)) return -1
    const s = pick(onCourt[o], i => ctx.astW[i], a)
    if (s >= 0) { st.ast[s]++; if (st.first[F.AST] < 0) { st.first[F.AST] = s; st.first[F.AST_TEAM] = o } }
    return s
  }

  /** Shoot n free throws. Returns true if the last one missed (live rebound). */
  const shootFts = (o: 0 | 1, a: number, cnt: number, t: number): boolean => {
    let miss = false
    for (let k = 1; k <= cnt; k++) {
      const made = rng.next() < P[a].ft
      st.fta[a]++
      if (st.first[F.FT] < 0) { st.first[F.FT] = a; st.first[F.FT_TEAM] = o }
      if (made) { st.ftm[a]++; addPts(o, a, 1, 2) }
      ev({ k: 'ft', t, per, team: o, a, made, n: k, of: cnt, hs: scores[0], as: scores[1] })
      miss = !made
    }
    return miss
  }

  let carry = false
  for (let guard = 0; guard < 2000; guard++) {
    if (clock >= periodEnd - 1e-9) {
      if (per <= 4) { st.cumH[per] = scores[0]; st.cumA[per] = scores[1] }
      if (per === 1) { st.p1.set(st.pts); st.r1.set(st.reb); st.a1.set(st.ast) }
      if (per === 2) { st.p2.set(st.pts); st.r2.set(st.reb); st.a2.set(st.ast) }
      if (per >= 4 && scores[0] !== scores[1]) break
      per++
      periodEnd += per <= 4 ? SEG : 300
      if (cbb && (per === 2 || per === 4)) {
        // A 10 minute mark inside a college half is not a break: the ball, the clock and the fouls carry on
      } else {
        offense = cbb ? (per === 3 ? ((1 - tip) as 0 | 1) : (rng.next() < 0.5 ? 0 : 1)) : per <= 4 ? ((per === 2 || per === 3) ? ((1 - tip) as 0 | 1) : tip) : (rng.next() < 0.5 ? 0 : 1)
        carry = false
        if (cbb && per === 3) { teamFouls[0] = 0; teamFouls[1] = 0 }
        subTeam(0); subTeam(1)
        nextSub = clock + 120
      }
    }
    if (clock >= nextSub) { subTeam(0); subTeam(1); nextSub += 120 }
    let dur = 4 + -Math.log(1 - rng.next()) * (base - 4)
    if (dur > SC) dur = SC
    if (carry) dur = Math.max(2.5, dur * 0.55)
    if (periodEnd - clock < 2.5) {
      // Too little time for a possession: run the clock out, still counting the seconds for the ten players on the floor
      const left = periodEnd - clock
      for (const t of [0, 1] as const) for (const i of onCourt[t]) st.secs[i] += left
      ev({ k: 'poss', t: clock, per, team: offense, dur: left, hs: scores[0], as: scores[1] })
      clock = periodEnd; continue
    }
    if (clock + dur > periodEnd) dur = periodEnd - clock
    ev({ k: 'poss', t: clock, per, team: offense, dur, hs: scores[0], as: scores[1] })
    const keep = possession(offense, dur, firstPoss)
    firstPoss = false
    clock += dur
    carry = keep
    if (!keep) offense = (1 - offense) as 0 | 1
  }
  st.periods = per
  ev({ k: 'end', t: clock, per, hs: scores[0], as: scores[1] })
}

// ---------------------------------------------------------------------------------------------

export interface SimResult {
  gameId: string
  n: number
  seed: number
  home: Int16Array
  away: Int16Array
  ot: Uint8Array
  players: Record<string, PlayerSimSeries>
  /** Player ids in profile order: home players first, then away */
  order: string[]
  g: GameSeries
  /** Compact tables for every market, built in the worker */
  summary: GameSummary
}

export function simulateMany(game: Game, home: TeamProfile, away: TeamProfile, n: number, seed: number, onProgress?: (done: number) => void, adj?: GameAdj): SimResult {
  const ctx = buildContext(home, away, true, adj ?? { restHome: game.restHome, restAway: game.restAway, neutral: game.neutral })
  const rng = new Rng(seed)
  const st = newState(ctx.profiles.length)
  const u8 = () => new Uint8Array(n)
  const mk = (): PlayerSimSeries => ({ pts: u8(), reb: u8(), ast: u8(), stl: u8(), blk: u8(), tpm: u8(), tov: u8(), pf: u8(), q1p: u8(), q1r: u8(), q1a: u8(), h1p: u8(), h1r: u8(), h1a: u8(), min: new Float32Array(n) })
  const series = ctx.profiles.map(mk)
  const hs = new Int16Array(n), as = new Int16Array(n), ot = new Uint8Array(n)
  const g: GameSeries = { q: new Int16Array(n * 10), leadChanges: new Uint8Array(n), maxLeadH: new Int16Array(n), maxLeadA: new Int16Array(n), race: new Int8Array(n * 3), first: new Int8Array(n * FIRST_LEN) }
  const c8 = (v: number) => (v > 255 ? 255 : v)
  for (let gi = 0; gi < n; gi++) {
    playGame(ctx, rng, st)
    hs[gi] = st.scores[0]; as[gi] = st.scores[1]; ot[gi] = st.periods - 4
    for (let i = 0; i < series.length; i++) {
      const s = series[i]
      s.pts[gi] = c8(st.pts[i]); s.reb[gi] = c8(st.reb[i]); s.ast[gi] = c8(st.ast[i]); s.stl[gi] = c8(st.stl[i])
      s.blk[gi] = c8(st.blk[i]); s.tpm[gi] = c8(st.tpm[i]); s.tov[gi] = c8(st.tov[i]); s.min[gi] = st.secs[i] / 60; s.pf[gi] = c8(st.fouls[i])
      s.q1p[gi] = c8(st.p1[i]); s.q1r[gi] = c8(st.r1[i]); s.q1a[gi] = c8(st.a1[i])
      s.h1p[gi] = c8(st.p2[i]); s.h1r[gi] = c8(st.r2[i]); s.h1a[gi] = c8(st.a2[i])
    }
    const o = gi * 10
    for (let k = 0; k < 4; k++) { g.q[o + k] = st.cumH[k + 1] - (k ? st.cumH[k] : 0); g.q[o + 5 + k] = st.cumA[k + 1] - (k ? st.cumA[k] : 0) }
    g.q[o + 4] = st.scores[0] - st.cumH[4]; g.q[o + 9] = st.scores[1] - st.cumA[4]
    g.leadChanges[gi] = Math.min(255, st.leadChanges); g.maxLeadH[gi] = st.maxLead[0]; g.maxLeadA[gi] = st.maxLead[1]
    for (let k = 0; k < 3; k++) g.race[gi * 3 + k] = st.race[k]
    g.first.set(st.first, gi * FIRST_LEN)
    if (onProgress && (gi + 1) % 1000 === 0) onProgress(gi + 1)
  }
  const players: Record<string, PlayerSimSeries> = {}
  const order = ctx.profiles.map(p => p.id)
  ctx.profiles.forEach((p, i) => { players[p.id] = series[i] })
  const summary = summarize({ n, teamOf: ctx.teamOf, ids: order, homeScore: hs, awayScore: as, ot, players: series, g, tipHome: ctx.tipHome })
  return { gameId: game.id, n, seed, home: hs, away: as, ot, players, order, g, summary }
}

export interface LoggedGame {
  ctx: SimContext
  events: GameEvent[]
  state: GameState
  seed: number
}
export function simulateLogged(home: TeamProfile, away: TeamProfile, seed: number, adj?: GameAdj): LoggedGame {
  const ctx = buildContext(home, away, true, adj)
  const st = newState(ctx.profiles.length)
  const events: GameEvent[] = []
  playGame(ctx, new Rng(seed), st, events)
  return { ctx, events, state: st, seed }
}

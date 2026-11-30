import { hoops, rules } from '../league'
import type { Availability, InjuryLevel, InjuryReport, PlayerProfile, TeamProfile, UnavailablePlayer } from '../types'
import { NBA_TEAMS, teamById, type NbaTeamInfo } from './nbaTeams'
import type { AthleteRow, Counts, GameLogRow, InjuryEntry, RosterEntry, TeamRow } from './espnParse'

/**
 * Turns ESPN season totals into the rate profiles the simulator reads.
 *
 * Blending. The current season is only a few games old, so every rate is a shrinkage blend of last season and this
 * season, weighted by minutes (or attempts for shooting). Last season is itself shrunk toward the league average first,
 * so a rookie or a player with a short sample does not carry extreme numbers forward.
 */

/** Tuning that maps ESPN box score rates onto the simulator's possession model. Fit with scripts/calibrate.spec.ts so a 12 team sample matches real ESPN team box scores within about 1 percent. */
export const CALIB = {
  /** Added to the shooting percentages before the engine adds its own offsets (+0.03 on twos, -0.005 on threes) */
  fg2Offset: -0.003,
  fg3Offset: 0.034,
  tovScale: 0.4,
  stlScale: 0.8,
  blkScale: 0.84,
  foulDrawScale: 1.72,
  astScale: 0.95,
  orebScale: 0.88,
  paceScale: 0.99,
  threeRateScale: 0.94,
}

/** Knobs the backtest tunes. Defaults are the tuned values. */
/** College overrides of PARAMS: rosters churn through transfers, so less of last season's team margin and defense carries over. */
/** College: priorScale shrinks thin samples toward a share of the league per minute scoring rates, not the full average. Bench and
 * new players in college score well below the minutes weighted league rate, and early in the season most rates are thin. Set by the backtest. */
export const CBB_PARAMS = { defenseKeep: 0.5, netPrevKeep: 0.55, netPriorGames: 12, priorScale: 0.75 }
const par = <K extends keyof typeof PARAMS>(k: K): number => (hoops() === 'CBB' && k in CBB_PARAMS ? CBB_PARAMS[k as keyof typeof CBB_PARAMS] : PARAMS[k])

export const PARAMS = {
  /** Share of last season and this season opponent eFG advantage that is carried into the matchup (0 = ignore team defense) */
  defenseKeep: 0.6,
  /** Weight on the last five games of minutes versus the season average */
  recentMinW: 0.3,
  /** Weight on the last five games of scoring per minute against the blended rate, applied to shot volume */
  recentForm: 0,
  /** Games of this season it takes for the season to count as much as last season when blending minutes */
  minutesPrior: 3,
  /** Games of last season's margin that stand behind the margin estimate, and how much of last season's margin is kept (rosters change) */
  netPriorGames: 25,
  netPrevKeep: 0.6,
}

/** Pseudo minutes of last season behind each rate when blending with the current season. */
const K_MIN = { usage: 250, reb: 250, ast: 250, stl: 800, blk: 800, pf: 600, tov: 500 }
/** Pseudo minutes of league average mixed into last season's own rate. Shot volume is a stable skill, so it gets little. */
const K_PRIOR: Record<string, number> = { fga: 40, fta: 40, fgm: 40, reb: 120, ast: 120 }
/** Pseudo attempts for shooting percentages: how much league average is mixed into each season. */
const K_LEAGUE = { fg2: 250, fg3: 400, ft: 150 }
/** Pseudo attempts of last season behind the current season. */
const K_ATT = { fg2: 300, fg3: 300, ft: 150, threeRate: 120 }

export type PosGroup = 'G' | 'F' | 'C'
export function posGroup(pos: string): PosGroup {
  const p = pos.toUpperCase()
  if (p === 'C' || p === 'FC' || p === 'CF') return 'C'
  if (p === 'F' || p === 'PF' || p === 'SF' || p === 'GF') return 'F'
  return 'G'
}

const OREB_SHARE: Record<PosGroup, number> = { G: 0.14, F: 0.23, C: 0.31 }

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const zero = (): Counts => ({ pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, ast: 0, tov: 0, reb: 0, stl: 0, blk: 0, pf: 0 })

interface LeagueRates { perMin: Record<PosGroup, Counts>; fg2: number; fg3: number; ft: number; threeRate: number; mins: number }

function leagueRates(rows: AthleteRow[], minCut = 150): LeagueRates {
  const by: Record<PosGroup, { c: Counts; min: number }> = { G: { c: zero(), min: 0 }, F: { c: zero(), min: 0 }, C: { c: zero(), min: 0 } }
  const all = zero()
  for (const r of rows) {
    if (r.min < minCut) continue
    const g = by[posGroup(r.pos)]
    g.min += r.min
    for (const k of Object.keys(g.c) as (keyof Counts)[]) { g.c[k] += r.c[k]; all[k] += r.c[k] }
  }
  const perMin = {} as Record<PosGroup, Counts>
  for (const g of ['G', 'F', 'C'] as PosGroup[]) {
    const c = zero()
    for (const k of Object.keys(c) as (keyof Counts)[]) c[k] = by[g].min > 0 ? by[g].c[k] / by[g].min : 0
    perMin[g] = c
  }
  const tpa = all.tpa || 1, fga = all.fga || 1
  return { perMin, fg2: (all.fgm - all.tpm) / Math.max(1, all.fga - all.tpa), fg3: all.tpm / tpa, ft: all.ftm / Math.max(1, all.fta), threeRate: tpa / fga, mins: by.G.min + by.F.min + by.C.min }
}

const shrink = (made: number, att: number, prior: number, k: number) => (made + k * prior) / (att + k)

export interface PlayerBlend {
  id: string
  name: string
  pos: string
  gpCur: number
  gpPrev: number
  /** Per game minutes after blending season and recent form */
  minutes: number
  rate: Record<'fga' | 'fta' | 'tov' | 'reb' | 'ast' | 'stl' | 'blk' | 'pf' | 'fgm', number> // per minute
  fg2: number; fg3: number; ft: number; threeRate: number
  /** Points per game blended, for display and sanity checks */
  ppg: number; rpg: number; apg: number
}

function blendRate(cur: number, curMin: number, prior: number, k: number): number {
  return (cur + k * prior) / (curMin + k)
}

export interface BuildInput {
  prev: AthleteRow[]
  cur: AthleteRow[]
  teamPrev: TeamRow[]
  teamCur: TeamRow[]
  rosters: Record<string, RosterEntry[]> // by ESPN team id
  injuries: Record<string, InjuryEntry[]> // by ESPN team id
  /** Newest first, by ESPN athlete id. Games from both seasons so early season form is not just 3 games. */
  recent: Record<string, GameLogRow[]>
  /** College: schedule adjusted margin ratings by ESPN team id (points per game over an average D1 team). They replace the raw margin. */
  ratings?: Record<string, number>
}

/**
 * College only: a roster player with no stats in either season (a freshman before his first game, or a player from outside D1).
 * He gets his position group's per minute rates, shooting a little below average, at bench minutes. The rotation logic then fits him in.
 */
export function priorBlend(r: RosterEntry, lp: LeagueRates, lc: LeagueRates, minutes = 9): PlayerBlend {
  const g = posGroup(r.pos)
  const pm = (k: keyof Counts) => (lp.perMin[g][k] + lc.perMin[g][k]) / (lc.perMin[g][k] > 0 ? 2 : 1)
  const fg2 = (lp.fg2 + lc.fg2) / 2 - 0.02, fg3 = (lp.fg3 + lc.fg3) / 2 - 0.015, ft = (lp.ft + lc.ft) / 2 - 0.02, threeRate = (lp.threeRate + lc.threeRate) / 2
  const rate = { fga: pm('fga') * 0.9, fta: pm('fta') * 0.9, fgm: pm('fgm') * 0.85, tov: pm('tov'), reb: pm('reb'), ast: pm('ast') * 0.9, stl: pm('stl'), blk: pm('blk'), pf: pm('pf') }
  return { id: r.id, name: r.name, pos: r.pos || 'G', gpCur: 0, gpPrev: 0, minutes, rate, fg2, fg3, ft, threeRate, ppg: (fg2 * rate.fga * (1 - threeRate) * 2 + fg3 * rate.fga * threeRate * 3 + ft * rate.fta) * minutes, rpg: rate.reb * minutes, apg: rate.ast * minutes }
}

/** Per game minutes this season that keep a player with under 40 total minutes (a rookie early in the season) */
export const MIN_ROOKIE_MPG = 10

export function blendPlayer(prev: AthleteRow | undefined, cur: AthleteRow | undefined, lp: LeagueRates, lc: LeagueRates, recent: GameLogRow[] | undefined, posHint: string): PlayerBlend | null {
  const base = cur ?? prev
  if (!base) return null
  const g = posGroup(posHint || base.pos)
  const gpC = cur?.gp ?? 0, gpP = prev?.gp ?? 0
  const minC = cur?.min ?? 0, minP = prev?.min ?? 0
  // Tiny samples are dropped, except a player already playing real minutes this season (a rookie after one or two games).
  // His rates still come mostly from the position prior, since K_MIN puts hundreds of league minutes behind each rate.
  if (minC + minP < 40 && !(gpC >= 1 && minC / gpC >= MIN_ROOKIE_MPG)) return null
  const cC = cur?.c ?? zero(), cP = prev?.c ?? zero()
  // League per minute prior blends both seasons equally. Position group matters for rebounds, blocks and assists.
  const lg = {} as Counts
  for (const k of Object.keys(zero()) as (keyof Counts)[]) lg[k] = (lp.perMin[g][k] + lc.perMin[g][k]) / (lc.perMin[g][k] > 0 ? 2 : 1)
  if (hoops() === 'CBB') for (const k of ['pts', 'fga', 'fgm', 'tpa', 'tpm', 'fta', 'ftm', 'ast'] as const) lg[k] *= CBB_PARAMS.priorScale
  const prevRate = (k: keyof Counts) => { const pm = K_PRIOR[k] ?? 300; return (cP[k] + pm * lg[k]) / (minP + pm) }
  const r = (k: keyof Counts, K: number) => blendRate(cC[k], minC, prevRate(k), K)
  const fga = r('fga', K_MIN.usage)
  const fta = r('fta', K_MIN.usage)
  const rate = {
    fga, fta,
    fgm: r('fgm', K_MIN.usage),
    tov: r('tov', K_MIN.tov), reb: r('reb', K_MIN.reb), ast: r('ast', K_MIN.ast), stl: r('stl', K_MIN.stl), blk: r('blk', K_MIN.blk), pf: r('pf', K_MIN.pf),
  }
  // Shooting. Last season is pulled toward the league first, then this season is added on top by attempts.
  const lgFg2 = (lp.fg2 + lc.fg2) / 2, lgFg3 = (lp.fg3 + lc.fg3) / 2, lgFt = (lp.ft + lc.ft) / 2, lgTr = (lp.threeRate + lc.threeRate) / 2
  const p2 = shrink(cP.fgm - cP.tpm, cP.fga - cP.tpa, lgFg2, K_LEAGUE.fg2)
  const p3 = shrink(cP.tpm, cP.tpa, lgFg3, K_LEAGUE.fg3)
  const pf = shrink(cP.ftm, cP.fta, lgFt, K_LEAGUE.ft)
  const ptr = shrink(cP.tpa, cP.fga, lgTr, 60)
  const fg2 = shrink(cC.fgm - cC.tpm, cC.fga - cC.tpa, p2, K_ATT.fg2)
  const fg3 = shrink(cC.tpm, cC.tpa, p3, K_ATT.fg3)
  const ft = shrink(cC.ftm, cC.fta, pf, K_ATT.ft)
  const threeRate = shrink(cC.tpa, cC.fga, ptr, K_ATT.threeRate)

  const mpgC = gpC > 0 ? minC / gpC : 0
  const mpgP = gpP > 0 ? minP / gpP : 0
  let minutes: number
  if (gpC > 0 && gpP > 0) { const w = gpC / (gpC + PARAMS.minutesPrior); minutes = w * mpgC + (1 - w) * mpgP }
  else minutes = gpC > 0 ? mpgC : mpgP
  // Recent form: last 5 games across both seasons, when the player has played at least 3 of them.
  const rec = (recent ?? []).filter(x => x.min > 0).slice(0, 5)
  if (rec.length >= 3) minutes = (1 - PARAMS.recentMinW) * minutes + PARAMS.recentMinW * (sum(rec.map(x => x.min)) / rec.length)
  if (rec.length >= 3 && PARAMS.recentForm > 0) {
    // Recent scoring per minute against the blended expectation nudges shot volume, capped at plus or minus 20 percent
    const recMin = sum(rec.map(x => x.min)), recPts = sum(rec.map(x => x.pts))
    const expPpm = fga > 0 ? (fg2 * (fga * (1 - threeRate)) * 2 + fg3 * fga * threeRate * 3 + ft * fta) : 0
    if (recMin > 20 && expPpm > 0.05) {
      const k = clamp(1 + PARAMS.recentForm * (recPts / recMin / expPpm - 1), 0.8, 1.2)
      rate.fga *= k; rate.fta *= k; rate.fgm *= k
    }
  }

  const perGame = (k: keyof Counts) => rate[k as keyof typeof rate] * minutes
  return {
    id: base.id, name: base.name, pos: posHint || base.pos, gpCur: gpC, gpPrev: gpP, minutes, rate, fg2, fg3, ft, threeRate,
    ppg: (fg2 * (fga * (1 - threeRate)) * 2 + fg3 * fga * threeRate * 3 + ft * fta) * minutes,
    rpg: perGame('reb'), apg: perGame('ast'),
  }
}

const poss = (c: Record<string, number>) => (c.fieldGoalsAttempted ?? 0) + 0.44 * (c.freeThrowsAttempted ?? 0) - (c.offensiveRebounds ?? 0) + (c.turnovers ?? 0)
const efg = (c: Record<string, number>) => ((c.fieldGoalsMade ?? 0) + 0.5 * (c.threePointFieldGoalsMade ?? 0)) / Math.max(1, c.fieldGoalsAttempted ?? 0)

export interface TeamBlend { net: number; pace: number; defense: number; orebRate: number; astRatio: number; ownPacePrev: number | null; ownPaceCur: number | null }

/** Pace is possessions per team per game by FGA + 0.44 FTA - OREB + TOV. Defense is opponent eFG against league eFG. */
export function blendTeam(id: string, teamPrev: TeamRow[], teamCur: TeamRow[]): TeamBlend {
  const tp = teamPrev.find(t => t.id === id), tc = teamCur.find(t => t.id === id)
  const lgEfg = (rows: TeamRow[]) => (rows.length ? sum(rows.map(t => efg(t.opp))) / rows.length : 0.54)
  const lgPace = (rows: TeamRow[]) => (rows.length ? sum(rows.map(t => poss(t.own) / Math.max(1, t.gp))) / rows.length : hoops() === 'CBB' ? 68 : 99)
  const pPrev = tp && tp.gp > 0 ? poss(tp.own) / tp.gp : null
  const pCur = tc && tc.gp > 0 ? poss(tc.own) / tc.gp : null
  const gp = tc?.gp ?? 0
  const lpPrev = lgPace(teamPrev), lpCur = teamCur.length ? lgPace(teamCur) : lpPrev
  // Pace is compared with the league average of the same season so a faster league does not read as faster teams.
  const rPrev = pPrev !== null ? pPrev / lpPrev : null
  const rCur = pCur !== null ? pCur / lpCur : null
  const wPace = gp / (gp + 20)
  const paceRatio = rPrev !== null && rCur !== null ? wPace * rCur + (1 - wPace) * rPrev : (rCur ?? rPrev ?? 1)
  const league = teamCur.length >= 20 && (tc?.gp ?? 0) >= 1 ? lpCur : lpPrev
  const pace = clampPace(paceRatio * league)

  const dPrev = tp ? efg(tp.opp) / lgEfg(teamPrev) : null
  const dCur = tc && tc.gp > 0 ? efg(tc.opp) / lgEfg(teamCur) : null
  const wDef = gp / (gp + 30)
  const dRaw = dPrev !== null && dCur !== null ? wDef * dCur + (1 - wDef) * dPrev : (dCur ?? dPrev ?? 1)
  // Team defense on shooting percentage is partly luck and partly roster change, so only 60% of it is kept.
  const defense = 1 + par('defenseKeep') * (dRaw - 1)

  const src = (tc && tc.gp >= 8 ? tc : tp) ?? tc
  const reb = (src?.own.rebounds ?? src?.own.totalRebounds ?? 0)
  const orebRate = src && reb > 0 ? (src.own.offensiveRebounds ?? 0) / reb : 0.23
  const astRatio = src && (src.own.fieldGoalsMade ?? 0) > 0 ? (src.own.assists ?? 0) / src.own.fieldGoalsMade : 0.6
  // Net margin: points per game over the league. Last season counts as a prior worth netPriorGames games.
  const pdPrev = tp && tp.gp > 0 ? (tp.own.pointsDifferential ?? 0) / tp.gp : 0
  const pdCurSum = tc && tc.gp > 0 ? (tc.own.pointsDifferential ?? 0) : 0
  const net = (pdCurSum + par('netPriorGames') * par('netPrevKeep') * pdPrev) / (gp + par('netPriorGames'))
  return { net, pace, defense, orebRate, astRatio, ownPacePrev: pPrev, ownPaceCur: pCur }
}
const clampPace = (p: number) => (hoops() === 'CBB' ? clamp(p, 58, 80) : clamp(p, 90, 108))

/**
 * Spread freed minutes over the players left, weighted toward people who already play a lot, with a cap per player.
 *
 * `out[i]` removes player i entirely. `caps[i]` (optional) holds player i at no more than that many minutes: the
 * difference is freed and goes to teammates exactly like an absence, and a capped player never takes extra minutes.
 */
export function redistributeMinutes(base: number[], out: boolean[], posGroups: PosGroup[], caps?: (number | null | undefined)[]): number[] {
  const n = base.length
  // A player held at a cap, or removed, neither receives minutes nor keeps the ones above the hold.
  const held = base.map((x, i) => { const c = caps?.[i]; return !out[i] && c != null && c < x ? Math.max(0, c) : null })
  const lock = base.map((_, i) => out[i] || held[i] !== null)
  const freedBy = base.map((x, i) => (out[i] ? x : held[i] !== null ? x - held[i]! : 0))
  const m = base.map((x, i) => (out[i] ? 0 : held[i] ?? x))
  const freed = sum(freedBy)
  const outGroups0 = new Set(posGroups.filter((_, i) => freedBy[i] > 0))
  // A backup at the same position as the missing player can take a much bigger role than a wing can.
  const cap = (i: number) => Math.min(rules().maxMin - 2, base[i] + (outGroups0.has(posGroups[i]) ? 10 : 6))
  let remaining = freed
  // Most of the freed minutes go to the same position group first, since a missing center is mostly replaced by another big.
  const outMin = (g: PosGroup) => sum(freedBy.filter((_, i) => posGroups[i] === g))
  for (const g of outGroups0) {
    let want = outMin(g) * 0.6
    for (let pass = 0; pass < 3 && want > 0.05; pass++) {
      const idx = m.map((x, i) => (!lock[i] && posGroups[i] === g && x >= 4 && x < cap(i) - 0.01 ? i : -1)).filter(i => i >= 0)
      const tw = sum(idx.map(i => Math.pow(m[i], 1.2)))
      if (tw <= 0) break
      let used = 0
      for (const i of idx) { const add = Math.min(want * (Math.pow(m[i], 1.2) / tw), cap(i) - m[i]); m[i] += add; used += add }
      want -= used; remaining -= used
      if (used < 1e-6) break
    }
  }
  for (let pass = 0; pass < 6 && remaining > 0.05; pass++) {
    // Teammates at the same position group pick up slightly more of the freed minutes.
    const outGroups = outGroups0
    const w = m.map((x, i) => (lock[i] || x < 4 || x >= cap(i) - 0.01 ? 0 : Math.pow(x, 1.2) * (outGroups.has(posGroups[i]) ? 2.5 : 1)))
    const tw = sum(w)
    if (tw <= 0) break
    let used = 0
    for (let i = 0; i < n; i++) {
      if (w[i] === 0) continue
      const add = Math.min(remaining * (w[i] / tw), cap(i) - m[i])
      m[i] += add; used += add
    }
    remaining -= used
    if (used < 1e-6) break
  }
  const TM = rules().teamMin, MX = rules().maxMin
  // Fit the rotation to the team's minutes (240 NBA, 200 college). When there are too many, trim players under 30 first so stars keep their role.
  const total0 = sum(m)
  if (total0 > TM + 0.05) {
    const star = m.map(x => x >= 30)
    const starSum = sum(m.filter((_, i) => star[i]))
    const benchSum = total0 - starSum
    const need = TM - starSum
    if (benchSum > 0 && need >= 0.65 * benchSum) { const k = need / benchSum; for (let i = 0; i < n; i++) if (!star[i]) m[i] *= k }
    else { const k = TM / total0; for (let i = 0; i < n; i++) m[i] *= k }
  } else if (total0 < TM - 0.05 && total0 > 0) {
    for (let pass = 0; pass < 8; pass++) {
      const total = sum(m)
      if (Math.abs(total - TM) < 0.05) break
      const free = m.map((x, i) => (!lock[i] && x > 0 && x < MX ? i : -1)).filter(i => i >= 0)
      const fs = sum(free.map(i => m[i]))
      if (fs <= 0) break
      const k = (TM - (total - fs)) / fs
      for (const i of free) m[i] = Math.min(MX, m[i] * k)
    }
  }
  return m
}

/** Same big or not rule the profile build uses: a high rebound rate marks a big even when ESPN lists a forward. */
export function playerGroup(p: Pick<PlayerProfile, 'pos' | 'orebPM' | 'drebPM'>): PosGroup {
  return (p.orebPM + p.drebPM) * 36 >= 9 ? 'C' : posGroup(p.pos)
}

/**
 * Rebuilds a team's rotation after the user forces availability. Out removes a player, a cap holds him at that many
 * minutes, and the freed minutes go to teammates through redistributeMinutes (weighted toward the same position group).
 * Team level rebound and assist shares are re-aimed at the team's real rates so the new rotation stays calibrated.
 * With no overrides on this team the same object comes back.
 */
export function applyAvailability(team: TeamProfile, ov: Record<string, Availability | undefined>): TeamProfile {
  const src = team.players
  if (!src.some(p => ov[p.id] && ov[p.id]!.mode !== 'in')) return team
  const out = src.map(p => ov[p.id]?.mode === 'out')
  const caps = src.map(p => { const o = ov[p.id]; return o?.mode === 'cap' ? o.cap : null })
  const mins = redistributeMinutes(src.map(p => p.minutes), out, src.map(playerGroup), caps)
  const heldAt = (i: number) => { const c = caps[i]; return c != null && c < src[i].minutes ? Math.max(0, c) : null }
  const kept = src.map((p, i) => ({ p, i, min: mins[i] })).filter(x => !out[x.i] && x.min >= MIN_BENCH).sort((a, b) => b.min - a.min)
  // Normalise to 240 without pushing anyone held at a cap above it.
  const heldSum = sum(kept.filter(x => heldAt(x.i) !== null).map(x => x.min))
  const freeSum = sum(kept.filter(x => heldAt(x.i) === null).map(x => x.min))
  const norm = freeSum > 0 ? (rules().teamMin - heldSum) / freeSum : 1
  const players: PlayerProfile[] = kept.map((x, idx) => {
    const h = heldAt(x.i)
    const minutes = h !== null ? x.min : Math.min(rules().maxMin, x.min * norm)
    return { ...x.p, minutes, starter: idx < 5, overrideCap: h !== null ? h : undefined, note: h !== null ? `Minutes capped at ${Math.round(h)} by you${x.p.note ? '. ' + x.p.note : ''}` : x.p.note }
  })
  if (team.teamTargets) {
    scaleTeamRebounds(players, team.teamTargets)
    scaleTeamAssists(players, team.teamTargets)
  }
  const added: UnavailablePlayer[] = src.filter((_, i) => out[i]).map(p => ({ id: p.id, name: p.name, status: 'Out', note: 'Marked out by you', source: 'override' as const }))
  return { ...team, players, unavailable: [...(team.unavailable ?? []), ...added] }
}

/**
 * Puts players the build or the live report ruled out back into the rotation because the user switched them In. Minutes come from the
 * same redistribution the build uses, run from the healthy rotation with only the remaining absences, so switching a starter back In
 * takes back roughly the minutes his teammates had picked up. Absent players use their reserve profile (last season's shrunk rates).
 */
export function forceIn(team: TeamProfile, ins: Set<string>): TeamProfile {
  if (!ins.size || !team.rotation) return team
  const playing = new Set(team.players.map(p => p.id))
  const extra = (team.reserve ?? []).filter(p => ins.has(p.id) && !team.rotation!.some(r => r.id === p.id))
  const rot = [...team.rotation, ...extra]
  if (!rot.some(p => ins.has(p.id) && !playing.has(p.id))) return team
  const ruledOut = new Set([...(team.unavailable ?? []).map(u => u.id), ...(team.injuries ?? []).filter(i => i.level === 'Out' || i.level === 'Doubtful').map(i => i.id)])
  const outFlags = rot.map(p => !ins.has(p.id) && (ruledOut.has(p.id) || extra.includes(p)))
  const baseMin = rot.map(p => p.baseMinutes ?? p.minutes)
  const mins = redistributeMinutes(baseMin, outFlags, rot.map(playerGroup))
  const active = rot.map((p, i) => ({ p, min: mins[i], i })).filter(x => !outFlags[x.i] && (x.min >= MIN_BENCH || ins.has(x.p.id))).sort((x, y) => y.min - x.min)
  const norm = rules().teamMin / Math.max(1, sum(active.map(x => x.min)))
  const cur = new Map(team.players.map(p => [p.id, p]))
  const rep = new Map((team.injuries ?? []).map(i => [i.id, i]))
  const players: PlayerProfile[] = active.map((x, idx) => {
    const was = cur.get(x.p.id)
    const forced = !was && ins.has(x.p.id)
    const r = rep.get(x.p.id)
    const note = forced ? `Switched In by you${r ? `. Injury report: ${r.level}` : '. No games this season'}` : was?.note ?? x.p.note
    return { ...x.p, ...(was ? { note: was.note, injuryStatus: was.injuryStatus } : { injuryStatus: undefined }), note, minutes: Math.min(rules().maxMin, x.min * norm), starter: idx < 5 }
  })
  if (team.teamTargets) { scaleTeamRebounds(players, team.teamTargets); scaleTeamAssists(players, team.teamTargets) }
  return { ...team, players, unavailable: (team.unavailable ?? []).filter(u => !ins.has(u.id)) }
}

/** The user's lineup for one team: In switches first, then Out switches and minute caps. */
export function applyUserLineup(team: TeamProfile, ov: Record<string, Availability | undefined>): TeamProfile {
  const ins = new Set(Object.entries(ov).filter(([, a]) => a?.mode === 'in').map(([id]) => id))
  return applyAvailability(forceIn(team, ins), ov)
}

/** Every player id a team's In/Out list can show: the rotation, the reserve, and anyone listed unavailable */
export function lineupIds(team: TeamProfile): string[] {
  return [...new Set([...team.players.map(p => p.id), ...(team.rotation ?? []).map(p => p.id), ...(team.reserve ?? []).map(p => p.id), ...(team.unavailable ?? []).map(u => u.id)])]
}

const LEVEL_LABEL: Record<InjuryEntry['level'], InjuryLevel> = { out: 'Out', doubtful: 'Doubtful', questionable: 'Questionable', probable: 'Probable' }
export function injuryReport(i: InjuryEntry, pos?: string): InjuryReport {
  return { id: i.athleteId, name: i.name, pos, level: LEVEL_LABEL[i.level], espnStatus: i.status, comment: i.comment, part: i.part, returnDate: i.returnDate, reported: i.reported }
}

export interface BuildResult {
  teams: TeamProfile[]
  warnings: string[]
  /** Rows used for sanity checks: blended per game averages by ESPN athlete id */
  blends: Record<string, PlayerBlend>
}

const MIN_BENCH = 3 // players below this many minutes are dropped from a rotation

export interface AssembleInput {
  /** The pre injury rotation: minutes and baseMinutes are the healthy targets */
  rotation: PlayerProfile[]
  /** Players who have not played this season while their team has, listed as unavailable */
  absent: UnavailablePlayer[]
  injuries: InjuryEntry[]
  /** Rotation players treated as not playing */
  outIds: Set<string>
  targets: { orebRate: number; astRatio: number }
  posOf?: (id: string) => string | undefined
}

/**
 * Rebuilds the rotation for one team from the healthy rotation plus a set of absent players. The daily build and the live
 * refresh in the browser both call this, so the two always agree on how minutes move when someone is out.
 */
export function assembleTeam(a: AssembleInput): { players: PlayerProfile[]; unavailable: UnavailablePlayer[]; injuries: InjuryReport[] } {
  const inj = new Map(a.injuries.map(i => [i.athleteId, i]))
  const rot = a.rotation
  const baseMin = rot.map(p => p.baseMinutes ?? p.minutes)
  const outFlags = rot.map(p => a.outIds.has(p.id))
  const mins = redistributeMinutes(baseMin, outFlags, rot.map(playerGroup))
  const unavailable: UnavailablePlayer[] = rot.filter((p, i) => outFlags[i] && baseMin[i] >= 8).map(p => {
    const i = inj.get(p.id)
    return { id: p.id, name: p.name, status: i ? (i.level === 'out' ? 'Out' : 'Doubtful') : 'Out', note: i?.comment || undefined }
  })
  for (const u of a.absent) if (!unavailable.some(x => x.id === u.id)) unavailable.push(u)
  const active = rot.map((p, i) => ({ p, min: mins[i], i })).filter(x => !outFlags[x.i] && x.min >= MIN_BENCH).sort((x, y) => y.min - x.min)
  const norm = rules().teamMin / Math.max(1, sum(active.map(x => x.min)))
  const players: PlayerProfile[] = active.map((x, idx) => withInjury({ ...x.p, minutes: Math.min(rules().maxMin, x.min * norm), starter: idx < 5 }, inj.get(x.p.id)))
  scaleTeamRebounds(players, a.targets)
  scaleTeamAssists(players, a.targets)
  const posById = new Map(rot.map(p => [p.id, p.pos]))
  return { players, unavailable, injuries: a.injuries.map(i => injuryReport(i, a.posOf?.(i.athleteId) ?? posById.get(i.athleteId))) }
}

/** Sets the note and questionable or probable flag a player carries from one injury entry. Call it on a rotation player, which is always healthy. */
export function withInjury(p: PlayerProfile, inj: InjuryEntry | undefined): PlayerProfile {
  if (!inj) return p
  return { ...p, note: `${inj.status}${inj.comment ? ': ' + inj.comment : ''}`, injuryStatus: inj.level === 'questionable' || inj.level === 'probable' ? inj.level : undefined }
}

export function buildTeamProfiles(input: BuildInput, teamIds: string[]): BuildResult {
  const warnings: string[] = []
  const lp = leagueRates(input.prev)
  // Early in a season almost nobody has 150 minutes yet, so every pooled minute counts and a thin sample falls back to last season
  const lcRaw = leagueRates(input.cur, 20)
  const lc = lcRaw.mins >= 3000 ? lcRaw : lp
  const prevBy = new Map(input.prev.map(r => [r.id, r]))
  const curBy = new Map(input.cur.map(r => [r.id, r]))
  const blends: Record<string, PlayerBlend> = {}
  const teams: TeamProfile[] = []

  for (const tid of teamIds) {
    const info = teamById(tid)
    if (!info) { warnings.push(`Unknown team id ${tid}`); continue }
    const roster = input.rosters[tid] ?? []
    if (!roster.length) { warnings.push(`No roster for ${info.abbr}`); continue }
    const inj = new Map((input.injuries[tid] ?? []).map(i => [i.athleteId, i]))
    const tb = blendTeam(tid, input.teamPrev, input.teamCur)

    const cands: { b: PlayerBlend; r: RosterEntry }[] = []
    for (const r of roster) {
      const b = blendPlayer(prevBy.get(r.id), curBy.get(r.id), lp, lc, input.recent[r.id], r.pos)
      if (b) { cands.push({ b, r }); blends[r.id] = b }
    }
    // College rosters turn over every year. A team with few players who have any D1 stats is filled from the roster with position priors.
    if (hoops() === 'CBB' && cands.length < 9) {
      for (const r of roster) {
        if (cands.length >= 9) break
        if (cands.some(c => c.r.id === r.id) || (r.status && r.status !== 'active')) continue
        const b = priorBlend(r, lp, lc)
        cands.push({ b, r }); blends[r.id] = b
      }
    }
    if (cands.length < 5) { warnings.push(`Only ${cands.length} players with stats for ${info.abbr}`); continue }
    // Players with no games this season while their team has played are treated as not available (injured or out of the rotation).
    const teamGp = input.teamCur.find(t => t.id === tid)?.gp ?? 0
    const notPlaying = teamGp >= 3 ? cands.filter(c => c.b.gpCur === 0) : []
    let pool = teamGp >= 3 ? cands.filter(c => c.b.gpCur > 0) : cands
    if (hoops() === 'CBB' && pool.length < 7) pool = cands
    if (pool.length < 5) { warnings.push(`Only ${pool.length} players with games this season for ${info.abbr}`); continue }
    // Rotation: the 11 players with the most minutes who average at least 8
    pool.sort((x, y) => y.b.minutes - x.b.minutes)
    const rot = pool.filter((c, i) => i < 11 && (c.b.minutes >= 8 || i < 8))

    const outIds = new Set(rot.filter(c => { const i = inj.get(c.r.id); return !!i && (i.level === 'out' || i.level === 'doubtful') }).map(c => c.r.id))
    // The whole pre injury rotation is kept on the team so the browser can rebuild it when the live injury report changes.
    const rotation: PlayerProfile[] = rot.map(c => profileFor(c.b, c.r, c.b.minutes, c.b.minutes, false, undefined, tb))
    // Rotation players who are out, plus players who have not played this season while the team has
    const absent: UnavailablePlayer[] = []
    for (const c of notPlaying) {
      const i = inj.get(c.r.id)
      if (c.b.minutes >= 15) absent.push({ id: c.r.id, name: c.b.name, status: i ? (i.level === 'out' ? 'Out' : 'Doubtful') : 'No games this season', note: i?.comment || undefined })
    }
    // Their profiles too (last season's shrunk rates at healthy minutes), so a user In switch has real numbers to play
    const reserve: PlayerProfile[] = notPlaying.filter(c => c.b.minutes >= 15).map(c => profileFor(c.b, c.r, c.b.minutes, c.b.minutes, false, inj.get(c.r.id), tb))
    const roster2 = new Map(roster.map(r => [r.id, r]))
    const asm = assembleTeam({ rotation, absent, injuries: (input.injuries[tid] ?? []), outIds, targets: tb, posOf: id => roster2.get(id)?.pos })
    const { players, unavailable, injuries: reports } = asm

    teams.push({
      id: info.abbr, league: hoops(), city: info.city, name: info.nick, abbr: info.abbr, color: info.color,
      pace: tb.pace * CALIB.paceScale, defense: tb.defense, players, unavailable, injuries: reports, rotation, absent, reserve,
      teamTargets: { orebRate: tb.orebRate, astRatio: tb.astRatio }, net: input.ratings?.[tid] ?? tb.net,
    })
  }
  return { teams, warnings, blends }
}

function profileFor(b: PlayerBlend, r: RosterEntry, minutes: number, baseMinutes: number, starter: boolean, inj: InjuryEntry | undefined, tb: TeamBlend): PlayerProfile {
  const eventsPM = b.rate.fga + 0.44 * b.rate.fta + b.rate.tov
  const gamesNote = b.gpCur === 0 ? 'No games this season, rates from last season' : b.gpPrev === 0 ? 'Rookie or new, current season rates only' : undefined
  let note = gamesNote
  if (inj) note = `${inj.status}${inj.comment ? ': ' + inj.comment : ''}`
  const astPerFg = b.rate.fgm > 0 ? b.rate.ast / b.rate.fgm : 0
  return {
    id: r.id, espnId: r.id, name: b.name, pos: b.pos || r.pos || 'G', number: r.jersey, starter, minutes, baseMinutes,
    usage: Math.max(0.5, eventsPM * 36),
    tov: clamp((b.rate.tov / Math.max(0.01, eventsPM)) * CALIB.tovScale / 0.8, 0.01, 0.35),
    threeRate: clamp(b.threeRate * CALIB.threeRateScale, 0, 0.85),
    fg2: clamp(b.fg2 + CALIB.fg2Offset, 0.3, 0.75),
    fg3: clamp(b.fg3 + CALIB.fg3Offset, 0.2, 0.5),
    ft: clamp(b.ft, 0.4, 0.95),
    foulDraw: clamp((b.rate.fta / Math.max(0.01, eventsPM)) / (2.0 * 1.3) * CALIB.foulDrawScale, 0.005, 0.3),
    assistedPct: clamp(0.85 - 0.22 * Math.min(2.5, astPerFg), 0.3, 0.9),
    astPM: b.rate.ast,
    orebPM: b.rate.reb * OREB_SHARE[posGroup(b.pos)],
    drebPM: b.rate.reb * (1 - OREB_SHARE[posGroup(b.pos)]),
    stlPM: b.rate.stl * CALIB.stlScale,
    blkPM: b.rate.blk * CALIB.blkScale,
    foulPM: b.rate.pf,
    gpCur: b.gpCur, gpPrev: b.gpPrev, injuryStatus: inj?.level === 'questionable' || inj?.level === 'probable' ? inj.level : undefined, note,
  }
}

/** Make the rotation's offensive rebound share match what the team really does, keeping each player's total rebound rate. */
function scaleTeamRebounds(players: PlayerProfile[], tb: Pick<TeamBlend, 'orebRate'>): void {
  const tot = sum(players.map(p => (p.orebPM + p.drebPM) * p.minutes))
  const off = sum(players.map(p => p.orebPM * p.minutes))
  if (tot <= 0 || off <= 0) return
  const s = clamp((tb.orebRate * CALIB.orebScale * tot) / off, 0.5, 1.6)
  for (const p of players) {
    const all = p.orebPM + p.drebPM
    p.orebPM = Math.min(all * 0.6, p.orebPM * s)
    p.drebPM = all - p.orebPM
  }
}

/** Make the share of made shots that are assisted match the team's real assists per made field goal. */
function scaleTeamAssists(players: PlayerProfile[], tb: Pick<TeamBlend, 'astRatio'>): void {
  const w = players.map(p => p.usage * p.minutes * (1 - p.threeRate * 0.2))
  const cur = sum(players.map((p, i) => p.assistedPct * w[i])) / Math.max(1e-9, sum(w))
  const target = clamp(tb.astRatio * CALIB.astScale, 0.4, 0.8)
  const k = target / Math.max(1e-9, cur)
  for (const p of players) p.assistedPct = clamp(p.assistedPct * k, 0.1, 0.92)
}

export { NBA_TEAMS }
export type { NbaTeamInfo }

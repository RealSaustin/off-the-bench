import type { NflLeague, NflPlayer, NflPos, TeamSim } from '../../src/nfl/types'
import type { DefTendency } from '../../src/nfl/types'
import type { NflRosterRow } from '../../src/nfl/bundle'
import { pickOffense } from '../../src/nfl/lineup'
import { isUnavailable } from '../../src/lib/status'
import { fitRatings, type RatedGame } from '../../src/data/ratings'
import { fitOffDef } from '../nfl/profiles'
import type { Depth } from './espn'
import type { CfbParsedGame, CfbPlayerBox, CfbTeamBox } from './box'
import { guessPos } from './box'

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))
const shrink = (raw: number, n: number, K: number) => 1 + (raw - 1) * (n / (n + K))
const logit = (p: number) => Math.log(p / (1 - p))

/** Last season keeps this share of its rating (roster turnover is much higher than the NFL). */
export const PRIOR_KEEP = 0.4
export const PRIOR_GAMES = 4
/** 2025 games in the efficiency fit get this weight relative to a 2026 game. */
export const PRIOR_W = 0.35

export function defaultTend(L: NflLeague): DefTendency {
  return {
    man: L.man, zone: Math.max(0.01, 1 - L.man),
    shells: { 'cover-3': 0.35, 'cover-1': 0.22, 'cover-2': 0.18, 'cover-4': 0.15, other: 0.1 },
    blitz: L.blitz, press: L.press, heavy: 0.2,
    n: 0, seasons: 'league default (no CFB charting)', proxy: L.sack, nProxy: 0,
  }
}

export type TeamCore = Omit<TeamSim, 'qb' | 'rbs' | 'rec' | 'k'>

export function neutralTeam(L: NflLeague, abbr: string): TeamCore {
  return { abbr, pace: 1, passLogit: 0, off: { comp: 1, yc: 1, int: 1, sack: 1, scram: 1, rush: 1, press: 1 }, def: { comp: 1, yc: 1, int: 1, sack: 1, scram: 1, rush: 1, press: 1 }, tend: defaultTend(L), games: 0 }
}

/** A generic FCS opponent: well below an average FBS team, used only when that team has no box scores in the data. */
export function weakFcsTeam(L: NflLeague, abbr: string): TeamCore {
  return {
    abbr, pace: 1, passLogit: 0,
    off: { comp: 0.88, yc: 0.82, int: 1.28, sack: 1.22, scram: 1, rush: 0.84, press: 1.15 },
    def: { comp: 1.12, yc: 1.18, int: 0.82, sack: 0.82, scram: 1, rush: 1.16, press: 0.9 },
    tend: defaultTend(L), games: 0,
  }
}

export interface CfbRatesMeas {
  comp: number; yc: number; int: number; sack: number; rush: number; ypp: number; ppg: number; snaps: number; passRate: number; games: number
}

export function measureLeague(boxes: CfbTeamBox[]): CfbRatesMeas {
  let cmp = 0, att = 0, pyd = 0, ints = 0, sacks = 0, ratt = 0, ryd = 0, plays = 0, yards = 0, pts = 0, n = 0, passPlays = 0
  for (const t of boxes) {
    cmp += t.passCmp; att += t.passAtt; pyd += t.passYds; ints += t.ints; sacks += t.sacks
    ratt += t.rushAtt; ryd += t.rushYds; plays += t.plays; yards += t.yards; pts += t.points; n++
    passPlays += t.passAtt + t.sacks
  }
  return {
    comp: att ? cmp / att : 0.59,
    yc: cmp ? pyd / cmp : 12.2,
    int: att ? ints / att : 0.028,
    sack: (att + sacks) ? sacks / (att + sacks) : 0.06,
    rush: ratt ? ryd / ratt : 4.3,
    ypp: plays ? yards / plays : 5.7,
    ppg: n ? pts / n : 28,
    snaps: n ? plays / n : 68,
    passRate: plays ? passPlays / plays : 0.52,
    games: n,
  }
}

function gameWeight(b: CfbTeamBox, asOfSeason: number): number {
  return b.season < asOfSeason ? PRIOR_W : 1
}

export function fitPointRatings(parsed: CfbParsedGame[], asOfSeason: number): { ratings: Record<string, number>; hca: number; games: Record<string, number> } {
  const priorG: RatedGame[] = []
  const curG: RatedGame[] = []
  for (const r of parsed) {
    const g = r.game
    if (g.hs === undefined || g.as === undefined) continue
    const row: RatedGame = { home: g.home.id, away: g.away.id, hs: g.hs, as: g.as, neutral: g.neutral }
    if (g.season < asOfSeason) priorG.push(row)
    else curG.push(row)
  }
  const prior = fitRatings(priorG, {}, 1, { cap: 35 })
  const shrunk = Object.fromEntries(Object.entries(prior.ratings).map(([k, v]) => [k, v * PRIOR_KEEP]))
  if (!curG.length) return { ratings: shrunk, hca: prior.hca, games: prior.games }
  return fitRatings(curG, shrunk, PRIOR_GAMES, { cap: 35, hca: prior.hca })
}

interface Adj {
  off: Record<string, number>
  def: Record<string, number>
}

function fitStat(boxes: CfbTeamBox[], asOfSeason: number, y: (t: CfbTeamBox) => number, den: (t: CfbTeamBox) => number, base: number, kappa: number): Adj {
  const obs = []
  const teams = new Set<string>()
  for (const t of boxes) {
    const d = den(t)
    if (d <= 0 || !base) continue
    teams.add(t.teamId); teams.add(t.oppId)
    obs.push({ o: t.teamId, d: t.oppId, y: y(t) / d / base, w: d * gameWeight(t, asOfSeason) })
  }
  return fitOffDef(obs, kappa, [...teams])
}

export interface PlayerAgg {
  id: string; name: string; pos: string; teamId: string
  passCmp: number; passAtt: number; passYds: number; passTd: number; ints: number
  rushAtt: number; rushYds: number; rushTd: number; rec: number; recYds: number; recTd: number; tgt: number
  gp: number; lastWeek: number
}

export function aggregatePlayers(parsed: CfbParsedGame[]): Map<string, PlayerAgg> {
  const by = new Map<string, PlayerAgg>()
  for (const r of parsed) {
    for (const p of r.players) {
      let a = by.get(p.playerId)
      if (!a) {
        a = { id: p.playerId, name: p.name, pos: p.pos, teamId: p.teamId, passCmp: 0, passAtt: 0, passYds: 0, passTd: 0, ints: 0, rushAtt: 0, rushYds: 0, rushTd: 0, rec: 0, recYds: 0, recTd: 0, tgt: 0, gp: 0, lastWeek: 0 }
        by.set(p.playerId, a)
      }
      if (p.name) a.name = p.name
      if (p.teamId) a.teamId = p.teamId
      a.passCmp += p.passCmp; a.passAtt += p.passAtt; a.passYds += p.passYds; a.passTd += p.passTd; a.ints += p.ints
      a.rushAtt += p.rushAtt; a.rushYds += p.rushYds; a.rushTd += p.rushTd
      a.rec += p.rec; a.recYds += p.recYds; a.recTd += p.recTd; a.tgt += p.tgt || p.rec
      a.gp++
      a.lastWeek = Math.max(a.lastWeek, p.season * 100 + p.week)
      const g = guessPos(p.pos || a.pos, p)
      if (g) a.pos = g
    }
  }
  return by
}

export function toNflPlayer(a: PlayerAgg, lg: CfbRatesMeas, teamPassAtt: number, teamRushAtt: number, teamRec: number): NflPlayer {
  const pos = (['QB', 'RB', 'WR', 'TE', 'K'].includes(a.pos) ? a.pos : (a.passAtt >= 15 ? 'QB' : a.rushAtt > a.rec ? 'RB' : 'WR')) as NflPos
  const qb = pos === 'QB'
  const tgtShare = teamRec > 0 ? (a.tgt || a.rec) / teamRec : 0
  const rushShare = teamRushAtt > 0 ? a.rushAtt / teamRushAtt : 0
  const compRaw = a.passAtt >= 8 && lg.comp ? (a.passCmp / a.passAtt) / lg.comp : 1
  const ycRaw = a.passCmp >= 5 && lg.yc ? (a.passYds / a.passCmp) / lg.yc : 1
  const intRaw = a.passAtt >= 8 && lg.int ? (a.ints / a.passAtt) / lg.int : 1
  const ypcRaw = a.rushAtt >= 8 && lg.rush ? (a.rushYds / a.rushAtt) / lg.rush : 1
  const catchRaw = (a.tgt || a.rec) >= 6 && a.tgt > 0 ? a.rec / a.tgt : 1
  const recYcRaw = a.rec >= 4 && lg.yc ? (a.recYds / a.rec) / (lg.yc * 0.85) : 1
  return {
    id: a.id, name: a.name, pos,
    tgt: qb ? 0 : tgtShare,
    rush: qb ? 0 : rushShare,
    rzTgt: qb ? 0 : tgtShare,
    glRush: qb ? 0 : rushShare,
    catchMult: +clamp(shrink(catchRaw, a.tgt || a.rec, 12), 0.7, 1.35).toFixed(4),
    ycMult: +clamp(shrink(qb ? ycRaw : recYcRaw, qb ? a.passCmp : a.rec, qb ? 20 : 12), 0.65, 1.45).toFixed(4),
    ypcMult: +clamp(shrink(ypcRaw, a.rushAtt, 15), 0.65, 1.45).toFixed(4),
    compMult: +clamp(shrink(compRaw, a.passAtt, 25), 0.7, 1.3).toFixed(4),
    intMult: +clamp(shrink(intRaw, a.passAtt, 30), 0.5, 2.0).toFixed(4),
    sackMult: 1,
    scramMult: 1,
    qbRush: qb && teamRushAtt > 0 ? a.rushAtt / teamRushAtt : qb ? 0.06 : undefined,
    fgMult: 1,
    gp: a.gp,
    nDb: a.passAtt,
    nTgt: a.tgt || a.rec,
    nCar: a.rushAtt,
  }
}

export interface BuiltProfiles {
  teams: Record<string, TeamCore>
  players: Record<string, NflPlayer & { team: string }>
  leagueRates: CfbRatesMeas
  ratings: Record<string, number>
  hca: number
  gp: Record<string, number>
}

export function buildProfiles(parsed: CfbParsedGame[], L: NflLeague, asOfSeason: number, fbsIds: Set<string>): BuiltProfiles {
  const boxes = parsed.flatMap(p => p.teams)
  const fbsBoxes = boxes.filter(t => fbsIds.has(t.teamId) && fbsIds.has(t.oppId))
  const lg = measureLeague(fbsBoxes.length ? fbsBoxes : boxes)
  const pts = fitPointRatings(parsed, asOfSeason)
  const F = {
    yc: fitStat(boxes, asOfSeason, t => t.passYds, t => t.passCmp, lg.yc, 180),
    comp: fitStat(boxes, asOfSeason, t => t.passCmp, t => t.passAtt, lg.comp, 220),
    int: fitStat(boxes, asOfSeason, t => t.ints, t => t.passAtt, lg.int || 0.028, 280),
    rush: fitStat(boxes, asOfSeason, t => t.rushYds, t => t.rushAtt, lg.rush, 180),
    ypp: fitStat(boxes, asOfSeason, t => t.yards, t => t.plays, lg.ypp, 220),
    sack: fitStat(boxes.filter(t => t.sacks > 0 || t.passAtt > 0), asOfSeason, t => t.sacks, t => t.passAtt + t.sacks, lg.sack || 0.06, 200),
  }
  const gp: Record<string, number> = {}
  const plays: Record<string, number> = {}
  const passPlays: Record<string, number> = {}
  const ptsFor: Record<string, number> = {}
  const ptsAgt: Record<string, number> = {}
  for (const t of boxes) {
    const w = gameWeight(t, asOfSeason)
    gp[t.teamId] = (gp[t.teamId] ?? 0) + w
    plays[t.teamId] = (plays[t.teamId] ?? 0) + t.plays * w
    passPlays[t.teamId] = (passPlays[t.teamId] ?? 0) + (t.passAtt + t.sacks) * w
    ptsFor[t.teamId] = (ptsFor[t.teamId] ?? 0) + t.points * w
    ptsAgt[t.teamId] = (ptsAgt[t.teamId] ?? 0) + t.oppPoints * w
  }
  const teams: Record<string, TeamCore> = {}
  const ids = new Set([...Object.keys(gp), ...Object.keys(pts.ratings)])
  for (const id of ids) {
    const n = gp[id] ?? 0
    const srs = pts.ratings[id] ?? 0
    const offSrs = n ? (ptsFor[id] / n) - lg.ppg : srs / 2
    const defSrs = n ? lg.ppg - (ptsAgt[id] / n) : srs / 2
    // Blend raw points scored/allowed with the schedule-adjusted rating so cupcakes do not pad the profile
    const offPts = 0.45 * offSrs + 0.55 * (srs / 2)
    const defPts = 0.45 * defSrs + 0.55 * (srs / 2)
    const qOff = clamp(1 + offPts / 35, 0.58, 1.75)
    const qDef = clamp(1 - defPts / 35, 0.58, 1.75)
    const k = 5
    const offYc = shrink(F.yc.off[id] ?? 1, n, k) * Math.sqrt(qOff)
    const offComp = shrink(F.comp.off[id] ?? 1, n, k) * Math.pow(qOff, 0.25)
    const offRush = shrink(F.rush.off[id] ?? 1, n, k) * Math.sqrt(qOff)
    const offInt = shrink(F.int.off[id] ?? 1, n, k + 3)
    const offSack = shrink(F.sack.off[id] ?? 1, n, k + 2)
    const defYc = shrink(F.yc.def[id] ?? 1, n, k) * Math.sqrt(qDef)
    const defComp = shrink(F.comp.def[id] ?? 1, n, k) * Math.pow(qDef, 0.25)
    const defRush = shrink(F.rush.def[id] ?? 1, n, k) * Math.sqrt(qDef)
    const defInt = shrink(F.int.def[id] ?? 1, n, k + 3)
    const defSack = shrink(F.sack.def[id] ?? 1, n, k + 2)
    const paceRaw = n && lg.snaps ? (plays[id] / n) / lg.snaps : 1
    const prRaw = plays[id] ? passPlays[id] / plays[id] : lg.passRate
    teams[id] = {
      abbr: id,
      pace: +clamp(shrink(paceRaw, n, 4), 0.82, 1.22).toFixed(4),
      passLogit: +(logit(clamp(prRaw, 0.28, 0.72)) - logit(clamp(lg.passRate, 0.28, 0.72))).toFixed(4),
      off: { comp: +clamp(offComp, 0.6, 1.5).toFixed(4), yc: +clamp(offYc, 0.55, 1.7).toFixed(4), int: +clamp(offInt, 0.5, 1.8).toFixed(4), sack: +clamp(offSack, 0.55, 1.7).toFixed(4), scram: 1, rush: +clamp(offRush, 0.55, 1.7).toFixed(4), press: +clamp(offSack, 0.55, 1.7).toFixed(4) },
      def: { comp: +clamp(defComp, 0.6, 1.5).toFixed(4), yc: +clamp(defYc, 0.55, 1.7).toFixed(4), int: +clamp(defInt, 0.5, 1.8).toFixed(4), sack: +clamp(defSack, 0.55, 1.7).toFixed(4), scram: 1, rush: +clamp(defRush, 0.55, 1.7).toFixed(4), press: +clamp(defSack, 0.55, 1.7).toFixed(4) },
      tend: defaultTend(L),
      games: Math.round(n * 10) / 10,
    }
  }
  const pagg = aggregatePlayers(parsed)
  const teamPass: Record<string, number> = {}, teamRush: Record<string, number> = {}, teamRec: Record<string, number> = {}
  for (const a of pagg.values()) {
    teamPass[a.teamId] = (teamPass[a.teamId] ?? 0) + a.passAtt
    teamRush[a.teamId] = (teamRush[a.teamId] ?? 0) + a.rushAtt
    teamRec[a.teamId] = (teamRec[a.teamId] ?? 0) + (a.tgt || a.rec)
  }
  const players: Record<string, NflPlayer & { team: string }> = {}
  for (const a of pagg.values()) {
    const p = toNflPlayer(a, lg, teamPass[a.teamId] || 1, teamRush[a.teamId] || 1, teamRec[a.teamId] || 1)
    players[a.id] = { ...p, team: a.teamId }
  }
  return { teams, players, leagueRates: lg, ratings: pts.ratings, hca: pts.hca, gp }
}

export function depthFromUsage(teamId: string, players: (NflPlayer & { team: string })[]): Depth {
  const mine = players.filter(p => p.team === teamId)
  const of = (pos: NflPos, key: 'nDb' | 'nCar' | 'nTgt') => mine.filter(p => p.pos === pos).sort((a, b) => (b[key] ?? 0) - (a[key] ?? 0)).map((p, i): NflRosterRow => ({ id: p.id, name: p.name, pos, status: p.status ?? 'Active', slot: `${pos.toLowerCase()}${i + 1}` }))
  return { qb: of('QB', 'nDb'), rb: of('RB', 'nCar'), wr: of('WR', 'nTgt'), te: of('TE', 'nTgt'), k: of('K', 'nTgt') }
}

export function mergeDepth(espn: Depth, usage: Depth): Depth {
  const prefer = (a: NflRosterRow[], b: NflRosterRow[]) => (a.length >= 1 ? a : b)
  return { qb: prefer(espn.qb, usage.qb), rb: prefer(espn.rb, usage.rb), wr: prefer(espn.wr, usage.wr), te: prefer(espn.te, usage.te), k: prefer(espn.k, usage.k) }
}

/** Align a player's position to the depth-chart slot so pickOffense does not discard a real profile as the wrong position. */
export function alignPos(players: Record<string, NflPlayer & { team: string }>, depth: Depth) {
  for (const rows of [depth.qb, depth.rb, depth.wr, depth.te, depth.k]) {
    for (const r of rows) {
      const p = players[r.id]
      if (p && p.pos !== r.pos && ['QB', 'RB', 'WR', 'TE', 'K'].includes(r.pos)) p.pos = r.pos as NflPos
    }
  }
}

export function assembleTeam(abbr: string, teamId: string, P: BuiltProfiles, L: NflLeague, depth: Depth, fbs: boolean): { sim: TeamSim; used: Set<string>; bench: NflPlayer[] } {
  const core = P.teams[teamId] ?? (fbs ? neutralTeam(L, abbr) : weakFcsTeam(L, abbr))
  core.abbr = abbr
  const byEspn = new Map<string, NflPlayer>()
  for (const p of Object.values(P.players)) if (p.team === teamId) byEspn.set(p.id, p)
  alignPos(P.players, depth)
  const rows = [...depth.qb, ...depth.rb, ...depth.wr, ...depth.te, ...depth.k]
  const o = pickOffense(rows, id => byEspn.get(id), abbr, r => isUnavailable(r, rows.filter(x => x.pos === r.pos)))
  const bench: NflPlayer[] = []
  for (const r of rows) {
    if (o.used.has(r.id)) continue
    const pr = byEspn.get(r.id)
    if (pr && !bench.some(x => x.id === pr.id)) bench.push({ ...pr, status: r.status === 'Active' ? undefined : r.status })
  }
  return { sim: { ...core, qb: o.qb, rbs: o.rbs, rec: o.rec, k: o.k }, used: o.used, bench }
}


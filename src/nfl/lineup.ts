/**
 * NFL lineups: the build's depth chart pick, shared by the data build and the browser, and the user's In/Out switches.
 *
 * The build picks each team's sim lineup from the ESPN depth chart (healthy players, in depth order): 1 QB, 2 RB, 4 WR, 2 TE, 1 K, each
 * with his own charted profile (shrunk toward the league) or a generic stand in. A user switch reruns the same pick with a different set
 * of players out, so the next man on the depth chart steps in with his own profile, and then the role totals are put back:
 * WR plus TE target share, RB carry share (and goal line and red zone shares) and each defensive group's snap share add up to the
 * same totals as the default lineup, so the missing player's share goes to the players left in proportion to their own.
 */
import type { NflRosterRow } from './bundle'
import type { DefPlayer, NflPlayer, NflPos, TeamSim } from './types'

import { announcedSits, isAnnouncedStarter, isOutStatus, ownCommentSaysSits } from '../lib/status'
export { OUT_STATUS, isOutStatus } from '../lib/status'

export type InOut = 'in' | 'out'
/** One game's switches: player id to forced In or Out. Absent means the ESPN default. */
export type GameLineup = Record<string, InOut>

/**
 * Replacement level for a player with no charted history (a practice squad call up, a third string QB, a fourth string back). Measured on nflverse
 * 2023-26: quarterbacks under 150 career dropbacks, backs under 100 carries, receivers under 60 targets (see pipeline/nfl/profiles.ts QB_REP).
 * These used to be league average (1), which rated an unknown backup QB like a median starter.
 */
export const REP = { qb: { comp: 0.914, yc: 0.889, int: 1.67, sack: 1.3 }, ypc: 0.87, catch: 0.955, yc: 0.92 }
export function genericPlayer(r: NflRosterRow, pos: NflPos, tgt: number, rush: number): NflPlayer {
  const qb = pos === 'QB', sk = pos === 'RB' || pos === 'WR' || pos === 'TE'
  return { id: r.id, name: r.name, pos, tgt, rush, rzTgt: tgt, glRush: rush, catchMult: sk ? REP.catch : 1, ycMult: qb ? REP.qb.yc : sk ? REP.yc : 1, ypcMult: sk ? REP.ypc : 1, compMult: qb ? REP.qb.comp : 1, intMult: qb ? REP.qb.int : 1, sackMult: qb ? REP.qb.sack : 1, scramMult: 1, qbRush: qb ? 0.04 : undefined, fgMult: 1, gp: 0, nDb: 0, nTgt: 0, nCar: 0, generic: true, status: r.status }
}

/** Slots per position and the shares a generic stand in gets by depth */
export const SLOTS: Record<NflPos, { n: number; tgt: number[]; rush: number[] }> = {
  QB: { n: 1, tgt: [0], rush: [0] },
  RB: { n: 2, tgt: [0.09, 0.04], rush: [0.6, 0.28] },
  WR: { n: 4, tgt: [0.22, 0.18, 0.13, 0.07], rush: [0] },
  TE: { n: 2, tgt: [0.17, 0.05], rush: [0] },
  K: { n: 1, tgt: [0], rush: [0] },
}
const POS: NflPos[] = ['QB', 'RB', 'WR', 'TE', 'K']

export interface Offense { qb: NflPlayer; rbs: NflPlayer[]; rec: NflPlayer[]; k: NflPlayer; used: Set<string> }

/**
 * The depth chart pick. `rows` is the team's depth chart (positions QB, RB, WR, TE, K in depth order), `profileOf` the charted profile
 * by ESPN id, `isOut` says who cannot play.
 */
export function pickOffense(rows: NflRosterRow[], profileOf: (id: string) => NflPlayer | undefined, nv: string, isOut: (r: NflRosterRow) => boolean): Offense {
  const used = new Set<string>()
  const by: Partial<Record<NflPos, NflPlayer[]>> = {}
  for (const pos of POS) {
    const { n, tgt, rush } = SLOTS[pos]
    const at = (a: number[], i: number) => a[Math.min(i, a.length - 1)]
    const out: NflPlayer[] = []
    let candidates = rows.filter(x => x.pos === pos && !isOut(x))
    if (pos === 'QB') {
      const announced = candidates.filter(r => isAnnouncedStarter(r.comment, r.name))
      if (announced.length) {
        const ids = new Set(announced.map(r => r.id))
        candidates = [...announced, ...candidates.filter(r => !ids.has(r.id))]
      }
    }
    for (const r of candidates) {
      if (out.length >= n) break
      const pr = profileOf(r.id)
      const i = out.length
      if (pr && pr.pos === pos) out.push({ ...pr, status: r.status === 'Active' ? undefined : r.status })
      else out.push(genericPlayer(r, pos, at(tgt, i), at(rush, i)))
      used.add(r.id)
    }
    while (out.length < n) { const r: NflRosterRow = { id: `${nv}-${pos}${out.length}`, name: `${pos} depth`, pos, status: 'Active', slot: '' }; out.push(genericPlayer(r, pos, at(tgt, out.length), at(rush, out.length))) }
    by[pos] = out
  }
  return { qb: by.QB![0], rbs: by.RB!, rec: [...by.WR!, ...by.TE!], k: by.K![0], used }
}

/** Scales a group's share so it adds up to `total` again, keeping each player's relative weight. Capped so a thin group cannot explode. */
export function rescale<T>(items: T[], get: (x: T) => number, set: (x: T, v: number) => T, total: number, maxScale = 3): T[] {
  const s = items.reduce((a, x) => a + get(x), 0)
  if (s <= 0 || total <= 0) return items
  const f = Math.min(maxScale, total / s)
  return items.map(x => set(x, +(get(x) * f).toFixed(4)))
}

/**
 * Water fill for snap shares: scales the free players of a group so the group adds up to `total`, no one above `cap`, the overflow
 * going to the others. Players in `fixed` keep their share (a defender the user just switched In plays his usual snaps).
 */
export function fillShares(sn: number[], total: number, fixed: boolean[], cap = 0.98): number[] {
  const out = sn.slice()
  const fixedSum = out.reduce((a, x, i) => a + (fixed[i] ? x : 0), 0)
  let target = Math.max(0, total - fixedSum)
  const free = new Set(out.map((_, i) => i).filter(i => !fixed[i]))
  for (let pass = 0; pass < 8 && free.size; pass++) {
    const s = [...free].reduce((a, i) => a + out[i], 0)
    if (s <= 0) break
    const f = target / s
    let over = false
    for (const i of [...free]) {
      const v = out[i] * f
      if (v > cap) { out[i] = cap; free.delete(i); target -= cap; over = true }
    }
    if (!over) { for (const i of free) out[i] = +(out[i] * f).toFixed(4); break }
  }
  return out
}

export interface TeamBench {
  /** Charted profiles of depth chart players who are not in the default lineup (backups, and players ruled out) */
  off: NflPlayer[]
  /** Defenders ruled out at build time, with their usual snap share, so they can be switched back In */
  def: DefPlayer[]
}

/** Every player a team's In/Out list can switch */
export function switchableIds(sim: TeamSim, rows: NflRosterRow[], bench?: TeamBench): string[] {
  return [...new Set([...rows.map(r => r.id), ...(sim.dp ?? []).map(d => d.id), ...(bench?.def ?? []).map(d => d.id)])]
}

/** True when the player is in the default (ESPN report) lineup */
export function defaultIn(id: string, sim: TeamSim, rows: NflRosterRow[]): boolean {
  const r = rows.find(x => x.id === id)
  if (r) return !isOutStatus(r.status) && !announcedSits(rows.filter(x => x.pos === r.pos).map(x => ({ ...x, team: sim.abbr }))).has(id)
  return !!sim.dp?.some(d => d.id === id)
}

/**
 * Applies the user's switches to one team. With no switch touching this team the default sim comes back unchanged (same object).
 * Offense: the depth chart pick again with the new set of players out, then target, carry, red zone and goal line totals by role put back.
 * Defense: switched out defenders leave, switched in ones join at their usual snap share, and each group's snap total is put back.
 */
export function applyTeamLineup(sim: TeamSim, rows: NflRosterRow[], bench: TeamBench | undefined, ov: GameLineup): TeamSim {
  const ids = switchableIds(sim, rows, bench)
  const mine = ids.filter(id => ov[id])
  if (!mine.length) return sim
  const isOut = (r: NflRosterRow) => ov[r.id] === 'out' || ((isOutStatus(r.status) || ownCommentSaysSits(r.comment, r.name)) && ov[r.id] !== 'in')
  let out: TeamSim = sim
  if (rows.some(r => ov[r.id])) {
    const prof = new Map<string, NflPlayer>()
    for (const p of [...(bench?.off ?? []), sim.qb, ...sim.rbs, ...sim.rec, sim.k]) prof.set(p.id, p)
    const o = pickOffense(rows, id => prof.get(id), sim.abbr, isOut)
    const sumOf = (a: NflPlayer[], k: 'tgt' | 'rzTgt' | 'rush' | 'glRush') => a.reduce((t, p) => t + p[k], 0)
    let rec = o.rec, rbs = o.rbs
    for (const k of ['tgt', 'rzTgt'] as const) rec = rescale(rec, p => p[k], (p, v) => ({ ...p, [k]: v }), sumOf(sim.rec, k))
    for (const k of ['rush', 'glRush', 'tgt', 'rzTgt'] as const) rbs = rescale(rbs, p => p[k], (p, v) => ({ ...p, [k]: v }), sumOf(sim.rbs, k))
    out = { ...out, qb: o.qb, rbs, rec, k: o.k }
  }
  const dp0 = sim.dp
  if (dp0 && (dp0.some(d => ov[d.id] === 'out') || bench?.def.some(d => ov[d.id] === 'in'))) {
    const added = (bench?.def ?? []).filter(d => ov[d.id] === 'in' && !dp0.some(x => x.id === d.id))
    const addedIds = new Set(added.map(d => d.id))
    let dp = [...dp0.filter(d => ov[d.id] !== 'out'), ...added.map(d => ({ ...d }))]
    for (const g of ['DL', 'LB', 'CB', 'S'] as const) {
      const idx = dp.map((d, i) => (d.g === g ? i : -1)).filter(i => i >= 0)
      if (!idx.length) continue
      const total = dp0.filter(d => d.g === g).reduce((t, d) => t + d.sn, 0)
      const filled = fillShares(idx.map(i => dp[i].sn), total, idx.map(i => addedIds.has(dp[i].id)))
      dp = dp.map((d, i) => { const j = idx.indexOf(i); return j >= 0 ? { ...d, sn: filled[j] } : d })
    }
    out = { ...out, dp: dp.sort((a, b) => b.sn - a.sn) }
  }
  return out
}

/** URL form: gameId_123o.456i~gameId2_789o */
export function encodeLineups(all: Record<string, GameLineup>): string {
  return Object.entries(all).filter(([, l]) => Object.keys(l).length).map(([g, l]) => `${g}_${Object.entries(l).map(([id, v]) => `${id}${v === 'in' ? 'i' : 'o'}`).sort().join('.')}`).join('~')
}
export function decodeLineups(v: string | null): Record<string, GameLineup> {
  const out: Record<string, GameLineup> = {}
  for (const part of (v ?? '').split('~')) {
    const [g, list] = part.split('_')
    if (!g || !list || !/^\d+$/.test(g)) continue
    const l: GameLineup = {}
    for (const x of list.split('.')) { const m = /^([\w-]+?)(i|o)$/.exec(x); if (m) l[m[1]] = m[2] === 'i' ? 'in' : 'out' }
    if (Object.keys(l).length) out[g] = l
  }
  return out
}

import type { Step } from './replay'
import { DR, type DefGroup, type DefPlayer, type NflPlayer, type TeamSim } from './types'

/**
 * Where the flat markers stand and run during one step. The engine logs who ran, threw and caught, the yards gained and the result. It does not
 * simulate routes or blockers, so the movement here is a fixed picture of that result: the ball and the named players go where the log says,
 * everyone else follows a generic formation. Field units are yards (see Field.tsx).
 */
export const MID = 26.65
export interface Frame {
  /** 11 offense then 11 defense (kickoff: receiving team then kicking team) */
  x: number[]
  y: number[]
  bx: number; by: number; bz: number
  /** index 0..21 of the marker carrying the ball, or -1 */
  carrier: number
  /** penalty flag x, or -1 */
  flag: number
}
export const newFrame = (): Frame => ({ x: new Array(22).fill(50), y: new Array(22).fill(MID), bx: 50, by: MID, bz: 0, carrier: -1, flag: -1 })

/** Marker slots: 0 QB, 1 RB, 2 TE, 3 WR1, 4 WR2, 5 WR3, 6 to 10 line */
export interface Roster { names: string[]; nums: (number | undefined)[]; byName: Map<string, number>; numOf: Map<string, number> }
export function rosterOf(t: TeamSim): Roster {
  const wr = t.rec.filter(r => r.pos === 'WR').sort((a, b) => b.tgt - a.tgt)
  const te = t.rec.filter(r => r.pos === 'TE').sort((a, b) => b.tgt - a.tgt)
  const rest = t.rec.filter(r => r.pos !== 'WR' && r.pos !== 'TE' && r !== t.rbs[0])
  const slots: (NflPlayer | undefined)[] = [t.qb, t.rbs[0] ?? rest[0], te[0] ?? wr[3], wr[0], wr[1], wr[2] ?? rest[0]]
  const byName = new Map<string, number>()
  slots.forEach((p, i) => { if (p && !byName.has(p.name)) byName.set(p.name, i) })
  const pos = new Map<string, string>()
  for (const p of [t.qb, ...t.rbs, ...t.rec, t.k]) pos.set(p.name, p.pos)
  for (const [n, ps] of pos) if (!byName.has(n)) byName.set(n, ps === 'RB' ? 1 : ps === 'TE' ? 2 : ps === 'QB' ? 0 : 5)
  const numOf = new Map<string, number>()
  for (const p of [t.qb, ...t.rbs, ...t.rec, t.k]) if (p.number !== undefined) numOf.set(p.name, p.number)
  return { names: slots.map(p => p?.name ?? ''), nums: slots.map(p => p?.number), byName, numOf }
}
/**
 * The 11 defenders on the field, matched to the DEF formation slots by position: 0 to 3 line (edge, tackle, tackle, edge), 4 to 6 linebackers,
 * 7 and 8 corners, 9 and 10 safeties. They are the healthy defenders with the biggest expected snap share. A team with no defender data gets an
 * empty roster and its markers stay unnumbered.
 */
export interface DefRoster { has: boolean; names: string[]; nums: (number | undefined)[]; byName: Map<string, number>; numOf: Map<string, number>; posOf: Map<string, DefGroup>; slots: Record<DefGroup, number[]> }
export const DEF_SLOTS: Record<DefGroup, number[]> = { DL: [0, 1, 2, 3], LB: [4, 5, 6], CB: [7, 8], S: [9, 10] }
const isEdge = (d: DefPlayer) => d.p2 === 'DE' || (d.g === 'LB' && d.r[DR.sack] >= 0.012)
export function defRosterOf(t: TeamSim): DefRoster {
  const dp = t.dp ?? []
  const names = new Array<string>(11).fill('')
  const nums = new Array<number | undefined>(11).fill(undefined)
  const byName = new Map<string, number>(), numOf = new Map<string, number>(), posOf = new Map<string, DefGroup>()
  for (const d of dp) { posOf.set(d.name, d.g); if (d.number !== undefined) numOf.set(d.name, d.number) }
  const out: DefRoster = { has: dp.length >= 11, names, nums, byName, numOf, posOf, slots: DEF_SLOTS }
  if (!out.has) return out
  const used = new Set<string>()
  const take = (pool: DefPlayer[], n: number) => pool.filter(d => !used.has(d.id)).sort((a, b) => b.sn - a.sn).slice(0, n)
  const put = (slot: number, d: DefPlayer | undefined) => { if (!d) return; used.add(d.id); names[slot] = d.name; nums[slot] = d.number; if (!byName.has(d.name)) byName.set(d.name, slot) }
  const front = take(dp.filter(d => d.g === 'DL' || isEdge(d)), 4)
  front.forEach(d => used.add(d.id))
  const byRush = [...front].sort((a, b) => b.r[DR.sack] - a.r[DR.sack])
  const edges = byRush.slice(0, 2), inner = byRush.slice(2).sort((a, b) => b.sn - a.sn)
  used.clear()
  put(0, edges[0]); put(1, inner[0]); put(2, inner[1]); put(3, edges[1])
  const lb = take(dp.filter(d => d.g === 'LB'), 3)
  put(5, lb[0]); put(4, lb[1]); put(6, lb[2])
  const cb = take(dp.filter(d => d.g === 'CB'), 2); put(7, cb[0]); put(8, cb[1])
  const sf = take(dp.filter(d => d.g === 'S'), 2); put(9, sf[0]); put(10, sf[1])
  // a thin group: fill the gaps with the next best defender anywhere
  for (let i = 0; i < 11; i++) if (!names[i]) put(i, take(dp, 1)[0])
  return out
}
/** Marker slot for a credited defender. Players outside the starting 11 take over the last slot of their position group for that snap. */
export function defSlotFor(r: DefRoster, name: string, taken: Set<number>): number {
  const have = r.byName.get(name)
  if (have !== undefined) return have
  const g = r.posOf.get(name) ?? 'LB'
  const opts = [...DEF_SLOTS[g]].reverse()
  const slot = opts.find(i => !taken.has(i)) ?? opts[0]
  return slot
}

export const slotOf = (r: Roster, name: string | undefined, fallback: number) => (name ? r.byName.get(name) ?? fallback : fallback)

const sm = (a: number, b: number, p: number) => { const t = p <= a ? 0 : p >= b ? 1 : (p - a) / (b - a); return t * t * (3 - 2 * t) }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const hashOf = (i: number) => ((i * 2654435761) >>> 0) / 4294967296

/** Pre snap spots as [yards behind the line, yards across from the middle] */
const OFF: [number, number][] = [[-4.4, 0], [-6.6, 2.6], [-1.3, 8.6], [-0.9, -21], [-0.9, 20], [-1.3, -12.5], [-1.3, -5.8], [-1.3, -2.9], [-1.3, 0], [-1.3, 2.9], [-1.3, 5.8]]
const DEF: [number, number][] = [[1.9, -4.4], [1.9, -1.5], [1.9, 1.5], [1.9, 4.4], [4.6, -6.5], [4.6, 0], [4.6, 6.5], [5.6, -21], [5.6, 20], [12.5, -8], [12.5, 8]]
/** How hard each defender pursues the ball */
const PURSUE = [0.55, 0.55, 0.55, 0.55, 0.85, 0.85, 0.85, 0.7, 0.7, 0.9, 0.9]
const cl = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)

export function choreo(s: Step, p: number, ro: Roster, out: Frame): Frame {
  layout(s, p, ro, out)
  for (let i = 0; i < 22; i++) { out.x[i] = cl(out.x[i], -9.2, 109.2); out.y[i] = cl(out.y[i], 1.2, 52.1) }
  return out
}

function layout(s: Step, p: number, ro: Roster, out: Frame): Frame {
  const D = s.dir, L = s.x0, E = s.x1
  const x = out.x, y = out.y
  out.carrier = -1; out.flag = -1; out.bz = 0
  const ox = (i: number) => L + D * OFF[i][0]
  const oy = (i: number) => MID + OFF[i][1]
  const dx = (i: number) => L + D * DEF[i][0]
  const dy = (i: number) => MID + DEF[i][1]
  const set = (i: number, px: number, py: number) => { x[i] = px; y[i] = py }

  if (s.kind === 'kick') {
    // receiving team (0..10) sets up around the landing spot, kicking team (11..21) runs down from the kick spot
    const K = L
    for (let i = 0; i < 11; i++) {
      const row = i % 4
      set(i, E - D * (3 + row * 3.6) + D * 1.4 * sm(0.3, 0.9, p), 4 + (i + 0.5) * (45 / 11))
      set(11 + i, lerp(K, E + D * 5, sm(0.2, 0.9, p) * (0.6 + 0.4 * hashOf(i))), 3 + (i + 0.5) * (47 / 11))
    }
    set(3, E - D * 1.5 + D * 2 * sm(0.66, 1, p), MID + 3)
    const t = sm(0.16, 0.62, p)
    out.bx = p < 0.16 ? K : lerp(K, E, t)
    out.by = MID
    out.bz = 13 * Math.sin(Math.PI * t)
    if (p >= 0.62) { out.carrier = 3; out.bx = x[3]; out.by = y[3]; out.bz = 0 }
    return out
  }

  const kind = s.kind
  const who = slotOf(ro, s.who, kind === 'run' ? 1 : 0)
  const tg = slotOf(ro, s.tgt, 5)
  // base formation
  for (let i = 0; i < 11; i++) { set(i, ox(i), oy(i)); set(11 + i, dx(i), dy(i)) }
  out.bx = L; out.by = MID

  const carryTo = (idx: number, sx: number, sy: number, t: number, amp: number) => {
    const px = lerp(sx, E, t)
    const py = lerp(sy, MID + (hashOf(s.i) - 0.5) * 14, t) + Math.sin(t * Math.PI) * amp * (hashOf(s.i + 7) > 0.5 ? 1 : -1)
    set(idx, px, cl(py, 2, 51.3))
    return [px, y[idx]] as const
  }
  const pursue = (tx: number, ty: number, k: number, from = 0, cb = true) => {
    for (let i = from; i < 11; i++) {
      const w = PURSUE[i] * k * (cb || (i !== 7 && i !== 8) ? 1 : 0)
      x[11 + i] = lerp(x[11 + i], tx - D * 0.9 * (hashOf(i + 3) * 1.6), w)
      y[11 + i] = lerp(y[11 + i], ty + (hashOf(i + 11) - 0.5) * 3, w)
    }
  }
  const drop = (t: number) => { set(0, L - D * (4.4 + 3.4 * t), MID); }

  switch (kind) {
    case 'run':
    case 'scram': {
      const gain = Math.abs(E - L)
      const t = sm(0.26, 0.98, p)
      let cx = 0, cy = 0
      if (kind === 'scram') {
        drop(sm(0.06, 0.26, p))
        const sx = L - D * 7.8
        ;[cx, cy] = carryTo(0, sx, MID, t, 3)
        out.carrier = 0
      } else {
        const sx = ox(who), sy = oy(who)
        // handoff: the back takes a step toward the quarterback's side first
        ;[cx, cy] = carryTo(who, who === 1 ? lerp(sx, L - D * 5.6, sm(0, 0.2, p)) : sx, who === 1 ? lerp(sy, MID + 1.6, sm(0, 0.2, p)) : sy, t, 2.4)
        out.carrier = who
      }
      for (let i = 6; i < 11; i++) x[i] += D * Math.min(gain, 7) * 0.7 * t * (kind === 'scram' ? 0.5 : 1)
      if (kind === 'run' && who !== 0) { x[0] = L - D * 5.2 * (1 - 0.2 * t) }
      pursue(cx, cy, sm(0.3, 1, p))
      out.bx = cx; out.by = cy
      if (p < 0.26) { const a = sm(0, 0.12, p); out.bx = lerp(L, x[0], a); out.by = MID; if (kind === 'run' && who !== 0) { const b = sm(0.12, 0.26, p); out.bx = lerp(x[0], x[who], b); out.by = lerp(MID, y[who], b) } else if (kind === 'run') out.bx = lerp(L, x[0], a) }
      break
    }
    case 'pass':
    case 'sack': {
      const dropT = sm(0.04, 0.3, p)
      drop(dropT)
      const sacked = kind === 'sack'
      const inter = !!s.play?.int
      const done = !sacked && !!s.play?.cmp
      const targetY = oy(tg) + (MID - oy(tg)) * 0.35
      const air = sacked ? 0 : done ? Math.max(1.5, Math.abs(E - L) > 4 ? Math.abs(E - L) * 0.68 : Math.abs(E - L)) : inter ? Math.max(3, Math.abs(E - L)) : 5 + hashOf(s.i) * 10
      let cpx = L + D * (inter && s.play?.dtd ? 9 : air)
      if (inter && !s.play?.dtd) cpx = E
      cpx = cl(cpx, -9, 109)
      const qbx = x[0]
      // receivers run vertical; the target runs to the catch point
      for (let i = 2; i <= 5; i++) {
        const t = sm(0.14, 0.62, p)
        if (i === tg && !sacked) set(i, lerp(ox(i), cpx, t), lerp(oy(i), targetY, t))
        else set(i, ox(i) + D * 9 * t * (0.7 + 0.5 * hashOf(i + s.i)), oy(i) + (MID - oy(i)) * 0.12 * t)
      }
      if (tg === 1 && !sacked) { const t = sm(0.14, 0.62, p); set(1, lerp(ox(1), cpx, t), lerp(oy(1), MID + 7, t)) }
      for (let i = 6; i < 11; i++) x[i] -= D * 0.8 * sm(0.1, 0.4, p)
      // defense: line rushes the passer, backs cover
      const rushK = s.play?.press || sacked ? 0.95 : 0.55
      for (let i = 0; i < 4; i++) { x[11 + i] = lerp(x[11 + i], qbx + D * 0.8, rushK * sm(0.12, 0.62, p)); y[11 + i] = lerp(y[11 + i], MID + (i - 1.5) * 2.2, rushK * sm(0.12, 0.62, p)) }
      for (let i = 4; i < 7; i++) {
        const blitz = s.play?.blitz
        x[11 + i] = blitz ? lerp(x[11 + i], qbx + D * 1, 0.85 * sm(0.14, 0.62, p)) : x[11 + i] + D * 2.5 * sm(0.15, 0.6, p)
        if (blitz) y[11 + i] = lerp(y[11 + i], MID + (i - 5) * 3, 0.85 * sm(0.14, 0.62, p))
      }
      const cov = (di: number, ri: number) => { x[11 + di] = lerp(x[11 + di], x[ri] + D * 1.8, 0.92 * sm(0.1, 0.7, p)); y[11 + di] = lerp(y[11 + di], y[ri] + (di === 7 ? -0.8 : 0.8), 0.9 * sm(0.1, 0.7, p)) }
      cov(7, 3); cov(8, 4)
      x[11 + 9] += D * 4 * sm(0.2, 0.7, p); x[11 + 10] += D * 4 * sm(0.2, 0.7, p)
      if (sacked) {
        const t = sm(0.32, 0.8, p)
        set(0, lerp(L - D * 7.8, E, t), MID + 1.2 * t)
        for (let i = 0; i < 7; i++) { x[11 + i] = lerp(x[11 + i], x[0] + D * 1, 0.95 * sm(0.3, 0.85, p)); y[11 + i] = lerp(y[11 + i], y[0] + (i - 3) * 0.6, 0.95 * sm(0.3, 0.85, p)) }
        out.carrier = 0
        out.bx = p < 0.3 ? lerp(L, qbx, sm(0, 0.12, p)) : x[0]; out.by = p < 0.3 ? MID : y[0]
        break
      }
      // ball: snap, hold, throw, then carried (complete), batted down (incomplete) or taken (interception)
      if (p < 0.3) { out.bx = lerp(L, qbx, sm(0, 0.12, p)); out.by = MID; if (p > 0.12) out.carrier = 0 }
      else if (p < 0.62) {
        const t = (p - 0.3) / 0.32
        out.bx = lerp(qbx, cpx, t); out.by = lerp(MID, targetY, t); out.bz = 7 * Math.sin(Math.PI * t) + 2
      } else if (done) {
        const t = sm(0.62, 1, p)
        const rx = lerp(cpx, E, t), ry = lerp(targetY, MID + (hashOf(s.i + 5) - 0.5) * 10, t)
        set(tg, rx, ry); out.carrier = tg; out.bx = rx; out.by = ry
        pursue(rx, ry, sm(0.62, 1, p) * 0.9, 4)
        x[11 + 7] = lerp(x[11 + 7], rx, 0.7 * t); y[11 + 7] = lerp(y[11 + 7], ry, 0.7 * t); x[11 + 8] = lerp(x[11 + 8], rx, 0.7 * t); y[11 + 8] = lerp(y[11 + 8], ry, 0.7 * t)
      } else if (inter) {
        const di = targetY < MID ? 7 : 8
        const t = sm(0.62, 1, p)
        const rx = s.play?.dtd ? lerp(cpx, E, t) : cpx, ry = lerp(targetY, MID, t * (s.play?.dtd ? 1 : 0))
        set(11 + di, rx, ry); out.carrier = 11 + di; out.bx = rx; out.by = ry
      } else {
        const t = sm(0.62, 0.9, p)
        out.bx = lerp(cpx, cpx + D * 2.5, t); out.by = lerp(targetY, targetY + 2.5, t); out.bz = (1 - t) * 2 * Math.abs(Math.sin(t * 9))
      }
      break
    }
    case 'punt': {
      const lx = s.play?.dtd ? cl(L + D * 38, 0, 100) : E
      const t = sm(0.3, 0.84, p)
      set(0, L - D * (4.4 + 8.6 * sm(0, 0.16, p)), MID)
      set(1, L - D * 7, MID + 5); set(2, L - D * 2, MID + 9)
      set(3, ox(3) + D * 2 + (lx - L) * 0.9 * sm(0.3, 0.9, p), oy(3) + 4 * sm(0.3, 0.9, p))
      set(4, ox(4) + D * 2 + (lx - L) * 0.9 * sm(0.3, 0.9, p), oy(4) - 4 * sm(0.3, 0.9, p))
      for (let i = 11; i < 15; i++) { x[i] = lerp(x[i], L + D * 0.2, 0.7 * sm(0.3, 0.8, p)) }
      set(11 + 9, lerp(dx(9), lx + D * 0.5, sm(0.1, 0.7, p)), MID); set(11 + 10, lerp(dx(10), lx + D * 4, sm(0.1, 0.7, p)), MID + 6)
      const snap = sm(0, 0.16, p)
      out.bx = p < 0.3 ? lerp(L, x[0], snap) : lerp(x[0], lx, t); out.by = p < 0.3 ? MID : lerp(MID, MID + (hashOf(s.i) - 0.5) * 6, t)
      out.bz = p < 0.3 ? 0 : 14 * Math.sin(Math.PI * t) * Math.min(1, Math.abs(lx - L) / 40 + 0.3)
      if (s.play?.dtd) set(11 + 9, lerp(lx + D * 0.5, E, sm(0.84, 1, p)), MID)
      if (p >= 0.9) { out.bx = x[11 + 9]; out.by = y[11 + 9]; out.bz = 0; out.carrier = 11 + 9 }
      break
    }
    case 'fg': {
      const holdX = L - D * 7
      set(1, holdX, MID + 0.6); set(0, L - D * 8.6 - D * 0.6 * sm(0.18, 0.4, p), MID - 1.1 + 0.8 * sm(0.18, 0.4, p))
      for (let i = 11; i < 15; i++) { x[i] = lerp(x[i], L + D * 0.4, 0.8 * sm(0.4, 0.7, p)) }
      const good = !!s.play?.good
      const gx = D === 1 ? 110 : -10
      const snap = sm(0, 0.2, p)
      const t = sm(0.4, 0.8, p)
      const miss = good ? 0 : (hashOf(s.i) > 0.5 ? 1 : -1) * (3.4 + hashOf(s.i + 1) * 1.6)
      if (p < 0.4) { out.bx = lerp(L, holdX, snap); out.by = lerp(MID, MID + 0.6, snap); out.carrier = -1 }
      else { out.bx = lerp(holdX, gx, t); out.by = lerp(MID + 0.6, MID + miss, t); out.bz = 7 * Math.sin(Math.PI * t) + 1.5 * t }
      break
    }
    case 'pen': {
      out.flag = L
      const t = sm(0.35, 1, p)
      out.bx = lerp(L, E, t); out.by = MID
      break
    }
    case 'kneel':
      out.bx = lerp(L, x[0], sm(0, 0.2, p)); out.by = MID; out.carrier = p > 0.2 ? 0 : -1
      set(0, L - D * 4.4 + D * 0.4 * sm(0.3, 0.8, p), MID)
      break
  }
  return out
}

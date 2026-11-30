/**
 * Play overlays in the FieldStage camera: field (x, y, height) to screen points on the tilted plane.
 * Height is up from the turf (yards on the field, court units on the court). A 2D arc in the field SVG
 * is not in the air — it just slides toward the far sideline — so every airborne path is sampled here
 * and projected with a real height.
 */
import { projectFlat, projectPoint, type StageGeo, type Win, type CamPt } from '../nfl/components/FieldStage'

export type Projector = (x: number, y: number, h?: number) => CamPt
export type PlayKind3 = 'run' | 'pass' | 'kick' | 'shot' | 'ft'

/** Apex height of a flight, in the same units as the surface (yards on the field, court-px on the court). */
export const APEX = { run: 0, pass: 16, kick: 28, shot: 110, ft: 55 } as const
/** Basketball rim is 10 feet up; court units are 10 px per foot. */
export const RIM_H = 100

export function makeProjector(g: StageGeo | null, vb: Win, box: { w: number; h: number; x?: number; y?: number }): Projector {
  if (g) return (x, y, h = 0) => projectPoint(g, vb, x, y, h)
  return (x, y, h = 0) => projectFlat(box, vb, x, y, h)
}

/** Parabolic height: 0 at the ends, `apex` at mid-flight. */
export function parabolaHeight(t: number, apex: number): number {
  const u = Math.max(0, Math.min(1, t))
  return 4 * apex * u * (1 - u)
}

export interface FlightSample { t: number; x: number; y: number; h: number }

/** Even samples along a straight ground track from (x0,y0) to (x1,y1), with a parabolic rise. */
export function flightSamples(x0: number, y0: number, x1: number, y1: number, apex: number, n = 20): FlightSample[] {
  const steps = Math.max(4, n)
  const out: FlightSample[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    out.push({ t, x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, h: parabolaHeight(t, apex) })
  }
  return out
}

/**
 * A pass that has a catch point and yards after: arc from the QB to the catch, then slide on the turf to the end.
 * t is 0..1 over the whole path.
 */
export function passThenRunSamples(
  x0: number, y0: number, catchX: number, catchY: number, x1: number, y1: number, apex: number, n = 24,
): FlightSample[] {
  const airN = Math.max(8, Math.round(n * 0.6))
  const runN = Math.max(4, n - airN)
  const air = flightSamples(x0, y0, catchX, catchY, apex, airN)
  const run = flightSamples(catchX, catchY, x1, y1, 0, runN).slice(1)
  const all = [...air, ...run]
  return all.map((s, i) => ({ ...s, t: all.length > 1 ? i / (all.length - 1) : 0 }))
}

export function projectFlight(P: Projector, samples: FlightSample[]): { air: CamPt[]; ground: CamPt[] } {
  return {
    air: samples.map(s => P(s.x, s.y, s.h)),
    ground: samples.map(s => P(s.x, s.y, 0)),
  }
}

/** Screen-space heading of a path, in degrees (0 = east). */
export function pathHeading(pts: CamPt[]): number {
  if (pts.length < 2) return 0
  const a = pts[0], b = pts[pts.length - 1]
  // Prefer the last segment so a curved flight aims the parked ball correctly
  const i = pts.length - 1
  const p0 = pts[Math.max(0, i - 1)], p1 = pts[i]
  if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 0.4) return Math.atan2(b.y - a.y, b.x - a.x) * (180 / Math.PI)
  return Math.atan2(p1.y - p0.y, p1.x - p0.x) * (180 / Math.PI)
}

export function pathD(pts: CamPt[]): string {
  if (!pts.length) return ''
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')
}

/** A triangular arrowhead lying on the turf at the end of a ground track. */
export function arrowHead(P: Projector, x0: number, y0: number, x1: number, y1: number, len = 1.7, half = 0.78): string {
  const dx = x1 - x0, dy = y1 - y0
  const mag = Math.hypot(dx, dy) || 1
  const ux = dx / mag, uy = dy / mag
  const vx = -uy, vy = ux
  const tip = P(x1, y1, 0)
  const left = P(x1 - ux * len + vx * half, y1 - uy * len + vy * half, 0)
  const right = P(x1 - ux * len - vx * half, y1 - uy * len - vy * half, 0)
  return `M${tip.x.toFixed(2)},${tip.y.toFixed(2)} L${left.x.toFixed(2)},${left.y.toFixed(2)} L${right.x.toFixed(2)},${right.y.toFixed(2)} Z`
}

/** A yard line or court mark across the surface, as a screen-space path. */
export function surfaceLine(P: Projector, x0: number, y0: number, x1: number, y1: number): string {
  return pathD([P(x0, y0, 0), P(x1, y1, 0)])
}

export function surfaceQuad(P: Projector, x0: number, y0: number, x1: number, y1: number): string {
  const a = P(x0, y0, 0), b = P(x1, y0, 0), c = P(x1, y1, 0), d = P(x0, y1, 0)
  return `M${a.x.toFixed(2)},${a.y.toFixed(2)} L${b.x.toFixed(2)},${b.y.toFixed(2)} L${c.x.toFixed(2)},${c.y.toFixed(2)} L${d.x.toFixed(2)},${d.y.toFixed(2)} Z`
}

/** Foreshortened disc on the turf (a circle in field space). */
export function turfDot(P: Projector, x: number, y: number, r: number): { cx: number; cy: number; rx: number; ry: number } {
  const p = P(x, y, 0)
  const a = P(x + r, y, 0), b = P(x, y + r, 0)
  return { cx: p.x, cy: p.y, rx: Math.max(1.2, Math.hypot(a.x - p.x, a.y - p.y)), ry: Math.max(0.7, Math.hypot(b.x - p.x, b.y - p.y)) }
}

export function apexFor(kind: PlayKind3, shotOut?: number): number {
  if (kind === 'shot') return APEX.shot + Math.min(40, Math.max(0, (shotOut ?? 15) - 8) * 1.4)
  return APEX[kind]
}

// ---------- Ball timing and tag placement (the HTML fly layer) ----------

export type FlyKind = 'run' | 'pass' | 'yac' | 'kick' | 'shot' | 'ft'
/** One easing per motion, shared by the ball and the pin that travels with it so both land on the same frame */
export const FLY_EASE: Record<FlyKind, string> = {
  run: 'cubic-bezier(.4,0,.2,1)',
  yac: 'cubic-bezier(.25,.1,.25,1)',
  pass: 'cubic-bezier(.3,.08,.45,1)',
  kick: 'cubic-bezier(.32,.1,.5,1)',
  shot: 'cubic-bezier(.33,.12,.5,1)',
  ft: 'cubic-bezier(.33,.12,.5,1)',
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
/** Flight time in ms from the distance covered: yards on the field, feet on the court */
export function flyMs(kind: FlyKind, dist: number): number {
  const d = Math.abs(dist) || 0
  switch (kind) {
    case 'run': return Math.round(clamp(320 + 30 * d, 480, 1300))
    case 'yac': return Math.round(clamp(200 + 28 * d, 300, 1000))
    case 'pass': return Math.round(clamp(380 + 22 * d, 520, 1150))
    case 'kick': return Math.round(clamp(600 + 11 * d, 850, 1500))
    case 'shot': return Math.round(clamp(560 + 14 * d, 620, 1000))
    case 'ft': return 760
  }
}

/** Ball size in px from the surface scale: football length, basketball diameter. Readable on a phone, never larger than half a pin head. */
export function ballPx(kind: 'football' | 'basketball', ppu: number, head = 27): number {
  if (kind === 'football') return clamp(ppu * 3, 10, Math.min(18, head * 0.5))
  return clamp(ppu * 22, 7, Math.min(13, head * 0.42))
}

/** Arc samples with a release height: h0 at the start, h1 at the end, plus a parabola that clears both by `rise` */
export function arcSamples(x0: number, y0: number, x1: number, y1: number, h0: number, h1: number, rise: number, n = 28): FlightSample[] {
  const steps = Math.max(4, n)
  const out: FlightSample[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    out.push({ t, x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, h: h0 + (h1 - h0) * t + 4 * rise * t * (1 - t) })
  }
  return out
}

export interface Box { x: number; y: number; w: number; h: number }
const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
/** Screen circle of a pin's headshot standing on a surface point (stage px) */
export function pinHeadAt(P: Projector, x: number, y: number, pin: { head: number; stem: number }): { cx: number; cy: number; r: number; top: number } {
  const q = P(x, y, 0)
  const head = pin.head * q.s, stem = pin.stem * q.s
  return { cx: q.x, cy: q.y - stem - head / 2, r: head / 2, top: q.y - stem - head }
}
/**
 * Where a tag goes next to a pin head: beside it on the preferred side, else the other side, else above it, always inside the stage and
 * off the boxes in `avoid` (the ball). Returns the tag's top-left and which side of the head it sits on (0 = above).
 */
export function placeTag(o: { cx: number; cy: number; r: number; w: number; h: number; W: number; H: number; prefer: 1 | -1; gap?: number; avoid?: Box[]; pad?: number }): { x: number; y: number; side: -1 | 0 | 1 } {
  const gap = o.gap ?? 7, pad = o.pad ?? 3
  const head: Box = { x: o.cx - o.r - 2, y: o.cy - o.r - 2, w: 2 * o.r + 4, h: 2 * o.r + 4 }
  const at = (side: -1 | 0 | 1): { x: number; y: number; side: -1 | 0 | 1 } => side === 0
    ? { x: o.cx - o.w / 2, y: o.cy - o.r - gap - o.h, side }
    : { x: side > 0 ? o.cx + o.r + gap : o.cx - o.r - gap - o.w, y: o.cy - o.h / 2, side }
  const inside = (b: { x: number; y: number }) => b.x >= pad && b.x + o.w <= o.W - pad && b.y >= pad && b.y + o.h <= o.H - pad
  const clear = (b: { x: number; y: number }) => { const box = { x: b.x, y: b.y, w: o.w, h: o.h }; return !hit(box, head) && !(o.avoid ?? []).some(a => hit(box, a)) }
  const tries = [at(o.prefer), at(o.prefer === 1 ? -1 : 1), at(0)]
  const ok = tries.find(b => inside(b) && clear(b))
  if (ok) return ok
  // nothing fits whole: keep the side that overflows least and clamp it into the stage, still off the head
  const best = tries[0].side !== 0 && tries[0].x + o.w > o.W - pad ? tries[1] : tries[0]
  return { x: clamp(best.x, pad, Math.max(pad, o.W - pad - o.w)), y: clamp(best.y, pad, Math.max(pad, o.H - pad - o.h)), side: best.side }
}
/** Rough width of a tag's text at 12px heavy (digits and caps) */
export const tagWidth = (text: string, font = 12) => Math.round(text.replace(/\s+/g, ' ').length * font * 0.62 + 16)
/** First candidate top-left that fits inside the stage and clears every box in `avoid`; else the clamped first candidate. */
export function placeBox(cands: { x: number; y: number }[], w: number, h: number, W: number, H: number, avoid: Box[], pad = 3): { x: number; y: number; ok: boolean } {
  const inside = (b: { x: number; y: number }) => b.x >= pad && b.x + w <= W - pad && b.y >= pad && b.y + h <= H - pad
  const clear = (b: { x: number; y: number }) => !avoid.some(a => hit({ x: b.x, y: b.y, w, h }, a))
  const ok = cands.find(b => inside(b) && clear(b))
  if (ok) return { ...ok, ok: true }
  const c = cands[0] ?? { x: pad, y: pad }
  return { x: Math.max(pad, Math.min(W - pad - w, c.x)), y: Math.max(pad, Math.min(H - pad - h, c.y)), ok: false }
}
/** Box around a set of screen points, padded */
export function boxOf(pts: { x: number; y: number }[], pad: number): Box | null {
  if (!pts.length) return null
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y)
  const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y }
}


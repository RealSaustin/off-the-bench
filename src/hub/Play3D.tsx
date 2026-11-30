import { GLASS } from './vizSkin'
import { useId, useLayoutEffect, useRef } from 'react'
import type { FieldCam } from '../nfl/components/FieldStage'
import { FIELD_H, MID_Y } from '../nfl/components/Field'
import {
  FLY_EASE, RIM_H, apexFor, arcSamples, arrowHead, ballPx, flightSamples, pathD, pinHeadAt, placeBox, placeTag, surfaceLine, type Box, surfaceQuad, tagWidth, turfDot,
  type FlightSample, type Projector,
} from './play3d'

const LOS = '#f4f4ee'
const LTG = '#ffe37a'

/** The play's track: one solid white line with a soft dark halo so it reads on grass and wood (clearer than the old dotted trail) */
const TRAIL = { fill: 'none', stroke: '#fff', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, opacity: 0.95 }
const TRAIL_HALO = { fill: 'none', stroke: '#06120a', strokeWidth: 3.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, opacity: 0.35 }
const GROUND_TRACK = { fill: 'none', stroke: '#0b1a10', strokeWidth: 1.2, strokeLinecap: 'round' as const, strokeDasharray: '0 6.25', opacity: 0.22 }

/** Football art for the HTML ball layer, `w` px long; static laces (the spin is a compositor rotation on the wrapper) */
function FootballArt({ w }: { w: number }) {
  const h = w * 0.6
  return (
    <svg width={w} height={h} viewBox="-5 -3 10 6" style={{ display: 'block', overflow: 'visible' }} aria-hidden>
      <defs>
        <radialGradient id="fly-fb-skin" cx="32%" cy="30%" r="72%"><stop offset="0%" stopColor="#d9b086" /><stop offset="42%" stopColor="#8d5728" /><stop offset="100%" stopColor="#3f220e" /></radialGradient>
      </defs>
      <ellipse rx={4.6} ry={2.75} fill="url(#fly-fb-skin)" stroke="#2a1408" strokeWidth={0.5} />
      <path d="M-3.9 0 Q 0 -0.33 3.9 0" fill="none" stroke="#2a1408" strokeWidth={0.4} />
      <path d="M-1.45,-0.7 L1.45,-0.7" stroke="#f7f3ea" strokeWidth={0.55} strokeLinecap="round" />
      {[-1.05, -0.35, 0.35, 1.05].map(x => <path key={x} d={`M${x},-1.25 L${x},-0.15`} stroke="#f7f3ea" strokeWidth={0.42} strokeLinecap="round" />)}
      <ellipse cx={-1.3} cy={-1.05} rx={1.4} ry={0.5} fill="#fff" opacity={0.25} />
    </svg>
  )
}

/** Basketball art for the HTML ball layer, `d` px across */
function BasketballArt({ d }: { d: number }) {
  return (
    <svg width={d} height={d} viewBox="-5 -5 10 10" style={{ display: 'block', overflow: 'visible' }} aria-hidden>
      <defs>
        <radialGradient id="fly-bb-ct" cx="32%" cy="28%" r="70%"><stop offset="0%" stopColor="#ffd2a8" /><stop offset="55%" stopColor="#e85a00" /><stop offset="100%" stopColor="#8a2c00" /></radialGradient>
      </defs>
      <circle r={4.6} fill="url(#fly-bb-ct)" stroke="#4a1700" strokeWidth={0.5} />
      <g fill="none" stroke="#1a1208" strokeWidth={0.5} strokeLinecap="round">
        <path d="M0,-4.6 L0,4.6" /><path d="M-4.6,0 L4.6,0" />
        <path d="M-3.2,-3.3 Q -1.3,0 -3.2,3.3" /><path d="M3.2,-3.3 Q 1.3,0 3.2,3.3" />
      </g>
      <ellipse cx={-1.3} cy={-1.6} rx={1.3} ry={0.8} fill="#fff" opacity={0.28} />
    </svg>
  )
}

export interface FlyPt { x: number; y: number; s: number; r?: number }
const tf = (p: FlyPt) => `translate3d(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px, 0) rotate(${(p.r ?? 0).toFixed(1)}deg) scale(${p.s.toFixed(3)})`
const tfShadow = (p: FlyPt) => `translate3d(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px, 0) scale(${p.s.toFixed(3)})`

/**
 * The ball as an HTML element moved by a Web Animations transform (runs on the compositor, unlike an SVG motion path).
 * Rests at the last point; `runKey` changing starts the flight along `pts` (and the shadow along `ground`). Reduced motion never animates.
 */
export function FlyBall({ kind, size, pts, ground, ms, easing, runKey, quiet, testId = 'fs-ball', made, behind }: {
  kind: 'football' | 'basketball'; size: number; pts: FlyPt[]; ground?: FlyPt[]; ms: number; easing: string; runKey: string; quiet: boolean; testId?: string; made?: boolean
  /** A pin head the flight starts under: the ball is hidden while it would cross the headshot, so it reads as coming from behind the player */
  behind?: { cx: number; cy: number; r: number }
}) {
  const ref = useRef<HTMLDivElement>(null), shRef = useRef<HTMLDivElement>(null)
  const end = pts[pts.length - 1], gEnd = ground?.[ground.length - 1]
  const sig = `${runKey}|${end ? `${end.x.toFixed(0)},${end.y.toFixed(0)}` : ''}|${pts.length}|${ms}`
  useLayoutEffect(() => {
    const el = ref.current, sh = shRef.current
    if (!el || !end) return
    el.style.transform = tf(end)
    if (sh && gEnd) sh.style.transform = tfShadow(gEnd)
    if (quiet || pts.length < 2 || ms <= 0 || typeof el.animate !== 'function') return
    const pad = size * 0.55
    const hid = (p: FlyPt) => !!behind && Math.abs(p.x - behind.cx) < behind.r + pad && p.y > behind.cy - behind.r - pad && p.y < behind.cy + behind.r + pad
    const veil = !!behind && pts.some(hid)
    const run: Animation[] = [el.animate(pts.map(p => veil ? { transform: tf(p), opacity: hid(p) ? 0 : 1 } : { transform: tf(p) }), { duration: ms, easing, fill: 'backwards' })]
    if (sh && ground && ground.length > 1) run.push(sh.animate(ground.map(p => ({ transform: tfShadow(p) })), { duration: ms, easing, fill: 'backwards' }))
    return () => run.forEach(a => a.cancel())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, quiet, behind ? `${behind.cx.toFixed(0)},${behind.cy.toFixed(0)}` : ''])
  const sw = kind === 'football' ? size * 0.85 : size * 0.9
  const bh = kind === 'football' ? size * 0.6 : size
  return (
    <>
      {ground && <div ref={shRef} className="fs-ball-shadow" style={{ width: sw, height: sw * 0.34, marginLeft: -sw / 2, marginTop: -sw * 0.17 }} aria-hidden />}
      <div ref={ref} className="fs-ball" style={{ width: size, height: bh, marginLeft: -size / 2, marginTop: -bh / 2 }} data-testid={testId} data-kind={kind} data-made={made === undefined ? undefined : made ? '1' : '0'} data-ms={ms}>
        {kind === 'football' ? <FootballArt w={size} /> : <BasketballArt d={size} />}
      </div>
    </>
  )
}

export type TagTone = 'td' | 'fd' | 'loss' | 'gain'
/** A small play tag beside the pin head with a tail pointing at it; never over the headshot or the ball */
export function PlayTag({ text, tone, at, testId, big, w, h, delay = 0 }: { text: string; tone: TagTone; at: { x: number; y: number; side: -1 | 0 | 1 }; testId?: string; big?: boolean; w: number; h: number; delay?: number }) {
  // the box is sized to the same w x h the placement used, so the collision check matches what paints
  return (
    <div className={`fs-tag fs-tag-${tone}${big ? ' fs-tag-lg' : ''}`} data-side={at.side} style={{ left: Math.round(at.x), top: Math.round(at.y), width: w, height: h, animationDelay: delay ? `${delay}ms` : undefined }} data-testid={testId}>
      <span>{text.replace(/\s+/g, ' ')}</span>
    </div>
  )
}

/** SVG mask that cuts the play drawings away around a pin head, so trails and yard lines never cross a headshot */
function HeadHole({ id, W, H, hole, tip }: { id: string; W: number; H: number; hole?: { cx: number; cy: number; r: number }; tip?: number }) {
  // glass pins are teardrops: also cut the tail down to a few px above the spot, so lines never run through the marker
  const tail = hole && tip != null && GLASS && tip - (hole.cy + hole.r) > 4
  return (
    <mask id={id} maskUnits="userSpaceOnUse" x={-W} y={-H * 2} width={W * 3} height={H * 4}>
      <rect x={-W} y={-H * 2} width={W * 3} height={H * 4} fill="#fff" />
      {hole && <circle cx={hole.cx} cy={hole.cy} r={hole.r + 3} fill="#000" />}
      {tail && hole && <path d={`M${(hole.cx - hole.r * 0.9).toFixed(1)} ${hole.cy.toFixed(1)} L${(hole.cx + hole.r * 0.9).toFixed(1)} ${hole.cy.toFixed(1)} L${hole.cx.toFixed(1)} ${(tip! - 3).toFixed(1)} Z`} fill="#000" />}
    </mask>
  )
}

export type FieldStageName = 'pre' | 'flight' | 'catch' | 'run' | 'done'
export type FieldMotion = 'run' | 'pass' | 'kick'

/** Height units per screen px at a surface point (yards on the field, court units on the court) */
const unitsPerPx = (P: Projector, x: number, y: number) => { const a = P(x, y, 0), b = P(x, y, 1); return 1 / Math.max(0.01, a.y - b.y) }

/** The air part of a field play in display x: passes leave from under the passer's headshot, kicks from the turf, higher with distance */
export function fieldAir(cam: FieldCam, x0: number, xa: number, midY: number, motion: FieldMotion, n = 28): FlightSample[] {
  const d = Math.abs(xa - x0)
  if (motion === 'kick') return arcSamples(x0, midY, xa, midY, 0, 0, Math.max(16, Math.min(30, 14 + d * 0.3)), n)
  if (motion === 'pass') {
    const pin = cam.pin ?? { head: 27, stem: 30 }
    const q = cam.P(x0, midY, 0)
    const h0 = Math.min(10, pin.stem * q.s * 0.8 * unitsPerPx(cam.P, x0, midY))
    return arcSamples(x0, midY, xa, midY, h0, 0, Math.max(8, Math.min(18, 6 + d * 0.35)), n)
  }
  return arcSamples(x0, midY, xa, midY, 0, 0, 0, Math.max(6, Math.round(n / 2)))
}

/** Field drawings on the turf: red zone, end zone flash, drive segments, the two lines, and the play's track. Cut away around the pin head. */
export function FieldPlayOverlay({
  cam, fx, fromX, toX, midY = MID_Y, kind, motion, showPath, touchdown, segs, firstX, losX, redZone, ez, color, animId, dir, catchX, pinX, inc,
}: {
  cam: FieldCam
  fx: (x: number) => number
  fromX: number
  toX: number
  midY?: number
  kind?: string
  motion: FieldMotion
  showPath: boolean
  touchdown?: boolean
  segs?: { from: number; to: number; kind: string }[]
  firstX?: number
  losX?: number
  redZone?: { x0: number; x1: number }
  ez?: { x: number; color: string; side?: string }
  color?: string
  animId: string
  dir?: number
  catchX?: number
  /** Where the pin stands now, in display x, so the drawings leave its headshot clear */
  pinX?: number
  /** An incomplete pass's rough aim from ESPN's direction words (field x, surface y) and its label; drawn dashed, never as an exact spot */
  inc?: { x: number; y: number; label: string; stated?: true }
}) {
  const { P } = cam
  const mid = useId().replace(/:/g, '')
  const x0 = fx(fromX), x1 = fx(toX)
  const catchDisp = catchX != null ? fx(catchX) : undefined
  const yac = motion === 'pass' && catchDisp != null && Math.abs(catchDisp - x1) > 1.25
  const xa = yac ? catchDisp! : x1
  const air = fieldAir(cam, x0, xa, midY, motion).map(s => P(s.x, s.y, s.h))
  const tail = yac ? flightSamples(xa, midY, x1, midY, 0, 8).slice(1).map(s => P(s.x, s.y, 0)) : []
  const track = [...air, ...tail]
  const ground = [...fieldAir(cam, x0, xa, midY, motion).map(s => P(s.x, s.y, 0)), ...tail]
  const trackD = pathD(track), groundD = pathD(ground)
  const start = turfDot(P, x0, midY, 1.15)
  const end = turfDot(P, x1, midY, 1.3)
  const W = cam.W ?? 400, H = cam.H ?? 200
  const hole = pinX != null && cam.pin ? pinHeadAt(P, pinX, midY, cam.pin) : undefined
  const TIP = pinX != null ? P(pinX, midY, 0).y : undefined
  return (
    <g key={animId} data-testid="play-anim" data-kind={kind} data-from={fromX} data-to={toX} data-dir={dir}>
      <defs><HeadHole id={mid} W={W} H={H} hole={hole} tip={TIP} /></defs>
      <g mask={`url(#${mid})`}>
        {redZone && <path d={surfaceQuad(P, fx(redZone.x0), 0, fx(redZone.x1), FIELD_H)} className="rz-tint" data-testid="red-zone" />}
        {ez && <path d={surfaceQuad(P, ez.x, 0, ez.x + 15, FIELD_H)} fill={ez.color} opacity={0.4} className="td-flash" data-testid="td-flash" data-ez={ez.x < 50 ? 'left' : 'right'} data-side={ez.side ?? ''} />}
        {segs?.map((s, i) => (
          <path key={`d${i}`} d={surfaceLine(P, fx(s.from), midY + 2.2, fx(s.to), midY + 2.2)} stroke={s.kind === 'score' ? '#0090e8' : (color ?? '#fff')} strokeOpacity={0.45} strokeWidth={2.4} strokeLinecap="round" data-testid="drive-seg" />
        ))}
        {firstX !== undefined && (
          <path d={surfaceLine(P, fx(firstX), 0.3, fx(firstX), FIELD_H)} stroke={LTG} strokeWidth={2.6} data-testid="first-down-line" />
        )}
        {(losX !== undefined || showPath) && (
          <path d={surfaceLine(P, fx(losX ?? fromX), 0.3, fx(losX ?? fromX), FIELD_H)} stroke={LOS} strokeWidth={2.6} data-testid="los-line" />
        )}
        {showPath && inc && (() => {
          // approximate: a soft dashed throw from the line toward the zone, an open ring at the end, no arrow tip on a spot
          const xe = fx(inc.x)
          // a low throw that stays near the turf, so it never runs up into the passer's pin
          const arc = arcSamples(x0, midY, xe, inc.y, 0, 0, Math.min(2.5, 1 + Math.abs(xe - x0) * 0.08), 20).map(s => P(s.x, s.y, s.h))
          // the ring is a zone, not a spot: never smaller than a few px, even on the far side
          const r0 = turfDot(P, xe, inc.y, 2.4), ring = { ...r0, rx: Math.max(6, r0.rx), ry: Math.max(3, r0.ry) }
          return (
            <g className="inc-arrow" data-testid="inc-arrow" data-approx="1" data-stated={inc.stated ? '1' : '0'} data-aim-x={inc.x.toFixed(1)} data-aim-y={inc.y.toFixed(1)} aria-label={`${inc.label} (approximate)`}>
              <path d={pathD(arc)} {...TRAIL_HALO} strokeWidth={3} opacity={0.25} />
              <path d={pathD(arc)} className="inc-arrow-line" fill="none" stroke="#fff" strokeWidth={1.8} strokeLinecap="round" strokeDasharray="5 3.5" opacity={0.85} />
              <ellipse cx={ring.cx} cy={ring.cy} rx={ring.rx} ry={ring.ry} className="inc-arrow-end" fill="none" stroke="#fff" strokeWidth={1.6} opacity={0.9} data-testid="inc-arrow-end" />
            </g>
          )
        })()}
        {showPath && !inc && (
          <>
            {motion !== 'run' && <path d={groundD} {...GROUND_TRACK} />}
            <path d={trackD} {...TRAIL_HALO} />
            <path d={trackD} {...TRAIL} className="play-trail" data-testid="play-trail" />
            {yac && (() => { const c = turfDot(P, xa, midY, 0.95); return <ellipse cx={c.cx} cy={c.cy} rx={c.rx} ry={c.ry} fill="#fff" stroke="#0c1a10" strokeWidth={0.8} data-testid="play-catch" /> })()}
            <path d={arrowHead(P, x0, midY, x1, midY)} fill="#fff" stroke="#0c1a10" strokeWidth={0.55} data-testid="play-arrow" />
            <ellipse cx={start.cx} cy={start.cy} rx={start.rx} ry={start.ry} fill="#0c1a10" stroke="#fff" strokeWidth={1} data-testid="play-from" />
            <ellipse cx={end.cx} cy={end.cy} rx={end.rx} ry={end.ry} fill={touchdown ? '#0090e8' : '#f4f4ee'} stroke="#1a1208" strokeWidth={0.9} data-testid="play-to" />
          </>
        )}
        {showPath && inc && <ellipse cx={start.cx} cy={start.cy} rx={start.rx} ry={start.ry} fill="#0c1a10" stroke="#fff" strokeWidth={1} data-testid="play-from" />}
      </g>
    </g>
  )
}

/**
 * The field's HTML layer: the ball for the current stage of the play and, once it lands, the yards tag beside the pin head.
 * `pinX` is where the pin stands (display x) or undefined when no pin shows.
 */
export function FieldFly({ cam, fx, fromX, toX, catchX, midY = MID_Y, motion, stage, airMs, runMs, quiet, animId, pinX, tag, showPath, tagDelay = 0, flag, inc }: {
  cam: FieldCam; fx: (x: number) => number; fromX: number; toX: number; catchX?: number; midY?: number; motion: FieldMotion
  stage: FieldStageName; airMs: number; runMs: number; quiet: boolean; animId: string; pinX?: number
  tag: { text: string; tone: TagTone } | null; showPath: boolean
  /** ms to hold the tag while the pin is still gliding to where it rests, so it never sweeps through the tag */
  tagDelay?: number
  /** A flag on the play: field x (home goal = 0) where it lands (the enforcement spot, else the line of scrimmage) and the pill text */
  flag?: { x: number; label: string; declined?: boolean }
  /** The incomplete-pass aim (field x, surface y) whose label ("Inc. to Smith") sits by the ring, clear of the yards tag and the pin */
  inc?: { x: number; y: number; label: string }
}) {
  const { P } = cam
  const pin = cam.pin ?? { head: 27, stem: 30 }
  const size = ballPx('football', cam.ppu ?? 2.8, pin.head)
  const lift = size * 0.3
  const x0 = fx(fromX), x1 = fx(toX)
  const catchDisp = catchX != null ? fx(catchX) : undefined
  const yac = motion === 'pass' && catchDisp != null && Math.abs(catchDisp - x1) > 1.25
  const xa = yac ? catchDisp! : x1
  const way = x1 >= x0 ? 1 : -1
  const at = (x: number): FlyPt => { const q = P(x, midY, 0); return { x: q.x, y: q.y - lift, s: 1 } }
  let pts: FlyPt[], ground: FlyPt[] | undefined, ms = 0, easing = FLY_EASE.run
  const st = quiet ? 'done' : stage
  if (st === 'flight') {
    const air = fieldAir(cam, x0, xa, midY, motion)
    const peak = Math.max(1, ...air.map(s => s.h))
    const proj = air.map(s => P(s.x, s.y, s.h))
    pts = proj.map((q, i) => {
      const a = proj[Math.max(0, i - 1)], b = proj[Math.min(proj.length - 1, i + 1)]
      const tangent = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI
      const r = motion === 'kick' ? air[i].t * 540 * way : tangent
      return { x: q.x, y: q.y - lift, s: 1 + 0.22 * (air[i].h / peak), r }
    })
    ground = air.map(s => { const q = P(s.x, s.y, 0); return { x: q.x, y: q.y, s: 0.8 + 0.2 * (1 - s.h / peak) } })
    ms = airMs; easing = motion === 'kick' ? FLY_EASE.kick : FLY_EASE.pass
  } else if (st === 'run') {
    const xs = yac ? xa : x0
    pts = flightSamples(xs, midY, x1, midY, 0, 16).map(s => at(s.x))
    ground = pts.map(p => ({ x: p.x, y: p.y + lift, s: 1 }))
    ms = runMs; easing = yac ? FLY_EASE.yac : FLY_EASE.run
  } else {
    const x = st === 'pre' ? x0 : st === 'catch' ? xa : x1
    pts = [at(x)]; ground = [{ x: pts[0].x, y: pts[0].y + lift, s: 1 }]
  }
  const W = cam.W ?? 400, H = cam.H ?? 200
  const showTag = !!tag && (st === 'done')
  let tagEl = null
  // the yards tag's box is worked out up front (even before it shows) so the flag and its pill keep clear of it
  let tagBox: Box | null = null
  if (tag) {
    const big = pin.head >= 36
    const h = big ? 22 : 20, w = tagWidth(tag.text, big ? 13 : 12)
    const ballEnd = at(x1)
    const ballBox = { x: ballEnd.x - size / 2 - 2, y: ballEnd.y - size * 0.3 - 2, w: size + 4, h: size * 0.6 + 4 }
    const head = pinX != null ? pinHeadAt(P, pinX, midY, pin) : null
    // with an incomplete-pass aim, the tag goes on the other side of the pin and keeps off the aim ring
    const incAt = inc && showPath ? P(fx(inc.x), inc.y, 0) : null
    const prefer = incAt ? (incAt.x >= at(x0).x ? -1 : 1) : way
    const avoidT = incAt ? [ballBox, { x: incAt.x - 10, y: incAt.y - 7, w: 20, h: 14 }] : [ballBox]
    const place = head
      ? placeTag({ cx: head.cx, cy: head.cy, r: head.r, w, h, W, H, prefer, avoid: avoidT })
      : placeTag({ cx: ballEnd.x, cy: ballEnd.y - 6, r: 6, w, h, W, H, prefer, avoid: avoidT })
    tagBox = { x: place.x - 4, y: place.y - 2, w: w + 8, h: h + 4 }
    if (showTag) tagEl = <PlayTag key={`${animId}:${Math.round(place.x)},${Math.round(place.y)}`} text={tag.text} tone={tag.tone} at={place} big={big} w={w} h={h} delay={tagDelay} testId="play-yards" />
  }
  let incEl = null
  if (inc && showPath) {
    const q = P(fx(inc.x), inc.y, 0)
    const h = 18, w = tagWidth(inc.label, 11) + 10
    const hd = pinX != null ? pinHeadAt(P, pinX, midY, pin) : null
    const avoid: Box[] = [...(tagBox ? [tagBox] : []), ...(hd ? [{ x: hd.cx - hd.r - 4, y: hd.top - 4, w: 2 * hd.r + 8, h: hd.cy + hd.r + pin.stem - hd.top + 4 }] : [])]
    const cands = [{ x: q.x + 11, y: q.y - h / 2 }, { x: q.x - 11 - w, y: q.y - h / 2 }, { x: q.x - w / 2, y: q.y + 7 }, { x: q.x - w / 2, y: q.y - h - 7 }, { x: q.x + 8, y: q.y + 8 }, { x: q.x - 8 - w, y: q.y + 8 }, { x: q.x - w / 2, y: q.y + 24 }]
    const lp = placeBox(cands, w, h, W, H, avoid)
    incEl = <div key={`inc-${animId}`} className="inc-arrow inc-arrow-tag" style={{ left: Math.round(lp.x), top: Math.round(lp.y), width: w, height: h }} data-testid="inc-arrow-label" title={`${inc.label} (approximate direction from the play text)`}>{inc.label}</div>
  }
  let flagEl = null
  if (flag) {
    // everything the ball and the pins touch over the whole play, so the flag and pill never sit on a headshot or the ball
    const path: FlyPt[] = motion === 'run'
      ? flightSamples(x0, midY, x1, midY, 0, 16).map(s => at(s.x))
      : [...fieldAir(cam, x0, xa, midY, motion).map(s => { const q = P(s.x, s.y, s.h); return { x: q.x, y: q.y - lift, s: 1 } }), ...(yac ? flightSamples(xa, midY, x1, midY, 0, 10).map(s => at(s.x)) : [])]
    const r = size * 0.6 + 3
    const ballBoxes: Box[] = path.map(p => ({ x: p.x - r, y: p.y - r, w: 2 * r, h: 2 * r }))
    const headBoxes: Box[] = [x0, xa, x1, ...(pinX != null ? [pinX] : [])].map(x => { const hd = pinHeadAt(P, x, midY, pin); return { x: hd.cx - hd.r - 4, y: hd.top - 4, w: 2 * hd.r + 8, h: hd.cy + hd.r + pin.stem - hd.top + 4 } })
    const avoid = [...ballBoxes, ...headBoxes, ...(tagBox ? [tagBox] : [])]
    // the flag lies on the turf at the spot, a little nearer the camera than the ball's line; slid along the line if something is there
    const fw = Math.round(Math.max(12, Math.min(18, pin.head * 0.5))), fh = Math.round(fw * 1.25)
    const fxDisp = fx(flag.x)
    const spots: { x: number; y: number }[] = []
    // right at the spot first, nearer or farther across the field; only then a few yards up or down the field
    for (const dx of [0, 2, -2, 4, -4, 6, -6, 9, -9, 12, -12]) for (const dy of [9, 14, 19, -9, -14]) { const q = P(fxDisp + dx, midY + dy, 0); spots.push({ x: q.x - fw * 0.2, y: q.y - fh }) }
    const fp = placeBox(spots, fw, fh, W, H, avoid)
    const flagBox: Box = { x: fp.x - 2, y: fp.y - 2, w: fw + 4, h: fh + 4 }
    // the pill rides in the open band above the field
    const label = flag.label
    const ph = 22, pw = Math.min(W - 12, tagWidth(label, 11) + 14)
    const pp = placeBox([{ x: (W - pw) / 2, y: 6 }, { x: 8, y: 6 }, { x: W - pw - 8, y: 6 }, { x: (W - pw) / 2, y: 32 }, { x: 8, y: 32 }, { x: W - pw - 8, y: 32 }], pw, ph, W, H, [...avoid, flagBox])
    const rim = surfaceQuad(P, -10, 0, 110, FIELD_H)
    flagEl = (
      <>
        {!quiet && (
          <div key={`rim-${animId}`} className="fs-flag-rim" aria-hidden data-testid="flag-rim">
            <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ overflow: 'visible' }}>
              <path d={rim} fill="none" stroke="#FFD400" strokeOpacity={0.35} strokeWidth={7} strokeLinejoin="round" />
              <path d={rim} fill="none" stroke="#FFD400" strokeWidth={2} strokeLinejoin="round" />
            </svg>
          </div>
        )}
        <div className="fs-flag" style={{ transform: `translate3d(${fp.x.toFixed(1)}px, ${fp.y.toFixed(1)}px, 0)`, width: fw, height: fh }} data-testid="flag-drop" data-declined={flag.declined ? '1' : '0'}>
          <div key={`toss-${animId}`} className={quiet ? 'fs-flag-in' : 'fs-flag-in fs-flag-toss'}>
            <svg width={fw} height={fh} viewBox="0 0 16 20" aria-hidden style={{ display: 'block', overflow: 'visible' }}>
              <ellipse cx={5} cy={19.2} rx={5.5} ry={1.3} fill="#000" opacity={0.4} />
              <path d="M2 3 Q 8 0.5 14 3.5 L 13 12 Q 8 9.5 2.6 12.4 Z" fill="#FFD400" stroke="#3a2c00" strokeWidth={0.7} strokeLinejoin="round" />
              <path d="M2.4 12 L 3.8 19" stroke="#FFD400" strokeWidth={1.1} strokeLinecap="round" />
              <circle cx={3.6} cy={18.6} r={1.5} fill="#FFD400" stroke="#3a2c00" strokeWidth={0.5} />
            </svg>
          </div>
        </div>
        <div key={`pill-${animId}`} className={`fs-flag-pill${quiet ? '' : ' fs-flag-pill-in'}${flag.declined ? ' is-declined' : ''}`} style={{ left: Math.round(pp.x), top: Math.round(pp.y), width: pw, height: ph }} data-testid="flag-pill" title={label}>
          <span>{label}</span>
        </div>
      </>
    )
  }
  return (
    <>
      {showPath && <FlyBall kind="football" size={size} pts={pts} ground={ground} ms={ms} easing={easing} runKey={`${animId}:${st}`} quiet={quiet} testId="ball"
        behind={st === 'flight' && motion === 'pass' && pinX != null ? pinHeadAt(P, x0, midY, pin) : undefined} />}
      {tagEl}
      {incEl}
      {flagEl}
    </>
  )
}

/** Shot arc in court units: from under the shooter's headshot to the rim, then through the net on a make */
export function courtArc(cam: FieldCam, from: { x: number; y: number }, hoop: { x: number; y: number }, made: boolean | undefined, kind?: string, n = 28): FlightSample[] {
  const pin = cam.pin ?? { head: 27, stem: 30 }
  const q = cam.P(from.x, from.y, 0)
  const h0 = pin.stem * q.s * 0.8 * unitsPerPx(cam.P, from.x, from.y)
  const out = Math.hypot(from.x - hoop.x, from.y - hoop.y) / 10
  const top = apexFor(kind === 'ft' ? 'ft' : 'shot', out) + 30
  const rise = Math.max(25, top - (h0 + RIM_H) / 2)
  const arc = arcSamples(from.x, from.y, hoop.x, hoop.y, h0, RIM_H, rise, n)
  if (!made) return arc
  const drop = [0.8, 0.62, 0.5].map((k, i) => ({ t: 1 + (i + 1) * 0.04, x: hoop.x, y: hoop.y, h: RIM_H * k }))
  return [...arc, ...drop]
}

export function CourtPlayOverlay({
  cam, from, hoop, made, kind, trails, pinAt,
}: {
  cam: FieldCam
  from: { x: number; y: number }
  hoop: { x: number; y: number }
  made?: boolean
  kind?: string
  trails?: { x: number; y: number; made: boolean; color: string; id: string }[]
  /** Where the shooter's pin stands (court units), so the drawings leave the headshot clear */
  pinAt?: { x: number; y: number }
}) {
  const { P } = cam
  const mid = useId().replace(/:/g, '')
  const arc = courtArc(cam, from, hoop, made, kind).filter(s => s.t <= 1)
  const air = arc.map(s => P(s.x, s.y, s.h)), ground = arc.map(s => P(s.x, s.y, 0))
  const airD = pathD(air), groundD = pathD(ground)
  const start = turfDot(P, from.x, from.y, 12)
  const rim = P(hoop.x, hoop.y, RIM_H)
  const ball = ballPx('basketball', cam.ppu ?? 0.33, cam.pin?.head)
  const W = cam.W ?? 400, H = cam.H ?? 200
  const hole = pinAt && cam.pin ? pinHeadAt(P, pinAt.x, pinAt.y, cam.pin) : undefined
  const TIP = pinAt ? P(pinAt.x, pinAt.y, 0).y : undefined
  return (
    <g data-testid="play-anim" data-kind={kind} data-made={made ? '1' : '0'}>
      <defs><HeadHole id={mid} W={W} H={H} hole={hole} tip={TIP} /></defs>
      <g mask={`url(#${mid})`}>
        {trails?.map(t => {
          const d = turfDot(P, t.x, t.y, 9)
          return t.made
            ? <ellipse key={t.id} cx={d.cx} cy={d.cy} rx={d.rx} ry={d.ry} fill={t.color} stroke="#fff" strokeWidth={1.4} opacity={0.85} data-testid="shot-trail" />
            : <g key={t.id} data-testid="shot-trail" stroke="#fff" strokeWidth={2} opacity={0.75}><path d={`M${d.cx - d.rx} ${d.cy - d.ry} L${d.cx + d.rx} ${d.cy + d.ry} M${d.cx + d.rx} ${d.cy - d.ry} L${d.cx - d.rx} ${d.cy + d.ry}`} /></g>
        })}
        <path d={groundD} {...GROUND_TRACK} />
        <path d={airD} {...TRAIL_HALO} />
        <path d={airD} {...TRAIL} className="play-trail" data-testid="shot-trail-arc" />
        <ellipse cx={start.cx} cy={start.cy} rx={start.rx} ry={start.ry} fill="none" stroke="#fff" strokeWidth={1.5} data-testid="shot-from" />
        <circle cx={rim.x} cy={rim.y} r={Math.max(3.2, ball * 0.62)} fill={made ? '#0090e8' : 'none'} stroke="#fff" strokeWidth={1.2} data-testid="shot-to" />
        {made && <circle cx={rim.x} cy={rim.y} r={ball * 1.1} fill="none" stroke="#fff" strokeWidth={1} opacity={0.55} className="shot-ripple" data-testid="shot-make" />}
        {!made && (() => { const m = P(hoop.x + (from.x < hoop.x ? -18 : 18), hoop.y, RIM_H * 0.8); const k = ball * 0.5; return (
          <g data-testid="shot-miss" opacity={0.55} stroke="#ff8a8a" strokeWidth={1.2} fill="none"><path d={`M${m.x - k} ${m.y - k} L${m.x + k} ${m.y + k} M${m.x + k} ${m.y - k} L${m.x - k} ${m.y + k}`} /></g>
        ) })()}
      </g>
    </g>
  )
}

/** The court's HTML layer: the ball along the shot arc and, after it drops, the points tag beside the shooter's headshot */
export function CourtFly({ cam, from, hoop, made, kind, flying, done, quiet, ms, runKey, label, pinAt }: {
  cam: FieldCam; from: { x: number; y: number }; hoop: { x: number; y: number }; made?: boolean; kind?: string
  flying: boolean; done: boolean; quiet: boolean; ms: number; runKey: string; label?: string; pinAt?: { x: number; y: number }
}) {
  const { P } = cam
  const pin = cam.pin ?? { head: 27, stem: 30 }
  const size = ballPx('basketball', cam.ppu ?? 0.33, pin.head)
  const arc = courtArc(cam, from, hoop, made, kind)
  const peak = Math.max(1, ...arc.map(s => s.h))
  const spin = from.x < hoop.x ? -1 : 1
  const all: FlyPt[] = arc.map(s => { const q = P(s.x, s.y, s.h); return { x: q.x, y: q.y, s: q.s * (1 + 0.15 * (s.h / peak)), r: spin * 300 * Math.min(1, s.t) } })
  const gAll: FlyPt[] = arc.map(s => { const q = P(s.x, s.y, 0); return { x: q.x, y: q.y, s: q.s * (0.75 + 0.25 * (1 - s.h / peak)) } })
  const miss = !made ? (() => { const q = P(hoop.x + (from.x < hoop.x ? -18 : 18), hoop.y, RIM_H * 0.8); return { x: q.x, y: q.y, s: q.s, r: 0 } })() : null
  const fly = flying && !quiet
  const pts = fly ? (miss ? [...all, miss] : all) : [quiet || done ? (miss ?? all[all.length - 1]) : all[0]]
  const ground = fly ? (miss ? [...gAll, { ...gAll[gAll.length - 1] }] : gAll) : [quiet || done ? gAll[gAll.length - 1] : gAll[0]]
  let tagEl = null
  if (label && made && (done || quiet)) {
    const big = pin.head >= 36
    const h = big ? 22 : 20, w = tagWidth(label, big ? 13 : 12)
    const head = pinHeadAt(P, (pinAt ?? from).x, (pinAt ?? from).y, pin)
    const rimQ = P(hoop.x, hoop.y, RIM_H)
    const rimBox = { x: rimQ.x - size, y: rimQ.y - size, w: size * 2, h: size * 2 }
    // away from the hoop: toward center court, always inside the floor
    const place = placeTag({ cx: head.cx, cy: head.cy, r: head.r, w, h, W: cam.W ?? 400, H: cam.H ?? 200, prefer: from.x < hoop.x ? -1 : 1, avoid: [rimBox] })
    tagEl = <PlayTag text={label} tone="td" at={place} big={big} w={w} h={h} testId="shot-label" />
  }
  return (
    <>
      <FlyBall kind="basketball" size={size} pts={pts} ground={ground} ms={fly ? ms : 0} easing={kind === 'ft' ? FLY_EASE.ft : FLY_EASE.shot} runKey={`${runKey}:${fly ? 'fly' : done ? 'done' : 'pre'}`} quiet={quiet} testId="last-shot" made={!!made}
        behind={fly && pinAt ? pinHeadAt(P, pinAt.x, pinAt.y, pin) : undefined} />
      {tagEl}
    </>
  )
}

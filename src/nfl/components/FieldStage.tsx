import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import { FIELD_VB, MID_Y } from './Field'
import { useWidth } from '../../ui'
import { useOnScreen } from '../../hub/useOnScreen'
import { GLASS } from '../../hub/vizSkin'

/**
 * The Gametime style stage: the flat field (or court) laid down and seen from a low camera, with a thick slab edge in front and
 * goalposts (or backboards) standing at each end. TILT is how far the surface tips back, in degrees; the CSS reads it from --fs-tilt.
 */
export const TILT = 58
/** Camera distance as a multiple of the stage width: far enough that the far edge is only a little narrower than the near one */
export const PERSP_K = 1.4
/** The surface fills this share of the stage width, leaving room for the posts at each end */
export const FILL = 0.97
/** Eye height above the near edge, as a share of the surface depth: low, so the field reads long and flat as on Gametime */
export const EYE = 0.10

export interface Win { x: number; y: number; w: number; h: number }
export interface CamPt { x: number; y: number; s: number }
/** A field point as a percent of the surface, for a given viewBox window */
export const pct = (fx: number, fy: number, vb: Win = FIELD_VB): [number, number] => [((fx - vb.x) / vb.w) * 100, ((fy - vb.y) / vb.h) * 100]

export interface StageGeo { W: number; pw: number; left: number; Hp: number; Yb: number; oy: number; d: number; slab: number; H: number }
const RAD = (TILT * Math.PI) / 180
/** Heights read short under a low camera, so lift airborne points a bit more than life */
export const LIFT = 1.35
/** Screen point (px in the stage) and scale for a surface point given in percent of the surface */
export function projectPercent(g: StageGeo, xp: number, yp: number): CamPt {
  const dx = (xp / 100) * g.pw - g.pw / 2, dy = (yp / 100) * g.Hp - g.Hp
  const X = g.W / 2 + dx, Y = g.Yb + dy * Math.cos(RAD), Z = dy * Math.sin(RAD)
  const s = g.d / (g.d - Z)
  return { x: g.W / 2 + (X - g.W / 2) * s, y: g.oy + (Y - g.oy) * s, s }
}
/** A surface point in viewBox units, optional height straight up from the turf, in stage pixels. */
export function projectPoint(g: StageGeo, vb: Win, x: number, y: number, h = 0): CamPt {
  const ppy = g.pw / vb.w
  const [xp, yp] = pct(x, y, vb)
  const q = projectPercent(g, xp, yp)
  return { x: q.x, y: q.y - h * LIFT * ppy * q.s, s: q.s }
}
/** Orthographic map used when tilt is off (prefers-reduced-motion or a tiny screen). */
export function projectFlat(box: { w: number; h: number; x?: number; y?: number }, vb: Win, x: number, y: number, h = 0): CamPt {
  const left = box.x ?? 0, top = box.y ?? 0
  const ppy = box.w / vb.w
  return { x: left + ((x - vb.x) / vb.w) * box.w, y: top + ((y - vb.y) / vb.h) * box.h - h * ppy, s: 1 }
}

export interface FieldCam {
  g: StageGeo | null
  vb: Win
  tilt: boolean
  P: (x: number, y: number, h?: number) => CamPt
  /** Stage size in px (the overlay and ball layers share it) */
  W?: number
  H?: number
  /** Screen px per viewBox unit on the surface (before depth scaling) */
  ppu?: number
  /** Headshot pin size in px before depth scaling: the head circle and the stem under it (matches the .fs-pin CSS) */
  pin?: PinMetrics
}
export interface PinMetrics { head: number; stem: number }
/** The pin's CSS sizes: 27 + 30 stem on a phone, 36 + 42 from 640px, 24 + 8 on the flat stage */
export function pinMetrics(tilt: boolean, viewport = typeof window !== 'undefined' ? window.innerWidth : 390, glass = GLASS): PinMetrics {
  if (!tilt) return { head: 24, stem: 8 }
  // glass: a map-pin teardrop whose point is the spot; `stem` is the drop's tail, ring included (matches .fs-glass CSS)
  if (glass) return viewport >= 640 ? { head: 36, stem: 20 } : { head: 27, stem: 16 }
  return viewport >= 640 ? { head: 36, stem: 42 } : { head: 27, stem: 30 }
}
/** Lays the stage out so the posts and a pin over the far side just fit above the surface, with no empty band */
export function stageGeo(W: number, aspect: number, postH: number, airH = 0): StageGeo {
  const pw = W * FILL, Hp = pw / aspect, d = W * PERSP_K
  const slab = Math.max(8, Math.min(24, W * 0.03))
  const g: StageGeo = { W, pw, left: (W - pw) / 2, Hp, Yb: 0, oy: -Hp * EYE, d, slab, H: 0 }
  const top = projectPercent(g, 50, 0), mid = projectPercent(g, 0, 50)
  const pinH = W >= 640 ? 86 : 64
  // Leave room above the turf for pins, posts, and a kick/shot apex so the flight is not clipped
  const sky = Math.max(postH, W * 0.18, airH + 24)
  const need = Math.min(top.y - pinH * top.s, mid.y - sky * mid.s)
  g.Yb = -need + 8; g.oy += g.Yb
  g.H = g.Yb + g.slab + 12
  return g
}

/** The tilted stage is on unless the visitor asked for less motion, the screen is very small or the device looks slow */
export function canTilt(): boolean {
  if (typeof window === 'undefined') return false
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false
  if (window.innerWidth < 330) return false
  const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number }
  if ((nav.hardwareConcurrency ?? 8) <= 2 || (nav.deviceMemory ?? 8) < 2 || nav.connection?.saveData) return false
  return true
}
export function useTilt(): boolean {
  const [t, setT] = useState(canTilt)
  useEffect(() => {
    const f = () => setT(canTilt())
    const m = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    m?.addEventListener?.('change', f)
    window.addEventListener('resize', f)
    return () => { m?.removeEventListener?.('change', f); window.removeEventListener('resize', f) }
  }, [])
  return t
}

/** Something that stands up off the tilted surface (a player pin), anchored at a surface point in percent */
export function Billboard({ at, children, className = '', style, elRef, testId, glide: timing }: { at?: [number, number]; children: ReactNode; className?: string; style?: CSSProperties; elRef?: Ref<HTMLDivElement>; testId?: string
  /** Glide timing over the default .fs-glide: `none` jumps, `{ ms, easing }` matches a ball flight so pin and ball land together */
  glide?: 'none' | { ms: number; easing: string } }) {
  const glide = /\bfs-glide\b/.test(className)
  const rest = className.replace(/\bfs-glide\b/g, '').trim()
  const move: CSSProperties | undefined = timing === 'none' ? { transition: 'none' } : timing ? { transition: `transform ${Math.round(timing.ms)}ms ${timing.easing}` } : undefined
  return (
    <div className={`fs-bb-track${glide ? ' fs-glide' : ''}`} style={at ? { ['--fs-x' as string]: `${at[0]}%`, ['--fs-y' as string]: `${at[1]}%`, ...move } : move} data-glide={timing === 'none' ? 'none' : timing ? Math.round(timing.ms) : undefined}>
      <div ref={elRef} className={`fs-bb ${rest}`.trim()} style={style} data-testid={testId}>
        <div className="fs-up">{children}</div>
      </div>
    </div>
  )
}

const POST_Y = '#F5C400'
/** A yellow goalpost seen from the sideline: one continuous tube (base, gooseneck, crossbar and both uprights) */
export function Goalpost({ flip }: { flip?: boolean }) {
  return (
    <svg viewBox="0 0 40 100" className="block h-full w-auto" aria-hidden style={{ aspectRatio: '40 / 100', transform: flip ? 'scaleX(-1)' : undefined, overflow: 'visible' }}>
      <g fill="none" stroke={POST_Y} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 99 V71 Q7 62 16 56 L28 50 L24 2 M16 56 L12 11" />
      </g>
      <ellipse cx="7" cy="99" rx="6" ry="1.6" fill="#000" opacity=".45" />
    </svg>
  )
}

/** A basketball stanchion seen from the sideline: padded base, the arm out over the baseline, the glass and the rim */
export function Hoop({ flip }: { flip?: boolean }) {
  return (
    <svg viewBox="0 0 40 100" className="block h-full w-auto" aria-hidden style={{ aspectRatio: '40 / 100', transform: flip ? 'scaleX(-1)' : undefined, overflow: 'visible' }}>
      <path d="M1 99 h12 v-16 q0 -2 -2 -2 h-8 q-2 0 -2 2 z" fill="#23272e" stroke="#3a4049" strokeWidth=".8" />
      <path d="M7 82 V40 Q7 33 14 33 H26" fill="none" stroke="#d5dae1" strokeWidth="3.6" strokeLinecap="round" />
      <path d="M6 80 V40 Q6 32 13 32" fill="none" stroke="#fff" strokeWidth="1" opacity=".6" />
      <rect x="25" y="17" width="4.6" height="30" rx="1" fill="rgba(225,238,250,.5)" stroke="#fff" strokeWidth="1.2" />
      <path d="M29.6 43 h9" stroke="#0090e8" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M30.6 44.4 l1.8 7.5 M34.1 44.4 v8 M37.6 44.4 l-1.8 7.5 M31.6 48 h5" stroke="#f4f4ee" strokeWidth=".8" opacity=".9" />
      <ellipse cx="7" cy="99" rx="7" ry="1.6" fill="#000" opacity=".45" />
    </svg>
  )
}


/** Glass skin stanchion: a slim dark pole with a light edge, a clear backboard with an orange shooter's square, the rim and a white net */
export function GlassHoop({ flip }: { flip?: boolean }) {
  return (
    <svg viewBox="0 0 40 100" className="block h-full w-auto" aria-hidden style={{ aspectRatio: '40 / 100', transform: flip ? 'scaleX(-1)' : undefined, overflow: 'visible' }}>
      <path d="M2.5 99 h9 v-12 q0 -2 -2 -2 h-5 q-2 0 -2 2 z" fill="#15181e" fillOpacity=".85" stroke="#ffffff" strokeOpacity=".35" strokeWidth=".7" />
      <path d="M7 86 V40 Q7 33 14 33 H25.6" fill="none" stroke="#2a2f38" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M6.1 84 V40 Q6.1 32.1 13 32.1 H25" fill="none" stroke="#e8eef8" strokeWidth=".9" strokeOpacity=".75" />
      <rect x="25" y="15" width="5.4" height="33" rx="1" fill="#dff1ff" fillOpacity=".22" stroke="#f4f8ff" strokeWidth="1.1" />
      <rect x="26.2" y="34" width="3" height="9" fill="none" stroke="#0090e8" strokeWidth=".9" />
      <path d="M30.4 43.2 h8.4" stroke="#0090e8" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M31.2 44.5 l1.7 7.2 M34.6 44.5 v7.6 M38 44.5 l-1.7 7.2 M32 48 h5.2" stroke="#f4f4ee" strokeWidth=".75" opacity=".9" />
      <ellipse cx="7" cy="99" rx="6.5" ry="1.5" fill="#000" opacity=".5" />
    </svg>
  )
}

/** Goalpost sizes in yards. Stylized true side profile (not to scale): one continuous tube centered on the end line at mid-width, beyond the end line, with a short gooseneck, a nearly end-on crossbar, and two almost-overlapping uprights with a slight outward lean. The right post mirrors the left. */
const POST_TOP_YD = 24, BASE_BACK_YD = 2.2
function GoalpostAt({ g, vb, lineX, dir }: { g: StageGeo; vb: Win; lineX: number; dir: 1 | -1 }) {
  const ppy = g.pw / vb.w
  const P = (x: number, y: number, h = 0) => projectPoint(g, vb, x, y, h)
  const f = (p: { x: number; y: number }) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`
  // Local frame at mid-width of the end line: +toward runs in toward midfield along the field, up is height.
  const H = POST_TOP_YD, toward = -dir, yC = MID_Y, xBase = lineX + dir * BASE_BACK_YD
  const span = H * 0.125, lean = H * 0.035, xOB = 1.55, xIB = xOB + span
  const hShaft = H * 0.28, hBarO = H * 0.43, hBarI = H * 0.49, hTopO = H * 0.88, hTopI = H
  const base = P(xBase, yC)
  const neck = P(xBase, yC, hShaft)
  const crest = P(xBase + toward * (xOB * 0.45), yC, (hShaft + hBarO) * 0.5)
  const barO = P(xBase + toward * xOB, yC, hBarO)
  const barI = P(xBase + toward * xIB, yC, hBarI)
  const topO = P(xBase + toward * (xOB - lean), yC, hTopO)
  const topI = P(xBase + toward * (xIB - lean), yC, hTopI)
  // One uniform tube, ~3–5 px at 390 px wide. Round caps/joins so the gooseneck, bar and uprights read as one object.
  const tube = Math.max(2.8, 1.05 * ppy * base.s)
  const d = `M${f(base)} L${f(neck)} Q${f(crest)} ${f(barO)} L${f(barI)} L${f(topI)} M${f(barO)} L${f(topO)}`
  return (
    <g className="fs-post" fill="none" stroke={POST_Y} strokeWidth={tube} strokeLinecap="round" strokeLinejoin="round" data-goal={dir < 0 ? 'left' : 'right'}>
      {/* subtle ground shadow only; not a second post */}
      <ellipse cx={base.x} cy={base.y} rx={tube * 0.9} ry={tube * 0.28} fill="#000" opacity=".4" stroke="none" />
      <path d={d} />
    </g>
  )
}

/**
 * The stage. `vb` is the svg's current viewBox window so the standing pieces stay on their spot while a camera pans; `ends` are the
 * surface x positions (in vb units) of the two goalposts or hoops, `endY` their depth. With tilt off it is the plain flat surface.
 */
export function FieldStage({ tilt, aspect, children, stand, overlay, fly, weather, turfWeather, vb = FIELD_VB, className = '', testId, posts = true, kind = 'grass', ends = [-12.6, 112.6], endY = MID_Y, goalLines = [-10, 110] }: {
  tilt: boolean; aspect: string; children: ReactNode
  weather?: ReactNode
  turfWeather?: ReactNode
  /** Billboards (pins) that stand on the surface */
  stand?: ReactNode
  /** Play drawings in stage pixels, projected through the same camera as the posts */
  overlay?: (cam: FieldCam) => ReactNode
  /** HTML layer above the drawings in the same stage pixels: the ball, moved with compositor transforms, and the play tags */
  fly?: (cam: FieldCam) => ReactNode
  vb?: Win; className?: string; testId?: string; posts?: boolean
  kind?: 'grass' | 'wood'; ends?: [number, number]; endY?: number
  /** Football end lines (back of each end zone) in vb units, where the crossbars stand */
  goalLines?: [number, number]
}) {
  const [ref, W] = useWidth<HTMLDivElement>()
  const seen = useOnScreen(ref)
  const held = useRef(0)
  if (W > 0) held.current = W
  // Never lay out the stage at width 0: a first-paint or mid-scroll 0-width reading used to
  // drop the explicit height and, with contain:paint + rotateX, clip the court to a thin strip.
  const width = W > 0 ? W : held.current
  const [aw, ah] = aspect.split('/').map(Number)
  const ar = aw && ah ? aw / ah : FIELD_VB.w / FIELD_VB.h
  const wood = kind === 'wood'
  const measure = width > 0 ? width : 390
  const postH = wood ? Math.max(50, Math.min(150, measure * 0.15)) : (measure * FILL / vb.w) * POST_TOP_YD * LIFT
  const ppy = measure * FILL / vb.w
  // Field kicks apex at 28 yd; court shots at 110 court units (just above a 10-ft rim)
  const airH = (wood ? 110 : 28) * LIFT * ppy * 1.2
  // Always reserve the tilted stage's height so going offscreen cannot jump the page.
  // Drop perspective / tilt only when offscreen or the tab is hidden.
  const on = tilt && measure > 0
  const live = on && seen
  const g = on ? stageGeo(measure, ar, posts ? postH : 0, airH) : null
  const Post = kind === 'wood' ? (GLASS ? GlassHoop : Hoop) : Goalpost
  const post = (fx: number, flip: boolean) => {
    // a stanchion stands behind the baseline with its rim out over the hoop spot: the rim sits 27/40 of the svg width from the base
    if (wood && g) fx += (flip ? 1 : -1) * (0.27 * postH * vb.w) / g.pw
    const [xp, yp] = pct(fx, endY, vb)
    const q = projectPercent(g!, xp, yp)
    return <div key={fx} className={`fs-post ${flip ? 'fs-post-r' : ''}`} style={{ left: q.x, top: q.y, height: postH * q.s }}><Post flip={flip} /></div>
  }
  // Football: each goalpost is a true side-profile silhouette centered on the end line, projected through the same camera as the surface
  const goal = (lineX: number, dir: 1 | -1) => <GoalpostAt key={lineX} g={g!} vb={vb} lineX={lineX} dir={dir} />
  const stageStyle = {
    ['--fs-tilt']: `${live ? TILT : 0}deg`,
    ...(g ? { height: g.H, minHeight: g.H, perspective: live ? `${g.d}px` : 'none', perspectiveOrigin: `50% ${g.oy}px`, ['--fs-slab']: `${g.slab}px` } : { aspectRatio: aspect }),
  } as unknown as CSSProperties
  return (
    <div ref={ref} className={`fs fs-${kind}${GLASS ? ' fs-glass' : ''} ${live ? 'fs-3d' : 'fs-flat'} ${!seen ? 'fs-idle' : ''} ${className}`} data-testid={testId} data-tilt={tilt ? '1' : '0'}
      style={stageStyle}>
      <div className="fs-plane" style={g ? { position: 'absolute', left: g.left, width: g.pw, top: g.Yb - g.Hp, height: g.Hp } : { aspectRatio: aspect }}>
        {children}
        {turfWeather}
        {stand}
        {on && <div className="fs-slab" aria-hidden />}
      </div>
      {weather && <div className="wx-stage" aria-hidden>{weather}</div>}
      {g && posts && wood && <div className="fs-posts" aria-hidden>{post(ends[0], false)}{post(ends[1], true)}</div>}
      {g && posts && !wood && (
        <svg className="fs-posts" width={g.W} height={g.H} viewBox={`0 0 ${g.W} ${g.H}`} aria-hidden data-testid="goalposts" style={{ overflow: 'visible' }}>
          {goal(goalLines[0], -1)}{goal(goalLines[1], 1)}
        </svg>
      )}
      {(overlay || fly) && (() => {
        const W = g?.W ?? measure, H = g?.H ?? Math.max(1, measure / ar)
        const P = g ? (x: number, y: number, h = 0) => projectPoint(g, vb, x, y, h) : (x: number, y: number, h = 0) => projectFlat({ w: W, h: H }, vb, x, y, h)
        const cam: FieldCam = { g, vb, tilt: !!g, P, W, H, ppu: (g ? g.pw : W) / vb.w, pin: pinMetrics(live) }
        return (
          <>
            {overlay && (
              <svg className="fs-play" width={W} height={H} viewBox={`0 0 ${W} ${H}`} data-testid="play-3d" style={{ overflow: 'visible' }}>
                {overlay(cam)}
              </svg>
            )}
            {fly && <div className="fs-fly" style={{ width: W, height: H }} data-testid="play-fly">{fly(cam)}</div>}
          </>
        )
      })()}
    </div>
  )
}

const initials = (name: string) => name.replace(/\./g, ' ').split(/\s+/).filter(Boolean).map(w => w[0]).filter(c => /[A-Za-z]/.test(c)).slice(0, 2).join('').toUpperCase()

/** ESPN headshot url sized for the pin, from a full headshot url or an ESPN athlete id */
export function pinPhoto(src?: string, espnId?: string, league: 'nfl' | 'nba' | 'mens-college-basketball' = 'nfl'): string | undefined {
  const m = src ? /^https:\/\/a\.espncdn\.com(\/i\/[^?]+)$/.exec(src) : null
  if (m) return `https://a.espncdn.com/combiner/i?img=${m[1]}&w=110&h=80`
  if (src) return src
  if (espnId && /^\d{3,}$/.test(espnId)) return `https://a.espncdn.com/combiner/i?img=/i/headshots/${league}/players/full/${espnId}.png&w=110&h=80`
  return undefined
}

/** Images already decoded this session, so a pin that remounts for the same player paints its photo on the first frame */
const loadedPhotos = new Set<string>()
/** Warm the browser cache for headshots that are likely to show next (recent plays), so the pin does not open on a blank circle */
export function preloadPhotos(urls: (string | undefined)[]) {
  if (typeof Image === 'undefined') return
  for (const u of urls) {
    if (!u || loadedPhotos.has(u)) continue
    const im = new Image()
    im.decoding = 'async'
    im.onload = () => { loadedPhotos.add(u) }
    im.src = u
  }
}

/**
 * The pin: a headshot in a ring. Classic: on a thin white stem down to the ball. Glass: a map-pin teardrop in team color whose point is
 * the spot. Team-color initials (or the jersey) show until the photo has loaded, then the photo fades in, so there is never a blank white circle.
 */
export function PinFace({ name, photo, jersey, color, label }: { name: string; photo?: string; jersey?: number | string; color: string; label?: string }) {
  const [bad, setBad] = useState<string | undefined>()
  const [ready, setReady] = useState<string | undefined>(() => (photo && loadedPhotos.has(photo) ? photo : undefined))
  const show = photo && bad !== photo
  const loaded = show && ready === photo
  const onImg = (el: HTMLImageElement | null) => { if (el && photo && el.complete && el.naturalWidth > 0 && ready !== photo) { loadedPhotos.add(photo); setReady(photo) } }
  const ini = jersey !== undefined && jersey !== '' ? `${jersey}` : initials(name)
  return (
    <div className="fs-pin" title={label ?? name} aria-label={label ?? name} role="img" data-testid="field-pin" data-name={name} data-photo={show ? (loaded ? 'ready' : 'loading') : 'none'} style={{ ['--pin-c' as string]: color }}>
      {GLASS && (
        <svg className="fs-pin-drop" viewBox="0 0 40 56" preserveAspectRatio="none" aria-hidden>
          <path d="M20 55 C 15.5 46, 1 35.5, 1 20 A 19 19 0 1 1 39 20 C 39 35.5, 24.5 46, 20 55 Z" fill={color} stroke="#fff" strokeWidth="2" strokeOpacity=".9" />
        </svg>
      )}
      <span className="fs-pin-head">
        <span className="fs-pin-ini" aria-hidden>{ini}</span>
        {show && <img ref={onImg} src={photo} alt="" decoding="async" className={loaded ? 'is-ready' : undefined}
          onLoad={() => { if (photo) { loadedPhotos.add(photo); setReady(photo) } }} onError={() => setBad(photo)} />}
      </span>
      <span className="fs-pin-stem" />
    </div>
  )
}

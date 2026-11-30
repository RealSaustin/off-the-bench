import { memo, type ReactNode, type Ref } from 'react'
import { LOGO } from '../ui'
import { GLASS, glowColor } from '../hub/vizSkin'

/** Court units are px at 10 per foot: x 0 to 940 baseline to baseline, y 0 to 500 sideline to sideline */
export const COURT_W = 940
export const COURT_H = 500
export const HOOP_L = { x: 52, y: 250 }
export const HOOP_R = { x: 888, y: 250 }
/** The court plus the dark stained apron all round, with a team band behind each baseline, as drawn on the stage */
export const COURT_VB = { x: -78, y: -42, w: 1096, h: 584 }

const LINE = '#f6f1e6'
const SANS = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"

function Half({ flip, color, logo }: { flip: boolean; color: string; logo?: string }) {
  const f = (x: number) => (flip ? COURT_W - x : x)
  const sweep = flip ? 0 : 1
  const paintX = flip ? COURT_W - 190 : 0
  return (
    <g>
      <rect x={paintX} y={170} width={190} height={160} fill={color} fillOpacity={0.9} />
      <rect x={paintX} y={170} width={190} height={160} fill="url(#ctPaintGloss)" />
      {logo && (
        <image href={logo} x={f(95) - 44} y={250 - 44} width={88} height={88} opacity={0.22} preserveAspectRatio="xMidYMid meet" />
      )}
      <g stroke={LINE} strokeWidth={3.2} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <rect x={paintX} y={170} width={190} height={160} />
        <path d={`M ${f(190)} 190 A 60 60 0 0 ${sweep} ${f(190)} 310`} />
        <path d={`M ${f(190)} 190 A 60 60 0 0 ${1 - sweep} ${f(190)} 310`} strokeDasharray="10 10" strokeOpacity={0.75} />
        <path d={`M ${f(0)} 30 L ${f(141.5)} 30 A 237.5 237.5 0 0 ${sweep} ${f(141.5)} 470 L ${f(0)} 470`} />
        <path d={`M ${f(52)} 210 A 40 40 0 0 ${sweep} ${f(52)} 290`} strokeWidth={2.6} />
      </g>
      {/* backboard and rim as they lie on the floor below the stanchion */}
      <line x1={f(40)} y1={220} x2={f(40)} y2={280} strokeWidth={5} stroke="#1a1a1a" strokeLinecap="round" />
      <circle cx={f(52)} cy={250} r={9.5} stroke="#0090e8" strokeWidth={3.2} fill="none" />
    </g>
  )
}

/** The team band behind one baseline: team color, abbreviation big and sideways, like an end zone */
function Band({ left, color, abbr, stretch }: { left: boolean; color: string; abbr: string; stretch: number }) {
  const x0 = left ? COURT_VB.x + 8 : COURT_W + 6, w = -COURT_VB.x - 14
  const fs = Math.min(54, (stretch > 1 ? 120 : 150) / Math.max(2, abbr.length * 0.72))
  return (
    <g data-band={left ? 'left' : 'right'}>
      <rect x={x0} y={0} width={w} height={COURT_H} rx={10} fill={color} />
      <rect x={x0} y={0} width={w} height={COURT_H} rx={10} fill="url(#ctBandShade)" />
      <g transform={`translate(${x0 + w / 2} ${COURT_H / 2}) scale(1 ${stretch}) rotate(${left ? -90 : 90})`}>
        <text textAnchor="middle" dominantBaseline="central" fontFamily={SANS} fontWeight={700} fontSize={fs} fill="#f6f8f2" style={{ letterSpacing: fs * 0.08 }}>{abbr.toUpperCase()}</text>
      </g>
    </g>
  )
}

function Base({ homeAbbr, awayAbbr, homeColor, awayColor, homeLogo, awayLogo, swap, stretch }: { homeAbbr: string; awayAbbr: string; homeColor: string; awayColor: string; homeLogo?: string; awayLogo?: string; swap: boolean; stretch: number }) {
  const [L, R] = swap ? [{ c: awayColor, a: awayAbbr, logo: awayLogo }, { c: homeColor, a: homeAbbr, logo: homeLogo }] : [{ c: homeColor, a: homeAbbr, logo: homeLogo }, { c: awayColor, a: awayAbbr, logo: awayLogo }]
  return (
    <g>
      <rect x={COURT_VB.x} y={COURT_VB.y} width={COURT_VB.w} height={COURT_VB.h} fill="url(#ctPlanks)" />
      <rect x={COURT_VB.x} y={COURT_VB.y} width={COURT_VB.w} height={COURT_VB.h} fill="#241308" opacity={0.55} />
      <rect x={0} y={0} width={COURT_W} height={COURT_H} fill="url(#ctPlanks)" />
      <rect x={0} y={0} width={COURT_W} height={COURT_H} fill="url(#ctSeams)" />
      <rect x={0} y={0} width={COURT_W} height={COURT_H} fill="url(#ctPool)" />
      <rect x={0} y={0} width={COURT_W} height={COURT_H} fill="url(#ctLight)" />
      <Band left color={L.c} abbr={L.a} stretch={stretch} />
      <Band left={false} color={R.c} abbr={R.a} stretch={stretch} />
      <Half flip={false} color={L.c} logo={L.logo} />
      <Half flip color={R.c} logo={R.logo} />
      <g stroke={LINE} strokeWidth={3.6} fill="none" strokeLinejoin="round">
        <rect x={0} y={0} width={COURT_W} height={COURT_H} rx={2} />
        <line x1={COURT_W / 2} y1={0} x2={COURT_W / 2} y2={COURT_H} />
        <circle cx={COURT_W / 2} cy={250} r={60} />
        <circle cx={COURT_W / 2} cy={250} r={20} stroke={L.c} strokeWidth={5} fill="none" opacity={0.55} />
        <circle cx={COURT_W / 2} cy={250} r={20} stroke={LINE} strokeWidth={2.2} />
      </g>
      {/* small Off the Bench mark at center court */}
      <g data-testid="court-mark" transform={`translate(${COURT_W / 2} 250) scale(1 ${stretch})`} opacity={0.95}>
        <image href={LOGO} x={-48} y={-26} width={96} height={52} preserveAspectRatio="xMidYMid meet" />
      </g>
    </g>
  )
}
const CourtBase = memo(Base)

/** Glass court (default skin): one neon line pass, drawn twice: a wide soft stroke in the half's color for the glow, then the bright core */
const NEON = '#f3f6ff'
function GlassHalf({ flip, color }: { flip: boolean; color: string }) {
  const f = (x: number) => (flip ? COURT_W - x : x)
  const sweep = flip ? 0 : 1
  const paintX = flip ? COURT_W - 190 : 0
  const lines = (
    <>
      <rect x={paintX} y={170} width={190} height={160} />
      <path d={`M ${f(190)} 190 A 60 60 0 0 ${sweep} ${f(190)} 310`} />
      <path d={`M ${f(0)} 30 L ${f(141.5)} 30 A 237.5 237.5 0 0 ${sweep} ${f(141.5)} 470 L ${f(0)} 470`} />
      <path d={`M ${f(52)} 210 A 40 40 0 0 ${sweep} ${f(52)} 290`} />
    </>
  )
  return (
    <g data-half={flip ? 'right' : 'left'}>
      <rect x={flip ? COURT_W / 2 : 0} y={0} width={COURT_W / 2} height={COURT_H} fill={color} fillOpacity={0.1} />
      <rect x={paintX} y={170} width={190} height={160} fill={color} fillOpacity={0.3} />
      <g stroke={color} strokeWidth={11} strokeOpacity={0.32} fill="none" strokeLinecap="round" strokeLinejoin="round">{lines}</g>
      <g stroke={NEON} strokeWidth={3} strokeOpacity={0.92} fill="none" strokeLinecap="round" strokeLinejoin="round">
        {lines}
        <path d={`M ${f(190)} 190 A 60 60 0 0 ${1 - sweep} ${f(190)} 310`} strokeDasharray="10 10" strokeOpacity={0.5} />
      </g>
      {/* backboard and rim footprint on the floor below the stanchion */}
      <line x1={f(40)} y1={220} x2={f(40)} y2={280} strokeWidth={4} stroke={NEON} strokeOpacity={0.55} strokeLinecap="round" />
      <circle cx={f(52)} cy={250} r={9.5} stroke="#0090e8" strokeWidth={3.2} fill="none" />
    </g>
  )
}
/** Team abbreviation lying on the glass just outside each baseline, small and quiet */
function GlassTag({ left, color, abbr, stretch }: { left: boolean; color: string; abbr: string; stretch: number }) {
  const x = left ? -22 : COURT_W + 22
  return (
    <g data-band={left ? 'left' : 'right'} transform={`translate(${x} ${COURT_H / 2}) scale(1 ${stretch}) rotate(${left ? -90 : 90})`}>
      <text textAnchor="middle" dominantBaseline="central" fontFamily={SANS} fontWeight={800} fontSize={26} fill={color} fillOpacity={0.95} stroke="#0b0c10" strokeWidth={3} paintOrder="stroke" style={{ letterSpacing: 4 }}>{abbr.toUpperCase()}</text>
    </g>
  )
}
function GlassBase({ homeAbbr, awayAbbr, homeColor, awayColor, swap, stretch }: { homeAbbr: string; awayAbbr: string; homeColor: string; awayColor: string; homeLogo?: string; awayLogo?: string; swap: boolean; stretch: number }) {
  const [L, R] = (swap ? [{ c: awayColor, a: awayAbbr }, { c: homeColor, a: homeAbbr }] : [{ c: homeColor, a: homeAbbr }, { c: awayColor, a: awayAbbr }]).map(t => ({ ...t, c: glowColor(t.c) }))
  return (
    <g data-skin="glass">
      {/* the floating glass slab: dark translucent fill, a sheen, an orange rim light; no blur filters */}
      <rect x={-42} y={-42} width={COURT_W + 84} height={COURT_H + 84} rx={18} fill="#0b0d12" fillOpacity={0.7} />
      <rect x={-42} y={-42} width={COURT_W + 84} height={COURT_H + 84} rx={18} fill="url(#ctGlassSheen)" />
      <rect x={-42} y={-42} width={COURT_W + 84} height={COURT_H + 84} rx={18} fill="none" stroke="#0090e8" strokeOpacity={0.18} strokeWidth={14} />
      <rect x={-42} y={-42} width={COURT_W + 84} height={COURT_H + 84} rx={18} fill="none" stroke="#8fd0ff" strokeOpacity={0.55} strokeWidth={2} />
      <GlassHalf flip={false} color={L.c} />
      <GlassHalf flip color={R.c} />
      <g fill="none" strokeLinejoin="round">
        <g stroke="#0090e8" strokeOpacity={0.3} strokeWidth={12}>
          <rect x={0} y={0} width={COURT_W} height={COURT_H} rx={2} />
          <line x1={COURT_W / 2} y1={0} x2={COURT_W / 2} y2={COURT_H} />
          <circle cx={COURT_W / 2} cy={250} r={60} />
        </g>
        <g stroke={NEON} strokeOpacity={0.95} strokeWidth={3.4}>
          <rect x={0} y={0} width={COURT_W} height={COURT_H} rx={2} />
          <line x1={COURT_W / 2} y1={0} x2={COURT_W / 2} y2={COURT_H} />
          <circle cx={COURT_W / 2} cy={250} r={60} />
          <circle cx={COURT_W / 2} cy={250} r={20} strokeWidth={2.2} strokeOpacity={0.7} />
        </g>
      </g>
      <GlassTag left color={L.c} abbr={L.a} stretch={stretch} />
      <GlassTag left={false} color={R.c} abbr={R.a} stretch={stretch} />
      <g data-testid="court-mark" transform={`translate(${COURT_W / 2} 250) scale(1 ${stretch})`} opacity={0.55}>
        <image href={LOGO} x={-40} y={-22} width={80} height={44} preserveAspectRatio="xMidYMid meet" />
      </g>
    </g>
  )
}
const CourtGlass = memo(GlassBase)

/**
 * Hardwood court, top down, in the same Gametime language as the field: light maple, pale lines, team colored keys and a team band
 * behind each baseline, a small Off the Bench mark at center court. Children draw on top in court units.
 * `swap` puts the away team on the left (the live page does, matching the header).
 */
function Court({ homeAbbr, awayAbbr, homeColor = '#c8102e', awayColor = '#1d428a', homeLogo, awayLogo, swap = false, stretch = 1, children, svgRef, className = '', glass = GLASS }: {
  homeAbbr: string; awayAbbr: string; homeColor?: string; awayColor?: string; homeLogo?: string; awayLogo?: string; swap?: boolean; stretch?: number
  /** Glass skin (default) or the classic hardwood */
  glass?: boolean
  children?: ReactNode; svgRef?: Ref<SVGSVGElement>; className?: string
}) {
  return (
    <svg ref={svgRef} viewBox={`${COURT_VB.x} ${COURT_VB.y} ${COURT_VB.w} ${COURT_VB.h}`} preserveAspectRatio="xMidYMid slice" className={`absolute inset-0 h-full w-full ${className}`} aria-label="Basketball court" role="img" data-testid="court" data-skin={glass ? 'glass' : 'classic'}>
      <defs>
        <pattern id="ctPlanks" width="240" height="36" patternUnits="userSpaceOnUse">
          <rect width="240" height="12" fill="#e0b57a" />
          <rect y="12" width="240" height="12" fill="#d4a466" />
          <rect y="24" width="240" height="12" fill="#c89658" />
          <rect y="11.4" width="240" height="1.2" fill="#8a5a22" opacity="0.28" />
          <rect y="23.4" width="240" height="1.2" fill="#8a5a22" opacity="0.28" />
          <rect y="35.4" width="240" height="1.2" fill="#8a5a22" opacity="0.28" />
          <rect x="40" width="1" height="12" fill="#7a4a18" opacity="0.2" />
          <rect x="150" y="12" width="1" height="12" fill="#7a4a18" opacity="0.2" />
          <rect x="90" y="24" width="1" height="12" fill="#7a4a18" opacity="0.2" />
        </pattern>
        <pattern id="ctSeams" width="470" height="48" patternUnits="userSpaceOnUse"><rect x="130" width="1" height="24" fill="#7a4a18" opacity="0.16" /><rect x="350" y="24" width="1" height="24" fill="#7a4a18" opacity="0.16" /></pattern>
        <radialGradient id="ctPool" cx="50%" cy="42%" r="72%"><stop offset="0" stopColor="#fff6e0" stopOpacity="0.28" /><stop offset="0.55" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#1a0d04" stopOpacity="0.38" /></radialGradient>
        <linearGradient id="ctLight" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.1" /><stop offset="0.45" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity="0.18" /></linearGradient>
        <linearGradient id="ctPaintGloss" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.16" /><stop offset="0.55" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity="0.2" /></linearGradient>
        <linearGradient id="ctGlassSheen" x1="0" x2="0.35" y1="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.1" /><stop offset="0.4" stopColor="#fff" stopOpacity="0.02" /><stop offset="1" stopColor="#0090e8" stopOpacity="0.07" /></linearGradient>
        <linearGradient id="ctBandShade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity="0.22" /></linearGradient>
      </defs>
      {glass ? <CourtGlass homeAbbr={homeAbbr} awayAbbr={awayAbbr} homeColor={homeColor} awayColor={awayColor} swap={swap} stretch={stretch} /> : <CourtBase homeAbbr={homeAbbr} awayAbbr={awayAbbr} homeColor={homeColor} awayColor={awayColor} homeLogo={homeLogo} awayLogo={awayLogo} swap={swap} stretch={stretch} />}
      {children}
    </svg>
  )
}
export default Court

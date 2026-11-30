import { memo, type ReactNode, type Ref } from 'react'
import { LOGO } from '../../ui'
import { GLASS, glowColor } from '../../hub/vizSkin'

/** Field units are yards. x 0 is the home goal line, x 100 the away goal line, end zones run -10 to 0 and 100 to 110. y runs 0 to 53.3 across. */
export const FIELD_W = 120
export const FIELD_H = 53.3
/** The field plus a grass apron all round, as drawn on the Gametime stage */
export const FIELD_VB = { x: -14, y: -4.2, w: 128, h: 61.7 }
export const MID_Y = FIELD_H / 2

const LINE = '#e6eed8'
const ZONE_LINE = '#c9d8b4'
const SANS = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"

/** One end zone, Gametime style: team color with a pale border, the abbreviation big and sideways, the team logo by the near sideline */
function zoneLabel(name: string | undefined, abbr: string) {
  const n = (name ?? '').trim()
  if (n && n.length <= 11 && n.toUpperCase() !== abbr.toUpperCase()) return n
  return abbr
}
function Zone({ x0, color, abbr, name, logo, left, stretch }: { x0: number; color: string; abbr: string; name?: string; logo?: string; left: boolean; stretch: number }) {
  const cx = x0 + 5
  const label = zoneLabel(name, abbr).toUpperCase()
  // letters run along the depth, so they are stretched with the stage to read as large as Gametime's
  const fs = Math.min(7.2, (stretch > 1 ? 13.5 : 20) / Math.max(2, label.length * 0.7))
  return (
    <g data-zone={left ? 'left' : 'right'}>
      <rect x={x0 + 0.45} y={0.45} width={9.1} height={FIELD_H - 0.9} rx={1.1} fill={color} />
      <rect x={x0 + 0.45} y={0.45} width={9.1} height={FIELD_H - 0.9} rx={1.1} fill="url(#fldZoneShade)" />
      <g transform={`translate(${cx} ${MID_Y + (left ? -3.2 : 3.2)}) scale(1 ${stretch}) rotate(${left ? -90 : 90})`}>
        <text textAnchor="middle" dominantBaseline="central" fontFamily={SANS} fontWeight={800} fontSize={fs} fill="#f6f8f2" style={{ letterSpacing: fs * 0.06 }}>{label}</text>
      </g>
      {logo && <g transform={`translate(${cx} ${left ? FIELD_H - 5.2 : 5.2}) scale(1 ${Math.min(stretch, 1.6)}) rotate(${left ? -90 : 90})`}><image href={logo} x={-2.6} y={-2.6} width={5.2} height={5.2} preserveAspectRatio="xMidYMid meet" /></g>}
    </g>
  )
}

/** 2D posts for the flat (no-tilt) field: a base behind the end line, a neck, a thick crossbar and short upright marks. */
function FlatPosts() {
  const yC = MID_Y
  return (
    <g fill="none" stroke="#F5C400" strokeWidth={1.15} strokeLinecap="round" strokeLinejoin="round" data-testid="flat-posts">
      {([-10, 110] as const).map((line, i) => {
        const dir: 1 | -1 = i === 0 ? -1 : 1
        const toward = -dir
        const base = line + dir * 2.2
        const barO = base + toward * 1.55
        const barI = barO + toward * 3
        return (
          <g key={line} data-goal={dir < 0 ? 'left' : 'right'}>
            <path d={`M ${base} ${yC} L ${barO} ${yC} L ${barI} ${yC} M ${barO} ${yC} v ${-1.4} M ${barI} ${yC} v ${-1.6}`} />
          </g>
        )
      })}
    </g>
  )
}

function Base({ homeAbbr, awayAbbr, homeColor, awayColor, homeLogo, awayLogo, homeName, awayName, flatPosts, swap, stretch }: { homeAbbr: string; awayAbbr: string; homeColor: string; awayColor: string; homeLogo?: string; awayLogo?: string; homeName?: string; awayName?: string; flatPosts?: boolean; swap?: boolean; stretch: number }) {
  // numbers sit by both sidelines, broadcast style, with a midfield 50 and arrows pointing toward it
  const num = (x: number, n: number, arrow: -1 | 0 | 1, y: number, key: string) => {
    const [a, b] = String(n).padStart(2, '0').split('')
    return (
      <g key={key} transform={`translate(${x} ${y}) scale(1 ${stretch})`}>
        <text x={-0.55} textAnchor="end" dominantBaseline="central">{a}</text>
        <text x={0.55} textAnchor="start" dominantBaseline="central">{b}</text>
        {arrow !== 0 && <path d={arrow < 0 ? 'M -5.2 0 l 1.4 -0.8 v 1.6 z' : 'M 5.2 0 l -1.4 -0.8 v 1.6 z'} />}
      </g>
    )
  }
  const nums: Array<[number, number, -1 | 0 | 1]> = [[10, 10, -1], [20, 20, -1], [30, 30, -1], [40, 40, -1], [50, 50, 0], [60, 40, 1], [70, 30, 1], [80, 20, 1], [90, 10, 1]]
  const [L, R] = swap
    ? [{ color: awayColor, abbr: awayAbbr, name: awayName, logo: awayLogo }, { color: homeColor, abbr: homeAbbr, name: homeName, logo: homeLogo }]
    : [{ color: homeColor, abbr: homeAbbr, name: homeName, logo: homeLogo }, { color: awayColor, abbr: awayAbbr, name: awayName, logo: awayLogo }]
  return (
    <g>
      {/* mowing stripes over the turf, then a vignette toward the edges */}
      {Array.from({ length: 24 }, (_, i) => {
        const x = -10 + i * 5
        return <rect key={x} x={x} y={0} width={5} height={FIELD_H} fill={i % 2 ? '#0c1a08' : '#f3ffe0'} opacity={i % 2 ? 0.14 : 0.05} />
      })}
      <rect x={FIELD_VB.x} y={FIELD_VB.y} width={FIELD_VB.w} height={FIELD_VB.h} fill="url(#fldLight)" />
      <Zone x0={-10} color={L.color} abbr={L.abbr} name={L.name} logo={L.logo} left stretch={stretch} />
      <Zone x0={100} color={R.color} abbr={R.abbr} name={R.name} logo={R.logo} left={false} stretch={stretch} />
      <g stroke={LINE} fill="none" strokeLinecap="round">
        <rect x={-10} y={0} width={FIELD_W} height={FIELD_H} rx={1.5} strokeWidth={0.62} strokeOpacity={0.92} />
        <rect x={-9.55} y={0.45} width={9.1} height={FIELD_H - 0.9} rx={1.1} stroke={ZONE_LINE} strokeWidth={0.32} strokeOpacity={0.85} />
        <rect x={100.45} y={0.45} width={9.1} height={FIELD_H - 0.9} rx={1.1} stroke={ZONE_LINE} strokeWidth={0.32} strokeOpacity={0.85} />
        {[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(x => <line key={x} x1={x} y1={0} x2={x} y2={FIELD_H} strokeWidth={x === 50 ? 0.62 : 0.5} strokeOpacity={0.9} />)}
        {[5, 15, 25, 35, 45, 55, 65, 75, 85, 95].map(x => <line key={x} x1={x} y1={0} x2={x} y2={FIELD_H} strokeWidth={0.28} strokeOpacity={0.45} />)}
        {/* hash ticks at NFL spacing, every yard */}
        {Array.from({ length: 99 }, (_, i) => i + 1).filter(x => x % 5 !== 0).map(x => (
          <g key={`h${x}`} strokeOpacity={0.7} strokeWidth={0.22}>
            <line x1={x} y1={0} x2={x} y2={1.6} />
            <line x1={x} y1={FIELD_H - 1.6} x2={x} y2={FIELD_H} />
            <line x1={x} y1={22.4} x2={x} y2={24.2} />
            <line x1={x} y1={29.1} x2={x} y2={30.9} />
          </g>
        ))}
        <line x1={50} y1={-1.6} x2={50} y2={0} strokeWidth={0.5} strokeOpacity={0.86} />
      </g>
      <g fill={LINE} fillOpacity={0.92} fontFamily={SANS} fontWeight={700} fontSize={3.5}>
        {nums.map(([x, n, a]) => num(x, n, a, FIELD_H - 6.2, `n${x}`))}
      </g>
      <g fill={LINE} fillOpacity={0.55} fontFamily={SANS} fontWeight={700} fontSize={3.1}>
        {nums.map(([x, n, a]) => num(x, n, a, 6.2, `f${x}`))}
      </g>
      {flatPosts && <FlatPosts />}
      {/* small Off the Bench mark at midfield */}
      <g data-testid="field-mark" transform={`translate(50 ${MID_Y - 3}) scale(1 ${stretch})`} opacity={0.92}>
        <image href={LOGO} x={-8} y={-4.4} width={16} height={8.8} preserveAspectRatio="xMidYMid meet" />
      </g>
    </g>
  )
}
const FieldBase = memo(Base)

/** Glass field (default skin): a floating dark translucent slab, glowing yard lines, end zones tinted in team colors */
const NEON = '#eef5ff'
function GlassBase({ homeAbbr, awayAbbr, homeColor, awayColor, homeName, awayName, swap, stretch, flatPosts }: { homeAbbr: string; awayAbbr: string; homeColor: string; awayColor: string; homeName?: string; awayName?: string; swap?: boolean; stretch: number; flatPosts?: boolean }) {
  const num = (x: number, n: number, arrow: -1 | 0 | 1, y: number, key: string) => {
    const [a, b] = String(n).padStart(2, '0').split('')
    return (
      <g key={key} transform={`translate(${x} ${y}) scale(1 ${stretch})`}>
        <text x={-0.55} textAnchor="end" dominantBaseline="central">{a}</text>
        <text x={0.55} textAnchor="start" dominantBaseline="central">{b}</text>
        {arrow !== 0 && <path d={arrow < 0 ? 'M -5.2 0 l 1.4 -0.8 v 1.6 z' : 'M 5.2 0 l -1.4 -0.8 v 1.6 z'} />}
      </g>
    )
  }
  const nums: Array<[number, number, -1 | 0 | 1]> = [[10, 10, -1], [20, 20, -1], [30, 30, -1], [40, 40, -1], [50, 50, 0], [60, 40, 1], [70, 30, 1], [80, 20, 1], [90, 10, 1]]
  const [L, R] = (swap
    ? [{ color: awayColor, abbr: awayAbbr, name: awayName }, { color: homeColor, abbr: homeAbbr, name: homeName }]
    : [{ color: homeColor, abbr: homeAbbr, name: homeName }, { color: awayColor, abbr: awayAbbr, name: awayName }]).map(t => ({ ...t, color: glowColor(t.color) }))
  const zone = (x0: number, t: typeof L, left: boolean) => {
    const label = zoneLabel(t.name, t.abbr).toUpperCase()
    const fs = Math.min(6.6, (stretch > 1 ? 13 : 19) / Math.max(2, label.length * 0.7))
    return (
      <g data-zone={left ? 'left' : 'right'}>
        <rect x={x0} y={0} width={10} height={FIELD_H} fill={t.color} fillOpacity={0.34} />
        <rect x={x0 + 0.5} y={0.5} width={9} height={FIELD_H - 1} rx={0.8} fill="none" stroke={t.color} strokeOpacity={0.55} strokeWidth={1.1} />
        <g transform={`translate(${x0 + 5} ${MID_Y}) scale(1 ${stretch}) rotate(${left ? -90 : 90})`}>
          <text textAnchor="middle" dominantBaseline="central" fontFamily={SANS} fontWeight={800} fontSize={fs} fill="#f6f8ff" fillOpacity={0.92} style={{ letterSpacing: fs * 0.08 }}>{label}</text>
        </g>
      </g>
    )
  }
  return (
    <g data-skin="glass">
      <rect x={-12.4} y={-2.6} width={FIELD_W + 4.8} height={FIELD_H + 5.2} rx={2.2} fill="#0b0d12" fillOpacity={0.7} />
      <rect x={-12.4} y={-2.6} width={FIELD_W + 4.8} height={FIELD_H + 5.2} rx={2.2} fill="url(#fldGlassSheen)" />
      <rect x={-12.4} y={-2.6} width={FIELD_W + 4.8} height={FIELD_H + 5.2} rx={2.2} fill="none" stroke="#0090e8" strokeOpacity={0.2} strokeWidth={1.6} />
      <rect x={-12.4} y={-2.6} width={FIELD_W + 4.8} height={FIELD_H + 5.2} rx={2.2} fill="none" stroke="#8fd0ff" strokeOpacity={0.5} strokeWidth={0.25} />
      {/* faint 10-yard bands in white, no turf color: the same dark glass as the court */}
      {Array.from({ length: 10 }, (_, i) => <rect key={i} x={i * 10} y={0} width={10} height={FIELD_H} fill="#ffffff" fillOpacity={i % 2 ? 0.035 : 0} />)}
      {zone(-10, L, true)}
      {zone(100, R, false)}
      <g fill="none" strokeLinecap="round">
        {/* glow pass then the bright core */}
        <g stroke="#ffffff" strokeOpacity={0.14} strokeWidth={1.5}>
          {[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(x => <line key={x} x1={x} y1={0} x2={x} y2={FIELD_H} />)}
        </g>
        <rect x={-10} y={0} width={FIELD_W} height={FIELD_H} rx={1} stroke="#0090e8" strokeOpacity={0.32} strokeWidth={1.6} />
        <g stroke={NEON}>
          <rect x={-10} y={0} width={FIELD_W} height={FIELD_H} rx={1} strokeWidth={0.5} strokeOpacity={0.95} />
          {[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(x => <line key={x} x1={x} y1={0} x2={x} y2={FIELD_H} strokeWidth={x === 50 || x === 0 || x === 100 ? 0.5 : 0.36} strokeOpacity={0.88} />)}
          {[5, 15, 25, 35, 45, 55, 65, 75, 85, 95].map(x => <line key={x} x1={x} y1={0} x2={x} y2={FIELD_H} strokeWidth={0.22} strokeOpacity={0.35} />)}
          {Array.from({ length: 99 }, (_, i) => i + 1).filter(x => x % 5 !== 0).map(x => (
            <g key={`h${x}`} strokeOpacity={0.45} strokeWidth={0.18}>
              <line x1={x} y1={0} x2={x} y2={1.4} />
              <line x1={x} y1={FIELD_H - 1.4} x2={x} y2={FIELD_H} />
              <line x1={x} y1={22.6} x2={x} y2={24} />
              <line x1={x} y1={29.3} x2={x} y2={30.7} />
            </g>
          ))}
        </g>
      </g>
      <g fill={NEON} fillOpacity={0.85} fontFamily={SANS} fontWeight={700} fontSize={3.4}>
        {nums.map(([x, n, a]) => num(x, n, a, FIELD_H - 6.2, `n${x}`))}
      </g>
      <g fill={NEON} fillOpacity={0.45} fontFamily={SANS} fontWeight={700} fontSize={3}>
        {nums.map(([x, n, a]) => num(x, n, a, 6.2, `f${x}`))}
      </g>
      <g data-testid="field-mark" transform={`translate(50 ${MID_Y - 3}) scale(1 ${stretch})`} opacity={0.55}>
        <image href={LOGO} x={-7} y={-3.85} width={14} height={7.7} preserveAspectRatio="xMidYMid meet" />
      </g>
      {flatPosts && <FlatPosts />}
    </g>
  )
}
const FieldGlass = memo(GlassBase)

/**
 * The football field, top down, Gametime style: grass shows through from the stage, pale lines every 10 yards, team end zones with
 * the abbreviation sideways and a small Off the Bench mark at midfield. Children draw on top in field units.
 * `swap` puts the away team's end zone on the left (the live page does, matching the header); `stretch` lifts the numbers so they
 * read upright on the tilted stage.
 */
export default function Field({ homeAbbr, awayAbbr, homeColor, awayColor, homeLogo, awayLogo, homeName, awayName, flatPosts = true, swap = false, stretch = 1, children, svgRef, viewBox, className = '', glass = GLASS }: {
  homeAbbr: string; awayAbbr: string; homeColor: string; awayColor: string; homeLogo?: string; awayLogo?: string
  /** End-zone word, usually the short nickname; long names fall back to the abbreviation */
  homeName?: string; awayName?: string
  /** Draw the goalposts flat on the field (off when FieldStage stands them up) */
  flatPosts?: boolean; swap?: boolean; stretch?: number
  children?: ReactNode; svgRef?: Ref<SVGSVGElement>; viewBox?: string; className?: string
  /** Glass skin (default) or the classic turf */
  glass?: boolean
}) {
  const vb = viewBox ?? `${FIELD_VB.x} ${FIELD_VB.y} ${FIELD_VB.w} ${FIELD_VB.h}`
  return (
    <svg ref={svgRef} viewBox={vb} preserveAspectRatio="xMidYMid slice" className={`absolute inset-0 h-full w-full ${className}`} aria-label="Football field" role="img" data-skin={glass ? 'glass' : 'classic'}>
      <defs>
        <radialGradient id="fldLight" cx="50%" cy="40%" r="75%"><stop offset="0" stopColor="#f6ffd8" stopOpacity="0.14" /><stop offset="0.55" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity="0.32" /></radialGradient>
        <linearGradient id="fldGlassSheen" x1="0" x2="0.3" y1="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.09" /><stop offset="0.45" stopColor="#fff" stopOpacity="0.015" /><stop offset="1" stopColor="#0090e8" stopOpacity="0.06" /></linearGradient>
        <linearGradient id="fldZoneShade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity="0.18" /></linearGradient>
      </defs>
      {glass ? <FieldGlass homeAbbr={homeAbbr} awayAbbr={awayAbbr} homeColor={homeColor} awayColor={awayColor} homeName={homeName} awayName={awayName} swap={swap} stretch={stretch} flatPosts={flatPosts} /> : <FieldBase homeAbbr={homeAbbr} awayAbbr={awayAbbr} homeColor={homeColor} awayColor={awayColor} homeLogo={homeLogo} awayLogo={awayLogo} homeName={homeName} awayName={awayName} flatPosts={flatPosts} swap={swap} stretch={stretch} />}
      {children}
    </svg>
  )
}

import { isFootball, liveBreak, liveClock, otLabel, type HubGame, type Play, type Sport } from './espn'
import { elapsed } from './playFeed'

/** Column-first Scores grid: stack down, at most 4 rows, fewer when there are fewer games. */
export function scoreGridRows(n: number): number {
  if (n <= 0) return 1
  return Math.min(4, n)
}

export function parseHex(hex?: string | null): { r: number; g: number; b: number } | null {
  if (!hex) return null
  const h = hex.trim().replace(/^#/, '')
  const s = h.length === 3 ? h.split('').map(c => c + c).join('') : h
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return null
  return { r: parseInt(s.slice(0, 2), 16), g: parseInt(s.slice(2, 4), 16), b: parseInt(s.slice(4, 6), 16) }
}

function lum({ r, g, b }: { r: number; g: number; b: number }): number {
  const f = (v: number) => {
    const x = v / 255
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

/** Contrast ratio of a color on black (#000). */
export function contrastOnBlack(c: { r: number; g: number; b: number }): number {
  return (lum(c) + 0.05) / 0.05
}

const WHITE = '#f4f4ee'
/** AA large-text threshold: scores are big display type */
const MIN_CONTRAST = 3

function hexOf(c: { r: number; g: number; b: number }): string {
  return '#' + [c.r, c.g, c.b].map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')
}

/** Team primary on a black tile. Dark colors lighten until they read, or fall back to white. */
export function scoreColor(hex?: string | null): string {
  const c = parseHex(hex)
  if (!c) return WHITE
  if (contrastOnBlack(c) >= MIN_CONTRAST) return hexOf(c)
  // Near-black or gray has no hue to keep, so white reads cleaner than a lifted gray
  if (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) < 16) return WHITE
  for (let t = 0.12; t <= 0.9; t += 0.06) {
    const lit = {
      r: Math.round(c.r + (255 - c.r) * t),
      g: Math.round(c.g + (255 - c.g) * t),
      b: Math.round(c.b + (255 - c.b) * t),
    }
    if (contrastOnBlack(lit) >= MIN_CONTRAST) return hexOf(lit)
  }
  return WHITE
}

const GLOW_FALLBACK = '#33a9ff'
const GLOW_INK = '#6a7384' // visible cool mist for black / charcoal uniforms

/**
 * Home-team color for a soft-light tile glow. Dark hues are lifted so they
 * actually bloom on a near-black card; near-white hues are pulled down so
 * the highlight does not blow out; true black / gray uses a cool mist
 * instead of the brand orange (which would mis-paint the team).
 */
export function teamGlow(hex?: string | null): string {
  const c = parseHex(hex)
  if (!c) return GLOW_FALLBACK
  const span = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)
  const L = lum(c)
  if (L >= 0.72) {
    return hexOf({
      r: Math.round(c.r * 0.62),
      g: Math.round(c.g * 0.62),
      b: Math.round(c.b * 0.62),
    })
  }
  if (span < 16 && L < 0.12) return GLOW_INK
  if (L < 0.08 || contrastOnBlack(c) < 1.6) {
    for (let t = 0.1; t <= 0.85; t += 0.05) {
      const lit = {
        r: Math.round(c.r + (255 - c.r) * t),
        g: Math.round(c.g + (255 - c.g) * t),
        b: Math.round(c.b + (255 - c.b) * t),
      }
      if (lum(lit) >= 0.14) return hexOf(lit)
    }
  }
  return hexOf(c)
}

type RGB = { r: number; g: number; b: number }

function toHsl({ r, g, b }: RGB): { h: number; s: number; l: number } {
  const R = r / 255, G = g / 255, B = b / 255
  const max = Math.max(R, G, B), min = Math.min(R, G, B), l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === R ? ((G - B) / d + (G < B ? 6 : 0)) : max === G ? (B - R) / d + 2 : (R - G) / d + 4
  return { h: h / 6, s, l }
}

function fromHsl(h: number, s: number, l: number): RGB {
  if (s === 0) { const v = Math.round(l * 255); return { r: v, g: v, b: v } }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q
  const f = (t: number) => {
    const x = t < 0 ? t + 1 : t > 1 ? t - 1 : t
    return x < 1 / 6 ? p + (q - p) * 6 * x : x < 1 / 2 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p
  }
  return { r: Math.round(f(h + 1 / 3) * 255), g: Math.round(f(h) * 255), b: Math.round(f(h - 1 / 3) * 255) }
}

/** WCAG contrast ratio between two colors. */
export function contrastRatio(a: RGB, b: RGB): number {
  const x = lum(a), y = lum(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** Lightest part of a score tile behind the names (hover fill). Text is checked against this. */
export const TILE_BG = '#2a2e3a'
/** WCAG AA for normal text */
export const AA = 4.5

/** No usable hue (black, charcoal, gray, silver, white). */
const isNeutral = (c: RGB) => toHsl(c).s < 0.2 || Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) < 24
/** Too dark to read or glow on the dark tile: near-black or deep navy. */
const isDeep = (c: RGB) => toHsl(c).l < 0.18
/** True when ESPN's primary is too dark or has no hue for the dark UI (black, navy, charcoal). */
export function isDarkTeamColor(hex?: string | null): boolean {
  const c = parseHex(hex)
  return !!c && (isDeep(c) || (isNeutral(c) && toHsl(c).l < 0.5))
}

/**
 * Tile tint for one team from ESPN's colors. Keeps a usable primary; swaps a
 * black / navy / gray primary for ESPN's alternateColor when that has a hue;
 * otherwise lifts the primary's own hue. Black-and-silver teams get a cool mist.
 * Undefined when ESPN sent no colors (the tile shows a neutral glass tint).
 */
export function teamTint(primary?: string | null, alternate?: string | null): string | undefined {
  const p = parseHex(primary), a = parseHex(alternate)
  const base = p && !isNeutral(p) && !isDeep(p) ? p
    : a && !isNeutral(a) && toHsl(a).l <= 0.85 ? a // a cream or pastel alternate would wash the team out; lift the primary instead
      : p && !isNeutral(p) ? p
        : null
  if (!base) return p || a ? GLOW_INK : undefined
  const { h, s, l } = toHsl(base)
  return hexOf(fromHsl(h, Math.min(s, 0.92), Math.min(0.6, Math.max(0.42, l))))
}

/**
 * Team-name color that meets WCAG AA on the tile. A usable primary is lightened
 * along its own hue; a black / navy / gray primary uses ESPN's alternateColor
 * when it passes, else the lightened alternate or primary, else white.
 */
export function teamInk(primary?: string | null, alternate?: string | null, bg = TILE_BG, min = AA): string {
  const p = parseHex(primary), a = parseHex(alternate), back = parseHex(bg)!
  const lift = (c: RGB): string | undefined => {
    const { h, s, l } = toHsl(c)
    for (let L = l; L <= 0.97; L += 0.02) {
      const x = fromHsl(h, s, L)
      if (contrastRatio(x, back) >= min) return hexOf(x)
    }
    return undefined
  }
  const order: RGB[] = []
  if (p && !isNeutral(p) && !isDeep(p)) order.push(p)
  if (a && contrastRatio(a, back) >= min && !isNeutral(a)) order.push(a)
  if (a && !isNeutral(a)) order.push(a)
  if (p && !isNeutral(p)) order.push(p)
  if (a && contrastRatio(a, back) >= min) order.push(a)
  for (const c of order) { const out = lift(c); if (out) return out }
  return WHITE
}

type TintSide = { abbr: string; name?: string; color?: string; altColor?: string }
/** CSS vars for both halves: --team-glow (home, right) and --team-glow-away (away, left). A team ESPN sent no color for is left unset, so CSS shows the neutral glass tint. */
export function tileTints(g: { sport: string; home: TintSide; away: TintSide }): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, s] of [['--team-glow', g.home], ['--team-glow-away', g.away]] as const) {
    const t = teamTint(s.color, s.altColor)
    if (t) out[k] = t
    else logMissingTeamColor(g.sport, s)
  }
  return out
}

const noColorLogged = new Set<string>()
/** Logs (once per team) when ESPN sent no team color, so the neutral tint is traceable. */
export function logMissingTeamColor(sport: string, side: { abbr: string; name?: string; color?: string; altColor?: string }): void {
  if (side.color || side.altColor) return
  const k = `${sport}:${side.abbr}`
  if (noColorLogged.has(k)) return
  noColorLogged.add(k)
  console.info(`[OTB] no ESPN team color for ${sport.toUpperCase()} ${side.abbr}${side.name ? ` (${side.name})` : ''}: neutral tint`)
}

/** Upcoming-game spread as 'POR -2.5'. Pick'em stays Pick'em. */
export function tileSpread(line?: string): string | undefined {
  if (!line) return undefined
  const t = line.trim()
  if (/^(even|pk|pick)/i.test(t)) return "Pick'em"
  const by = /^([A-Z0-9]{2,5})\s+by\s+(\d+(?:\.\d+)?)$/i.exec(t)
  if (by) return `${by[1].toUpperCase()} -${by[2]}`
  const m = /^([A-Z0-9]{2,5})\s*-\s*(\d+(?:\.\d+)?)$/.exec(t)
  if (m) return `${m[1]} -${m[2]}`
  return t
}

const mmss = (sec: number) => {
  const s = Math.max(0, Math.round(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * Live-tile context from real plays when the sequence proves a scoring run,
 * e.g. '8-2 in last 1:41'. Undefined when there is no such run (never guessed).
 */
export function liveContext(plays: Play[] | undefined, sport: Sport): string | undefined {
  return liveContextInfo(plays, sport)?.text
}

export function liveContextInfo(plays: Play[] | undefined, sport: Sport): { text: string; side: 'home' | 'away' } | undefined {
  if (!plays?.length) return undefined
  const chrono = [...plays].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
  let i = -1
  for (let k = chrono.length - 1; k >= 0; k--) if (chrono[k].scoring && chrono[k].team) { i = k; break }
  if (i < 0) return undefined
  const p = chrono[i]
  const me = p.team!
  const them = me === 'home' ? 'away' : 'home'
  const delta = (k: number) => {
    const prev = k > 0 ? chrono[k - 1] : { homeScore: 0, awayScore: 0 }
    return { home: Math.max(0, chrono[k].homeScore - prev.homeScore), away: Math.max(0, chrono[k].awayScore - prev.awayScore) }
  }
  let text: string | undefined
  if (!isFootball(sport)) {
    let a = 0, b = 0, best: { a: number; b: number; start: number } | null = null
    for (let k = i; k >= 0 && i - k < 200; k--) {
      const d = delta(k)
      a += d[me]; b += d[them]
      if (b * 2 > a && a > 0) break
      if (d[me] > 0 && a >= 8 && b * 3 <= a && (!best || a - b > best.a - best.b)) best = { a, b, start: k }
    }
    if (best) {
      const start = chrono[best.start]
      const span = elapsed(sport, p.period, p.clock) - elapsed(sport, start.period, start.clock)
      text = span > 0 ? `${best.a}-${best.b} in last ${mmss(span)}` : `${best.a}-${best.b}`
    }
  } else {
    let a = 0, start = i
    for (let k = i; k >= 0; k--) {
      const d = delta(k)
      if (d[them] > 0) break
      a += d[me]
      start = k
    }
    if (a >= 10) {
      const startP = chrono[start]
      const span = elapsed(sport, p.period, p.clock) - elapsed(sport, startP.period, startP.clock)
      text = span > 0 ? `${a}-0 in last ${mmss(span)}` : `${a} unanswered`
    }
  }
  return text ? { text, side: me } : undefined
}


const ORD = ['', '1st', '2nd', '3rd', '4th']

/** Compact live clock, Real-style: '10:58 2nd', '5:35 4th', 'Halftime', 'End 3rd', 'OT'. */
export function tileClock(g: HubGame): string {
  if (g.state !== 'in') return liveClock(g)
  const br = liveBreak(g)
  if (br) return br.kind === 'half' ? 'Halftime' : br.text
  const clock = g.clock || ''
  const p = g.period || 0
  const ot = otLabel(g.sport, p)
  // College football overtime has no game clock (ESPN sends 0:00)
  if (ot && g.sport === 'cfb' && (!clock || /^0?0:00(\.0+)?$/.test(clock))) return ot
  if (ot) return `${clock} ${ot}`.trim()
  return `${clock} ${ORD[p] ?? `${p}th`}`.trim()
}

/**
 * Sides of a live cell's 1px accent outline in a column-first grid of `rows` rows.
 * Every live cell has a complete box. Shared edges between two live cells are
 * painted once (this cell's south and east, the neighbor's north/west skipped)
 * so they collapse to a single 1px accent line, not a double line and not gray.
 * Pregame and final cells have no sides.
 */
export function liveEdges(live: boolean[], i: number, rows: number): Array<'n' | 's' | 'e' | 'w'> {
  if (!live[i] || rows < 1) return []
  const col = Math.floor(i / rows), row = i % rows
  const at = (c: number, r: number) => r >= 0 && r < rows && c >= 0 && !!live[c * rows + r]
  const out: Array<'n' | 's' | 'e' | 'w'> = ['s', 'e']
  if (!at(col, row - 1)) out.push('n')
  if (!at(col - 1, row)) out.push('w')
  return out
}

/** Prefer the short nickname when it is short enough that it will not be cut mid-word; otherwise the abbreviation. */
export function fitTeamName(short: string | undefined, abbr: string, maxChars = 8): string {
  const s = (short || '').trim()
  const a = (abbr || '').trim()
  if (s && s.length <= maxChars) return s
  return a || s
}

/** True when a live clock is under 1:00 in the 4th/OT (2nd half or OT for CBB). Halftime and end-of-period are not red. */
export function clockIsRed(g: Pick<HubGame, 'state' | 'sport' | 'period' | 'clock' | 'shortDetail'>): boolean {
  if (g.state !== 'in') return false
  if (liveBreak(g)) return false
  const crunch = g.sport === 'cbb' ? g.period >= 2 : g.period >= 4
  if (!crunch || !g.clock) return false
  const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(g.clock.trim())
  if (m) return +m[1] < 1
  return false
}

export type CoverSide = 'home' | 'away' | 'push'

/** Parse ESPN's DraftKings line (e.g. "DEN -12.5") into a home-oriented spread. Undefined when there is no usable line. */
export function parseHomeSpread(line: string | undefined, home: { abbr: string; short?: string }, away: { abbr: string; short?: string }): { homeSpread: number; favored: 'home' | 'away' | 'even'; text: string } | undefined {
  if (!line) return undefined
  const t = line.trim()
  if (/^(even|pk|pick)/i.test(t)) return { homeSpread: 0, favored: 'even', text: "Pick'em" }
  const m = /^([A-Za-z0-9.&/+-]{1,8})\s*(?:by\s+|-\s*)(\d+(?:\.\d+)?)$/i.exec(t)
  if (!m) return undefined
  const who = m[1].toUpperCase()
  const pts = Number(m[2])
  const is = (s: { abbr: string; short?: string }) => s.abbr.toUpperCase() === who || (s.short ? s.short.toUpperCase() === who : false)
  if (is(home)) return { homeSpread: -pts, favored: 'home', text: `${home.abbr} -${pts}` }
  if (is(away)) return { homeSpread: pts, favored: 'away', text: `${away.abbr} -${pts}` }
  return undefined
}

/** Who is covering: home score plus the home spread versus the away score. */
export function spreadCover(homeScore: number, awayScore: number, homeSpread: number): CoverSide {
  const adj = homeScore + homeSpread - awayScore
  if (adj === 0) return 'push'
  return adj > 0 ? 'home' : 'away'
}

export interface LiveCover {
  text: string
  status: CoverSide
  covering?: 'home' | 'away'
}

/** Live cover read-out from the DK line already on the game. Hidden when there is no line or the game is not live with scores. */
type CoverGame = {
  state: HubGame['state']
  line?: string
  home: { abbr: string; short?: string; score?: number | null }
  away: { abbr: string; short?: string; score?: number | null }
}
export function liveCover(g: CoverGame): LiveCover | undefined {
  const parsed = parseHomeSpread(g.line, g.home, g.away)
  if (!parsed) return undefined
  if (g.state !== 'in' || g.home.score == null || g.away.score == null) return { text: parsed.text, status: 'push' }
  const status = spreadCover(g.home.score, g.away.score, parsed.homeSpread)
  return { text: parsed.text, status, covering: status === 'push' ? undefined : status }
}

/** Split a slate into Live, Upcoming and Final. Favorites lead each section but never move across sections. */
export function groupScoreSections(games: HubGame[], fav: (g: HubGame) => boolean = () => false): { live: HubGame[]; pre: HubGame[]; post: HubGame[] } {
  const favFirst = (list: HubGame[]) => {
    const f = list.filter(fav)
    return f.length ? [...f, ...list.filter(g => !fav(g))] : list
  }
  return {
    live: favFirst(games.filter(g => g.state === 'in')),
    pre: favFirst(games.filter(g => g.state === 'pre')),
    post: favFirst(games.filter(g => g.state === 'post')),
  }
}

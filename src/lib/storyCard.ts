/**
 * Story-size (1080x1920) share images in the OTB look: near-black, orange, condensed italic numbers, raccoon mark and site URL.
 * Two templates: a final recap and a single player's performance. Drawn on a canvas in the browser.
 *
 * Cross-origin art (ESPN logos and headshots) is fetched as a blob through ESPN's image combiner (it sends
 * Access-Control-Allow-Origin: *) and drawn from that blob, so the canvas is never tainted and toBlob always works.
 * Any picture that cannot be loaded is simply left out.
 */
export interface StoryTeam { abbr: string; name: string; logo?: string; tint: string; score?: number | null; win?: boolean; record?: string }
export interface StoryPerformer { name: string; abbr: string; line: string; headshot?: string; logo?: string; tint: string }
export interface RecapStory {
  /** "NBA" */
  league: string
  /** "Final", "Final/OT" */
  status: string
  date: string
  away: StoryTeam
  home: StoryTeam
  /** ESPN home win chance, oldest first (only real data) */
  wp?: number[]
  performers: StoryPerformer[]
  /** Our saved pregame sim, when one exists */
  sim?: { away: number; home: number; note: string }
  /** Period starts in wp: index and label */
  marks?: { i: number; label: string }[]
  venue?: string
}
export interface StoryStat { v: string; l: string }
export interface PlayerStory {
  league: string
  /** "Final" or the live clock */
  status: string
  date: string
  first: string
  last: string
  meta: string
  headshot?: string
  team: StoryTeam
  opp: StoryTeam
  /** Is the player's team at home */
  home: boolean
  big: StoryStat[]
  extra: string[]
  /** Recap card title when this was shared from a fun card (Player of the Game, Rough Day, …) */
  badge?: string
  /** Game result, e.g. "PIT 27 at DEN 5" */
  result?: string
  /** Compact secondary numbers (rush yards for a passer, shooting splits, …) */
  secondary?: StoryStat[]
  /** Every box score number, by group (empty groups left out) */
  all?: { label: string; stats: StoryStat[] }[]
  /** Full box-score sheet for the Detailed share: zeros included, untouched categories omitted */
  sheet?: { label: string; stats: StoryStat[] }[]
}

export const STORY_W = 1080, STORY_H = 1920
export const ORANGE = '#0090e8', BG = '#0b0b0b', INK = '#f4f4ee', SOFT = '#c4c0b6', MUTE = '#8a877f'
const COND = '"Barlow Condensed", "Arial Narrow", Impact, sans-serif'
const SANS = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif'
export const cond = (n: number, w = 900) => `italic ${w} ${n}px ${COND}`
export const sans = (n: number, w = 600) => `${w} ${n}px ${SANS}`

/** Where people can find the app; the live host when it is a real one */
export function siteHost(): string {
  const h = typeof location !== 'undefined' ? location.host : ''
  return !h || /^(localhost|127\.|0\.0\.0\.0|\[::1\]|\d+\.\d+\.\d+\.\d+)/.test(h) ? 'lilac-cipher-r42e.here.now' : h
}

/** ESPN image through its combiner (CORS enabled, resized); other URLs unchanged */
export function corsImg(url: string | undefined, w: number, h = w): string | undefined {
  if (!url) return undefined
  const m = /^https:\/\/a\.espncdn\.com(\/(?:i|photo)\/[^?]+)/.exec(url)
  if (m) return `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${w}&h=${h}`
  if (/^https:\/\/a\.espncdn\.com\/combiner\/i\?/.test(url)) return url
  return url
}

export type Pic = CanvasImageSource & { width: number; height: number }
/** Fetch as a blob (never taints the canvas). Null on any failure or after a timeout. */
export async function loadPic(url: string | undefined, ms = 7000): Promise<Pic | null> {
  if (!url) return null
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : undefined
  const t = setTimeout(() => ctl?.abort(), ms)
  try {
    const r = await fetch(url, { mode: 'cors', credentials: 'omit', signal: ctl?.signal })
    if (!r.ok) return null
    const b = await r.blob()
    if (!/^image\//.test(b.type) && b.size < 64) return null
    if (typeof createImageBitmap === 'function') { try { return await createImageBitmap(b) } catch { /* fall through to <img> */ } }
    const u = URL.createObjectURL(b)
    try {
      return await new Promise<HTMLImageElement | null>(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = u })
    } finally { setTimeout(() => URL.revokeObjectURL(u), 2000) }
  } catch { return null } finally { clearTimeout(t) }
}

export async function fontsReady() {
  const d = document as Document & { fonts?: FontFaceSet }
  if (!d.fonts) return
  try { await Promise.all([d.fonts.load(cond(100, 900)), d.fonts.load(cond(100, 800)), d.fonts.load(sans(40, 700)), d.fonts.load(sans(40, 500))]) } catch { /* system fonts */ }
}

export const brand = (p: string) => new URL(p, document.baseURI).href

export function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath()
}
/** Shrink the font until the text fits */
export function fitText(ctx: CanvasRenderingContext2D, text: string, max: number, size: number, font: (n: number) => string, min = 18) {
  let n = size
  ctx.font = font(n)
  while (n > min && ctx.measureText(text).width > max) { n -= 2; ctx.font = font(n) }
  return n
}
export function clip(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text
  let t = text
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1)
  return t + '…'
}
export function rgba(hex: string, a: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return `rgba(0,144,232,${a})`
  const n = parseInt(m[1], 16)
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`
}
/** Draw an image inside a box keeping its aspect (contain) */
export function contain(ctx: CanvasRenderingContext2D, p: Pic, x: number, y: number, w: number, h: number) {
  const s = Math.min(w / p.width, h / p.height), dw = p.width * s, dh = p.height * s
  ctx.drawImage(p, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
}

export async function backdrop(ctx: CanvasRenderingContext2D, glow: string) {
  ctx.fillStyle = BG; ctx.fillRect(0, 0, STORY_W, STORY_H)
  let g = ctx.createRadialGradient(STORY_W * 0.85, -60, 40, STORY_W * 0.85, -60, 1100)
  g.addColorStop(0, 'rgba(0,144,232,.34)'); g.addColorStop(1, 'rgba(0,144,232,0)')
  ctx.fillStyle = g; ctx.fillRect(0, 0, STORY_W, STORY_H)
  g = ctx.createRadialGradient(STORY_W * 0.1, STORY_H + 80, 40, STORY_W * 0.1, STORY_H + 80, 1100)
  g.addColorStop(0, rgba(glow, 0.3)); g.addColorStop(1, rgba(glow, 0))
  ctx.fillStyle = g; ctx.fillRect(0, 0, STORY_W, STORY_H)
  ctx.fillStyle = ORANGE; ctx.fillRect(0, 0, STORY_W, 12)
}

export async function header(ctx: CanvasRenderingContext2D, kicker: string, sub: string) {
  const logo = await loadPic(brand('brand/badge-blue-black-384.webp'))
  if (logo) { const bw = 280; contain(ctx, logo, 64, 100, bw, Math.round(bw * logo.height / logo.width)) }
  else { ctx.fillStyle = ORANGE; ctx.font = cond(84); ctx.textAlign = 'left'; ctx.fillText('OTB', 64, 180) }
  ctx.textAlign = 'right'
  ctx.font = sans(30, 800)
  const kw = ctx.measureText(kicker).width + 52
  ctx.fillStyle = 'rgba(0,144,232,.16)'; rr(ctx, STORY_W - 64 - kw, 108, kw, 62, 31); ctx.fill()
  ctx.fillStyle = ORANGE; ctx.fillText(kicker, STORY_W - 64 - 26, 150)
  ctx.fillStyle = MUTE; ctx.font = sans(30, 600); ctx.fillText(sub, STORY_W - 64, 220)
  ctx.textAlign = 'left'
}

export async function footer(ctx: CanvasRenderingContext2D) {
  const y = STORY_H - 150
  ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fillRect(64, y - 34, STORY_W - 128, 2)
  const mark = await loadPic(brand('brand/badge-blue-black-384.webp'))
  const bw = 220, bh = mark ? Math.round(bw * mark.height / mark.width) : 0
  if (mark) contain(ctx, mark, 64, y + 8, bw, bh)
  ctx.fillStyle = ORANGE; ctx.font = sans(32, 800); ctx.fillText(clip(ctx, siteHost(), STORY_W - 64 - 64 - bw - 24), 64 + bw + 24, y + 46 + bh * 0.15)
  ctx.textAlign = 'right'; ctx.fillStyle = MUTE; ctx.font = sans(24, 600); ctx.fillText('Scores · sims · recaps', STORY_W - 64, y + 46); ctx.textAlign = 'left'
}

/** Win chance line: home colour above the 50% line, away colour below */
export function wpLine(ctx: CanvasRenderingContext2D, wp: number[], x: number, y: number, w: number, h: number, home: StoryTeam, away: StoryTeam) {
  const step = Math.max(1, Math.floor(wp.length / 300))
  const pts = wp.filter((_, i) => i % step === 0 || i === wp.length - 1)
  const X = (i: number) => x + (i / (pts.length - 1)) * w, Y = (p: number) => y + (1 - p) * h
  ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.setLineDash([10, 10]); ctx.lineWidth = 2
  ctx.beginPath(); ctx.moveTo(x, y + h / 2); ctx.lineTo(x + w, y + h / 2); ctx.stroke(); ctx.setLineDash([])
  for (const [tint, top] of [[home.tint, true], [away.tint, false]] as const) {
    ctx.save(); ctx.beginPath(); ctx.rect(x - 4, top ? y - 6 : y + h / 2, w + 8, h / 2 + 6); ctx.clip()
    ctx.beginPath(); ctx.moveTo(X(0), y + h / 2); pts.forEach((p, i) => ctx.lineTo(X(i), Y(p))); ctx.lineTo(X(pts.length - 1), y + h / 2); ctx.closePath()
    ctx.fillStyle = rgba(tint, 0.22); ctx.fill()
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(X(i), Y(p)) : ctx.moveTo(X(i), Y(p))))
    ctx.strokeStyle = tint; ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore()
  }
  ctx.font = sans(26, 700); ctx.fillStyle = home.tint; ctx.fillText(`${home.abbr} ▲`, x, y + 26)
  ctx.fillStyle = away.tint; ctx.fillText(`${away.abbr} ▼`, x, y + h - 6)
}

export const done = (cv: HTMLCanvasElement) => new Promise<Blob>((res, rej) => cv.toBlob(b => (b ? res(b) : rej(new Error('canvas'))), 'image/png'))
function canvas() {
  const cv = document.createElement('canvas'); cv.width = STORY_W; cv.height = STORY_H
  return { cv, ctx: cv.getContext('2d')! }
}

export async function renderRecap(r: RecapStory): Promise<Blob> {
  await fontsReady()
  const { cv, ctx } = canvas()
  const winner = r.home.win ? r.home : r.away.win ? r.away : r.home
  await backdrop(ctx, winner.tint)
  await header(ctx, `${r.league} · ${r.status}`.toUpperCase(), r.date)
  const [la, lh, ...faces] = await Promise.all([loadPic(corsImg(r.away.logo, 400)), loadPic(corsImg(r.home.logo, 400)), ...r.performers.map(p => loadPic(p.headshot ? corsImg(p.headshot, 280, 204) : corsImg(p.logo, 200)))])
  // Teams
  let y = 300
  for (const [t, logo] of [[r.away, la], [r.home, lh]] as const) {
    const H = 270
    ctx.fillStyle = 'rgba(255,255,255,.05)'; rr(ctx, 56, y, STORY_W - 112, H, 36); ctx.fill()
    ctx.fillStyle = t.tint; rr(ctx, 56, y, 14, H, 7); ctx.fill()
    if (logo) contain(ctx, logo, 104, y + 45, 180, 180)
    else { ctx.fillStyle = t.tint; ctx.beginPath(); ctx.arc(194, y + H / 2, 84, 0, Math.PI * 2); ctx.fill() }
    const dim = t.win === false
    ctx.fillStyle = dim ? MUTE : INK
    fitText(ctx, t.abbr, 300, 112, n => cond(n)); ctx.fillText(t.abbr, 320, y + 140)
    ctx.fillStyle = MUTE; ctx.font = sans(32, 600); ctx.fillText(clip(ctx, [t.name, t.record].filter(Boolean).join(' · '), 380), 322, y + 196)
    if (t.score != null) {
      ctx.textAlign = 'right'; ctx.fillStyle = dim ? MUTE : t.win ? ORANGE : INK; ctx.font = cond(210); ctx.fillText(String(t.score), STORY_W - 100, y + 205); ctx.textAlign = 'left'
    }
    y += H + 28
  }
  // Our pregame sim
  if (r.sim) {
    y += 6
    ctx.fillStyle = 'rgba(0,144,232,.10)'; rr(ctx, 56, y, STORY_W - 112, 112, 28); ctx.fill()
    ctx.fillStyle = ORANGE; ctx.font = sans(26, 800); ctx.fillText('OUR PREGAME SIM', 96, y + 46)
    ctx.fillStyle = INK; ctx.font = cond(54, 800); ctx.fillText(`${r.away.abbr} ${r.sim.away} · ${r.home.abbr} ${r.sim.home}`, 96, y + 94)
    ctx.textAlign = 'right'; ctx.fillStyle = SOFT; ctx.font = sans(30, 700); ctx.fillText(clip(ctx, r.sim.note, 430), STORY_W - 96, y + 72); ctx.textAlign = 'left'
    y += 140
  }
  // ESPN win probability
  if (r.wp && r.wp.length >= 4) {
    y += 14
    ctx.fillStyle = MUTE; ctx.font = sans(26, 800); ctx.fillText('WIN PROBABILITY', 64, y + 26)
    ctx.textAlign = 'right'; ctx.font = sans(22, 600); ctx.fillText('IN-GAME', STORY_W - 64, y + 26); ctx.textAlign = 'left'
    wpLine(ctx, r.wp, 64, y + 48, STORY_W - 128, r.sim ? 170 : 210, r.home, r.away)
    y += (r.sim ? 170 : 210) + 84
  }
  // Top performers
  const room = STORY_H - 210 - y - 60
  const rowH = Math.min(124, Math.floor(room / Math.max(1, r.performers.length)))
  const list = r.performers.slice(0, Math.max(0, Math.floor(room / 96)))
  if (list.length) {
    ctx.fillStyle = MUTE; ctx.font = sans(26, 800); ctx.fillText('TOP PERFORMERS', 64, y + 26)
    y += 52
    list.forEach((p, i) => {
      const cy = y + i * rowH, face = faces[i], S = Math.min(96, rowH - 18)
      ctx.save(); ctx.beginPath(); ctx.arc(64 + S / 2, cy + S / 2 + 6, S / 2, 0, Math.PI * 2); ctx.closePath(); ctx.fillStyle = rgba(p.tint, 0.35); ctx.fill(); ctx.clip()
      if (face) { if (p.headshot) { const s = S * 1.35 / face.width; ctx.drawImage(face, 64 + S / 2 - (face.width * s) / 2, cy + 6, face.width * s, face.height * s) } else contain(ctx, face, 64 + S * 0.15, cy + 6 + S * 0.15, S * 0.7, S * 0.7) }
      ctx.restore()
      ctx.fillStyle = INK; ctx.font = sans(38, 700); ctx.fillText(clip(ctx, p.name, 560), 64 + S + 28, cy + 46)
      ctx.fillStyle = p.tint; ctx.font = sans(28, 800); ctx.textAlign = 'right'; ctx.fillText(p.abbr, STORY_W - 64, cy + 46); ctx.textAlign = 'left'
      ctx.fillStyle = SOFT; ctx.font = sans(30, 500); ctx.fillText(clip(ctx, p.line, STORY_W - 128 - S - 28), 64 + S + 28, cy + 90)
    })
  }
  await footer(ctx)
  return done(cv)
}

export async function renderPlayer(p: PlayerStory): Promise<Blob> {
  await fontsReady()
  const { cv, ctx } = canvas()
  await backdrop(ctx, p.team.tint)
  await header(ctx, `${p.league} · ${p.status}`.toUpperCase(), p.date)
  const [shot, logo, oppLogo] = await Promise.all([loadPic(corsImg(p.headshot, 1040, 756)), loadPic(corsImg(p.team.logo, 500)), loadPic(corsImg(p.opp.logo, 160))])
  // Hero panel in the team colour
  const X = 56, Y = 290, W = STORY_W - 112, H = 700
  ctx.save(); rr(ctx, X, Y, W, H, 44); ctx.clip()
  const g = ctx.createLinearGradient(0, Y, 0, Y + H); g.addColorStop(0, rgba(p.team.tint, 0.62)); g.addColorStop(1, rgba(p.team.tint, 0.08))
  ctx.fillStyle = '#141414'; ctx.fillRect(X, Y, W, H); ctx.fillStyle = g; ctx.fillRect(X, Y, W, H)
  if (logo) { ctx.globalAlpha = shot ? 0.16 : 0.9; contain(ctx, logo, shot ? X + W - 470 : X + (W - 460) / 2, shot ? Y + 24 : Y + 130, 460, 460); ctx.globalAlpha = 1 }
  if (shot) { const s = Math.min(W / shot.width, (H - 40) / shot.height) * 1.0, dw = shot.width * s, dh = shot.height * s; ctx.drawImage(shot, X + (W - dw) / 2, Y + H - dh, dw, dh) }
  const fade = ctx.createLinearGradient(0, Y + H - 220, 0, Y + H); fade.addColorStop(0, 'rgba(11,11,11,0)'); fade.addColorStop(1, 'rgba(11,11,11,.85)')
  ctx.fillStyle = fade; ctx.fillRect(X, Y + H - 220, W, 220)
  ctx.restore()
  // Name
  let y = Y + H + 64
  ctx.fillStyle = SOFT; ctx.font = sans(44, 600); ctx.fillText(clip(ctx, p.first, W), 64, y)
  ctx.fillStyle = INK; fitText(ctx, p.last.toUpperCase(), STORY_W - 128, 150, n => cond(n)); ctx.fillText(p.last.toUpperCase(), 60, y + 128)
  ctx.fillStyle = p.team.tint; ctx.font = sans(32, 700); ctx.fillText(clip(ctx, p.meta, STORY_W - 128), 64, y + 184)
  // Big numbers
  y += 224
  const cols = p.big.slice(0, 4), cw = (STORY_W - 128) / Math.max(3, cols.length)
  cols.forEach((s, i) => {
    const cx = 64 + i * cw
    ctx.fillStyle = i === 0 ? ORANGE : INK; fitText(ctx, s.v, cw - 44, 150, n => cond(n)); ctx.fillText(s.v, cx, y + 128)
    ctx.fillStyle = MUTE; ctx.font = sans(28, 800); ctx.fillText(clip(ctx, s.l, cw - 16), cx + 4, y + 172)
  })
  y += 232
  ctx.fillStyle = SOFT; ctx.font = sans(32, 500)
  p.extra.slice(0, 2).forEach((l, i) => ctx.fillText(clip(ctx, l, STORY_W - 128), 64, y + i * 46))
  // Matchup strip
  const my = STORY_H - 318
  ctx.fillStyle = 'rgba(255,255,255,.05)'; rr(ctx, 56, my, STORY_W - 112, 104, 52); ctx.fill()
  const away = p.home ? p.opp : p.team, home = p.home ? p.team : p.opp
  const al = p.home ? oppLogo : logo, hl = p.home ? logo : oppLogo
  if (al) contain(ctx, al, 88, my + 20, 64, 64)
  if (hl) contain(ctx, hl, STORY_W - 152, my + 20, 64, 64)
  const sc = (t: StoryTeam) => (t.score != null ? ` ${t.score}` : '')
  ctx.textAlign = 'center'; ctx.fillStyle = INK; ctx.font = cond(54, 800)
  ctx.fillText(`${away.abbr}${sc(away)}  @  ${home.abbr}${sc(home)}`, STORY_W / 2, my + 70); ctx.textAlign = 'left'
  await footer(ctx)
  return done(cv)
}

/** Share sheet with the PNG where the browser can (phones), else a download. */
export async function shareImage(blob: Blob, name: string, title: string, mode: 'auto' | 'download' = 'auto'): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const ext = /mp4/.test(blob.type) ? 'mp4' : /webm/.test(blob.type) ? 'webm' : 'png'
  const file = new File([blob], `${name}.${ext}`, { type: blob.type || 'image/png' })
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean }
  const phone = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  if (mode === 'auto' && phone && nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title }); return 'shared' } catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled' }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000)
  return 'downloaded'
}

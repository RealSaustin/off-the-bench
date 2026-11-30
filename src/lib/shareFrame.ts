/**
 * Share images and videos in four sizes, each laid out for its own shape (not letterboxed):
 * Story 9:16 (1080x1920), Post 4:5 (1080x1350), Square 1:1 (1080x1080), Wide 16:9 (1920x1080).
 *
 * Templates: player stat card (key or all box score stats), moment (clip or overhead play view on top, then the play,
 * score, win chance swing and the full game chart), game recap, and green screen. OTB look: near-black, #0090e8, glass
 * panels, raccoon mark, small white labels. Only real game data is drawn; a value the feed does not send is left out.
 *
 * Moment video: the matched highlight clip is drawn into the top frame from its mp4 (the clip host sends
 * Access-Control-Allow-Origin: *, so a crossOrigin="anonymous" <video> never taints the canvas) and the canvas is
 * recorded with MediaRecorder (H.264 MP4 where the browser has it, else WebM) at 30 fps, capped at 20 s.
 * Without a clip, the frame shows the overhead view from the recorded ball spots / shot coordinates.
 */
import {
  BG, INK, MUTE, ORANGE, SOFT, brand, clip, cond, contain, corsImg, fitText, fontsReady, loadPic, rgba, rr, sans, siteHost,
  type Pic, type PlayerStory, type RecapStory, type StoryStat, type StoryTeam,
} from './storyCard'
import { hitFor, pickHighlights, shareKicker, type StatHit } from './shareHighlights'
import { GREEN, cardPics, compactCard, drawCourt, drawField, videoMime, type MomentStory } from './shareKit'

export type ShareSize = 'story' | 'post' | 'square' | 'wide'
export const SHARE_SIZES: { id: ShareSize; label: string; ratio: string; w: number; h: number }[] = [
  { id: 'story', label: 'Story', ratio: '9:16', w: 1080, h: 1920 },
  { id: 'post', label: 'Post', ratio: '4:5', w: 1080, h: 1350 },
  { id: 'square', label: 'Square', ratio: '1:1', w: 1080, h: 1080 },
  { id: 'wide', label: 'Wide', ratio: '16:9', w: 1920, h: 1080 },
]
export const sizeOf = (s: ShareSize) => SHARE_SIZES.find(x => x.id === s) ?? SHARE_SIZES[0]
export type StatMode = 'key' | 'all'
export type PlayerCardLayout = 'classic' | 'hero' | 'split' | 'poster'
export const PLAYER_LAYOUTS: { id: PlayerCardLayout; label: string; note: string }[] = [
  { id: 'hero', label: 'Hero', note: 'Big photo, then the numbers' },
  { id: 'split', label: 'Split', note: 'Name and numbers beside the photo' },
  { id: 'poster', label: 'Poster', note: 'Numbers over a full bleed photo' },
]


const LABEL = 'rgba(255,255,255,.74)'
/** Good / bad share numbers. Orange stays on chrome (rule, section headers, badge), not on the figures. */
const GOOD = '#34D27B'
const BAD = '#FF5A52'
const GOOD_LAB = 'rgba(52,210,123,0.82)'
const BAD_LAB = 'rgba(255,90,82,0.82)'
function hitInk(kind: 'good' | 'bad' | null, fallback = INK) {
  return kind === 'bad' ? BAD : kind === 'good' ? GOOD : fallback
}
function hitLab(kind: 'good' | 'bad' | null, fallback: string) {
  return kind === 'bad' ? BAD_LAB : kind === 'good' ? GOOD_LAB : fallback
}
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const ease = (x: number) => 1 - Math.pow(1 - clamp(x), 3)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const ink = (t: string) => (t === '#000000' ? MUTE : t)
function mk(w: number, h: number) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return { cv, ctx: cv.getContext('2d')! } }
const png = (cv: HTMLCanvasElement) => new Promise<Blob>((res, rej) => cv.toBlob(b => (b ? res(b) : rej(new Error('canvas'))), 'image/png'))

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] {
  if (lines <= 0) return []
  const words = text.split(/\s+/), out: string[] = []
  let cur = ''
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w
    if (ctx.measureText(t).width <= max) { cur = t; continue }
    if (cur) out.push(cur)
    cur = w
    if (out.length === lines) break
  }
  if (out.length < lines && cur) out.push(cur)
  if (out.length === lines && out.join(' ').length < text.length) out[lines - 1] = clip(ctx, out[lines - 1] + ' …', max)
  return out.slice(0, lines)
}

// ---------------- shared pieces ----------------

function backdrop(ctx: CanvasRenderingContext2D, W: number, H: number, tint: string) {
  ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H)
  const R = Math.max(W, H) * 0.62
  let g = ctx.createRadialGradient(W * 0.86, -H * 0.03, 30, W * 0.86, -H * 0.03, R)
  g.addColorStop(0, 'rgba(0,144,232,.30)'); g.addColorStop(1, 'rgba(0,144,232,0)')
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
  g = ctx.createRadialGradient(W * 0.08, H * 1.04, 30, W * 0.08, H * 1.04, R)
  g.addColorStop(0, rgba(tint, 0.26)); g.addColorStop(1, rgba(tint, 0))
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = ORANGE; ctx.fillRect(0, 0, W, 10)
}
function glass(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, a = 0.06) {
  rr(ctx, x, y, w, h, r); ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,.10)'; ctx.lineWidth = 1.5; ctx.stroke()
}
function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, k: number, align: CanvasTextAlign = 'left') {
  ctx.fillStyle = LABEL; ctx.font = sans(Math.round(24 * k), 800); ctx.textAlign = align; ctx.fillText(text, x, y); ctx.textAlign = 'left'
}
/** Small white pill (league · status) */
function pill(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, k: number, align: 'left' | 'right' = 'left') {
  ctx.font = sans(Math.round(24 * k), 800)
  const w = ctx.measureText(text).width + 36 * k, h = 48 * k, px = align === 'right' ? x - w : x
  rr(ctx, px, y, w, h, h / 2); ctx.fillStyle = 'rgba(255,255,255,.10)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 1.5; ctx.stroke()
  ctx.fillStyle = INK; ctx.fillText(text, px + 18 * k, y + h * 0.66)
  return w
}
/** Brand footer: hairline and the OTB badge. Recap/moment shares can still show the site and tagline (`host`). Player cards pass host=false and get the badge centered as a sign-off. */
function footer(ctx: CanvasRenderingContext2D, x: number, bottom: number, w: number, k: number, mark: Pic | null, tag = true, host = true) {
  const h = 112 * k, y = bottom - h
  ctx.fillStyle = 'rgba(255,255,255,.09)'; ctx.fillRect(x, y, w, 2)
  const bw = (host ? 200 : 220) * k, bh = mark ? bw * (mark.height / mark.width) : 56 * k
  if (mark) {
    const mx = host ? x : x + (w - bw) / 2
    contain(ctx, mark, mx, y + (h - bh) / 2 + (host ? 6 : 4) * k, bw, bh)
  }
  const tx = x + (mark ? bw + 20 * k : 0)
  if (host) {
    ctx.fillStyle = ORANGE; ctx.font = sans(Math.round(24 * k), 800); ctx.fillText(clip(ctx, siteHost(), w - (mark ? bw : 0) - 40 * k), tx, y + h * 0.5 + 20 * k)
    if (tag && w > 700 * k) { ctx.textAlign = 'right'; ctx.fillStyle = LABEL; ctx.font = sans(Math.round(22 * k), 700); ctx.fillText('Scores · sims · recaps', x + w, y + h * 0.5 + 20 * k); ctx.textAlign = 'left' }
  }
  return h
}
function cover(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / sw, h / sh), dw = sw * s, dh = sh * s
  ctx.drawImage(src, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
}
function face(ctx: CanvasRenderingContext2D, pic: Pic | null, cx: number, cy: number, r: number, tint: string, isHead: boolean) {
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.closePath(); ctx.fillStyle = rgba(tint, 0.38); ctx.fill(); ctx.clip()
  if (pic) { if (isHead) { const s = (r * 2 * 1.3) / pic.width; ctx.drawImage(pic, cx - (pic.width * s) / 2, cy - r * 0.9, pic.width * s, pic.height * s) } else contain(ctx, pic, cx - r * 0.66, cy - r * 0.66, r * 1.32, r * 1.32) }
  ctx.restore()
  ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke()
}

/** Full game win chance chart: 50% line, period markers, muted full line, orange line up to `upto`, dot at `upto`. */
export function wpChart(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, wp: number[], home: StoryTeam, away: StoryTeam, k: number,
  opts: { upto?: number; marks?: { i: number; label: string }[]; dot?: boolean } = {}) {
  const n = Math.max(1, wp.length - 1), top = y + 34 * k, ch = h - 34 * k - 8 * k
  const X = (i: number) => x + (i / n) * w, Y = (p: number) => top + (1 - p) * ch
  // period markers
  ctx.font = sans(Math.round(20 * k), 800)
  for (const m of opts.marks ?? []) {
    if (m.i <= 0 || m.i >= wp.length) continue
    ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.setLineDash([4 * k, 6 * k]); ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(X(m.i), top); ctx.lineTo(X(m.i), top + ch); ctx.stroke(); ctx.setLineDash([])
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.textAlign = 'center'; ctx.fillText(m.label, X(m.i), y + 22 * k); ctx.textAlign = 'left'
  }
  ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.setLineDash([8 * k, 8 * k]); ctx.lineWidth = 2
  ctx.beginPath(); ctx.moveTo(x, Y(0.5)); ctx.lineTo(x + w, Y(0.5)); ctx.stroke(); ctx.setLineDash([])
  // home share shaded above 50, away below
  for (const [tint, above] of [[ink(home.tint), true], [ink(away.tint), false]] as const) {
    ctx.save(); ctx.beginPath(); ctx.rect(x - 2, above ? top - 4 : Y(0.5), w + 4, ch / 2 + 4); ctx.clip()
    ctx.beginPath(); ctx.moveTo(X(0), Y(0.5)); wp.forEach((p, i) => ctx.lineTo(X(i), Y(p))); ctx.lineTo(X(n), Y(0.5)); ctx.closePath()
    ctx.fillStyle = rgba(tint, 0.16); ctx.fill(); ctx.restore()
  }
  const upto = opts.upto === undefined ? n : Math.max(0, Math.min(n, opts.upto))
  ctx.lineJoin = 'round'
  ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = Math.max(2, 3 * k); ctx.beginPath(); wp.forEach((p, i) => (i ? ctx.lineTo(X(i), Y(p)) : ctx.moveTo(X(i), Y(p)))); ctx.stroke()
  ctx.strokeStyle = ORANGE; ctx.lineWidth = Math.max(3, 5 * k); ctx.beginPath()
  const whole = Math.floor(upto)
  for (let i = 0; i <= whole; i++) i ? ctx.lineTo(X(i), Y(wp[i])) : ctx.moveTo(X(i), Y(wp[i]))
  const fx = upto - whole, endP = whole < n ? lerp(wp[whole], wp[whole + 1], fx) : wp[whole]
  if (fx > 0) ctx.lineTo(X(upto), Y(endP))
  ctx.stroke()
  if (opts.dot !== false) {
    ctx.fillStyle = 'rgba(0,144,232,.28)'; ctx.beginPath(); ctx.arc(X(upto), Y(endP), 18 * k, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = ORANGE; ctx.beginPath(); ctx.arc(X(upto), Y(endP), 9 * k, 0, Math.PI * 2); ctx.fill()
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5 * k; ctx.stroke()
  }
  ctx.font = sans(Math.round(20 * k), 800)
  ctx.fillStyle = ink(home.tint); ctx.fillText(`${home.abbr} ▲`, x + 6 * k, top + 22 * k)
  ctx.fillStyle = ink(away.tint); ctx.fillText(`${away.abbr} ▼`, x + 6 * k, top + ch - 8 * k)
}

// ---------------- player stat card (v2: clean sports-graphic layout) ----------------

export type HeadMode = 'small' | 'big'
interface CardPics { shot: Pic | null; logo: Pic | null; opp: Pic | null; mark: Pic | null }
async function playerPics(p: PlayerStory, big: boolean): Promise<CardPics> {
  const [shot, logo, opp, mark] = await Promise.all([loadPic(big ? corsImg(p.headshot, 1040, 756) : corsImg(p.headshot, 600, 436)), loadPic(corsImg(p.team.logo, 300)), loadPic(corsImg(p.opp.logo, 140)), loadPic(brand('brand/badge-blue-black-384.webp'))])
  return { shot, logo, opp, mark }
}
const sc = (t: StoryTeam) => (t.score != null ? ` ${t.score}` : '')
const HAIR = 'rgba(255,255,255,.12)'
const hline = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number) => { ctx.fillStyle = HAIR; ctx.fillRect(x, y, w, 1.5) }
const vline = (ctx: CanvasRenderingContext2D, x: number, y: number, h: number) => { ctx.fillStyle = HAIR; ctx.fillRect(x, y, 1.5, h) }
const tracked = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color = LABEL, align: CanvasTextAlign = 'left', weight = 700) => {
  ctx.font = sans(Math.round(size), weight); ctx.fillStyle = color; ctx.textAlign = align
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string }
  const had = c.letterSpacing; if ('letterSpacing' in c) c.letterSpacing = `${(size * 0.14).toFixed(1)}px`
  ctx.fillText(text, x, y); if ('letterSpacing' in c) c.letterSpacing = had ?? '0px'; ctx.textAlign = 'left'
}

/** Small headshot: a clean rounded tile in a soft team tint (no logo behind the face), team logo as a small badge */
function smallShot(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, p: PlayerStory, pics: CardPics, k: number) {
  const r = 30 * k
  ctx.save(); rr(ctx, x, y, s, s, r); ctx.clip()
  const g = ctx.createLinearGradient(x, y, x, y + s); g.addColorStop(0, rgba(p.team.tint, 0.42)); g.addColorStop(1, rgba(p.team.tint, 0.08))
  ctx.fillStyle = '#141414'; ctx.fillRect(x, y, s, s); ctx.fillStyle = g; ctx.fillRect(x, y, s, s)
  if (pics.shot) { const sc = (s * 1.18) / pics.shot.width, dw = pics.shot.width * sc, dh = pics.shot.height * sc; ctx.drawImage(pics.shot, x + (s - dw) / 2, y + s - dh, dw, dh) }
  else if (pics.logo) contain(ctx, pics.logo, x + s * 0.18, y + s * 0.18, s * 0.64, s * 0.64)
  ctx.restore()
  ctx.strokeStyle = 'rgba(255,255,255,.10)'; ctx.lineWidth = 1.5; rr(ctx, x, y, s, s, r); ctx.stroke()
  if (pics.shot && pics.logo) { const b = s * 0.24; ctx.fillStyle = 'rgba(12,12,12,.86)'; ctx.beginPath(); ctx.arc(x + s - b * 0.62, y + s - b * 0.62, b * 0.6, 0, Math.PI * 2); ctx.fill(); contain(ctx, pics.logo, x + s - b * 1.04, y + s - b * 1.04, b * 0.84, b * 0.84) }
}
/** Big headshot: a hero panel with the cutout standing on the bottom edge, fading into the page so the name can overlap */
function bigShot(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, p: PlayerStory, pics: CardPics, k: number, align: 'center' | 'right' = 'center') {
  ctx.save(); rr(ctx, x, y, w, h, 36 * k); ctx.clip()
  const g = ctx.createLinearGradient(x, y, x + w * 0.4, y + h); g.addColorStop(0, rgba(p.team.tint, 0.55)); g.addColorStop(1, rgba(p.team.tint, 0.06))
  ctx.fillStyle = '#121212'; ctx.fillRect(x, y, w, h); ctx.fillStyle = g; ctx.fillRect(x, y, w, h)
  // a clean light ring behind the player (no logo bleed)
  const cx = align === 'right' ? x + w * 0.68 : x + w / 2, rg = ctx.createRadialGradient(cx, y + h * 0.42, 10, cx, y + h * 0.42, h * 0.6)
  rg.addColorStop(0, 'rgba(255,255,255,.10)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = rg; ctx.fillRect(x, y, w, h)
  if (pics.shot) {
    // Fill the panel: a tall frame zooms the cutout instead of leaving a tiny bust at the bottom.
    const sc = Math.max((h * 0.92) / pics.shot.height, (w * 1.05) / pics.shot.width)
    const dw = pics.shot.width * sc, dh = pics.shot.height * sc
    ctx.drawImage(pics.shot, cx - dw / 2, y + h - dh, dw, dh)
  } else if (pics.logo) contain(ctx, pics.logo, cx - h * 0.3, y + h * 0.18, h * 0.6, h * 0.6)
  const fade = ctx.createLinearGradient(0, y + h * 0.58, 0, y + h); fade.addColorStop(0, 'rgba(11,11,11,0)'); fade.addColorStop(1, 'rgba(11,11,11,.94)')
  ctx.fillStyle = fade; ctx.fillRect(x, y + h * 0.58, w, h * 0.42)
  ctx.restore()
  if (pics.logo) contain(ctx, pics.logo, x + 28 * k, y + 28 * k, 72 * k, 72 * k)
}
/** First name, LAST NAME, then team · pos · # with a short orange rule. Returns the block height. */
function nameV2(ctx: CanvasRenderingContext2D, p: PlayerStory, x: number, y: number, w: number, last: number, k: number, align: CanvasTextAlign = 'left', kicker = '') {
  const first = Math.max(30 * k, last * 0.36)
  ctx.textAlign = align
  ctx.fillStyle = 'rgba(255,255,255,.86)'; ctx.font = sans(Math.round(first), 600); ctx.fillText(clip(ctx, p.first, w), x, y + first)
  ctx.fillStyle = INK; const n = fitText(ctx, p.last.toUpperCase(), w, Math.round(last), z => cond(z), 40)
  ctx.fillText(p.last.toUpperCase(), x, y + first + n * 0.9)
  let yy = y + first + n * 0.9 + 22 * k
  const bx = align === 'center' ? x - 28 * k : x
  ctx.fillStyle = ORANGE; ctx.fillRect(bx, yy, 56 * k, 5 * k)
  yy += 46 * k
  ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = sans(Math.round(28 * k), 700); ctx.fillText(clip(ctx, p.meta, w), x, yy)
  const away = p.home ? p.opp : p.team, home = p.home ? p.team : p.opp
  yy += 40 * k
  ctx.fillStyle = LABEL; ctx.font = sans(Math.round(24 * k), 600); ctx.fillText(clip(ctx, `${away.abbr}${sc(away)} @ ${home.abbr}${sc(home)} · ${p.status}`, w), x, yy)
  if (kicker) {
    yy += 34 * k
    ctx.fillStyle = 'rgba(255,255,255,.84)'
    ctx.font = sans(Math.round(26 * k), 700)
    ctx.fillText(clip(ctx, kicker, w), x, yy)
  }
  ctx.textAlign = 'left'
  return yy + 10 * k - y
}
const nameH = (last: number, k: number, kicker = '') => Math.max(30 * k, last * 0.36) + last * 0.9 + 22 * k + 46 * k + 40 * k + 10 * k + (kicker ? 34 * k : 0)

/** Key numbers: big refined figures in columns with hairline dividers (no boxes) */
function keyRow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, stats: StoryStat[], k: number) {
  const n = Math.max(1, stats.length), cw = w / n
  hline(ctx, x, y, w); hline(ctx, x, y + h, w)
  const vf = Math.min(h * 0.5, 104 * k, (cw - 24 * k) / Math.max(2, Math.max(...stats.map(s => s.v.length)) * 0.5))
  stats.forEach((s, i) => {
    const cx = x + i * cw + cw / 2
    if (i) vline(ctx, x + i * cw, y + h * 0.2, h * 0.6)
    ctx.textAlign = 'center'; ctx.fillStyle = INK; fitText(ctx, s.v, cw - 20 * k, Math.round(vf), z => cond(z, 800), 20)
    ctx.fillText(s.v, cx, y + h * 0.5 + vf * 0.3)
    ctx.textAlign = 'left'; tracked(ctx, s.l, cx, y + h * 0.5 + vf * 0.3 + 40 * k, 20 * k, LABEL, 'center', 800)
  })
}
/** Secondary stats as a slim strip */
function strip(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, stats: StoryStat[], k: number) {
  if (!stats.length) return
  const n = stats.length, cw = w / n
  hline(ctx, x, y + h, w)
  const vf = Math.min(h * 0.42, 50 * k)
  stats.forEach((s, i) => {
    const cx = x + i * cw + cw / 2
    if (i) vline(ctx, x + i * cw, y + h * 0.24, h * 0.52)
    ctx.textAlign = 'center'; ctx.fillStyle = INK; fitText(ctx, s.v, cw - 14 * k, Math.round(vf), z => cond(z, 800), 18); ctx.fillText(s.v, cx, y + h * 0.52)
    ctx.textAlign = 'left'; tracked(ctx, s.l, cx, y + h * 0.52 + 32 * k, 17 * k, 'rgba(255,255,255,.62)', 'center', 800)
  })
}
/** The stats not already in the key row (shooting splits, minutes, +/-; football: the rest of the main line), up to n */
const PREF = ['FG', '3PT', 'FT', 'MIN', '+/-', 'STL', 'BLK', 'TO']
function stripStats(p: PlayerStory, n: number): StoryStat[] {
  const big = p.big.map(b => b.l.toUpperCase())
  const has = (l: string) => big.some(b => b === l || b.endsWith(` ${l}`) || (l === 'TGTS' && false))
  const all = (p.all ?? []).flatMap((g, gi) => g.stats.map(s => ({ ...s, gi })))
  const rest = all.filter(s => s.gi === 0 && !has(s.l.toUpperCase()))
  const hoops = rest.some(s => PREF.includes(s.l))
  const pick = hoops ? PREF.map(l => rest.find(s => s.l === l)).filter((s): s is typeof rest[number] => !!s) : rest
  return pick.slice(0, n).map(({ v, l }) => ({ v, l }))
}
/** All stats as a clean table: group headings, columns split by hairlines, rows by hairlines */
interface TablePlan { cols: number; rowH: number; vf: number; head: number }
function planTable(ctx: CanvasRenderingContext2D, groups: { label: string; stats: StoryStat[] }[], w: number, h: number, k: number, maxCols: number, vmax: number): TablePlan | null {
  const labelled = groups.length > 1 || !!groups[0]?.label, head = labelled ? 44 * k : 0
  let best: TablePlan | null = null
  for (let cols = Math.min(maxCols, Math.max(...groups.map(g => g.stats.length))); cols >= 3; cols--) {
    const rows = groups.reduce((a, g) => a + Math.ceil(g.stats.length / cols), 0)
    const rowH = Math.min(150 * k, (h - head * groups.length - 18 * k * (groups.length - 1)) / rows)
    if (rowH < 74 * k) continue
    const cw = w / cols, widest = Math.max(...groups.flatMap(g => g.stats.map(s => s.v.length)))
    const vf = Math.min(rowH * 0.46, vmax * k, (cw - 18 * k) / Math.max(2, widest * 0.5))
    if (!best || vf > best.vf * 1.03) best = { cols, rowH, vf, head }
  }
  return best
}
const tableH = (groups: { stats: StoryStat[] }[], p: TablePlan, k: number) => groups.reduce((a, g) => a + p.head + Math.ceil(g.stats.length / p.cols) * p.rowH, 0) + 18 * k * (groups.length - 1)
function drawTable(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, groups: { label: string; stats: StoryStat[] }[], p: TablePlan, k: number) {
  const cw = w / p.cols
  let cy = y
  groups.forEach((g, gi) => {
    if (gi) cy += 18 * k
    if (p.head) { tracked(ctx, g.label || 'STATS', x, cy + 28 * k, 20 * k, ORANGE, 'left', 800); cy += p.head }
    const rows = Math.ceil(g.stats.length / p.cols)
    hline(ctx, x, cy, w)
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < p.cols; c++) {
        const s = g.stats[r * p.cols + c]
        if (!s) continue
        const cx = x + c * cw + cw / 2, ry = cy + r * p.rowH
        if (c) vline(ctx, x + c * cw, ry + p.rowH * 0.2, p.rowH * 0.6)
        ctx.textAlign = 'center'; ctx.fillStyle = INK; fitText(ctx, s.v, cw - 14 * k, Math.round(p.vf), z => cond(z, 800), 18); ctx.fillText(s.v, cx, ry + p.rowH * 0.5 + p.vf * 0.12)
        ctx.textAlign = 'left'; tracked(ctx, s.l, cx, ry + p.rowH * 0.5 + p.vf * 0.12 + 30 * k, 17 * k, 'rgba(255,255,255,.62)', 'center', 800)
      }
      hline(ctx, x, cy + (r + 1) * p.rowH, w)
    }
    cy += rows * p.rowH
  })
}


function gameResult(p: PlayerStory) {
  if (p.result) return p.result
  const away = p.home ? p.opp : p.team, home = p.home ? p.team : p.opp
  const a = away.score != null ? `${away.abbr} ${away.score}` : away.abbr
  const h = home.score != null ? `${home.abbr} ${home.score}` : home.abbr
  return `${a} at ${h}`
}
function headlineStats(p: PlayerStory, mode: StatMode): { big: StoryStat[]; second: StoryStat[] } {
  const big = p.big.slice(0, 4)
  const seen = new Set(big.map(s => s.l.toUpperCase()))
  const second: StoryStat[] = []
  const push = (s: StoryStat) => { const k = s.l.toUpperCase(); if (seen.has(k)) return; seen.add(k); second.push(s) }
  for (const s of p.secondary ?? []) push(s)
  const want = mode === 'all' ? 6 : (second.length ? second.length : 0)
  if (mode === 'all' || !second.length) {
    const n = mode === 'all' ? 6 : 4
    for (const s of stripStats(p, n)) { if (second.length >= n) break; push(s) }
  }
  if (mode === 'key' && (p.secondary?.length ?? 0) > 0) return { big, second: second.slice(0, Math.max(want, p.secondary!.length)) }
  return { big, second }
}
/** Compact OTB badge only. No site URL and no tagline. When `w` is given the badge is centered in that span, with a hairline above it. */
function playerMark(ctx: CanvasRenderingContext2D, x: number, bottom: number, k: number, mark: Pic | null, w = 0) {
  const h = 80 * k, y = bottom - h, bw = 200 * k, bh = mark ? bw * (mark.height / mark.width) : 48 * k
  if (w > 0) { ctx.fillStyle = 'rgba(255,255,255,.09)'; ctx.fillRect(x, y, w, 2) }
  if (mark) contain(ctx, mark, w > 0 ? x + (w - bw) / 2 : x, y + (h - bh) / 2 + 4 * k, bw, bh)
  return h
}
function badgeMetrics(ctx: CanvasRenderingContext2D, text: string, k: number) {
  const label = text.toUpperCase()
  const size = 24 * k
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string }
  const had = c.letterSpacing
  if ('letterSpacing' in c) c.letterSpacing = `${(size * 0.12).toFixed(1)}px`
  ctx.font = sans(Math.round(size), 800)
  const padX = 24 * k, h = 52 * k, w = ctx.measureText(label).width + padX * 2
  if ('letterSpacing' in c) c.letterSpacing = had ?? '0px'
  return { w, h, label, padX, size }
}
function badgeChip(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, k: number) {
  const { w, h, label, padX, size } = badgeMetrics(ctx, text, k)
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string }
  const had = c.letterSpacing
  if ('letterSpacing' in c) c.letterSpacing = `${(size * 0.12).toFixed(1)}px`
  ctx.font = sans(Math.round(size), 800)
  ctx.save()
  ctx.shadowColor = 'rgba(0,144,232,0.58)'
  ctx.shadowBlur = 22 * k
  rr(ctx, x, y, w, h, h / 2); ctx.fillStyle = ORANGE; ctx.fill()
  ctx.restore()
  rr(ctx, x, y, w, h, h / 2)
  ctx.strokeStyle = 'rgba(255,255,255,0.30)'
  ctx.lineWidth = Math.max(1.5, 1.75 * k)
  ctx.stroke()
  ctx.fillStyle = '#0b0b0b'
  ctx.fillText(label, x + padX, y + h * 0.68)
  if ('letterSpacing' in c) c.letterSpacing = had ?? '0px'
  return { w, h }
}
/** Centered OTB sign-off, drawn from `y` down. No hairline; it sits with the numbers, not a page footer. */
function signOffH(k: number, mark: Pic | null) {
  const bw = 220 * k, bh = mark ? bw * (mark.height / mark.width) : 56 * k
  return bh + 12 * k
}
function signOff(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, k: number, mark: Pic | null) {
  const bw = 220 * k, bh = mark ? bw * (mark.height / mark.width) : 56 * k
  if (mark) contain(ctx, mark, x + (w - bw) / 2, y + 6 * k, bw, bh)
  return bh + 12 * k
}
function drawNameStack(ctx: CanvasRenderingContext2D, p: PlayerStory, x: number, y: number, w: number, last: number, k: number, align: CanvasTextAlign = 'left') {
  const first = Math.max(26 * k, last * 0.34)
  ctx.textAlign = align
  if (p.first) { ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.font = sans(Math.round(first), 600); ctx.fillText(clip(ctx, p.first, w), x, y + first) }
  const n = fitText(ctx, p.last.toUpperCase(), w, Math.round(last), z => cond(z), 40)
  ctx.fillStyle = INK; ctx.fillText(p.last.toUpperCase(), x, y + first + n * 0.9)
  let yy = y + first + n * 0.9 + 18 * k
  const bx = align === 'center' ? x - 24 * k : align === 'right' ? x - 48 * k : x
  ctx.fillStyle = ORANGE; ctx.fillRect(bx, yy, 48 * k, 4 * k)
  yy += 40 * k
  ctx.fillStyle = 'rgba(255,255,255,.86)'; ctx.font = sans(Math.round(26 * k), 700); ctx.fillText(clip(ctx, p.meta, w), x, yy)
  yy += 36 * k
  ctx.fillStyle = LABEL; ctx.font = sans(Math.round(24 * k), 600); ctx.fillText(clip(ctx, `${gameResult(p)}  ·  ${p.status}`, w), x, yy)
  ctx.textAlign = 'left'
  return yy + 8 * k - y
}
function nameStackH(last: number, k: number, hasFirst: boolean) {
  const first = hasFirst ? Math.max(26 * k, last * 0.34) : 0
  return first + last * 0.9 + 18 * k + 40 * k + 36 * k + 8 * k
}
function drawBigNumbers(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, stats: StoryStat[], k: number) {
  if (!stats.length) return
  const n = Math.max(1, stats.length), cw = w / n
  const vf = Math.min(h * 0.58, 120 * k, (cw - 16 * k) / Math.max(2, Math.max(...stats.map(s => s.v.length)) * 0.52))
  stats.forEach((s, i) => {
    const cx = x + i * cw + cw / 2
    if (i) { ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(x + i * cw, y + h * 0.18, 1.5, h * 0.64) }
    ctx.textAlign = 'center'
    ctx.fillStyle = INK
    fitText(ctx, s.v, cw - 16 * k, Math.round(vf), z => cond(z, 800), 22)
    ctx.fillText(s.v, cx, y + h * 0.52)
    ctx.textAlign = 'left'
    tracked(ctx, s.l, cx, y + h * 0.52 + 36 * k, 18 * k, 'rgba(255,255,255,.78)', 'center', 800)
  })
}
function drawNumberGrid(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, stats: StoryStat[], k: number) {
  if (!stats.length) return
  const cols = stats.length <= 2 ? stats.length : 2
  const rows = Math.ceil(stats.length / cols)
  const cw = w / cols, rh = h / rows
  const vf = Math.min(rh * 0.5, 100 * k)
  stats.forEach((s, i) => {
    const c = i % cols, r = Math.floor(i / cols)
    const cx = x + c * cw + cw / 2, yy = y + r * rh
    ctx.textAlign = 'center'
    ctx.fillStyle = INK
    fitText(ctx, s.v, cw - 16 * k, Math.round(vf), z => cond(z, 800), 22)
    ctx.fillText(s.v, cx, yy + rh * 0.5)
    ctx.textAlign = 'left'
    tracked(ctx, s.l, cx, yy + rh * 0.5 + 32 * k, 17 * k, 'rgba(255,255,255,.76)', 'center', 800)
  })
}
function drawSecondary(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, stats: StoryStat[], k: number) {
  if (!stats.length || h < 40 * k) return
  strip(ctx, x, y, w, h, stats, k)
}
function bleedShot(ctx: CanvasRenderingContext2D, W: number, H: number, p: PlayerStory, pics: CardPics, mode: 'contain-bottom' | 'cover' | 'right-cut') {
  ctx.save()
  ctx.fillStyle = '#101010'
  ctx.fillRect(0, 0, W, H)
  const g0 = ctx.createLinearGradient(0, 0, W * 0.4, H)
  g0.addColorStop(0, rgba(p.team.tint, 0.5)); g0.addColorStop(1, rgba(p.team.tint, 0.06))
  ctx.fillStyle = g0; ctx.fillRect(0, 0, W, H)
  if (pics.shot) {
    if (mode === 'cover') {
      cover(ctx, pics.shot, pics.shot.width, pics.shot.height, 0, 0, W, H)
    } else if (mode === 'right-cut') {
      const sc = Math.max((H * 1.05) / pics.shot.height, (W * 0.72) / pics.shot.width)
      const dw = pics.shot.width * sc, dh = pics.shot.height * sc
      ctx.drawImage(pics.shot, W * 0.62 - dw / 2, H - dh, dw, dh)
    } else {
      const sc = Math.max((H * 0.82) / pics.shot.height, (W * 1.2) / pics.shot.width)
      const dw = pics.shot.width * sc, dh = pics.shot.height * sc
      // Sit the face in the upper half so the name and numbers can live over the chest, not the eyes.
      ctx.drawImage(pics.shot, (W - dw) / 2, H * 0.62 - dh * 0.58, dw, dh)
    }
  } else if (pics.logo) contain(ctx, pics.logo, W * 0.3, H * 0.2, W * 0.4, H * 0.4)
  ctx.restore()
}

function drawHero(ctx: CanvasRenderingContext2D, W: number, H: number, size: ShareSize, p: PlayerStory, pics: CardPics, mode: StatMode): { mode: StatMode; allFits: boolean } {
  backdrop(ctx, W, H, p.team.tint)
  const k = size === 'story' ? 1 : size === 'post' ? 0.9 : size === 'square' ? 0.82 : 0.9
  const pad = 56 * k
  const { big, second } = headlineStats(p, mode)
  const footY = H - pad * 0.35
  const secondH = second.length ? (size === 'story' ? 108 * k : 90 * k) : 0
  const numH = size === 'story' ? (second.length ? 176 * k : 200 * k) : size === 'wide' ? 220 * k : 150 * k
  const statsH = numH + (secondH ? secondH + 8 * k : 0)
  if (size === 'wide') {
    const lx = pad, lw = W * 0.48 - pad
    const rx = W * 0.48, rw = W - rx - pad * 0.4
    let y = pad * 1.1
    tracked(ctx, `${p.league}  ·  ${p.status}`.toUpperCase(), lx, y + 20 * k, 20 * k, LABEL, 'left', 800)
    y += 48 * k
    const chip = p.badge ? badgeMetrics(ctx, p.badge, k) : null
    const gapBP = 24 * k, gapSM = 24 * k, soH = signOffH(k, pics.mark)
    let photoTop = pad * 0.8
    if (chip) {
      badgeChip(ctx, p.badge!, rx, photoTop, k)
      photoTop += chip.h + gapBP
    }
    bigShot(ctx, rx, photoTop, rw, H - pad * 0.8 - photoTop, p, pics, k)
    y += 8 * k
    const last = 130
    drawNameStack(ctx, p, lx, y, lw, last, k)
    y += nameStackH(last, k, !!p.first) + 36 * k
    drawBigNumbers(ctx, lx, y, lw, Math.min(numH, footY - soH - gapSM - y - secondH - 20 * k), big, k)
    if (secondH) drawSecondary(ctx, lx, y + numH + 8 * k, lw, secondH, second, k)
    signOff(ctx, lx, y + numH + (secondH ? secondH + 8 * k : 0) + gapSM, lw, k, pics.mark)
    return { mode, allFits: true }
  }
  let y = pad * 0.85
  tracked(ctx, `${p.league}  ·  ${p.status}`.toUpperCase(), pad, y + 20 * k, 20 * k, LABEL, 'left', 800)
  tracked(ctx, p.date.toUpperCase(), W - pad, y + 20 * k, 18 * k, LABEL, 'right', 700)
  y += 46 * k
  const chip = p.badge ? badgeMetrics(ctx, p.badge, k) : null
  const gapBP = 24 * k, gapSM = 24 * k, soH = signOffH(k, pics.mark)
  const last = size === 'story' ? 150 : size === 'post' ? 118 : 100
  const nameHgt = nameStackH(last, k, !!p.first)
  const statsTop = footY - soH - gapSM - 8 * k - statsH
  if (chip) {
    badgeChip(ctx, p.badge!, size === 'story' ? (W - chip.w) / 2 : pad, y, k)
    y += chip.h + gapBP
  }
  const photoH = Math.max(size === 'story' ? 700 : 400, statsTop - y)
  bigShot(ctx, pad, y, W - pad * 2, photoH, p, pics, k)
  const nameY = y + photoH - nameHgt * 0.92
  drawNameStack(ctx, p, pad + 36 * k, nameY, W - pad * 2 - 72 * k, last, k)
  const sy = statsTop
  drawBigNumbers(ctx, pad, sy, W - pad * 2, numH, big, k)
  if (secondH) drawSecondary(ctx, pad, sy + numH + 4 * k, W - pad * 2, secondH, second, k)
  signOff(ctx, pad, sy + statsH + gapSM, W - pad * 2, k, pics.mark)
  return { mode, allFits: true }
}

function drawSplit(ctx: CanvasRenderingContext2D, W: number, H: number, size: ShareSize, p: PlayerStory, pics: CardPics, mode: StatMode): { mode: StatMode; allFits: boolean } {
  backdrop(ctx, W, H, p.team.tint)
  const k = size === 'story' ? 1 : size === 'post' ? 0.9 : size === 'square' ? 0.82 : 0.9
  const pad = 56 * k
  const { big, second } = headlineStats(p, mode)
  const footY = H - pad * 0.35
  const last = size === 'story' ? 132 : size === 'wide' ? 120 : 100
  const chip = p.badge ? badgeMetrics(ctx, p.badge, k) : null
  const gapBP = 24 * k, gapSM = 24 * k, soH = signOffH(k, pics.mark)
  if (size === 'wide' || size === 'square') {
    const colW = size === 'wide' ? W * 0.5 - pad : W * 0.5 - pad * 0.8
    let y = pad * 1.05
    tracked(ctx, `${p.league}  ·  ${p.status}`.toUpperCase(), pad, y + 20 * k, 20 * k, LABEL, 'left', 800)
    y += 48 * k
    drawNameStack(ctx, p, pad, y, colW, last, k)
    y += nameStackH(last, k, !!p.first) + 28 * k
    const gridH = Math.min(300 * k, 150 * k * Math.ceil(big.length / 2))
    drawNumberGrid(ctx, pad, y, colW, gridH, big, k)
    if (second.length) drawSecondary(ctx, pad, y + gridH + 10 * k, colW, 90 * k, second, k)
    const leftBottom = y + gridH + (second.length ? 100 * k : 0)
    const px = pad + colW + 24 * k
    let photoTop = pad * 0.8
    if (chip) {
      badgeChip(ctx, p.badge!, px, photoTop, k)
      photoTop += chip.h + gapBP
    }
    bigShot(ctx, px, photoTop, W - px - pad * 0.5, Math.max(120 * k, leftBottom - photoTop), p, pics, k, 'center')
    signOff(ctx, pad, leftBottom + gapSM, W - pad * 2, k, pics.mark)
    return { mode, allFits: true }
  }
  // story / post: photo on the right, typography and a number grid on the left. Pill sits just above the photo; OTB sits just under the numbers.
  let y = pad * 0.9
  tracked(ctx, `${p.league}  ·  ${p.status}`.toUpperCase(), pad, y + 20 * k, 20 * k, LABEL, 'left', 800)
  tracked(ctx, p.date.toUpperCase(), W - pad, y + 20 * k, 18 * k, LABEL, 'right', 700)
  y += 50 * k
  const photoW = size === 'story' ? W * 0.46 : W * 0.42
  const px = W - pad - photoW
  const colW = px - pad - 28 * k
  const nameTop = y
  drawNameStack(ctx, p, pad, y, colW, last, k)
  const nameHgt = nameStackH(last, k, !!p.first)
  y += nameHgt + 28 * k
  const gridH = Math.min(320 * k, 160 * k * Math.ceil(Math.max(1, big.length) / 2))
  drawNumberGrid(ctx, pad, y, colW, gridH, big, k)
  if (second.length) drawSecondary(ctx, pad, y + gridH + 8 * k, colW, 88 * k, second, k)
  const leftBottom = y + gridH + (second.length ? 96 * k : 0)
  let photoTop = nameTop
  if (chip) {
    badgeChip(ctx, p.badge!, px, photoTop, k)
    photoTop += chip.h + gapBP
  }
  const photoH = Math.max(160 * k, leftBottom - photoTop)
  bigShot(ctx, px, photoTop, photoW, photoH, p, pics, k)
  signOff(ctx, pad, leftBottom + gapSM, W - pad * 2, k, pics.mark)
  return { mode, allFits: true }
}

function drawPoster(ctx: CanvasRenderingContext2D, W: number, H: number, size: ShareSize, p: PlayerStory, pics: CardPics, mode: StatMode): { mode: StatMode; allFits: boolean } {
  const k = size === 'story' ? 1 : size === 'post' ? 0.9 : size === 'square' ? 0.82 : 0.9
  const pad = 56 * k
  const { big, second } = headlineStats(p, mode)
  bleedShot(ctx, W, H, p, pics, size === 'wide' ? 'right-cut' : 'contain-bottom')
  // dark gradients so type stays readable
  let g = ctx.createLinearGradient(0, 0, 0, H * 0.42)
  g.addColorStop(0, 'rgba(11,11,11,.82)'); g.addColorStop(1, 'rgba(11,11,11,0)')
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * 0.42)
  g = ctx.createLinearGradient(0, H * 0.38, 0, H)
  g.addColorStop(0, 'rgba(11,11,11,0)'); g.addColorStop(0.45, 'rgba(11,11,11,.72)'); g.addColorStop(1, 'rgba(11,11,11,.96)')
  ctx.fillStyle = g; ctx.fillRect(0, H * 0.38, W, H * 0.62)
  ctx.fillStyle = ORANGE; ctx.fillRect(0, 0, W, 10)
  let y = pad * 0.9
  tracked(ctx, `${p.league}  ·  ${p.status}`.toUpperCase(), pad, y + 20 * k, 20 * k, 'rgba(255,255,255,.86)', 'left', 800)
  tracked(ctx, p.date.toUpperCase(), W - pad, y + 20 * k, 18 * k, LABEL, 'right', 700)
  y += 50 * k
  const chip = p.badge ? badgeMetrics(ctx, p.badge, k) : null
  const gapSM = 24 * k, soH = signOffH(k, pics.mark)
  // Full-bleed photo: keep the pill in the upper field, a step below the header rather than glued to it.
  if (chip) { badgeChip(ctx, p.badge!, size === 'story' ? (W - chip.w) / 2 : pad, y, k); y += chip.h + 24 * k }
  if (pics.logo) contain(ctx, pics.logo, W - pad - 72 * k, y - (p.badge ? 0 : 8 * k), 72 * k, 72 * k)
  const last = size === 'story' ? 160 : size === 'wide' ? 120 : size === 'post' ? 120 : 104
  const bottom = H - pad * 0.65
  const secondH = second.length ? 96 * k : 0
  const numH = size === 'wide' ? 180 * k : size === 'story' ? (second.length ? 176 * k : 200 * k) : 150 * k
  const nameHgt = nameStackH(last, k, !!p.first)
  const blockTop = bottom - soH - gapSM - secondH - numH - 24 * k - nameHgt
  const nx = pad
  const nw = size === 'wide' ? W * 0.5 : W - pad * 2
  drawNameStack(ctx, p, nx, Math.max(y + 8 * k, blockTop), nw, last, k)
  const sy = Math.max(y + 8 * k, blockTop) + nameHgt + 20 * k
  drawBigNumbers(ctx, pad, sy, W - pad * 2, numH, big, k)
  if (secondH) drawSecondary(ctx, pad, sy + numH + 4 * k, W - pad * 2, secondH, second, k)
  signOff(ctx, pad, sy + numH + (secondH ? secondH + 4 * k : 0) + gapSM, W - pad * 2, k, pics.mark)
  return { mode, allFits: true }
}

export interface PlayerRender { blob: Blob; mode: StatMode; allFits: boolean }
/** Default is the pre-today classic stats card (no site URL or tagline). Hero / split / poster stay in the module but are not the default and are hidden in the sheet. */
export async function renderPlayerCard(p: PlayerStory, size: ShareSize, mode: StatMode = 'key', head: HeadMode = 'small', layout: PlayerCardLayout = 'classic', clear = false): Promise<PlayerRender> {
  await fontsReady()
  const { w: W, h: H } = sizeOf(size)
  const { cv, ctx } = mk(W, H)
  const pics = await playerPics(p, layout === 'classic' ? head === 'big' : true)
  const r = layout === 'hero' ? drawHero(ctx, W, H, size, p, pics, mode)
    : layout === 'split' ? drawSplit(ctx, W, H, size, p, pics, mode)
    : layout === 'poster' ? drawPoster(ctx, W, H, size, p, pics, mode)
    : drawPlayerCard(ctx, W, H, size, p, pics, mode, head, clear)
  return { blob: await png(cv), ...r }
}


const SHARE_LABEL: Record<string, string> = { 'PASS YDS': 'YDS', 'TACKLES': 'TKL', 'TGTS': 'TGT', 'QB HTS': 'HITS' }
const shareLabel = (s: StoryStat | string, v?: string) => {
  const l = typeof s === 'string' ? s : s.l
  const val = typeof s === 'string' ? v ?? '' : s.v
  const u = l.toUpperCase()
  if (u === 'SACKS') return /[/-]/.test(val) ? 'SACKS' : 'SACK'
  return SHARE_LABEL[u] ?? l
}
const isZeroish = (v: string) => { const t = v.trim(); return /^0(?:\.0+)?$/.test(t) || /^0[/\-]0$/.test(t) || t === '+0' }
/** Filler or empty-category numbers we never put in the quiet secondary row. Headlines may still show a 0 TD or 0 INT. */
function isFillerStat(s: StoryStat) {
  const l = s.l.toUpperCase()
  if (isZeroish(s.v)) return true
  if (l === 'LONG' || l === 'AVG' || l === 'SOLO' || l === 'TOT') return true
  if (l === 'CAR' && (s.v === '1' || s.v === '0')) return true
  return false
}
const SECOND_PREF = ['RTG', 'RUSH YDS', 'SACK', 'SACKS', 'LOST', 'REC', 'CAR', 'TGT', 'TGTS', 'HITS', 'QB HTS', '3PT', 'FT', 'MIN', '+/-', 'STL', 'BLK']
function shareStats(p: PlayerStory, mode: StatMode): { big: StoryStat[]; second: StoryStat[] } {
  const big = p.big.slice(0, 4).map(s => ({ ...s, l: shareLabel(s) }))
  const seen = new Set<string>()
  const mark = (l: string) => { const u = l.toUpperCase(); seen.add(u); if (u === 'YDS') { seen.add('PASS YDS'); seen.add('YDS') } if (u === 'TKL') { seen.add('TACKLES'); seen.add('TOT') } if (u === 'SACK') seen.add('SACKS'); if (u === 'TGT') seen.add('TGTS'); if (u === 'HITS') seen.add('QB HTS'); if (u === 'FR') seen.add('REC') }
  big.forEach(s => mark(s.l))
  const second: StoryStat[] = []
  const push = (s: StoryStat) => {
    const r = { ...s, l: shareLabel(s) }
    if (isFillerStat(r)) return
    const k = r.l.toUpperCase()
    if (seen.has(k)) return
    if (k === 'YDS' && (seen.has('RUSH YDS') || seen.has('REC YDS') || seen.has('PASS YDS'))) return
    if (k === 'TD' || k === 'INT') return
    if (k === 'FUM' && (seen.has('LOST') || seen.has('FR'))) return
    mark(k)
    second.push(r)
  }
  for (const s of p.secondary ?? []) push(s)
  const pool = (p.all ?? []).flatMap(g => g.stats)
  for (const label of SECOND_PREF) {
    if (second.length >= 4) break
    const s = pool.find(x => shareLabel(x).toUpperCase() === label || x.l.toUpperCase() === label)
    if (s) push(s)
  }
  if (mode === 'all') for (const s of pool) { if (second.length >= 4) break; push(s) }
  return { big, second }
}
function packedCols(x: number, w: number, n: number, maxCw: number) {
  const cw = Math.min(maxCw, w / Math.max(1, n))
  const used = cw * n
  return { cw, x0: x + (w - used) / 2 }
}
/** One row of 3-4 headline numbers: large italic condensed type, first in orange, standouts tinted, no box grid. */
function cleanKeyRow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, stats: StoryStat[], k: number, hits: StatHit[]) {
  if (!stats.length) return
  const n = stats.length, { cw, x0 } = packedCols(x, w, n, w / Math.min(4, n))
  const vf = Math.min(h * 0.58, 120 * k, (cw - 16 * k) / Math.max(2, Math.max(...stats.map(s => s.v.length)) * 0.5))
  stats.forEach((s, i) => {
    const cx = x0 + i * cw + cw / 2
    const hit = hitFor(hits, '', s.l)
    ctx.textAlign = 'center'
    ctx.fillStyle = hitInk(hit, INK)
    fitText(ctx, s.v, cw - 18 * k, Math.round(vf), z => cond(z, 800), 24)
    ctx.fillText(s.v, cx, y + h * 0.56)
    ctx.textAlign = 'left'
    tracked(ctx, s.l, cx, y + h * 0.56 + 32 * k, 15 * k, hitLab(hit, 'rgba(255,255,255,.68)'), 'center', 800)
  })
}
/** Quiet secondary row: smaller italic type, columns packed so 1-3 stats don't stretch across the card. */
function cleanStrip(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, stats: StoryStat[], k: number, hits: StatHit[]) {
  if (!stats.length) return
  const n = stats.length, { cw, x0 } = packedCols(x, w, n, n >= 4 ? w / n : 200 * k)
  const vf = Math.min(h * 0.44, 42 * k)
  stats.forEach((s, i) => {
    const cx = x0 + i * cw + cw / 2
    const hit = hitFor(hits, '', s.l)
    ctx.textAlign = 'center'
    ctx.fillStyle = hitInk(hit, 'rgba(244,244,238,.86)')
    fitText(ctx, s.v, cw - 12 * k, Math.round(vf), z => cond(z, 800), 18)
    ctx.fillText(s.v, cx, y + h * 0.48)
    ctx.textAlign = 'left'
    tracked(ctx, s.l, cx, y + h * 0.48 + 24 * k, 13 * k, hitLab(hit, 'rgba(255,255,255,.52)'), 'center', 800)
  })
}

function detailGroups(p: PlayerStory): { label: string; stats: StoryStat[] }[] {
  return (p.sheet ?? p.all ?? []).filter(g => g.stats.length)
}

interface SheetPlan { cols: number; rowH: number; vf: number; head: number; gap: number; labelled: boolean; h: number; allFits: boolean }
/** Pick 3 or 4 columns, whichever yields bigger italic display type while still fitting. */
function planSheet(groups: { label: string; stats: StoryStat[] }[], w: number, h: number, k: number, size: ShareSize): SheetPlan {
  const labelled = groups.length > 1 || !!groups[0]?.label
  const nSec = groups.length
  const cap = size === 'story' ? 200 * k : size === 'post' ? 150 * k : size === 'square' ? 120 * k : 140 * k
  const vfCap = size === 'story' ? 120 * k : size === 'post' ? 96 * k : size === 'square' ? 78 * k : 100 * k
  const minRow = 64 * k
  let best: SheetPlan | null = null
  for (const cols of [3, 4]) {
    const rows = groups.reduce((a, g) => a + Math.max(1, Math.ceil(g.stats.length / cols)), 0)
    const minHead = labelled ? 22 * k : 0
    const minGap = 10 * k
    const minH = (labelled ? nSec * minHead : 0) + Math.max(0, nSec - 1) * minGap + rows * minRow
    const scale = minH > h && minH > 0 ? h / minH : 1
    if (scale < 0.72 && cols === 3) continue
    const head = labelled ? Math.min(34 * k, Math.max(minHead, 30 * k * scale)) : 0
    const gap = Math.min(20 * k, Math.max(minGap, 14 * k * scale))
    const leftover = Math.max(0, h - (labelled ? nSec * head : 0) - Math.max(0, nSec - 1) * gap)
    const rowH = Math.min(cap, Math.max(minRow * Math.min(1, scale), leftover / Math.max(1, rows)))
    const vf = Math.min(rowH * 0.56, vfCap, (w / cols - 16 * k) / 2.7)
    const used = (labelled ? nSec * head : 0) + Math.max(0, nSec - 1) * gap + rows * rowH
    const plan: SheetPlan = { cols, rowH, vf, head, gap, labelled, h: Math.min(used, h), allFits: scale >= 0.98 }
    if (!best || plan.vf > best.vf + 1 || (Math.abs(plan.vf - best.vf) <= 1 && plan.cols === 4 && rows <= groups.reduce((a, g) => a + Math.max(1, Math.ceil(g.stats.length / best!.cols)), 0))) best = plan
  }
  return best ?? { cols: 4, rowH: minRow, vf: 42 * k, head: labelled ? 22 * k : 0, gap: 10 * k, labelled, h: Math.min(h, minRow), allFits: false }
}
function drawSheet(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, groups: { label: string; stats: StoryStat[] }[], p: SheetPlan, k: number, hits: StatHit[]) {
  const cw = w / p.cols
  let cy = y
  groups.forEach((g, gi) => {
    if (gi) cy += p.gap
    if (p.labelled) {
      tracked(ctx, (g.label || 'STATS').toUpperCase(), x, cy + p.head * 0.72, Math.max(13 * k, p.head * 0.55), ORANGE, 'left', 800)
      ctx.fillStyle = 'rgba(255,255,255,.12)'
      ctx.fillRect(x, cy + p.head - 1, w, 1)
      cy += p.head
    }
    const rows = Math.ceil(g.stats.length / p.cols)
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < p.cols; c++) {
        const s = g.stats[r * p.cols + c]
        if (!s) continue
        const cx = x + c * cw + cw / 2, ry = cy + r * p.rowH
        const hit = hitFor(hits, g.label, s.l)
        ctx.textAlign = 'center'
        ctx.fillStyle = hitInk(hit, INK)
        fitText(ctx, s.v, cw - 14 * k, Math.round(p.vf), z => cond(z, 800), 16)
        ctx.fillText(s.v, cx, ry + p.rowH * 0.5 + p.vf * 0.08)
        ctx.textAlign = 'left'
        tracked(ctx, s.l, cx, ry + p.rowH * 0.5 + p.vf * 0.08 + Math.max(18 * k, p.vf * 0.48), Math.max(12 * k, p.vf * 0.30), hitLab(hit, 'rgba(255,255,255,.58)'), 'center', 800)
      }
    }
    cy += rows * p.rowH
  })
}

/** One clean stat block: 4 role headlines, then at most one quiet secondary row of meaningful leftovers. No group tables, no zero/filler cells. */
function statsBlock(ctx: CanvasRenderingContext2D, p: PlayerStory, x: number, y: number, w: number, h: number, k: number, want: StatMode, size: ShareSize, draw: boolean) {
  const hits = pickHighlights(p, 4, want === 'all' ? 'detailed' : 'basic')
  if (want === 'all') {
    const groups = detailGroups(p)
    if (groups.length) {
      const plan = planSheet(groups, w, h, k, size)
      if (draw) drawSheet(ctx, x, y, w, groups, plan, k, hits)
      return { mode: 'all' as StatMode, allFits: plan.allFits, h: plan.h }
    }
  }
  const { big, second } = shareStats(p, want)
  const kh = Math.min(size === 'story' ? 200 : size === 'post' ? 170 : size === 'square' ? 140 : 190, Math.max(120 * k, h * 0.55))
  const sh = second.length ? Math.min(size === 'story' ? 86 : 76, Math.max(0, h - kh - 4 * k)) : 0
  const used = kh + (sh > 48 * k ? sh + 12 * k : 0)
  if (draw) {
    cleanKeyRow(ctx, x, y, w, kh, big, k, hits)
    if (sh > 48 * k) cleanStrip(ctx, x, y + kh + 12 * k, w, sh, second, k, hits)
  }
  return { mode: 'key' as StatMode, allFits: true, h: used }
}

function drawPlayerCard(ctx: CanvasRenderingContext2D, W: number, H: number, size: ShareSize, p: PlayerStory, pics: CardPics, want: StatMode, head: HeadMode, clear = false): { mode: StatMode; allFits: boolean } {
  if (!clear) backdrop(ctx, W, H, p.team.tint)
  else {
    // Subtle text shadow so white and orange type stays legible on any background.
    const orig = ctx.fillText.bind(ctx)
    ctx.fillText = ((text: string, x: number, y: number, maxW?: number) => {
      ctx.save()
      ctx.shadowColor = 'rgba(0,0,0,0.72)'
      ctx.shadowBlur = 14
      ctx.shadowOffsetY = 2
      orig(text, x, y, maxW)
      ctx.restore()
    }) as typeof ctx.fillText
  }
  const k = size === 'story' ? 1 : size === 'post' ? 0.9 : size === 'square' ? 0.8 : 0.9
  const pad = 64 * k, big = head === 'big'
  const top = pad
  const kicker = shareKicker(p)
  const detailed = want === 'all' && detailGroups(p).length > 0
  // header: league · status and date only. The award pill sits just above the photo; the OTB mark sits just under the numbers.
  tracked(ctx, `${p.league} · ${p.status}`.toUpperCase(), pad, top + 22 * k, 22 * k, INK, 'left', 800)
  tracked(ctx, p.date.toUpperCase(), W - pad, top + 22 * k, 20 * k, LABEL, 'right', 700)
  const headerBottom = top + (detailed ? 44 : 52) * k
  const bottom = H - pad * 0.65
  const iw = W - pad * 2
  const chip = p.badge ? badgeMetrics(ctx, p.badge, k) : null
  const gapBP = (detailed ? 14 : 24) * k
  const gapSM = (detailed ? 14 : 24) * k
  const markH = signOffH(k, pics.mark)
  const badgeH = chip ? chip.h + gapBP : 0

  if (size === 'wide') {
    const lw = big ? 820 : 640, lx = pad
    const rx = lx + lw + 72 * k, rw = W - rx - pad
    let ry0 = Math.max(headerBottom + 8 * k, top + 64 * k)
    if (chip) {
      badgeChip(ctx, p.badge!, lx, ry0, k)
      ry0 += chip.h + gapBP
    }
    if (big) {
      const hh = bottom - ry0
      bigShot(ctx, lx, ry0, lw, hh, p, pics, k)
      nameV2(ctx, p, lx + 40 * k, ry0 + hh - nameH(124, k, kicker) - 30 * k, lw - 80 * k, 124, k, 'left', kicker)
    } else {
      const S = 320
      smallShot(ctx, lx, ry0, S, p, pics, k)
      nameV2(ctx, p, lx, ry0 + S + 50, lw, 124, k, 'left', kicker)
    }
    const avail = bottom - markH - gapSM - ry0
    const m = statsBlock(ctx, p, rx, 0, rw, avail, k, want, size, false)
    const sy = ry0 + Math.max(0, (avail - m.h) / 2)
    const r = statsBlock(ctx, p, rx, sy, rw, avail, k, want, size, true)
    signOff(ctx, pad, sy + r.h + gapSM, W - pad * 2, k, pics.mark)
    return { mode: r.mode, allFits: r.allFits }
  }

  if (big) {
    let y = headerBottom + 8 * k
    const last = size === 'story' ? 150 : size === 'post' ? 118 : 104
    const [lo, hi] = size === 'story' ? [820, 1180] : size === 'post' ? [520, 720] : [400, 540]
    const m = statsBlock(ctx, p, pad, 0, iw, size === 'story' ? 760 : bottom - y - badgeH - lo, k, want, size, false)
    const tail = size === 'square' ? 0 : nameH(last, k, kicker) * 0.22
    const hh = Math.round(Math.max(lo, Math.min(hi, bottom - y - badgeH - m.h - gapSM - markH - 40 * k - tail)))
    if (chip) {
      badgeChip(ctx, p.badge!, size === 'story' ? (W - chip.w) / 2 : pad, y, k)
      y += chip.h + gapBP
    }
    if (size === 'square') {
      bigShot(ctx, pad, y, iw, hh, p, pics, k, 'right')
      nameV2(ctx, p, pad + 36 * k, y + hh - nameH(last, k, kicker) - 22 * k, iw * 0.55, last, k, 'left', kicker)
    } else {
      bigShot(ctx, pad, y, iw, hh, p, pics, k)
      nameV2(ctx, p, pad + 40 * k, y + hh - nameH(last, k, kicker) * 0.78, iw - 80 * k, last, k, 'left', kicker)
    }
    y += hh + tail + 40 * k
    const r = statsBlock(ctx, p, pad, y, iw, m.h, k, want, size, true)
    signOff(ctx, pad, y + r.h + gapSM, iw, k, pics.mark)
    return { mode: r.mode, allFits: r.allFits }
  }

  if (size === 'story') {
    // Packed column (pill, photo, name, stats, OTB mark), then centered as a unit.
    let S = detailed ? 220 : 428, last = detailed ? 112 : 156
    const gapPN = (detailed ? 18 : 40) * k, gapNS = (detailed ? 16 : 44) * k
    const nameSpace = nameH(last, k, kicker)
    let m = statsBlock(ctx, p, pad, 0, iw, Math.max(200, bottom - headerBottom - badgeH - S - gapPN - nameSpace - gapNS - gapSM - markH), k, want, size, false)
    let stack = badgeH + S + gapPN + nameSpace + gapNS + m.h + gapSM + markH
    while (detailed && S > 180 && stack > bottom - headerBottom + 4) {
      S -= 16
      m = statsBlock(ctx, p, pad, 0, iw, Math.max(200, bottom - headerBottom - badgeH - S - gapPN - nameSpace - gapNS - gapSM - markH), k, want, size, false)
      stack = badgeH + S + gapPN + nameSpace + gapNS + m.h + gapSM + markH
    }
    let y = headerBottom + Math.max(0, (bottom - headerBottom - stack) / 2)
    if (chip) {
      badgeChip(ctx, p.badge!, (W - chip.w) / 2, y, k)
      y += chip.h + gapBP
    }
    smallShot(ctx, (W - S) / 2, y, S, p, pics, k); y += S + gapPN
    nameV2(ctx, p, W / 2, y, iw, last, k, 'center', kicker); y += nameSpace + gapNS
    const r = statsBlock(ctx, p, pad, y, iw, Math.max(m.h, bottom - y - gapSM - markH), k, want, size, true)
    signOff(ctx, pad, y + r.h + gapSM, iw, k, pics.mark)
    return { mode: r.mode, allFits: r.allFits }
  }

  // post / square, small: pill just above the tile, tile and name side by side, stats then the OTB mark, centered as a unit
  const S = detailed ? (size === 'post' ? 200 : 160) : (size === 'post' ? 260 : 210)
  const last = detailed ? (size === 'post' ? 96 : 84) : (size === 'post' ? 120 : 100)
  const nH = nameH(last, k, kicker)
  const rowH = Math.max(S, nH)
  const gapRow = (detailed ? 24 : 40) * k
  const m = statsBlock(ctx, p, pad, 0, iw, Math.max(200, bottom - headerBottom - badgeH - rowH - gapRow - gapSM - markH), k, want, size, false)
  const stack = badgeH + rowH + gapRow + m.h + gapSM + markH
  let y = headerBottom + Math.max(0, (bottom - headerBottom - stack) / 2)
  if (chip) {
    badgeChip(ctx, p.badge!, (W - chip.w) / 2, y, k)
    y += chip.h + gapBP
  }
  smallShot(ctx, pad, y, S, p, pics, k)
  nameV2(ctx, p, pad + S + 32 * k, y + Math.max(0, (S - nH) / 2), iw - S - 32 * k, last, k, 'left', kicker)
  y += rowH + gapRow
  const r = statsBlock(ctx, p, pad, y, iw, m.h, k, want, size, true)
  signOff(ctx, pad, y + r.h + gapSM, iw, k, pics.mark)
  return { mode: r.mode, allFits: r.allFits }
}

// ---------------- green screen ----------------

/** Compact card plus a solid area (black or chroma green) for the creator: below on portrait sizes, to the right on wide. */
export async function renderGreenSized(p: PlayerStory, size: ShareSize, bottom: 'black' | 'green' = 'black', head: HeadMode = 'small'): Promise<Blob> {
  await fontsReady()
  const { w: W, h: H } = sizeOf(size)
  const { cv, ctx } = mk(W, H)
  const pics = await cardPics(p)
  const solid = bottom === 'green' ? GREEN : '#000'
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H)
  if (size === 'wide') {
    const cw = 900, ch = 540
    ctx.fillStyle = solid; ctx.fillRect(cw + 96, 0, W - cw - 96, H)
    compactCard(ctx, 48, (H - ch) / 2, cw, ch, p, pics, head === 'big')
    if (pics.mark) { const bw = 180, bh = Math.round(bw * pics.mark.height / pics.mark.width); contain(ctx, pics.mark, 48 + cw / 2 - bw / 2, (H + ch) / 2 + 20, bw, bh) }
  } else {
    const ch = size === 'story' ? 560 : size === 'post' ? 520 : 460
    const top = size === 'story' ? 250 : 48
    const split = top + ch + (size === 'story' ? 150 : 84)
    ctx.fillStyle = solid; ctx.fillRect(0, split, W, H - split)
    compactCard(ctx, 48, top, W - 96, ch, p, pics, head === 'big')
    if (pics.mark) { const bw = 180, bh = Math.round(bw * pics.mark.height / pics.mark.width); contain(ctx, pics.mark, W / 2 - bw / 2, top + ch + 16, bw, bh) }
  }
  return png(cv)
}
/** Where the creator goes, as fractions of the image (for the preview guide only) */
export function greenGuide(size: ShareSize): { left: number; top: number; right: number; bottom: number } {
  if (size === 'wide') return { left: 0.56, top: 0.08, right: 0.04, bottom: 0.08 }
  const { h } = sizeOf(size)
  const ch = size === 'story' ? 560 : size === 'post' ? 520 : 460, top = size === 'story' ? 250 : 48
  const split = top + ch + (size === 'story' ? 150 : 84)
  return { left: 0.08, top: (split + 30) / h, right: 0.08, bottom: 0.04 }
}

// ---------------- recap ----------------

export async function renderRecapSized(r: RecapStory, size: ShareSize): Promise<Blob> {
  await fontsReady()
  const { w: W, h: H } = sizeOf(size)
  const { cv, ctx } = mk(W, H)
  const winner = r.home.win ? r.home : r.away.win ? r.away : r.home
  backdrop(ctx, W, H, winner.tint)
  const [la, lh, mark, ...faces] = await Promise.all([loadPic(corsImg(r.away.logo, 300)), loadPic(corsImg(r.home.logo, 300)), loadPic(brand('brand/badge-blue-black-384.webp')), ...r.performers.map(p => loadPic(p.headshot ? corsImg(p.headshot, 200, 146) : corsImg(p.logo, 140)))])
  const k = size === 'story' ? 1 : size === 'post' ? 0.9 : size === 'square' ? 0.8 : 0.9
  const pad = 60 * k
  const teamRow = (t: StoryTeam, logo: Pic | null, x: number, y: number, w: number, h: number) => {
    glass(ctx, x, y, w, h, 30 * k)
    ctx.fillStyle = ink(t.tint); rr(ctx, x, y + h * 0.18, 8 * k, h * 0.64, 4 * k); ctx.fill()
    const ls = h * 0.6
    if (logo) contain(ctx, logo, x + 36 * k, y + (h - ls) / 2, ls, ls)
    const dim = t.win === false
    ctx.fillStyle = dim ? MUTE : INK; fitText(ctx, t.abbr, w * 0.3, Math.round(h * 0.4), n => cond(n)); ctx.fillText(t.abbr, x + 60 * k + ls, y + h * 0.52)
    ctx.fillStyle = LABEL; ctx.font = sans(Math.round(Math.min(30 * k, h * 0.13)), 600); ctx.fillText(clip(ctx, [t.name, t.record].filter(Boolean).join(' · '), w * 0.42), x + 62 * k + ls, y + h * 0.78)
    if (t.score != null) { ctx.textAlign = 'right'; ctx.fillStyle = dim ? MUTE : t.win ? ORANGE : INK; ctx.font = cond(Math.round(h * 0.72)); ctx.fillText(String(t.score), x + w - 36 * k, y + h * 0.76); ctx.textAlign = 'left' }
  }
  const perfRows = (x: number, y: number, w: number, h: number, n: number) => {
    const list = r.performers.slice(0, n)
    if (!list.length || h < 90 * k) return
    label(ctx, 'TOP PERFORMERS', x, y + 24 * k, k)
    const rowH = Math.min(118 * k, (h - 44 * k) / list.length)
    list.forEach((p, i) => {
      const cy = y + 44 * k + i * rowH, S = Math.min(80 * k, rowH - 16 * k)
      face(ctx, faces[i], x + S / 2, cy + S / 2 + 6 * k, S / 2, p.tint, !!p.headshot && !!faces[i])
      ctx.fillStyle = INK; ctx.font = sans(Math.round(34 * k), 700); ctx.fillText(clip(ctx, p.name, w - S - 140 * k), x + S + 24 * k, cy + S * 0.5)
      ctx.textAlign = 'right'; ctx.fillStyle = ink(p.tint); ctx.font = sans(Math.round(26 * k), 800); ctx.fillText(p.abbr, x + w, cy + S * 0.5); ctx.textAlign = 'left'
      ctx.fillStyle = SOFT; ctx.font = sans(Math.round(28 * k), 500); ctx.fillText(clip(ctx, p.line, w - S - 24 * k), x + S + 24 * k, cy + S * 0.5 + 38 * k)
    })
  }
  const simBox = (x: number, y: number, w: number) => {
    if (!r.sim) return 0
    const h = 104 * k
    glass(ctx, x, y, w, h, 24 * k, 0.07)
    label(ctx, 'OUR PREGAME SIM', x + 32 * k, y + 40 * k, k)
    ctx.fillStyle = INK; ctx.font = cond(Math.round(48 * k), 800); ctx.fillText(`${r.away.abbr} ${r.sim.away} · ${r.home.abbr} ${r.sim.home}`, x + 32 * k, y + 88 * k)
    ctx.textAlign = 'right'; ctx.fillStyle = SOFT; ctx.font = sans(Math.round(28 * k), 700); ctx.fillText(clip(ctx, r.sim.note, w * 0.42), x + w - 32 * k, y + 66 * k); ctx.textAlign = 'left'
    return h + 24 * k
  }
  const head = () => {
    pill(ctx, `${r.league} · ${r.status}`.toUpperCase(), pad, pad, k)
    ctx.textAlign = 'right'; ctx.fillStyle = LABEL; ctx.font = sans(Math.round(24 * k), 700); ctx.fillText(clip(ctx, [r.date, r.venue].filter(Boolean).join(' · '), W * 0.5), W - pad, pad + 32 * k); ctx.textAlign = 'left'
  }
  head()
  const fh = 112 * k
  if (size === 'wide') {
    const lw = 860, x = pad, th = 230
    teamRow(r.away, la, x, pad + 84, lw, th); teamRow(r.home, lh, x, pad + 84 + th + 24, lw, th)
    let y = pad + 84 + th * 2 + 48
    y += simBox(x, y, lw)
    footer(ctx, x, H - pad * 0.5, lw, k, mark, false)
    const rx = x + lw + 64, rw = W - rx - pad
    let ry = pad + 84
    if (r.wp && r.wp.length >= 4) { label(ctx, 'WIN PROBABILITY', rx, ry + 24 * k, k); wpChart(ctx, rx, ry + 36, rw, 360, r.wp, r.home, r.away, k, { marks: r.marks, dot: false }); ry += 420 }
    perfRows(rx, ry, rw, H - pad - ry, 4)
    return png(cv)
  }
  const th = size === 'story' ? 250 : size === 'post' ? 180 : 150
  let y = pad + 84 * k
  teamRow(r.away, la, pad, y, W - pad * 2, th); y += th + 20 * k
  teamRow(r.home, lh, pad, y, W - pad * 2, th); y += th + 30 * k
  if (size !== 'square') y += simBox(pad, y, W - pad * 2)
  footer(ctx, pad, H - pad * 0.5, W - pad * 2, k, mark)
  const bottom = H - pad * 0.5 - fh - 20 * k
  const nPerf = size === 'story' ? 4 : size === 'post' ? 2 : 0
  const perfH = nPerf ? 44 * k + Math.min(nPerf, r.performers.length) * 118 * k : 0
  const chartH = Math.min(size === 'story' ? 300 : 240 * k, bottom - y - perfH - 40 * k)
  if (r.wp && r.wp.length >= 4 && chartH >= 120 * k) {
    label(ctx, 'WIN PROBABILITY', pad, y + 24 * k, k)
    wpChart(ctx, pad, y + 36 * k, W - pad * 2, chartH, r.wp, r.home, r.away, k, { marks: r.marks, dot: false })
    y += chartH + 60 * k
  }
  perfRows(pad, y, W - pad * 2, bottom - y, nPerf)
  return png(cv)
}

// ---------------- moment (still + video) ----------------

export interface MomentPics { la: Pic | null; lh: Pic | null; head: Pic | null; mark: Pic | null; thumb: Pic | null }
const picCache = new WeakMap<MomentStory, Promise<MomentPics>>()
export function momentPics(m: MomentStory): Promise<MomentPics> {
  let p = picCache.get(m)
  if (!p) {
    p = (async () => {
      await fontsReady()
      const [la, lh, head, mark, thumb] = await Promise.all([loadPic(corsImg(m.away.logo, 160)), loadPic(corsImg(m.home.logo, 160)), loadPic(corsImg(m.player?.headshot, 200, 146)), loadPic(brand('brand/badge-blue-black-384.webp')), loadPic(m.clip?.thumb, 9000)])
      return { la, lh, head, mark, thumb }
    })()
    picCache.set(m, p)
  }
  return p
}

/** Frame state: `e` ms since start, `total` ms; video = a playing clip (drawn in the top frame) */
export interface MomentFrame { e: number; total: number; video?: HTMLVideoElement | null; still?: boolean; /** settled frame without the media, reused once the chart has landed */ layer?: HTMLCanvasElement | null; noMedia?: boolean }
const CHART_MS = 2600

function mediaFrame(ctx: CanvasRenderingContext2D, m: MomentStory, A: MomentPics, x: number, y: number, w: number, h: number, k: number, f: MomentFrame) {
  ctx.save(); rr(ctx, x, y, w, h, 26 * k); ctx.clip()
  ctx.fillStyle = '#0f0f0f'; ctx.fillRect(x, y, w, h)
  const v = f.video
  let footage = false
  if (v && v.readyState >= 2 && v.videoWidth) { cover(ctx, v, v.videoWidth, v.videoHeight, x, y, w, h); footage = true }
  else if (A.thumb && (f.still || v)) { cover(ctx, A.thumb, A.thumb.width, A.thumb.height, x, y, w, h); footage = true }
  else if (m.viz) {
    const vt = f.still ? 1 : clamp((f.e - 500) / 3400)
    ctx.fillStyle = 'rgba(255,255,255,.03)'; ctx.fillRect(x, y, w, h)
    const ip = 26 * k
    if (m.viz.kind === 'field') drawField(ctx, x + ip, y + ip + (m.down ? 30 * k : 0), w - ip * 2, h - ip * 2 - (m.down ? 30 * k : 0), m.viz, vt, m.home, m.away)
    else drawCourt(ctx, x + ip, y + ip, w - ip * 2, h - ip * 2, m.viz, vt, m.viz.side === 'home' ? m.home : m.away)
    if (m.down && m.viz.kind === 'field') { ctx.fillStyle = SOFT; ctx.font = sans(Math.round(24 * k), 800); ctx.textAlign = 'right'; ctx.fillText(clip(ctx, m.down, w * 0.5), x + w - ip, y + ip + 20 * k); ctx.textAlign = 'left' }
  } else {
    const t = m.side === 'away' ? m.away : m.home
    const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, rgba(t.tint, 0.55)); g.addColorStop(1, rgba(t.tint, 0.08))
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h)
    const logo = m.side === 'away' ? A.la : A.lh
    if (logo) { ctx.globalAlpha = 0.5; contain(ctx, logo, x + w / 2 - h * 0.3, y + h * 0.2, h * 0.6, h * 0.6); ctx.globalAlpha = 1 }
  }
  // top fade for the scorebug
  const fade = ctx.createLinearGradient(0, y, 0, y + 120 * k); fade.addColorStop(0, 'rgba(0,0,0,.55)'); fade.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = fade; ctx.fillRect(x, y, w, 120 * k)
  ctx.restore()
  // scorebug
  const scored = footage || f.still || f.e >= 3000
  // the score before the play only while it animates, and only when it reads as earlier (never above the result)
  const s = scored || m.before.home > m.after.home || m.before.away > m.after.away ? m.after : m.before
  const bx = x + 20 * k, by = y + 20 * k, bh = 58 * k
  ctx.font = cond(Math.round(40 * k), 800)
  const seg = (t: StoryTeam, logo: Pic | null, n: number) => 44 * k + ctx.measureText(`${t.abbr} ${n}`).width + 18 * k
  ctx.font = sans(Math.round(22 * k), 800); const cw = ctx.measureText(m.when).width + 36 * k
  ctx.font = cond(Math.round(40 * k), 800)
  const bw = seg(m.away, A.la, s.away) + seg(m.home, A.lh, s.home) + cw + 20 * k
  rr(ctx, bx, by, bw, bh, 14 * k); ctx.fillStyle = 'rgba(10,10,10,.72)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 1.5; ctx.stroke()
  let cx = bx + 12 * k
  for (const [t, logo, n, ch] of [[m.away, A.la, s.away, m.after.away !== m.before.away], [m.home, A.lh, s.home, m.after.home !== m.before.home]] as const) {
    if (logo) contain(ctx, logo, cx, by + 10 * k, 38 * k, 38 * k)
    cx += 44 * k
    ctx.font = cond(Math.round(40 * k), 800); ctx.fillStyle = ch && scored ? ORANGE : INK; ctx.fillText(`${t.abbr} ${n}`, cx, by + bh * 0.74)
    cx += ctx.measureText(`${t.abbr} ${n}`).width + 18 * k
  }
  ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(cx, by + 12 * k, 1.5, bh - 24 * k)
  ctx.fillStyle = INK; ctx.font = sans(Math.round(22 * k), 800); ctx.fillText(m.when, cx + 18 * k, by + bh * 0.64)
}

function swing(m: MomentStory) {
  if (m.wpBefore === undefined || m.wpAfter === undefined) return null
  const gainer = m.wpAfter >= m.wpBefore ? m.home : m.away
  const f = (p: number) => Math.round((gainer === m.home ? p : 1 - p) * 100)
  return { gainer, b: f(m.wpBefore), a: f(m.wpAfter) }
}
function playLabel(m: MomentStory) { return (m.viz && 'td' in m.viz && m.viz.td ? 'TOUCHDOWN' : m.label || m.badge).toUpperCase() }

/** One frame of the moment layout at any size */
function mediaRect(size: ShareSize, W: number): [number, number, number, number, number] {
  const k = size === 'story' ? 1 : size === 'post' ? 0.86 : size === 'square' ? 0.74 : 0.86, pad = 56 * k
  if (size === 'wide') return [pad, pad, 1120, Math.round(1120 * 9 / 16), k]
  return [pad, 40 * k, W - pad * 2, size === 'story' ? 545 : size === 'post' ? 470 : 380, k]
}
export function drawMomentLayout(ctx: CanvasRenderingContext2D, W: number, H: number, size: ShareSize, m: MomentStory, A: MomentPics, f: MomentFrame) {
  // settled: the cached layer plus the media frame only (keeps 30 fps while a clip plays)
  if (f.layer && f.e >= CHART_MS) {
    ctx.drawImage(f.layer, 0, 0)
    const [x, y, w, h, k] = mediaRect(size, W)
    mediaFrame(ctx, m, A, x, y, w, h, k, f)
    return
  }
  const tint = m.player?.tint ?? (m.side === 'away' ? m.away.tint : m.home.tint)
  backdrop(ctx, W, H, tint)
  const k = size === 'story' ? 1 : size === 'post' ? 0.86 : size === 'square' ? 0.74 : 0.86
  const pad = 56 * k
  const prog = f.still ? 1 : ease(clamp(f.e / CHART_MS))
  const sw = swing(m)
  const drawLabelRow = (x: number, y: number, w: number, big: number) => {
    ctx.fillStyle = ORANGE; fitText(ctx, playLabel(m), w * 0.7, Math.round(big), n => cond(n), 30); ctx.fillText(playLabel(m), x - 4 * k, y + big * 0.82)
    const lw = ctx.measureText(playLabel(m)).width
    if (m.pts > 0) { ctx.fillStyle = INK; ctx.font = cond(Math.round(big * 0.5), 800); ctx.fillText(`+${m.pts}`, x + lw + 18 * k, y + big * 0.82) }
    return big
  }
  const drawPlayer = (x: number, y: number, w: number, r: number) => {
    if (!m.player) return 0
    face(ctx, A.head, x + r, y + r, r, m.player.tint, !!m.player.headshot && !!A.head)
    const tx = x + r * 2 + 22 * k
    ctx.fillStyle = INK; ctx.font = sans(Math.round(r * 0.78), 800); ctx.fillText(clip(ctx, m.player.name, w - r * 2 - 22 * k), tx, y + r * (m.passer ? 0.86 : 1.22))
    if (m.passer) { ctx.fillStyle = SOFT; ctx.font = sans(Math.round(r * 0.5), 600); ctx.fillText(clip(ctx, `from ${m.passer}`, w - r * 2 - 22 * k), tx, y + r * 1.6) }
    return r * 2
  }
  const drawText = (x: number, y: number, w: number, lines: number, fs: number) => {
    let h = 0
    if (m.teamName) { ctx.fillStyle = ink(m.side === 'away' ? m.away.tint : m.home.tint); ctx.font = sans(Math.round(fs * 0.78), 800); ctx.fillText(m.teamName.toUpperCase(), x, y + fs * 0.8); h += fs * 1.2 }
    if (lines > 0) {
      ctx.fillStyle = SOFT; ctx.font = sans(Math.round(fs), 500)
      const ls = wrap(ctx, m.text, w, lines)
      ls.forEach((l, i) => ctx.fillText(l, x, y + h + fs * 0.9 + i * fs * 1.32))
      h += ls.length * fs * 1.32
    }
    return h
  }
  const drawScore = (x: number, y: number, w: number, h: number) => {
    glass(ctx, x, y, w, h, 24 * k)
    const s = m.after, ls = h * 0.5
    const lead = s.home - s.away, ahead = lead > 0 ? m.home : lead < 0 ? m.away : null
    if (A.la) contain(ctx, A.la, x + 24 * k, y + (h - ls) / 2, ls, ls)
    ctx.fillStyle = INK; ctx.font = cond(Math.round(h * 0.56), 800)
    ctx.fillText(`${m.away.abbr} ${s.away}`, x + 36 * k + ls, y + h * 0.68)
    ctx.textAlign = 'right'
    if (A.lh) contain(ctx, A.lh, x + w - 24 * k - ls, y + (h - ls) / 2, ls, ls)
    ctx.fillText(`${s.home} ${m.home.abbr}`, x + w - 36 * k - ls, y + h * 0.68)
    ctx.textAlign = 'center'
    if (ahead) { ctx.fillStyle = ORANGE; ctx.font = cond(Math.round(h * 0.36), 800); ctx.fillText(`${ahead.abbr} +${Math.abs(lead)}`, x + w / 2, y + h * 0.5) }
    else { ctx.fillStyle = SOFT; ctx.font = cond(Math.round(h * 0.36), 800); ctx.fillText('TIED', x + w / 2, y + h * 0.5) }
    ctx.fillStyle = LABEL; ctx.font = sans(Math.round(h * 0.17), 800); ctx.fillText(m.when, x + w / 2, y + h * 0.8)
    ctx.textAlign = 'left'
  }
  const drawWp = (x: number, y: number, w: number, big: number) => {
    label(ctx, 'WIN PROBABILITY', x, y + 22 * k, k)
    if (!sw || sw.a === sw.b) {
      // no swing on this play: the win chance after it, for the side it favours
      if (m.wpAfter === undefined) return 34 * k
      const fav = m.wpAfter >= 0.5 ? m.home : m.away, pct = Math.round((m.wpAfter >= 0.5 ? m.wpAfter : 1 - m.wpAfter) * 100)
      ctx.fillStyle = INK; ctx.font = cond(Math.round(big), 800); ctx.fillText(`${fav.abbr} ${pct}%`, x, y + 30 * k + big * 0.86)
      return 30 * k + big
    }
    const cur = Math.round(lerp(sw.b, sw.a, prog))
    ctx.fillStyle = INK; ctx.font = cond(Math.round(big), 800)
    const t1 = `${sw.gainer.abbr} ${sw.b}% → ${cur}%`
    ctx.fillText(t1, x, y + 30 * k + big * 0.86)
    ctx.textAlign = 'right'; ctx.fillStyle = ORANGE; ctx.fillText(`+${Math.abs(cur - sw.b)}`, x + w, y + 30 * k + big * 0.86)
    ctx.fillStyle = LABEL; ctx.font = sans(Math.round(22 * k), 800); ctx.fillText('SWING PTS', x + w, y + 22 * k); ctx.textAlign = 'left'
    return 30 * k + big
  }
  const drawChart = (x: number, y: number, w: number, h: number) => {
    if (!m.wp || m.wp.length < 4 || m.wpAt === undefined || h < 90 * k) return
    glass(ctx, x, y, w, h, 22 * k, 0.04)
    wpChart(ctx, x + 18 * k, y + 8 * k, w - 36 * k, h - 16 * k, m.wp, m.home, m.away, k, { upto: m.wpAt * prog, marks: m.marks })
  }
  const fh = 112 * k
  if (size === 'wide') {
    const lw = 1120, mh = Math.round(lw * 9 / 16)
    if (!f.noMedia) mediaFrame(ctx, m, A, pad, pad, lw, mh, k, f)
    drawChart(pad, pad + mh + 24, lw, H - pad - (pad + mh + 24))
    const rx = pad + lw + 52, rw = W - rx - pad
    let y = pad
    y += drawLabelRow(rx, y, rw, 104) + 24
    y += drawPlayer(rx, y, rw, 50) + 22
    y += drawText(rx, y, rw, 3, 28) + 26
    drawScore(rx, y, rw, 120); y += 146
    drawWp(rx, y, rw, 52)
    footer(ctx, rx, H - pad * 0.5, rw, k, A.mark, false)
    return
  }
  const mh = size === 'story' ? 545 : size === 'post' ? 470 : 380
  if (!f.noMedia) mediaFrame(ctx, m, A, pad, 40 * k, W - pad * 2, mh, k, f)
  let y = 40 * k + mh + 30 * k
  const iw = W - pad * 2
  if (size === 'square') {
    // label and player share one row
    drawLabelRow(pad, y, iw * 0.55, 84 * k)
    if (m.player) {
      const r = 36 * k
      ctx.save(); ctx.translate(pad + iw * 0.5, y + 6 * k); drawPlayer(0, 0, iw * 0.5, r); ctx.restore()
    }
    y += 100 * k
    drawScore(pad, y, iw * 0.46, 104 * k)
    drawWp(pad + iw * 0.5, y - 4 * k, iw * 0.5, 44 * k)
    y += 120 * k
  } else {
    y += drawLabelRow(pad, y, iw, size === 'story' ? 128 : 96) + 18 * k
    y += drawPlayer(pad, y, iw, size === 'story' ? 50 : 42) + 22 * k
    y += drawText(pad, y, iw, size === 'story' ? 3 : 1, size === 'story' ? 30 : 28) + 26 * k
    const sh = size === 'story' ? 136 : 108
    drawScore(pad, y, iw, sh); y += sh + 26 * k
    y += drawWp(pad, y, iw, size === 'story' ? 60 : 46) + 18 * k
  }
  const bottom = H - pad * 0.5 - fh - 22 * k
  drawChart(pad, y, iw, Math.min(size === 'story' ? 460 : 300, bottom - y))
  footer(ctx, pad, H - pad * 0.5, iw, k, A.mark)
}

/** The settled frame without the media (scorebug, chart at the dot, text): drawn once, reused every frame after the chart lands */
function settledLayer(W: number, H: number, size: ShareSize, m: MomentStory, A: MomentPics, total: number) {
  const { cv, ctx } = mk(W, H)
  drawMomentLayout(ctx, W, H, size, m, A, { e: CHART_MS + 1, total, noMedia: true })
  return cv
}

export async function renderMomentSized(m: MomentStory, size: ShareSize): Promise<Blob> {
  const A = await momentPics(m)
  const { w, h } = sizeOf(size)
  const { cv, ctx } = mk(w, h)
  drawMomentLayout(ctx, w, h, size, m, A, { e: 0, total: 0, still: true })
  return png(cv)
}

/** Open the clip for canvas use. Null when it cannot load, or when drawing it would taint the canvas. */
export async function openClip(url: string, ms = 12000): Promise<HTMLVideoElement | null> {
  const v = document.createElement('video')
  // no-referrer is required for video.twimg.com (hotlink protection); ESPN's CDN is CORS * and also works with it.
  v.setAttribute('referrerpolicy', 'no-referrer')
  v.crossOrigin = 'anonymous'; v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url
  try {
    await new Promise<void>((ok, no) => { v.onloadeddata = () => ok(); v.onerror = () => no(new Error('clip')); setTimeout(() => no(new Error('timeout')), ms) })
    const t = document.createElement('canvas'); t.width = 2; t.height = 2
    const c = t.getContext('2d')!; c.drawImage(v, 0, 0, 2, 2); c.getImageData(0, 0, 1, 1)
    return v
  } catch { v.removeAttribute('src'); v.load(); return null }
}

export const CLIP_CAP_MS = 20000
export const VIZ_MS = 7000

/** Live preview in the app (scaled into `cv`). Returns stop. */
export async function startMomentPreview(cv: HTMLCanvasElement, m: MomentStory, size: ShareSize, useClip = true): Promise<() => void> {
  const A = await momentPics(m)
  const { w, h } = sizeOf(size)
  const ctx = cv.getContext('2d')!
  let dead = false, raf = 0
  const v = useClip && m.clip?.mp4 ? await openClip(m.clip.mp4) : null
  if (dead) return () => {}
  if (v) { v.loop = true; v.muted = true; v.play().catch(() => {}) }
  const total = v ? Math.min(CLIP_CAP_MS, (v.duration || 20) * 1000) : VIZ_MS
  const layer = settledLayer(w, h, size, m, A, total)
  let t0 = performance.now()
  const frame = () => {
    if (dead) return
    let e = performance.now() - t0
    if (e > total + (v ? 0 : 1500)) { t0 = performance.now(); e = 0; if (v) v.currentTime = 0 }
    ctx.setTransform(cv.width / w, 0, 0, cv.height / h, 0, 0)
    drawMomentLayout(ctx, w, h, size, m, A, { e, total, video: v, layer })
    raf = requestAnimationFrame(frame)
  }
  frame()
  return () => { dead = true; cancelAnimationFrame(raf); if (v) { v.pause(); v.removeAttribute('src'); v.load() } }
}

export interface MomentVideo { blob: Blob; mime: string; usedClip: boolean; ms: number; w: number; h: number }
/**
 * Record the moment at one size, 30 fps. With a clip: the clip's own length up to 20 s, its sound included where
 * the browser allows. Without one: the 7 s overhead animation. Real time, so it takes as long as the video.
 */
export async function recordMomentSized(m: MomentStory, size: ShareSize, onProgress?: (k: number, ms: number) => void, useClip = true): Promise<MomentVideo> {
  const mime = videoMime()
  if (!mime) throw new Error('no-recorder')
  const A = await momentPics(m)
  const { w, h } = sizeOf(size)
  const { cv, ctx } = mk(w, h)
  const v = useClip && m.clip?.mp4 ? await openClip(m.clip.mp4) : null
  const total = v ? Math.min(CLIP_CAP_MS, Math.max(3000, (v.duration || 0) * 1000)) : VIZ_MS
  const layer = settledLayer(w, h, size, m, A, total)
  drawMomentLayout(ctx, w, h, size, m, A, { e: 0, total, video: v })
  const stream = cv.captureStream(30)
  let audio: AudioContext | null = null
  if (v) {
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (AC) {
        audio = new AC()
        const src = audio.createMediaElementSource(v), dst = audio.createMediaStreamDestination()
        src.connect(dst) // recorded only, not played out loud
        v.muted = false
        dst.stream.getAudioTracks().forEach(t => stream.addTrack(t))
      }
    } catch { v.muted = true }
  }
  const bits = Math.round(8_000_000 * Math.max(0.6, (w * h) / (1080 * 1920)))
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bits })
  const chunks: Blob[] = []
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
  const stopped = new Promise<void>(res => { rec.onstop = () => res() })
  if (v) { v.currentTime = 0; try { await v.play() } catch { v.muted = true; await v.play().catch(() => {}) } }
  rec.start(250)
  const t0 = performance.now()
  let n = 0
  await new Promise<void>(res => {
    const step = () => {
      const e = performance.now() - t0
      drawMomentLayout(ctx, w, h, size, m, A, { e, total, video: v, layer })
      onProgress?.(Math.min(1, e / total), total)
      if (e >= total + 150 || (v && v.ended && e > 1000)) { res(); return } n++; setTimeout(step, Math.max(0, t0 + n * (1000 / 30) - performance.now()))
    }
    step()
  })
  rec.stop(); stream.getTracks().forEach(tr => tr.stop())
  await stopped
  if (v) { v.pause(); v.removeAttribute('src'); v.load() }
  audio?.close().catch(() => {})
  return { blob: new Blob(chunks, { type: mime.split(';')[0] }), mime, usedClip: !!v, ms: Math.round(performance.now() - t0), w, h }
}

// ---------------- slip ----------------

export interface SlipStoryLeg { name: string; abbr: string; headshot?: string; tint: string; pick: string; over: boolean; meta: string; chance: string; live?: string; result?: 'hit' | 'miss' }
export interface SlipStory {
  /** "NBA · NFL" */
  league: string
  legs: SlipStoryLeg[]
  /** "18%" */
  combined: string
  /** One plain line on how the legs were combined */
  note: string
  date: string
}

/** A props slip: each leg with its chance, then the combined chance, laid out for each size. Only what the sheet showed. */
export async function renderSlipSized(s: SlipStory, size: ShareSize): Promise<Blob> {
  await fontsReady()
  const { w: W, h: H } = sizeOf(size)
  const { cv, ctx } = mk(W, H)
  backdrop(ctx, W, H, s.legs[0]?.tint ?? ORANGE)
  const [mark, ...faces] = await Promise.all([loadPic(brand('brand/badge-blue-black-384.webp')), ...s.legs.map(l => loadPic(l.headshot ? corsImg(l.headshot, 200, 146) : undefined))])
  const k = size === 'story' ? 1 : size === 'post' ? 0.9 : size === 'square' ? 0.8 : 0.9
  const pad = 60 * k
  const OVER = '#34d982', UNDER = '#ff6b6b'
  pill(ctx, `${s.league} · PROPS SLIP`.toUpperCase(), pad, pad, k)
  ctx.textAlign = 'right'; ctx.fillStyle = LABEL; ctx.font = sans(Math.round(24 * k), 700); ctx.fillText(s.date, W - pad, pad + 32 * k); ctx.textAlign = 'left'

  const legRows = (x: number, y: number, w: number, h: number, max: number) => {
    const list = s.legs.slice(0, max)
    const more = s.legs.length - list.length
    const rowH = Math.min(172 * k, (h - (more ? 50 * k : 0)) / Math.max(1, list.length))
    list.forEach((l, i) => {
      const ry = y + i * rowH, rh = rowH - 14 * k
      glass(ctx, x, ry, w, rh, 24 * k)
      const S = Math.min(92 * k, rh - 24 * k)
      face(ctx, faces[i], x + 24 * k + S / 2, ry + rh / 2, S / 2, l.tint, !!faces[i])
      const tx = x + 48 * k + S, cw = 170 * k
      ctx.fillStyle = INK; ctx.font = sans(Math.round(Math.min(36 * k, rh * 0.3)), 800); ctx.fillText(clip(ctx, l.name, w - (tx - x) - cw - 24 * k), tx, ry + rh * 0.4)
      ctx.font = sans(Math.round(Math.min(29 * k, rh * 0.24)), 800); ctx.fillStyle = l.over ? OVER : UNDER
      const side = l.pick.split(' ')[0]; ctx.fillText(side, tx, ry + rh * 0.74)
      const sw = ctx.measureText(side + ' ').width
      ctx.fillStyle = SOFT; ctx.font = sans(Math.round(Math.min(29 * k, rh * 0.24)), 700)
      ctx.fillText(clip(ctx, `${l.pick.slice(side.length + 1)}  ·  ${l.live ?? l.meta}`, w - (tx - x) - sw - cw - 24 * k), tx + sw, ry + rh * 0.74)
      ctx.textAlign = 'right'
      ctx.fillStyle = l.result === 'hit' ? OVER : l.result === 'miss' ? UNDER : INK; ctx.font = cond(Math.round(Math.min(64 * k, rh * 0.5)))
      ctx.fillText(l.result === 'hit' ? 'HIT' : l.result === 'miss' ? 'MISS' : l.chance, x + w - 28 * k, ry + rh * 0.66)
      ctx.textAlign = 'left'
    })
    if (more) { ctx.fillStyle = LABEL; ctx.font = sans(Math.round(26 * k), 700); ctx.fillText(`and ${more} more`, x + 8 * k, y + list.length * rowH + 30 * k) }
  }
  const combinedBox = (x: number, y: number, w: number, h: number) => {
    glass(ctx, x, y, w, h, 30 * k, 0.08)
    label(ctx, `COMBINED CHANCE · ${s.legs.length} LEGS`, x + 36 * k, y + 52 * k, k)
    ctx.fillStyle = ORANGE; ctx.font = cond(Math.round(Math.min(170 * k, h * 0.55))); ctx.fillText(s.combined, x + 32 * k, y + h * 0.7)
    ctx.fillStyle = SOFT; ctx.font = sans(Math.round(25 * k), 600)
    wrap(ctx, s.note, w - 72 * k, 2).forEach((t, i) => ctx.fillText(t, x + 36 * k, y + h - 52 * k + i * 32 * k - (wrap(ctx, s.note, w - 72 * k, 2).length - 1) * 32 * k))
  }
  if (size === 'wide') {
    const lw = 1080, top = pad + 90
    const avail = H - top - pad * 0.5 - 20
    const used = Math.min(avail, Math.min(6, s.legs.length) * 172 * k + (s.legs.length > 6 ? 50 * k : 0))
    const y0 = top + Math.max(0, Math.min((avail - used) / 2, (avail - 420) / 2))
    legRows(pad, y0, lw, used, 6)
    const rx = pad + lw + 48, rw = W - rx - pad
    combinedBox(rx, y0, rw, 420)
    footer(ctx, rx, H - pad * 0.5, rw, k, mark, false)
    return png(cv)
  }
  const fh = 112 * k
  const top = pad + 96 * k
  const boxH = size === 'square' ? 300 * k : 360 * k
  const bottom = H - pad * 0.5 - fh - 24 * k
  const max = size === 'story' ? 8 : size === 'post' ? 5 : 3
  // legs and the combined box as one block, centered in the space between the header and the footer
  const listH = bottom - boxH - 28 * k - top
  const shown = Math.min(max, s.legs.length)
  const used = Math.min(listH, shown * 172 * k + (s.legs.length > max ? 50 * k : 0))
  const y0 = top + Math.max(0, (listH - used) / 2)
  legRows(pad, y0, W - pad * 2, used, max)
  combinedBox(pad, y0 + used + 28 * k, W - pad * 2, boxH)
  footer(ctx, pad, H - pad * 0.5, W - pad * 2, k, mark)
  return png(cv)
}

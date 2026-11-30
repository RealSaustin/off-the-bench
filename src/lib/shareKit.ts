/**
 * More share formats on the OTB canvas look:
 *  - green screen (compact team card on top, solid bottom for a creator to drop themselves into) and a transparent sticker PNG
 *  - a moment Story still and a 7 second moment video recorded in the browser (MediaRecorder: mp4 where supported, else webm)
 *  - the overhead play view drawn from ESPN positions only (yard lines / shot coordinates); never player dots, never game footage
 */
import type { PlayViz } from '../hub/moments'
import {
  BG, INK, MUTE, ORANGE, SOFT, STORY_H, STORY_W, backdrop, clip, cond, contain, corsImg, done, fitText, fontsReady, footer, header, loadPic, rgba, rr, sans, brand,
  type Pic, type PlayerStory, type StoryTeam,
} from './storyCard'

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const ease = (x: number) => 1 - Math.pow(1 - clamp(x), 3)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
function mk(w: number, h: number) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return { cv, ctx: cv.getContext('2d')! } }
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] {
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
function face(ctx: CanvasRenderingContext2D, pic: Pic | null, cx: number, cy: number, r: number, tint: string, isHead: boolean) {
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.closePath(); ctx.fillStyle = rgba(tint, 0.4); ctx.fill(); ctx.clip()
  if (pic) { if (isHead) { const s = (r * 2 * 1.35) / pic.width; ctx.drawImage(pic, cx - (pic.width * s) / 2, cy - r, pic.width * s, pic.height * s) } else contain(ctx, pic, cx - r * 0.7, cy - r * 0.7, r * 1.4, r * 1.4) }
  ctx.restore()
}

// ---------------- compact player card (green screen + sticker) ----------------

export async function cardPics(p: PlayerStory) {
  const [shot, logo, opp, mark] = await Promise.all([loadPic(corsImg(p.headshot, 520, 378)), loadPic(corsImg(p.team.logo, 300)), loadPic(corsImg(p.opp.logo, 120)), loadPic(brand('brand/badge-blue-black-384.webp'))])
  return { shot, logo, opp, mark }
}
export function compactCard(ctx: CanvasRenderingContext2D, X: number, Y: number, W: number, H: number, p: PlayerStory, pics: Awaited<ReturnType<typeof cardPics>>, big = false) {
  ctx.save(); rr(ctx, X, Y, W, H, 48); ctx.clip()
  ctx.fillStyle = '#121212'; ctx.fillRect(X, Y, W, H)
  const g = ctx.createLinearGradient(X, Y, X + W, Y + H); g.addColorStop(0, rgba(p.team.tint, 0.85)); g.addColorStop(1, rgba(p.team.tint, 0.18))
  ctx.fillStyle = g; ctx.fillRect(X, Y, W, H)
  if (pics.logo) { ctx.globalAlpha = 0.14; contain(ctx, pics.logo, X + W - 380, Y - 40, 420, 420); ctx.globalAlpha = 1 }
  // headshot on the left
  // big: the headshot takes a wider column and stands taller (green screen option); the sticker keeps the compact size
  const hw = big ? 430 : 290
  if (pics.shot) { const s = Math.min(hw / pics.shot.width, (H - (big ? 150 : 190)) / pics.shot.height) * (big ? 1.06 : 0.92); const dw = pics.shot.width * s, dh = pics.shot.height * s; ctx.drawImage(pics.shot, X + 10 + (hw - dw) / 2, Y + H - 150 - dh, dw, dh) }
  else if (pics.logo) contain(ctx, pics.logo, X + 60, Y + 60, hw - 120, hw - 120)
  // name and meta
  const tx = X + hw + 24, tw = W - hw - 64
  ctx.fillStyle = 'rgba(255,255,255,.82)'; ctx.font = sans(34, 600); ctx.fillText(clip(ctx, p.first, tw), tx, Y + 92)
  ctx.fillStyle = INK; fitText(ctx, p.last.toUpperCase(), tw, 112, n => cond(n), 40); ctx.fillText(p.last.toUpperCase(), tx - 4, Y + 196)
  ctx.fillStyle = 'rgba(255,255,255,.78)'; ctx.font = sans(28, 700); ctx.fillText(clip(ctx, p.meta, tw), tx, Y + 244)
  const sc = (t: StoryTeam) => (t.score != null ? ` ${t.score}` : '')
  const away = p.home ? p.opp : p.team, home = p.home ? p.team : p.opp
  ctx.fillStyle = 'rgba(255,255,255,.66)'; ctx.font = sans(26, 700); ctx.fillText(clip(ctx, `${p.league} · ${away.abbr}${sc(away)} @ ${home.abbr}${sc(home)} · ${p.status}`, tw), tx, Y + 292)
  // stat strip
  const sy = Y + H - 150
  ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(X, sy, W, 150)
  const cols = p.big.slice(0, 4), cw = (W - 64) / Math.max(3, cols.length)
  cols.forEach((s, i) => {
    const cx = X + 40 + i * cw
    ctx.fillStyle = i === 0 ? ORANGE : INK; fitText(ctx, s.v, cw - 24, 84, n => cond(n), 30); ctx.fillText(s.v, cx, sy + 92)
    ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.font = sans(22, 800); ctx.fillText(clip(ctx, s.l, cw - 20), cx + 2, sy + 128)
  })
  ctx.restore()
  // OTB badge, top-right of the compact card
  if (pics.mark) { const bw = 168; contain(ctx, pics.mark, X + W - 24 - bw, Y + 18, bw, Math.round(bw * pics.mark.height / pics.mark.width)) }
}

export const GREEN = '#00B140'
/** 1080x1920: compact card in the top half, the bottom half solid (black or chroma green) for the creator. No guide is drawn here. */
export async function renderGreenScreen(p: PlayerStory, bottom: 'black' | 'green' = 'black'): Promise<Blob> {
  await fontsReady()
  const { cv, ctx } = mk(STORY_W, STORY_H)
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, STORY_W, STORY_H / 2)
  ctx.fillStyle = bottom === 'green' ? GREEN : '#000'; ctx.fillRect(0, STORY_H / 2, STORY_W, STORY_H / 2)
  const pics = await cardPics(p)
  compactCard(ctx, 48, 250, STORY_W - 96, 560, p, pics)
  if (pics.mark) { const bw = 200, bh = Math.round(bw * pics.mark.height / pics.mark.width); contain(ctx, pics.mark, STORY_W / 2 - bw / 2, 868 - bh / 2, bw, bh) }
  return done(cv)
}
/** Transparent PNG: just the compact card */
export async function renderSticker(p: PlayerStory): Promise<Blob> {
  await fontsReady()
  const { cv, ctx } = mk(1080, 640)
  const pics = await cardPics(p)
  compactCard(ctx, 20, 20, 1040, 600, p, pics)
  return done(cv)
}

// ---------------- overhead play view ----------------

const yardNum = (x: number) => (x <= 50 ? x : 100 - x)
/** Football field (0 = home goal line on the left, 100 = away goal line) with the ball's ESPN start and end. `t` 0..1 animates. */
export function drawField(ctx: CanvasRenderingContext2D, X: number, Y: number, W: number, H: number, v: Extract<PlayViz, { kind: 'field' }>, t: number, home: StoryTeam, away: StoryTeam) {
  const s = Math.min(W / 120, H / 53.3), fw = s * 120, fh = s * 53.3
  const L = X + (W - fw) / 2, T = Y + (H - fh) / 2
  const px = (x: number) => L + (10 + x) * s, mid = T + fh / 2
  ctx.save(); rr(ctx, L, T, fw, fh, 18); ctx.clip()
  for (let i = 0; i < 20; i++) { ctx.fillStyle = i % 2 ? '#13492a' : '#164f2e'; ctx.fillRect(px(i * 5), T, 5 * s, fh) }
  // end zones in team colours: home defends the left one
  for (const [tm, x0] of [[home, -10], [away, 100]] as const) {
    ctx.fillStyle = tm.tint; ctx.fillRect(px(x0), T, 10 * s, fh)
    ctx.save(); ctx.translate(px(x0 + 5), mid); ctx.rotate(x0 < 0 ? -Math.PI / 2 : Math.PI / 2)
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.textAlign = 'center'; fitText(ctx, tm.abbr, fh * 0.8, s * 6, n => cond(n), 14); ctx.fillText(tm.abbr, 0, s * 2.2); ctx.restore()
  }
  ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = Math.max(1, s * 0.25)
  for (let x = 0; x <= 100; x += 5) { ctx.beginPath(); ctx.moveTo(px(x), T); ctx.lineTo(px(x), T + fh); ctx.stroke() }
  ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.font = cond(Math.round(s * 4), 800); ctx.textAlign = 'center'
  for (let x = 10; x <= 90; x += 10) { ctx.fillText(String(yardNum(x)), px(x), T + s * 7); ctx.fillText(String(yardNum(x)), px(x), T + fh - s * 3.5) }
  ctx.restore()
  // line of scrimmage and line to gain (from ESPN start spot and down & distance)
  const off = v.offense === 'home' ? home : away
  const line = (x: number, c: string) => { ctx.strokeStyle = c; ctx.lineWidth = Math.max(2, s * 0.6); ctx.beginPath(); ctx.moveTo(px(x), T + 4); ctx.lineTo(px(x), T + fh - 4); ctx.stroke() }
  line(v.from, '#f4f4ee')
  if (v.firstDownX !== undefined && v.firstDownX !== 0 && v.firstDownX !== 100) line(v.firstDownX, '#facc15')
  // ball path
  const a = ease(t)
  const arcUp = (x0: number, x1: number, k: number, hgt: number) => ({ x: lerp(px(x0), px(x1), k), y: mid - Math.sin(Math.PI * k) * hgt })
  const pathAt = (k: number) => {
    if (v.pass && v.catchX !== undefined) {
      const split = Math.abs(v.catchX - v.from) / Math.max(1, Math.abs(v.catchX - v.from) + Math.abs(v.to - v.catchX))
      const sp = clamp(split, 0.35, 0.85)
      return k <= sp ? arcUp(v.from, v.catchX, k / sp, fh * 0.32) : { x: lerp(px(v.catchX), px(v.to), (k - sp) / (1 - sp)), y: mid }
    }
    if (v.kick) return arcUp(v.from, v.to, k, fh * 0.36)
    return { x: lerp(px(v.from), px(v.to), k), y: mid }
  }
  // trail: the offense colour under a white core, so it reads on the turf whatever the team colour
  const trail = () => { ctx.beginPath(); for (let i = 0; i <= 40; i++) { const k = (i / 40) * a; const p = pathAt(k); i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y) } ctx.stroke() }
  ctx.setLineDash(v.pass || v.kick ? [s * 1.6, s * 1.2] : []); ctx.lineCap = 'round'
  ctx.strokeStyle = rgba(off.tint, 0.9); ctx.lineWidth = Math.max(6, s * 1.5); trail()
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(2, s * 0.5); trail()
  ctx.setLineDash([]); ctx.lineCap = 'butt'
  // the ball
  const b = pathAt(a), lift = mid - b.y
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(b.x, mid + s * 0.8, s * 1.4, s * 0.5, 0, 0, Math.PI * 2); ctx.fill()
  ctx.save(); ctx.translate(b.x, b.y); const r = s * (1.3 + lift / fh * 1.2)
  ctx.fillStyle = '#8a4b22'; ctx.beginPath(); ctx.ellipse(0, 0, r * 1.25, r * 0.78, 0, 0, Math.PI * 2); ctx.fill()
  ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, r * 0.18); ctx.beginPath(); ctx.moveTo(-r * 0.45, 0); ctx.lineTo(r * 0.45, 0); ctx.stroke(); ctx.restore()
  // result markers once the ball lands
  if (t >= 0.98) {
    const ex = px(v.to)
    let tag = v.gain !== undefined ? `${v.gain > 0 ? '+' : ''}${v.gain} YDS` : ''
    let col = ORANGE
    if (v.td) { tag = 'TOUCHDOWN'; col = ORANGE; const tm = v.to >= 100 ? away : home; ctx.fillStyle = rgba('#ffffff', 0.22); ctx.fillRect(px(v.to >= 100 ? 100 : -10), T, 10 * s, fh); void tm }
    else if (v.turnover) { tag = 'TURNOVER'; col = '#ef4444'; ctx.strokeStyle = col; ctx.lineWidth = s * 0.9; ctx.beginPath(); ctx.moveTo(ex - s * 2, mid - s * 2); ctx.lineTo(ex + s * 2, mid + s * 2); ctx.moveTo(ex + s * 2, mid - s * 2); ctx.lineTo(ex - s * 2, mid + s * 2); ctx.stroke() }
    else if (v.fg) tag = 'FIELD GOAL'
    if (tag) {
      ctx.font = sans(Math.round(s * 3.4), 900); const tw = ctx.measureText(tag).width + s * 3
      const bx = clamp(ex - tw / 2, L + 6, L + fw - tw - 6), by = T + fh * 0.18
      ctx.fillStyle = col; rr(ctx, bx, by, tw, s * 5.6, s * 2.8); ctx.fill()
      ctx.fillStyle = col === ORANGE ? '#000' : '#fff'; ctx.textAlign = 'center'; ctx.fillText(tag, bx + tw / 2, by + s * 4); ctx.textAlign = 'left'
    }
  }
}

/** Half court with the shot from ESPN's coordinate (feet from the basket). */
export function drawCourt(ctx: CanvasRenderingContext2D, X: number, Y: number, W: number, H: number, v: Extract<PlayViz, { kind: 'court' }>, t: number, shooter: StoryTeam) {
  const s = Math.min(W / 50, H / 47), cw = s * 50, ch = s * 47
  const L = X + (W - cw) / 2, T = Y + (H - ch) / 2, cx = L + cw / 2, hy = T + 5.25 * s
  const P = (across: number, out: number) => ({ x: cx + across * s, y: hy + out * s })
  ctx.save(); rr(ctx, L, T, cw, ch, 18); ctx.clip()
  ctx.fillStyle = '#17130f'; ctx.fillRect(L, T, cw, ch)
  ctx.fillStyle = rgba(shooter.tint, 0.16); ctx.fillRect(L, T, cw, ch)
  const laneW = v.college ? 12 : 16
  ctx.fillStyle = rgba(shooter.tint, 0.4); ctx.fillRect(cx - (laneW / 2) * s, T, laneW * s, 19 * s)
  ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = Math.max(2, s * 0.18)
  ctx.strokeRect(cx - (laneW / 2) * s, T, laneW * s, 19 * s)
  ctx.beginPath(); ctx.arc(cx, T + 19 * s, 6 * s, 0, Math.PI * 2); ctx.stroke()
  // three-point line
  const R = v.college ? 22.146 : 23.75, corner = v.college ? 21.65 : 22
  const yc = Math.sqrt(R * R - corner * corner)
  ctx.beginPath(); ctx.moveTo(cx - corner * s, T); ctx.lineTo(cx - corner * s, hy + yc * s)
  ctx.arc(cx, hy, R * s, Math.PI - Math.acos(corner / R), Math.acos(corner / R), true); ctx.lineTo(cx + corner * s, T); ctx.stroke()
  ctx.beginPath(); ctx.arc(cx, hy, 4 * s, 0, Math.PI); ctx.stroke()
  ctx.beginPath(); ctx.arc(cx, T + ch, 6 * s, Math.PI, 0); ctx.stroke()
  ctx.beginPath(); ctx.moveTo(cx - 3 * s, T + 4 * s); ctx.lineTo(cx + 3 * s, T + 4 * s); ctx.lineWidth = s * 0.35; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.stroke()
  ctx.restore()
  ctx.strokeStyle = ORANGE; ctx.lineWidth = Math.max(2, s * 0.3); ctx.beginPath(); ctx.arc(cx, hy, 0.75 * s, 0, Math.PI * 2); ctx.stroke()
  // ESPN shot spot
  const sp = P(v.spot.across, v.spot.out)
  const tint = shooter.tint === '#000000' ? '#ffffff' : shooter.tint
  ctx.lineWidth = Math.max(3, s * 0.35)
  if (v.made) { ctx.fillStyle = tint; ctx.beginPath(); ctx.arc(sp.x, sp.y, s * 1.1, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.stroke() }
  else { ctx.strokeStyle = '#ef4444'; const k = s * 0.9; ctx.beginPath(); ctx.moveTo(sp.x - k, sp.y - k); ctx.lineTo(sp.x + k, sp.y + k); ctx.moveTo(sp.x + k, sp.y - k); ctx.lineTo(sp.x - k, sp.y + k); ctx.stroke() }
  // the shot going up
  const a = ease(clamp(t / 0.8))
  const dist = Math.hypot(v.spot.across, v.spot.out)
  const bx = lerp(sp.x, cx, a), by = lerp(sp.y, hy, a) - Math.sin(Math.PI * a) * Math.min(14, 3 + dist * 0.35) * s
  ctx.strokeStyle = rgba('#0090e8', 0.6); ctx.setLineDash([s * 0.8, s * 0.8]); ctx.lineWidth = Math.max(2, s * 0.2)
  ctx.beginPath(); for (let i = 0; i <= 30; i++) { const k = (i / 30) * a; const x = lerp(sp.x, cx, k), y = lerp(sp.y, hy, k) - Math.sin(Math.PI * k) * Math.min(14, 3 + dist * 0.35) * s; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y) } ctx.stroke(); ctx.setLineDash([])
  if (!(t >= 1 && v.made)) { ctx.fillStyle = ORANGE; ctx.beginPath(); ctx.arc(bx, by, s * (0.75 + Math.sin(Math.PI * a) * 0.6), 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#3a1a00'; ctx.lineWidth = Math.max(1, s * 0.1); ctx.stroke() }
  if (t >= 0.8) {
    const k = clamp((t - 0.8) / 0.2)
    const tag = v.made ? `+${v.value}` : 'MISS'
    ctx.globalAlpha = k
    if (v.made) { ctx.strokeStyle = ORANGE; ctx.lineWidth = s * 0.4; ctx.beginPath(); ctx.arc(cx, hy, s * (0.9 + k * 1.3), 0, Math.PI * 2); ctx.stroke() }
    ctx.font = cond(Math.round(s * 5)); ctx.textAlign = 'center'; ctx.fillStyle = v.made ? ORANGE : '#ef4444'; ctx.fillText(tag, cx, hy + s * 11); ctx.textAlign = 'left'
    ctx.globalAlpha = 1
  }
}

// ---------------- moment still + video ----------------

export interface MomentStory {
  league: string
  date: string
  away: StoryTeam
  home: StoryTeam
  /** "Q4 2:31" */
  when: string
  /** ESPN play text, verbatim */
  text: string
  badge: string
  pts: number
  before: { home: number; away: number }
  after: { home: number; away: number }
  /** ESPN home win chance before and after the play */
  wpBefore?: number
  wpAfter?: number
  /** ESPN home win chance series (oldest first) and this play's index in it */
  wp?: number[]
  wpAt?: number
  player?: { name: string; headshot?: string; tint: string }
  /** Down & distance before the snap, from ESPN */
  down?: string
  viz: PlayViz | null
  /** Short title from the play data ("Diggs TD catch") */
  title?: string
  /** The play kind from the same data ("3-pointer", "TD catch") for the big label */
  label?: string
  /** Football passes: who threw it (from the play text matched to the box score) */
  passer?: string
  /** The scoring / acting team's display name and side */
  teamName?: string
  side?: 'home' | 'away'
  /** Period starts in the wp series: index and label ("Q2", "2nd half", "OT") */
  marks?: { i: number; label: string }[]
  /** Matched official highlight clip (the video share draws it in the top frame when CORS allows) */
  clip?: { mp4?: string; thumb?: string; duration: number; source?: 'espn' | 'x'; url?: string }
}

interface MomentAssets { base: HTMLCanvasElement; la: Pic | null; lh: Pic | null; head: Pic | null }
async function momentAssets(m: MomentStory): Promise<MomentAssets> {
  await fontsReady()
  const { cv, ctx } = mk(STORY_W, STORY_H)
  await backdrop(ctx, m.player?.tint ?? m.home.tint)
  await header(ctx, `${m.league} · TOP MOMENT`, m.date)
  await footer(ctx)
  const [la, lh, head] = await Promise.all([loadPic(corsImg(m.away.logo, 200)), loadPic(corsImg(m.home.logo, 200)), loadPic(corsImg(m.player?.headshot, 280, 204))])
  return { base: cv, la, lh, head }
}

/** One frame; t is 0..1 over the 7 s. t = 1 is the end state used for the Story still. */
export function drawMomentFrame(ctx: CanvasRenderingContext2D, m: MomentStory, A: MomentAssets, t: number) {
  ctx.clearRect(0, 0, STORY_W, STORY_H)
  ctx.drawImage(A.base, 0, 0)
  const scored = t >= 0.62
  const pop = scored ? 1 + 0.18 * Math.max(0, 1 - (t - 0.62) / 0.08) : 1
  // score strip
  let y = 286
  ctx.fillStyle = 'rgba(255,255,255,.05)'; rr(ctx, 56, y, STORY_W - 112, 170, 36); ctx.fill()
  const sc = scored ? m.after : m.before
  const side = (tm: StoryTeam, logo: Pic | null, score: number, changed: boolean, right: boolean) => {
    const lx = right ? STORY_W - 96 - 100 : 96
    if (logo) contain(ctx, logo, lx, y + 35, 100, 100); else { ctx.fillStyle = tm.tint; ctx.beginPath(); ctx.arc(lx + 50, y + 85, 46, 0, Math.PI * 2); ctx.fill() }
    ctx.fillStyle = MUTE; ctx.font = sans(28, 800); ctx.textAlign = right ? 'right' : 'left'; ctx.fillText(tm.abbr, right ? lx - 20 : lx + 120, y + 62)
    ctx.save(); const sx = right ? lx - 20 : lx + 120; ctx.translate(sx, y + 140); const k = changed ? pop : 1; ctx.scale(k, k)
    ctx.fillStyle = changed && scored ? ORANGE : INK; ctx.font = cond(92); ctx.fillText(String(score), 0, 0); ctx.restore(); ctx.textAlign = 'left'
  }
  side(m.away, A.la, sc.away, m.after.away !== m.before.away, false)
  side(m.home, A.lh, sc.home, m.after.home !== m.before.home, true)
  ctx.textAlign = 'center'; ctx.fillStyle = SOFT; ctx.font = sans(30, 800); ctx.fillText(m.when, STORY_W / 2, y + 96); ctx.textAlign = 'left'
  // who + what
  y += 206
  const hasFace = !!m.player
  if (m.player) face(ctx, A.head, 64 + 56, y + 56, 56, m.player.tint, !!m.player.headshot && !!A.head)
  const tx = hasFace ? 200 : 64
  ctx.font = sans(28, 900); const bw = ctx.measureText(m.badge).width + 40
  ctx.fillStyle = ORANGE; rr(ctx, tx, y + 4, bw, 48, 24); ctx.fill(); ctx.fillStyle = '#000'; ctx.fillText(m.badge, tx + 20, y + 39)
  if (m.pts > 0) { ctx.fillStyle = INK; ctx.font = cond(56); ctx.fillText(`+${m.pts}`, tx + bw + 18, y + 48) }
  if (m.player) { ctx.fillStyle = INK; ctx.font = sans(38, 700); ctx.fillText(clip(ctx, m.player.name, STORY_W - tx - 64), tx, y + 104) }
  // play view
  y += 140
  const VH = m.viz ? (m.viz.kind === 'court' ? 520 : 470) : 0
  if (m.viz) {
    ctx.fillStyle = 'rgba(255,255,255,.04)'; rr(ctx, 56, y, STORY_W - 112, VH, 30); ctx.fill()
    const vt = clamp((t - 0.1) / 0.52)
    if (m.viz.kind === 'field') drawField(ctx, 76, y + (m.down ? 54 : 20), STORY_W - 152, VH - (m.down ? 74 : 40), m.viz, vt, m.home, m.away)
    else drawCourt(ctx, 76, y + 20, STORY_W - 152, VH - 40, m.viz, vt, m.viz.side === 'home' ? m.home : m.away)
    if (m.down && m.viz.kind === 'field') { ctx.fillStyle = SOFT; ctx.font = sans(28, 800); ctx.fillText(clip(ctx, m.down, STORY_W - 200), 84, y + 40) }
    y += VH + 26
  }
  // verbatim play text
  ctx.fillStyle = INK; ctx.font = sans(m.viz ? 34 : 44, 600)
  const lines = wrap(ctx, `“${m.text}”`, STORY_W - 128, m.viz ? 4 : 7)
  const lh = m.viz ? 46 : 60
  lines.forEach((l, i) => ctx.fillText(l, 64, y + 36 + i * lh))
  y += lines.length * lh + 30
  // ESPN win chance, drawn up to the play, then the swing readout ticks
  if (m.wp && m.wp.length >= 4 && m.wpAt !== undefined) {
    const X = 64, W = STORY_W - 128, room = STORY_H - 230 - y, H = Math.min(300, room - 80)
    if (H >= 120) {
      const n = m.wp.length - 1, upto = Math.round(lerp(0, m.wpAt, ease(clamp((t - 0.05) / 0.57))))
      const Xi = (i: number) => X + (i / n) * W, Yp = (p: number) => y + 50 + (1 - p) * H
      ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.setLineDash([8, 8]); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X, Yp(0.5)); ctx.lineTo(X + W, Yp(0.5)); ctx.stroke(); ctx.setLineDash([])
      ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 3; ctx.beginPath(); m.wp.forEach((p, i) => (i ? ctx.lineTo(Xi(i), Yp(p)) : ctx.moveTo(Xi(i), Yp(p)))); ctx.stroke()
      ctx.strokeStyle = ORANGE; ctx.lineWidth = 5; ctx.beginPath(); for (let i = 0; i <= upto; i++) i ? ctx.lineTo(Xi(i), Yp(m.wp[i])) : ctx.moveTo(Xi(i), Yp(m.wp[i])); ctx.stroke()
      ctx.fillStyle = ORANGE; ctx.beginPath(); ctx.arc(Xi(upto), Yp(m.wp[upto]), 10, 0, Math.PI * 2); ctx.fill()
      ctx.font = sans(22, 700); ctx.fillStyle = m.home.tint === '#000000' ? MUTE : m.home.tint; ctx.fillText(`${m.home.abbr} ▲`, X, y + 72); ctx.fillStyle = m.away.tint === '#000000' ? MUTE : m.away.tint; ctx.fillText(`${m.away.abbr} ▼`, X, y + 46 + H)
      if (m.wpBefore !== undefined && m.wpAfter !== undefined) {
        const gainer = m.wpAfter >= m.wpBefore ? m.home : m.away
        const f = (p: number) => (gainer === m.home ? p : 1 - p)
        const k = ease(clamp((t - 0.62) / 0.18))
        const b = Math.round(f(m.wpBefore) * 100), a = Math.round(f(m.wpAfter) * 100), cur = Math.round(lerp(b, a, k))
        ctx.fillStyle = MUTE; ctx.font = sans(26, 800); ctx.fillText(`${gainer.abbr} WIN CHANCE`, X, y + 24)
        ctx.textAlign = 'right'; ctx.fillStyle = INK; ctx.font = cond(54, 800); ctx.fillText(`${b}% → ${cur}%`, X + W - 170, y + 30)
        ctx.fillStyle = ORANGE; ctx.fillText(`+${Math.round(Math.abs(lerp(0, a - b, k)))}`, X + W, y + 30); ctx.textAlign = 'left'
      } else { ctx.fillStyle = MUTE; ctx.font = sans(26, 800); ctx.fillText('WIN PROBABILITY', X, y + 24) }
    }
  }
  ctx.fillStyle = BG
}

export async function renderMomentStill(m: MomentStory): Promise<Blob> {
  const A = await momentAssets(m)
  const { cv, ctx } = mk(STORY_W, STORY_H)
  drawMomentFrame(ctx, m, A, 1)
  return done(cv)
}

/** The best recorder format this browser has: mp4 (Safari, newer Chrome) else webm. Null without MediaRecorder. */
export function videoMime(): string | null {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') return null
  for (const t of ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) if (MediaRecorder.isTypeSupported(t)) return t
  return null
}

export const MOMENT_MS = 7000
/** Record the 7 s animated moment at 1080x1920, 30 fps. Real time, so it takes about 7 s. */
export async function recordMomentVideo(m: MomentStory, onProgress?: (k: number) => void): Promise<Blob> {
  const mime = videoMime()
  if (!mime) throw new Error('no-recorder')
  const A = await momentAssets(m)
  const { cv, ctx } = mk(STORY_W, STORY_H)
  drawMomentFrame(ctx, m, A, 0)
  const stream = cv.captureStream(30)
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 })
  const chunks: Blob[] = []
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
  const stopped = new Promise<void>(res => { rec.onstop = () => res() })
  rec.start(250)
  const t0 = performance.now()
  await new Promise<void>(res => {
    const step = () => {
      const e = performance.now() - t0
      drawMomentFrame(ctx, m, A, Math.min(1, e / MOMENT_MS))
      onProgress?.(Math.min(1, e / MOMENT_MS))
      if (e >= MOMENT_MS + 120) res(); else setTimeout(step, 1000 / 30)
    }
    step()
  })
  rec.stop(); stream.getTracks().forEach(tr => tr.stop())
  await stopped
  return new Blob(chunks, { type: mime.split(';')[0] })
}

/** Animated preview in the app: the same frame drawer into any canvas (scaled). Returns a stop function. */
export async function playMomentPreview(cv: HTMLCanvasElement, m: MomentStory, loop = true): Promise<() => void> {
  const A = await momentAssets(m)
  const ctx = cv.getContext('2d')!
  let dead = false, t0 = performance.now(), raf = 0
  const k = cv.width / STORY_W
  const frame = () => {
    if (dead) return
    const e = performance.now() - t0
    ctx.setTransform(k, 0, 0, k, 0, 0); drawMomentFrame(ctx, m, A, Math.min(1, e / MOMENT_MS))
    if (e > MOMENT_MS + 1500) { if (!loop) return; t0 = performance.now() }
    raf = requestAnimationFrame(frame)
  }
  frame()
  return () => { dead = true; cancelAnimationFrame(raf) }
}

/** Standalone overhead view for the moment card in the app (no score/text chrome). */
export function playVizFrame(cv: HTMLCanvasElement, v: PlayViz, home: StoryTeam, away: StoryTeam, t: number) {
  const ctx = cv.getContext('2d')!
  ctx.clearRect(0, 0, cv.width, cv.height)
  if (v.kind === 'field') drawField(ctx, 0, 0, cv.width, cv.height, v, t, home, away)
  else drawCourt(ctx, 0, 0, cv.width, cv.height, v, t, v.side === 'home' ? home : away)
}

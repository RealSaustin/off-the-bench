/**
 * Shareable Optimizer slip card: near-black, orange, raccoon mark, Off the Bench wordmark.
 * Legs show the real book price and a plain green/red hit %, never a guessed payout.
 */
import { BOOK_LOGO } from '../odds/BookMark'
import {
  bookLabel, fmtAmerican, fmtHit, fmtLine, fmtMoney, hitTone, legBreakEven, slipKicker, slipTotals,
  type SlipInput,
} from '../odds/shareSlip'
import { sharePng, type ShareResult } from './shareCard'
import { BG, INK, MUTE, ORANGE, SOFT, brand, clip, contain, corsImg, fontsReady, loadPic, rgba, rr, sans, cond, siteHost, type Pic } from './storyCard'

const W = 1080
const GOOD = '#34D27B'
const BAD = '#FF5A52'
const PAD = 64
const ROW_H = 148

function heightFor(n: number) {
  const head = 280
  const totals = 280
  const foot = 180
  return Math.max(1350, head + n * ROW_H + 24 + totals + foot)
}

export async function renderSlipCard(input: SlipInput): Promise<Blob> {
  await fontsReady()
  const H = heightFor(input.legs.length)
  const cv = document.createElement('canvas')
  cv.width = W
  cv.height = H
  const ctx = cv.getContext('2d')!
  ctx.fillStyle = BG
  ctx.fillRect(0, 0, W, H)
  let g = ctx.createRadialGradient(W * 0.85, -60, 40, W * 0.85, -60, 1100)
  g.addColorStop(0, 'rgba(0,144,232,.34)')
  g.addColorStop(1, 'rgba(0,144,232,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = ORANGE
  ctx.fillRect(0, 0, W, 12)

  const n = input.legs.length
  const [mark, ...pics] = await Promise.all([
    loadPic(brand('brand/badge-blue-black-384.webp')),
    ...input.legs.map(l => loadPic(brand((BOOK_LOGO[l.book] ?? BOOK_LOGO[input.book] ?? '').replace(/^\//, '')))),
    ...input.legs.map(l => loadPic(corsImg(l.logo, 96))),
  ])
  const logos = pics.slice(0, n)
  const teamLogos = pics.slice(n)

  if (mark) { const bw = 280; contain(ctx, mark, PAD, 90, bw, Math.round(bw * mark.height / mark.width)) }
  else {
    ctx.fillStyle = ORANGE
    ctx.font = cond(84)
    ctx.fillText('OTB', PAD, 180)
  }
  const kicker = slipKicker(input).toUpperCase()
  ctx.textAlign = 'right'
  ctx.font = sans(28, 800)
  const kw = Math.min(W - 420, ctx.measureText(kicker).width + 52)
  ctx.font = sans(26, 800)
  const label = clip(ctx, kicker, kw - 44)
  ctx.fillStyle = 'rgba(0,144,232,.16)'
  rr(ctx, W - PAD - kw, 100, kw, 62, 31)
  ctx.fill()
  ctx.fillStyle = ORANGE
  ctx.fillText(label, W - PAD - 22, 142)
  ctx.textAlign = 'left'

  const totals = slipTotals(input)
  let y = 270
  input.legs.forEach((leg, i) => {
    const x = PAD
    const w = W - PAD * 2
    ctx.fillStyle = 'rgba(255,255,255,.045)'
    rr(ctx, x, y, w, ROW_H - 16, 28)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,.08)'
    ctx.lineWidth = 2
    rr(ctx, x, y, w, ROW_H - 16, 28)
    ctx.stroke()

    const inner = y + 8
    const team = teamLogos[i]
    if (team) contain(ctx, team, x + 24, inner + 28, 56, 56)
    const textX = x + 28 + (team ? 68 : 0)
    const textW = 620 - (team ? 68 : 0)
    ctx.fillStyle = INK
    ctx.font = sans(36, 800)
    ctx.fillText(clip(ctx, leg.name, textW), textX, inner + 44)
    const side = leg.side === 'over' ? 'Over' : 'Under'
    ctx.fillStyle = SOFT
    ctx.font = sans(26, 600)
    ctx.fillText(clip(ctx, `${leg.market}  ·  ${side} ${fmtLine(leg.line)}`, textW), textX, inner + 86)

    const logo = logos[i]
    const priceX = x + 28
    const priceY = inner + 118
    if (logo) contain(ctx, logo, priceX, priceY - 26, 32, 32)
    ctx.fillStyle = INK
    ctx.font = sans(26, 700)
    const priceLabel = leg.price == null ? 'No price' : fmtAmerican(leg.price)
    ctx.fillStyle = leg.price == null ? MUTE : INK
    ctx.fillText(priceLabel, priceX + (logo ? 42 : 0), priceY)
    if (leg.tag) {
      const tag = leg.tag[0].toUpperCase() + leg.tag.slice(1)
      const tw = ctx.measureText(priceLabel).width
      ctx.fillStyle = MUTE
      ctx.font = sans(20, 800)
      ctx.fillText(tag, priceX + (logo ? 42 : 0) + tw + 16, priceY)
    }

    const be = legBreakEven(leg, input)
    const tone = hitTone(leg.hit, be)
    ctx.textAlign = 'right'
    if (leg.hit == null) {
      ctx.fillStyle = MUTE
      ctx.font = sans(36, 800)
      ctx.fillText('—', x + w - 28, inner + 78)
    } else {
      ctx.fillStyle = tone === 'green' ? GOOD : tone === 'red' ? BAD : INK
      ctx.font = sans(44, 800)
      ctx.fillText(fmtHit(leg.hit, leg.hitSrc), x + w - 28, inner + 78)
    }
    ctx.textAlign = 'left'
    y += ROW_H
  })

  y += 10
  const boxH = 250
  ctx.fillStyle = 'rgba(0,144,232,.10)'
  rr(ctx, PAD, y, W - PAD * 2, boxH, 32)
  ctx.fill()
  ctx.strokeStyle = 'rgba(0,144,232,.28)'
  ctx.lineWidth = 2
  rr(ctx, PAD, y, W - PAD * 2, boxH, 32)
  ctx.stroke()

  const col1 = PAD + 40
  const mid = W / 2
  ctx.fillStyle = MUTE
  ctx.font = sans(22, 700)
  ctx.fillText('COMBINED TO HIT', col1, y + 52)
  ctx.fillText('$10 PAYS', mid, y + 52)
  if (totals.combinedHit == null) {
    ctx.fillStyle = MUTE
    ctx.font = cond(72)
    ctx.fillText('—', col1, y + 138)
  } else {
    const tone = hitTone(totals.combinedHit, totals.slipBe)
    ctx.fillStyle = tone === 'green' ? GOOD : tone === 'red' ? BAD : INK
    ctx.font = cond(72)
    ctx.fillText(fmtHit(totals.combinedHit, totals.hitSrc), col1, y + 138)
  }
  if (totals.payout == null) {
    ctx.fillStyle = MUTE
    ctx.font = sans(36, 800)
    ctx.fillText('Unavailable', mid, y + 128)
  } else {
    ctx.fillStyle = INK
    ctx.font = cond(72)
    ctx.fillText(fmtMoney(totals.payout), mid, y + 138)
  }
  ctx.fillStyle = MUTE
  ctx.font = sans(24, 600)
  const sub = totals.payout == null
    ? totals.payoutNote
    : input.kind === 'sportsbook'
      ? totals.payoutNote
      : `${totals.payoutNote}${totals.multiplier != null ? `  ·  ${trimMult(totals.multiplier)}x` : ''}`
  ctx.fillText(clip(ctx, sub, W - PAD * 2 - 80), col1, y + 200)

  const fy = H - 150
  ctx.fillStyle = 'rgba(255,255,255,.08)'
  ctx.fillRect(PAD, fy - 34, W - PAD * 2, 2)
  const bw = 220, bh = mark ? Math.round(bw * (mark as Pic).height / (mark as Pic).width) : 0
  if (mark) contain(ctx, mark as Pic, PAD, fy + 8, bw, bh)
  ctx.fillStyle = ORANGE
  ctx.font = sans(32, 800)
  ctx.fillText(siteHost(), PAD + bw + 24, fy + 46 + bh * 0.15)

  return new Promise((res, rej) => cv.toBlob(b => (b ? res(b) : rej(new Error('canvas'))), 'image/png'))
}

function trimMult(m: number) {
  return Number.isInteger(m) ? String(m) : String(Math.round(m * 100) / 100)
}

export async function shareSlipCard(input: SlipInput, name = 'otb-slip'): Promise<ShareResult> {
  const blob = await renderSlipCard(input)
  return sharePng(blob, name, slipKicker(input))
}


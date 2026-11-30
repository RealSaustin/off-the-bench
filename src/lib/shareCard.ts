/**
 * Shareable 1080x1350 cards in the OTB look (black, orange, condensed numbers). One template covers a final score, a sim result and a prop pick.
 * Phones get the Web Share sheet with the PNG; desktop downloads it.
 */
export interface CardSide { abbr: string; name?: string; logo?: string; color?: string; score?: string | number; win?: boolean }
export interface ShareCard {
  kind: 'final' | 'sim' | 'prop'
  /** Small line over the main block, e.g. "NBA · FINAL" */
  kicker: string
  teams?: [CardSide, CardSide]
  /** Prop card: player name, headline pick and lines of detail */
  title?: string
  headline?: string
  photo?: string
  lines?: string[]
  foot?: string
}

const W = 1080, H = 1350, ORANGE = '#0090e8', BG = '#000000'
const COND = '"Barlow Condensed", "Oswald", "Arial Narrow", Impact, sans-serif'
const SANS = 'Inter, system-ui, sans-serif'

const img = (src?: string) => new Promise<HTMLImageElement | null>(res => {
  if (!src) return res(null)
  const i = new Image(); i.crossOrigin = 'anonymous'
  i.onload = () => res(i); i.onerror = () => res(null); i.src = src
})

function fit(ctx: CanvasRenderingContext2D, text: string, max: number, size: number, font: (n: number) => string) {
  let n = size
  ctx.font = font(n)
  while (n > 20 && ctx.measureText(text).width > max) { n -= 4; ctx.font = font(n) }
  return n
}

export async function renderCard(c: ShareCard): Promise<Blob> {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const ctx = cv.getContext('2d')!
  try { await (document as any).fonts?.ready } catch { /* fonts optional */ }
  ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H)
  const g = ctx.createRadialGradient(W, 0, 40, W, 0, 900); g.addColorStop(0, 'rgba(0,144,232,.28)'); g.addColorStop(1, 'rgba(0,144,232,0)')
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = ORANGE; ctx.fillRect(0, 0, W, 14)
  // OTB badge
  const mark = await img(new URL('brand/badge-blue-black-384.webp', document.baseURI).href)
  if (mark) { const bw = 260; ctx.drawImage(mark, 72, 78, bw, Math.round(bw * mark.height / mark.width)) }
  else { ctx.fillStyle = ORANGE; ctx.font = `800 64px ${COND}`; ctx.fillText('OTB', 72, 150) }
  ctx.fillStyle = ORANGE; ctx.font = `700 34px ${SANS}`; ctx.textBaseline = 'alphabetic'
  ctx.fillText(c.kicker.toUpperCase(), 72, 290)

  if (c.teams) {
    const rowY = [470, 760]
    for (let k = 0; k < 2; k++) {
      const t = c.teams[k], y = rowY[k]
      ctx.fillStyle = '#0e0e0e'; ctx.beginPath(); (ctx as any).roundRect?.(56, y - 120, W - 112, 240, 28); ctx.fill()
      const logo = await img(t.logo)
      if (logo) ctx.drawImage(logo, 92, y - 85, 170, 170)
      else { ctx.fillStyle = t.color ?? '#333'; ctx.beginPath(); ctx.arc(177, y, 85, 0, 7); ctx.fill() }
      const dim = t.win === false
      ctx.fillStyle = dim ? '#8b9096' : '#f5f5f5'
      fit(ctx, t.abbr, 300, 120, n => `800 ${n}px ${COND}`); ctx.fillText(t.abbr, 300, y + 20)
      if (t.name) { ctx.fillStyle = '#8b9096'; ctx.font = `500 32px ${SANS}`; ctx.fillText(t.name.slice(0, 22), 300, y + 70) }
      if (t.score !== undefined) { ctx.fillStyle = dim ? '#8b9096' : t.win ? ORANGE : '#f5f5f5'; ctx.font = `800 190px ${COND}`; ctx.textAlign = 'right'; ctx.fillText(String(t.score), W - 100, y + 66); ctx.textAlign = 'left' }
    }
  }
  if (c.title) {
    const ph = await img(c.photo)
    let y = 360
    if (ph) { const s = 300, r = ph.height / ph.width; ctx.save(); ctx.beginPath(); ctx.arc(72 + s / 2, y + s / 2, s / 2, 0, 7); ctx.clip(); ctx.fillStyle = '#222'; ctx.fillRect(72, y, s, s); ctx.drawImage(ph, 72, y + (s - s * r) / 2, s, s * r); ctx.restore(); y += s + 70 }
    else y += 40
    ctx.fillStyle = '#f5f5f5'; fit(ctx, c.title, W - 144, 96, n => `800 ${n}px ${COND}`); ctx.fillText(c.title, 72, y + 40)
    y += 70
    if (c.headline) { ctx.fillStyle = ORANGE; fit(ctx, c.headline, W - 144, 150, n => `800 ${n}px ${COND}`); ctx.fillText(c.headline, 72, y + 120); y += 160 }
    c.lines?.forEach((l, i) => { ctx.fillStyle = i ? '#a8adb3' : '#f5f5f5'; ctx.font = `600 38px ${SANS}`; ctx.fillText(l.slice(0, 58), 72, y + 40 + i * 60) })
  } else if (c.lines?.length) {
    c.lines.forEach((l, i) => { ctx.fillStyle = i ? '#a8adb3' : '#f5f5f5'; ctx.font = `600 38px ${SANS}`; ctx.fillText(l.slice(0, 58), 72, 1000 + i * 60) })
  }
  ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fillRect(72, H - 150, W - 144, 2)
  ctx.fillStyle = '#8b9096'; ctx.font = `500 30px ${SANS}`
  ctx.fillText(c.foot ?? 'Sims, props and live scores', 72, H - 90)
  if (mark) { const bw = 150; const bh = Math.round(bw * mark.height / mark.width); ctx.drawImage(mark, W - 72 - bw, H - 90 - bh * 0.7, bw, bh) }
  return new Promise((res, rej) => cv.toBlob(b => (b ? res(b) : rej(new Error('canvas'))), 'image/png'))
}

export type ShareResult = 'shared' | 'downloaded' | 'copied' | 'cancelled'

/** Native share sheet with the PNG on a phone when the browser can, else copy the image or download it. */
export async function sharePng(blob: Blob, name: string, title = 'Off the Bench'): Promise<ShareResult> {
  const file = new File([blob], `${name}.png`, { type: 'image/png' })
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean }
  const phone = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  if (phone && nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title }); return 'shared' } catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled' }
  }
  let copied = false
  try {
    if (typeof ClipboardItem !== 'undefined' && nav.clipboard?.write) {
      await nav.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      copied = true
    }
  } catch { /* clipboard may be denied */ }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000)
  return copied ? 'copied' : 'downloaded'
}

/** Share sheet with the file where the browser can, else a download. Returns what happened. */
export async function shareCard(c: ShareCard, name = 'otb-card'): Promise<ShareResult> {
  const blob = await renderCard(c).catch(() => renderCard({ ...c, photo: undefined, teams: c.teams?.map(t => ({ ...t, logo: undefined })) as ShareCard['teams'] }))
  return sharePng(blob, name, c.title ?? c.kicker)
}

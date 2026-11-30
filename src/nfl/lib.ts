import type { NflTeamInfo } from './bundle'

/** Dark team colors disappear on the dark UI, so lift them. */
export function vis(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '')
  if (!m) return '#0090e8'
  const n = parseInt(m[1], 16)
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255
  const l = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  if (l < 0.3) { const k = (0.3 - l) / (1 - l) + 0.15; r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k }
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`
}
export const tcolor = (t: NflTeamInfo) => vis(t.color)
export const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA')
export function dayLabel(iso: string) {
  const d = new Date(iso), t = new Date(), k = dayKey(iso)
  if (k === t.toLocaleDateString('en-CA')) return 'Today'
  if (k === new Date(t.getTime() + 86400000).toLocaleDateString('en-CA')) return 'Tomorrow'
  return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })
}
export const timeText = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
export const fmtMl = (o?: number) => (o === undefined ? '' : o > 0 ? `+${o}` : `${o}`)
export const fmtLine = (v: number) => (v === 0 ? 'PK' : v > 0 ? `+${v}` : `${v}`)
export const sgn1 = (v: number) => (v > 0 ? '+' : '') + v.toFixed(1)

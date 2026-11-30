/**
 * Look of the live court and field. 'glass' (Nov 2026, default): a floating translucent surface with glowing lines, team tints and
 * map-pin markers. 'classic': the previous hardwood and turf. Switch with ?viz=classic or ?viz=glass in the url (before or after the #),
 * which is remembered on this device, or localStorage 'otb.viz'. Read once at load.
 */
export type VizSkin = 'glass' | 'classic'
const KEY = 'otb.viz'
export function readVizSkin(): VizSkin {
  if (typeof window === 'undefined') return 'glass'
  try {
    const m = /[?&]viz=(glass|classic)\b/.exec(`${window.location.search}&${window.location.hash}`)
    if (m) { window.localStorage.setItem(KEY, m[1]); return m[1] as VizSkin }
    return window.localStorage.getItem(KEY) === 'classic' ? 'classic' : 'glass'
  } catch { return 'glass' }
}
export const VIZ_SKIN: VizSkin = readVizSkin()
export const GLASS = VIZ_SKIN === 'glass'
if (typeof document !== 'undefined') document.documentElement.dataset.viz = VIZ_SKIN

/** A team color made bright enough to glow on the near-black glass: dark colors are mixed toward white, others kept */
export function glowColor(hex: string, minLum = 0.2): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return hex
  const n = parseInt(m[1], 16), rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
  const lum = 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])
  if (lum >= minLum) return `#${m[1].toLowerCase()}`
  // mix toward white until bright enough (coarse steps, cheap)
  for (let k = 0.15; k <= 0.85; k += 0.1) {
    const mixed = rgb.map(v => Math.round(v + (255 - v) * k))
    const l = 0.2126 * lin(mixed[0]) + 0.7152 * lin(mixed[1]) + 0.0722 * lin(mixed[2])
    if (l >= minLum) return `#${mixed.map(v => v.toString(16).padStart(2, '0')).join('')}`
  }
  return '#c9cdd6'
}

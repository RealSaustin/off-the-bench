export const pct = (p: number | null | undefined, d = 1) => (p === null || p === undefined ? '' : `${(p * 100).toFixed(d)}%`)
export const signed = (v: number, d = 1) => `${v > 0 ? '+' : ''}${v.toFixed(d)}`
export function fmtTime(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}
export function fmtDay(iso: string): string {
  const d = new Date(iso)
  const today = new Date()
  if (d.toDateString() === today.toDateString()) return 'Today'
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
}
export function fmtSpread(v: number): string { return v === 0 ? 'PK' : v > 0 ? `+${v}` : `${v}` }
/** Local time with the zone name, for data timestamps. */
export function fmtStamp(ms: number | null | undefined): string {
  if (!ms) return 'never'
  return new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
}
export function ageLabel(ms: number | null | undefined): string {
  if (!ms) return ''
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000))
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`
}

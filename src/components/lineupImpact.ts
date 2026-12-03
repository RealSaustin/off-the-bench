/** Lineup change summary: baseline and updated win chances and the change in percentage points (home-games-first-2026-12-03) */
export interface LineupImpactRow { abbr: string; color: string; base: string; now: string; delta: string; dir: -1 | 0 | 1 }
export interface LineupImpact { rows: LineupImpactRow[] }

const pct = (p: number) => `${(Math.round(p * 1000) / 10).toFixed(1)}%`
/** "+3.4 pts", "\u22122.1 pts" or "No change", rounded to a tenth of a point */
export function ppDelta(base: number, now: number): { text: string; dir: -1 | 0 | 1 } {
  // from the shown (rounded) numbers, so the change always matches the two percentages beside it
  const d = Math.round(Math.round(now * 1000) - Math.round(base * 1000)) / 10
  if (d === 0) return { text: 'No change', dir: 0 }
  return { text: `${d > 0 ? '+' : '\u2212'}${Math.abs(d).toFixed(1)} pts`, dir: d > 0 ? 1 : -1 }
}
export function lineupImpact(baseHome: number, nowHome: number, home: { abbr: string; color: string }, away: { abbr: string; color: string }): LineupImpact {
  const row = (t: { abbr: string; color: string }, b: number, n: number): LineupImpactRow => { const d = ppDelta(b, n); return { abbr: t.abbr, color: t.color, base: pct(b), now: pct(n), delta: d.text, dir: d.dir } }
  return { rows: [row(away, 1 - baseHome, 1 - nowHome), row(home, baseHome, nowHome)] }
}

import type { HubTrend } from './data'
import type { RealFeed } from '../odds/realOdds'
import { realFor } from '../odds/realOdds'

type Side = 'over' | 'under'
const hit = (vs: number[], line: number, side: Side) => vs.filter(v => (side === 'over' ? v > line : v < line)).length
const strength = (pct: number, n: number) => pct * 100 + Math.min(n, 20) / 4

/** Rebuild a baked Home trend at a posted sportsbook line, using the values stored on the bake. Same headline style as Research. */
export function regradeHubTrend(t: HubTrend, line: number): HubTrend {
  const recent = t.recent
  if (!recent?.length) return t
  const l5 = recent.slice(-5), l10 = recent.slice(-10), l20 = recent.slice(-20)
  const season = t.season && t.season.length >= 5 ? t.season : null
  const h2h = t.h2h && t.h2h.length >= 3 ? t.h2h : null
  const label = t.statLabel ?? t.stat
  type Cand = { side: Side; hits: number; n: number; pct: number; headline: string }
  const cands: Cand[] = []
  const add = (vs: number[], side: Side, kind: 'last' | 'season' | 'opp') => {
    if (vs.length < 3) return
    const h = hit(vs, line, side)
    const pct = h / vs.length
    const who = side === 'over' ? 'Over' : 'Under'
    const headline = kind === 'season' ? `${who} ${line} ${label} in ${h} of ${vs.length} this season`
      : kind === 'opp' ? `${who} ${line} ${label} in ${h} of ${vs.length} vs ${t.opp}`
      : `${who} ${line} ${label} in ${h} of last ${vs.length}`
    cands.push({ side, hits: h, n: vs.length, pct, headline })
  }
  for (const side of ['over', 'under'] as Side[]) {
    if (l5.length >= 5) add(l5, side, 'last')
    if (l10.length >= 5) add(l10, side, 'last')
    if (l20.length >= 5) add(l20, side, 'last')
    if (season) add(season, side, 'season')
    if (h2h) add(h2h, side, 'opp')
  }
  if (!cands.length) return { ...t, line }
  const top = [...cands].sort((a, b) => strength(b.pct, b.n) - strength(a.pct, a.n))[0]
  return { ...t, line, side: top.side, hits: top.hits, n: top.n, headline: top.headline, lineSrc: 'real' }
}

/** Apply posted main lines to a list of baked trends. Trends with no history on the bake, or no book line, stay as baked. */
export function applyRealLines(trends: HubTrend[], feed: RealFeed | null | undefined): HubTrend[] {
  if (!feed) return trends
  return trends.map(t => {
    const rl = realFor(feed, t.gameId, t.playerId, t.stat)
    return rl ? regradeHubTrend(t, rl.line) : t
  })
}

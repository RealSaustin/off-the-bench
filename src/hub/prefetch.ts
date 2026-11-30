import { useEffect } from 'react'
import { hubClient } from './data'
import { summaryUrl, type Sport } from './espn'

const GAME = /#\/scores\/(nba|cbb|nfl|cfb)\/([^/?#]+)/
const SIM = /#\/(nba|cbb|nfl|cfb)(\/|$)/

/**
 * Makes opening things feel instant without loading anything the user did not reach for:
 * - after the first screen is idle, the game page chunk is fetched (it is what most taps open next);
 * - the moment a finger lands on a game link (or a mouse rests on one), that game's ESPN summary starts loading, so the page usually has
 *   its data by the time the tap finishes. The client's 10 second cache and in-flight sharing mean the page's own first poll reuses it;
 * - pressing a Sims or Props link starts that sport's chunk.
 */
export function useHubPrefetch(chunks: { game: () => Promise<unknown>; hoops: () => Promise<unknown>; football: () => Promise<unknown> }) {
  useEffect(() => {
    let dead = false
    const recent = new Map<string, number>()
    const swallow = (p: Promise<unknown>) => { p.catch(() => { /* the route's own load reports errors */ }) }
    const warm = (el: EventTarget | null) => {
      const a = (el as Element | null)?.closest?.('a[href]')
      const href = a?.getAttribute('href') ?? ''
      const g = GAME.exec(href)
      if (g) {
        swallow(chunks.game())
        const k = `${g[1]}:${g[2]}`, now = Date.now()
        if ((recent.get(k) ?? 0) > now - 8000) return
        recent.set(k, now)
        swallow(hubClient.getJson(summaryUrl(g[1] as Sport, decodeURIComponent(g[2]))))
        return
      }
      const s = SIM.exec(href)
      if (s) swallow(s[1] === 'nfl' || s[1] === 'cfb' ? chunks.football() : chunks.hoops())
    }
    const down = (e: Event) => warm(e.target)
    let hover: ReturnType<typeof setTimeout> | undefined
    const over = (e: MouseEvent) => { clearTimeout(hover); const t = e.target; hover = setTimeout(() => warm(t), 120) }
    document.addEventListener('pointerdown', down, { capture: true, passive: true })
    document.addEventListener('mouseover', over, { passive: true })
    const idle = () => { if (!dead) swallow(chunks.game()) }
    const ric = typeof requestIdleCallback === 'function' ? requestIdleCallback(idle, { timeout: 4000 }) : 0
    const t = ric ? 0 : window.setTimeout(idle, 2500)
    return () => {
      dead = true
      document.removeEventListener('pointerdown', down, { capture: true })
      document.removeEventListener('mouseover', over)
      clearTimeout(hover)
      if (ric && typeof cancelIdleCallback === 'function') cancelIdleCallback(ric)
      if (t) clearTimeout(t)
    }
  }, [chunks])
}

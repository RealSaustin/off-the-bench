/**
 * Live game odds from Polymarket's public Gamma API (no key). Browsers on other sites cannot read that
 * API directly, so the Worker asks for the games a client names and returns only the full game
 * moneyline, spreads and totals. Nothing is stored and nothing here can place an order.
 */
const GAMMA = 'https://gamma-api.polymarket.com/events'
const SLUG = /^(nba|nfl|cbb|cfb)-[a-z0-9]{2,12}-[a-z0-9]{2,12}-\d{4}-\d{2}-\d{2}$/
export const MAX_SLUGS = 24
const KINDS = ['moneyline', 'spreads', 'totals']

/** Unique, valid and sorted, so the same games always share one cache entry. */
export function cleanSlugs(raw: string | null): string[] {
  return [...new Set((raw ?? '').toLowerCase().split(','))].filter(s => SLUG.test(s)).sort().slice(0, MAX_SLUGS)
}

const strs = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.map(String)
  if (typeof v !== 'string') return []
  try { const j: unknown = JSON.parse(v); return Array.isArray(j) ? j.map(String) : [] } catch { return [] }
}
const prob = (v: unknown): number | null => { const n = typeof v === 'string' ? Number(v) : v; return typeof n === 'number' && n > 0 && n < 1 ? n : null }

interface GammaMarket { question?: string; sportsMarketType?: string | null; line?: number | null; outcomes?: unknown; clobTokenIds?: unknown; bestBid?: unknown; bestAsk?: unknown; closed?: boolean; acceptingOrders?: boolean }
interface GammaEvent { slug?: string; closed?: boolean; markets?: GammaMarket[] }
/** k kind, q question, line, o the two outcome names, t their token ids, bid and ask for the first outcome (0 to 1) */
export interface PolyMarket { k: string; q: string; line: number | null; o: string[]; t: string[]; bid: number; ask: number }

export function slimEvents(j: unknown): Record<string, PolyMarket[]> {
  const out: Record<string, PolyMarket[]> = {}
  for (const e of Array.isArray(j) ? j as GammaEvent[] : []) {
    if (!e?.slug || e.closed) continue
    const ms: PolyMarket[] = []
    for (const m of e.markets ?? []) {
      const k = m.sportsMarketType ?? '', o = strs(m.outcomes), t = strs(m.clobTokenIds), bid = prob(m.bestBid), ask = prob(m.bestAsk)
      if (!KINDS.includes(k) || m.closed || m.acceptingOrders === false || o.length !== 2 || t.length !== 2 || bid == null || ask == null || ask < bid) continue
      const line = typeof m.line === 'number' && Number.isFinite(m.line) ? m.line : null
      if (k !== 'moneyline' && line == null) continue
      ms.push({ k, q: m.question ?? '', line, o, t, bid, ask })
    }
    if (ms.length) out[e.slug] = ms
  }
  return out
}

export async function polyOdds(slugs: string[], fetcher: typeof fetch = fetch, now = Date.now()): Promise<{ v: 1; at: number; games: Record<string, PolyMarket[]> }> {
  const r = await fetcher(`${GAMMA}?closed=false&limit=${slugs.length}&${slugs.map(s => 'slug=' + s).join('&')}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) })
  if (!r.ok) throw new Error('gamma ' + r.status)
  return { v: 1, at: now, games: slimEvents(await r.json()) }
}

import { cacheFresh, cacheGet, cachePut } from './diskCache'

/**
 * Polite client for ESPN's unofficial JSON endpoints.
 * One request at a time, at least MIN_GAP_MS between requests, two retries with backoff, everything cached on disk.
 * If the network fails and an old copy exists, the old copy is returned and flagged stale.
 */
const MIN_GAP_MS = 300
const HEADERS = { 'user-agent': 'Mozilla/5.0 (compatible; Off the Bench data build; polite, cached, once a day)', accept: 'application/json' }

let chain: Promise<unknown> = Promise.resolve()
let lastAt = 0

function schedule<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = Math.max(0, lastAt + MIN_GAP_MS - Date.now())
    if (wait) await new Promise(r => setTimeout(r, wait))
    try { return await fn() } finally { lastAt = Date.now() }
  })
  chain = run.catch(() => undefined)
  return run
}

export interface EspnResult<T> { data: T; fetchedAt: number; fromCache: boolean; stale: boolean }

let readOnly = false
/** Public snapshot mode: serve whatever is on disk, never call ESPN. */
export function setEspnReadOnly(v: boolean) { readOnly = v }

export const espnStats = { requests: 0, cacheHits: 0, failures: 0 }

export async function espnGet<T = unknown>(url: string, ttlMs: number, opts: { force?: boolean } = {}): Promise<EspnResult<T>> {
  const key = 'espn_' + url.replace(/^https?:\/\//, '')
  if (readOnly) {
    const old = cacheGet<T>(key)
    if (!old) throw new Error('Not in the offline snapshot')
    espnStats.cacheHits++
    return { data: old.value, fetchedAt: old.fetchedAt, fromCache: true, stale: false }
  }
  if (!opts.force) {
    const hit = cacheFresh<T>(key, ttlMs)
    if (hit) { espnStats.cacheHits++; return { data: hit.value, fetchedAt: hit.fetchedAt, fromCache: true, stale: false } }
  }
  let lastErr: unknown
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await schedule(async () => {
        espnStats.requests++
        const r = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(15000) })
        if (!r.ok) throw new Error(`ESPN ${r.status} for ${url.slice(0, 120)}`)
        return (await r.json()) as T
      })
      const put = cachePut(key, res)
      return { data: res, fetchedAt: put.fetchedAt, fromCache: false, stale: false }
    } catch (e) {
      lastErr = e
      await new Promise(r => setTimeout(r, 400 * (attempt + 1) ** 2))
    }
  }
  espnStats.failures++
  const old = cacheGet<T>(key)
  if (old) return { data: old.value, fetchedAt: old.fetchedAt, fromCache: true, stale: true }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr))
}

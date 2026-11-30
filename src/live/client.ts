import { espnSiteBase } from '../league'
/**
 * The only code in the app that talks to an outside host. It calls ESPN's public JSON endpoints straight from the browser
 * (they answer with access-control-allow-origin: *). It is deliberately polite:
 *  - identical requests in flight are shared, so two views asking for the same URL cost one request
 *  - answers are kept in memory for 60 seconds
 *  - at most 3 requests run at once, and each gives up after 8 seconds
 *  - a failure is remembered for 10 seconds so a broken endpoint is not hammered
 * There is no key, no cookie and no other host.
 */
export interface LiveClientOpts {
  fetchFn?: typeof fetch
  ttlMs?: number
  failTtlMs?: number
  concurrency?: number
  timeoutMs?: number
  now?: () => number
}

export const ESPN_SITE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba'
/** The league on screen's ESPN site API base (NBA or men's college) */
export const espnSite = () => espnSiteBase()
export const ESPN_HOSTS = ['site.api.espn.com', 'site.web.api.espn.com', 'sports.core.api.espn.com']

/** The URL with a `_=` stamp that changes every second: a CDN copy older than that is skipped. No custom header, so no CORS preflight. */
export const bust = (url: string, now: number) => `${url}${url.includes('?') ? '&' : '?'}_=${Math.floor(now / 1000)}`

export class LiveClient {
  private cache = new Map<string, { at: number; data?: unknown; error?: Error }>()
  private inflight = new Map<string, Promise<unknown>>()
  private queue: (() => void)[] = []
  private active = 0
  /** Requests that actually went to the network, for tests and the footer */
  network = 0
  private o: Required<LiveClientOpts>

  constructor(o: LiveClientOpts = {}) {
    this.o = {
      fetchFn: o.fetchFn ?? ((...a) => fetch(...a)), ttlMs: o.ttlMs ?? 60_000, failTtlMs: o.failTtlMs ?? 10_000,
      concurrency: o.concurrency ?? 3, timeoutMs: o.timeoutMs ?? 8000, now: o.now ?? (() => Date.now()),
    }
  }

  private slot(): Promise<void> {
    if (this.active < this.o.concurrency) { this.active++; return Promise.resolve() }
    return new Promise(res => this.queue.push(() => { this.active++; res() }))
  }
  private release() { this.active--; this.queue.shift()?.() }

  /**
   * `fresh`: a live poll that must not get an old copy. Skips the memory cache and adds a `_=` second stamp to the URL so ESPN's CDN
   * (which keeps answers 2 to 10 seconds, longer for some endpoints) hands back its newest copy. The answer is still remembered under the
   * plain URL for anyone else asking, and identical requests in flight are still shared.
   */
  async getJson<T = unknown>(url: string, o: { fresh?: boolean } = {}): Promise<T> {
    const host = new URL(url).hostname
    if (!ESPN_HOSTS.includes(host)) throw new Error(`Blocked request to ${host}`)
    const hit = this.cache.get(url)
    const t = this.o.now()
    if (hit && t - hit.at < (hit.error ? this.o.failTtlMs : o.fresh ? Math.min(1000, this.o.ttlMs) : this.o.ttlMs)) { if (hit.error) throw hit.error; return hit.data as T }
    const pending = this.inflight.get(url)
    if (pending) return pending as Promise<T>
    const p = (async () => {
      await this.slot()
      const ctl = new AbortController()
      let timer: ReturnType<typeof setTimeout> | undefined
      // A hard deadline that does not rely on abort: iOS Safari (above all an installed PWA coming back from the background) can leave a
      // fetch or its body read pending forever even after abort(), which used to hold a request slot and the Scores skeleton indefinitely.
      const deadline = new Promise<never>((_, rej) => { timer = setTimeout(() => { ctl.abort(); rej(new Error('The data feed did not answer in time')) }, this.o.timeoutMs) })
      try {
        this.network++
        // Plain GET with no custom headers and no cache mode: no-store would add Cache-Control and Pragma request headers, which turns it
        // into a CORS preflight that ESPN refuses. ESPN's own cache lifetime is a few seconds, so the default is fine.
        const data = await Promise.race([deadline, (async () => {
          const r = await this.o.fetchFn(o.fresh ? bust(url, this.o.now()) : url, { signal: ctl.signal })
          if (!r.ok) throw new Error(`The data feed answered ${r.status}`)
          return (await r.json()) as T
        })()])
        this.cache.set(url, { at: this.o.now(), data })
        return data
      } catch (e) {
        const err = e instanceof Error ? (e.name === 'AbortError' ? new Error('The data feed did not answer in time') : e) : new Error(String(e))
        this.cache.set(url, { at: this.o.now(), error: err })
        throw err
      } finally { clearTimeout(timer); this.release() }
    })().finally(() => this.inflight.delete(url))
    this.inflight.set(url, p)
    return p
  }

  /** Drops everything remembered. Used by tests only: the app never bypasses the 60 second cache. */
  clear() { this.cache.clear() }
}

export const liveClient = new LiveClient()

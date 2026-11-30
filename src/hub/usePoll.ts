import { startTransition, useCallback, useEffect, useRef, useState } from 'react'
import { pollDelay } from './espn'

export interface PollState<T> {
  data?: T; error?: string
  /** When `data` last changed (or, for a cache hit, when that cache was written) */
  updatedAt?: number
  failures: number; loading: boolean; retry(): void
  /** When ESPN last answered, changed or not. A function so the ticking "updated Xs ago" line can read it without re-rendering the page. */
  seenAt(): number | undefined
  /** True while on-screen data is from a device cache (or a failed refresh) and has not been confirmed this open. Live scores must not look current. */
  stale: boolean
}
/** A cached or in-memory first answer. `stale` true means show Updating… until a poll confirms it. */
export type InitialHit<T> = { value: T; at: number; stale: boolean }
export interface PollOpts<T> {
  /** Wait between polls while live (default 15s); a function to choose it from the data */
  liveMs?: number | ((d: T | undefined) => number)
  /** A recent answer for this key to show at once (it is still refreshed right away) */
  initial?: (key: string) => T | InitialHit<T> | undefined
}

/** True when a poll's answer should be shown: a new object. Loaders return the previous object itself when nothing on screen changed. */
/** Longest a single poll may take before it is treated as failed (the client's own per-request timeout is 9 s; a board is several in parallel) */
export const POLL_WATCHDOG_MS = 20_000

export const changed = <T,>(prev: T | undefined, next: T) => prev !== next

export function asInitial<T>(x: T | InitialHit<T> | undefined): InitialHit<T> | undefined {
  if (x === undefined || x === null) return
  if (typeof x === 'object' && x !== null && 'value' in x && 'at' in x && 'stale' in x) return x as InitialHit<T>
  return { value: x as T, at: Date.now(), stale: true }
}

/**
 * Polls `load` while the tab is visible: every `liveMs` (15 seconds by default) while `isLive(data)` says something is live, every 90 otherwise,
 * doubling the wait after each failure (up to 5 minutes). A hidden tab stops polling; coming back refreshes at once. `key` null means do nothing.
 * `done(data)` true after a good answer stops polling for good (a past day, a finished game): fetched once, never again.
 * `load` gets the last answer; when it returns that same object (nothing changed) no state is set, so the page does not re-render.
 */
export function usePoll<T>(key: string | null, load: (prev: T | undefined) => Promise<T>, isLive: (d: T | undefined) => boolean, done?: (d: T | undefined) => boolean, opts: PollOpts<T> = {}): PollState<T> {
  const loadRef = useRef(load), liveRef = useRef(isLive), doneRef = useRef(done), optsRef = useRef(opts)
  loadRef.current = load; liveRef.current = isLive; doneRef.current = done; optsRef.current = opts
  const seen = useRef<number | undefined>(undefined)
  const seenAt = useCallback(() => seen.current, [])
  const [nonce, setNonce] = useState(0)
  const [st, setSt] = useState<Omit<PollState<T>, 'retry' | 'seenAt'>>({ failures: 0, loading: true, stale: false })
  const retry = useCallback(() => setNonce(n => n + 1), [])
  useEffect(() => {
    if (key === null) return
    let dead = false, timer: ReturnType<typeof setTimeout> | undefined, failures = 0, last: T | undefined, busy = false, shownFail = false, run = 0, startedAt = 0, wasStale = false
    const hidden = () => typeof document !== 'undefined' && document.hidden
    const schedule = () => {
      clearTimeout(timer)
      if (!failures && last !== undefined && doneRef.current?.(last)) return
      const lm = optsRef.current.liveMs
      const d = pollDelay({ live: liveRef.current(last), failures, hidden: hidden(), liveMs: typeof lm === 'function' ? lm(last) : lm })
      if (d !== null && !dead) timer = setTimeout(tick, d)
    }
    const tick = async () => {
      if (dead) return
      // A load stuck past the watchdog (a request frozen while the phone slept) is abandoned so a resume or reconnect can start over
      if (busy && Date.now() - startedAt < POLL_WATCHDOG_MS) return
      busy = true
      const me = ++run
      startedAt = Date.now()
      let wd: ReturnType<typeof setTimeout> | undefined
      try {
        const first = last === undefined
        const d = await Promise.race([loadRef.current(last), new Promise<never>((_, rej) => { wd = setTimeout(() => rej(new Error('Scores are taking too long to load')), POLL_WATCHDOG_MS) })])
        if (dead || me !== run) return
        seen.current = Date.now()
        const moved = changed(last, d)
        last = d; failures = 0
        // unchanged and nothing to clear: no setState, no re-render — but a cache hit must drop the Updating… flag once confirmed
        const next = { data: d, updatedAt: Date.now(), failures: 0, loading: false, stale: false }
        if (moved || first || shownFail || wasStale) { wasStale = false; if (first) setSt(next); else startTransition(() => setSt(next)) }
        else if (shownFail) startTransition(() => setSt(s => ({ ...s, error: undefined, failures: 0, loading: false, stale: false })))
        shownFail = false
      } catch (e) {
        if (dead || me !== run) return
        failures++; shownFail = true
        setSt(s => ({ ...s, error: e instanceof Error ? e.message : String(e), failures, loading: false, stale: s.stale || s.data !== undefined }))
      } finally { clearTimeout(wd); if (me === run) busy = false }
      if (me === run) schedule()
    }
    const vis = () => { if (hidden()) clearTimeout(timer); else if (!(last !== undefined && doneRef.current?.(last)) || failures) tick() }
    const online = () => { if (!hidden()) tick() }
    document.addEventListener('visibilitychange', vis)
    // pageshow: iOS restores the page from its back/forward cache without a visibilitychange; online: the connection came back
    window.addEventListener('pageshow', vis)
    window.addEventListener('online', online)
    const init = asInitial(optsRef.current.initial?.(key))
    if (init !== undefined) {
      last = init.value
      wasStale = init.stale
      if (!init.stale) seen.current = init.at
      setSt({ data: init.value, updatedAt: init.at, failures: 0, loading: false, stale: init.stale })
    }
    else setSt(s => ({ failures: 0, loading: true, stale: false, data: s.data }))
    // A recent answer still gets one fresh read now, even for a finished game (the client's 10 s cache makes a quick revisit free)
    tick()
    return () => { dead = true; clearTimeout(timer); document.removeEventListener('visibilitychange', vis); window.removeEventListener('pageshow', vis); window.removeEventListener('online', online) }
  }, [key, nonce])
  return { ...st, retry, seenAt }
}

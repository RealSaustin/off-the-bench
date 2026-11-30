/** Welcome-gate decision. Kept pure so it can be tested and so the index.html boot script can stay in sync. */

export const GUEST_KEY = 'otb:account:guest:v1'

const DEEP_Q = /(?:^|&)(reset|slip|legs|share)=/

/**
 * Deep links must not be blocked by the welcome screen: a password-reset link, a shared slip,
 * any in-app route other than home, or the static Privacy / Terms pages.
 */
export function bypassGateHash(hash: string, pathname = '', search = ''): boolean {
  if (/\/(privacy|terms)(\/|$)/.test(pathname)) return true
  const raw = (hash.startsWith('#') ? hash.slice(1) : hash) || ''
  const i = raw.indexOf('?')
  const path = (i >= 0 ? raw.slice(0, i) : raw) || '/'
  const qs = `${i >= 0 ? raw.slice(i + 1) : ''}&${search.startsWith('?') ? search.slice(1) : search}`
  if (DEEP_Q.test(qs)) return true
  const p = path.replace(/\/+$/, '') || '/'
  return p !== '/'
}

export function shouldShowGate(opts: { user: boolean; guest: boolean; hash: string; pathname?: string; search?: string }): boolean {
  if (opts.user || opts.guest) return false
  return !bypassGateHash(opts.hash, opts.pathname, opts.search)
}

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

/** Small JSON cache on disk under .cache/. Entries carry the time they were fetched so callers can apply their own TTL. */
export const CACHE_DIR = path.resolve(process.cwd(), '.cache')

export interface Cached<T> { fetchedAt: number; value: T }

function file(key: string): string {
  // Long keys (ESPN urls) differ only near the end, so the name carries a hash of the whole key.
  const safe = key.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 60)
  const hash = crypto.createHash('sha1').update(key).digest('hex').slice(0, 12)
  return path.join(CACHE_DIR, `${safe}-${hash}.json`)
}

export function cacheGet<T>(key: string): Cached<T> | null {
  try {
    const raw = fs.readFileSync(file(key), 'utf8')
    const j = JSON.parse(raw) as Cached<T>
    return typeof j.fetchedAt === 'number' ? j : null
  } catch { return null }
}

export function cachePut<T>(key: string, value: T, fetchedAt = Date.now()): Cached<T> {
  const f = file(key)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  const tmp = f + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify({ fetchedAt, value }))
  fs.renameSync(tmp, f)
  return { fetchedAt, value }
}

/** Fresh entry or null. */
export function cacheFresh<T>(key: string, ttlMs: number): Cached<T> | null {
  const c = cacheGet<T>(key)
  return c && Date.now() - c.fetchedAt <= ttlMs ? c : null
}

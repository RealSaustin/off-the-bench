/**
 * otb-lines: serves the slim real-lines feed per league.
 *  GET  /lines/{league}.json   public, CORS for the app origin
 *  GET  /poly?slugs=a,b       public, live game odds from Polymarket for the named games, cached a few seconds
 *  POST /ingest/{league}       box poller pushes a slim feed (Bearer INGEST_TOKEN)
 *  GET  /health                includes cron_runs so box vs cron writes can be told apart
 *  scheduled()                 polls Unabated for the stalest sport, slims, writes D1 (Workers Paid)
 */
import { LEAGUES, validFeed, type League } from './slim'
import { feedHealth } from './health'
import { cleanSlugs, polyOdds } from './poly'
import { loadCronRuns, runCronTick, writeFeed } from './cron'

export interface Env {
  DB: D1Database
  ALLOWED_ORIGINS: string
  INGEST_TOKEN: string
  UNABATED_API_KEY: string
}

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/
function cors(req: Request, env: Env): Record<string, string> {
  const o = req.headers.get('Origin') ?? ''
  const ok = env.ALLOWED_ORIGINS.split(',').map(s => s.trim()).includes(o) || LOCAL.test(o)
  return ok ? { 'Access-Control-Allow-Origin': o, Vary: 'Origin', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Max-Age': '86400' } : { Vary: 'Origin' }
}
const json = (body: unknown, status: number, h: Record<string, string> = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...h } })

function sameToken(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url)
    const h = cors(req, env)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h })
    if (url.pathname === '/health') {
      const { results } = await env.DB.prepare('SELECT league, fetched_at, rows FROM lines_feed').all<{ league: string; fetched_at: number; rows: number }>()
      const body = feedHealth(results ?? [])
      const runs = await loadCronRuns(env.DB)
      const cron = {} as Record<string, { fetchedAt: number | null; rows: number; ok: boolean; error: string | null; ranAt: number; ageMin: number | null }>
      const now = body.checkedAt
      for (const r of runs) {
        const fetchedAt = r.fetched_at != null && Number.isFinite(r.fetched_at) ? r.fetched_at : null
        cron[r.league] = {
          fetchedAt,
          rows: r.rows ?? 0,
          ok: !!r.ok,
          error: r.error ?? null,
          ranAt: r.ran_at,
          ageMin: fetchedAt != null ? Math.round(((now - fetchedAt) / 60_000) * 10) / 10 : null,
        }
      }
      return json({ ...body, cron }, 200, h)
    }

    const get = url.pathname.match(/^\/lines\/(nba|nfl|cbb|cfb)\.json$/)
    if (get && req.method === 'GET') {
      const cache = caches.default
      const key = new Request(`https://otb-lines.cache/${get[1]}`)
      let res = await cache.match(key)
      if (!res) {
        const row = await env.DB.prepare('SELECT json FROM lines_feed WHERE league = ?').bind(get[1]).first<{ json: string }>()
        if (!row) return json({ v: 1, league: get[1], fetchedAt: null, props: [], missing: true }, 404, { ...h, 'Cache-Control': 'public, max-age=60' })
        res = json(row.json, 200, { 'Cache-Control': 'public, max-age=60' })
        ctx.waitUntil(cache.put(key, res.clone()))
      }
      const out = new Response(res.body, res)
      for (const [k, v] of Object.entries(h)) out.headers.set(k, v)
      return out
    }

    if (url.pathname === '/poly' && req.method === 'GET') {
      const slugs = cleanSlugs(url.searchParams.get('slugs'))
      if (!slugs.length) return json({ v: 1, at: null, games: {} }, 400, h)
      const cache = caches.default
      const key = new Request(`https://otb-lines.cache/poly/${slugs.join(',')}`)
      let res = await cache.match(key)
      if (!res) {
        try { res = json(await polyOdds(slugs), 200, { 'Cache-Control': 'public, max-age=3' }) } catch { return json({ v: 1, at: null, games: {} }, 502, { ...h, 'Cache-Control': 'no-store' }) }
        ctx.waitUntil(cache.put(key, res.clone()))
      }
      const out = new Response(res.body, res)
      for (const [k, v] of Object.entries(h)) out.headers.set(k, v)
      return out
    }

    const ing = url.pathname.match(/^\/ingest\/(nba|nfl|cbb|cfb)$/)
    if (ing && req.method === 'POST') {
      const auth = req.headers.get('Authorization') ?? ''
      if (!sameToken(auth.replace(/^Bearer /, ''), env.INGEST_TOKEN ?? '')) return json({ ok: false }, 401)
      const len = Number(req.headers.get('Content-Length') ?? '0')
      if (len > 1_500_000) return json({ ok: false, error: 'too large' }, 413)
      const text = await req.text()
      if (text.length > 1_500_000) return json({ ok: false, error: 'too large' }, 413)
      let feed: unknown
      try { feed = JSON.parse(text) } catch { return json({ ok: false, error: 'bad json' }, 400) }
      const lg = ing[1] as League
      if (!LEAGUES.includes(lg) || !validFeed(feed, lg)) return json({ ok: false, error: 'bad feed' }, 400)
      await writeFeed(env, lg, text, feed.fetchedAt, feed.props.length, ctx)
      return json({ ok: true, rows: feed.props.length }, 200)
    }
    return json({ ok: false }, 404, h)
  },
  async scheduled(_ev: { cron: string }, env: Env, ctx: ExecutionContext): Promise<void> {
    await runCronTick(env, ctx)
  },
}

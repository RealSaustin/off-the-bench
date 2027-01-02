/**
 * Friends and sync for the Perks app. Every route needs a session.
 *  PUT    /me/profile        { handle?, name?, share? }       -> { user }
 *  GET    /me/app            -> { v, state }                  followed teams, saved games, picks, and fan stuff (watched, trivia, badges)
 *  PUT    /me/app            { state }                        -> { v }
 *  GET    /friends           -> { friends, incoming, outgoing, blocked }
 *  POST   /friends/request   { handle }                       -> { status: 'sent' | 'friends' }
 *  POST   /friends/respond   { handle, accept }
 *  POST   /friends/remove    { handle }                       unfriend, or take back a request
 *  POST   /friends/block     { handle }   |  /friends/unblock { handle }
 *  POST   /calls             { g, q, o }                      one answer to a live question, the first one stands
 *  GET    /calls?g=           -> { votes, friends }            vote counts, and what friends who share took
 * People are only ever found by their exact username. Emails and ids never leave the Worker.
 */
import type { Env } from './index'

export interface Tools {
  env: Env; uid: string; path: string; method: string
  body: (max?: number) => Promise<any>
  query: (k: string) => string
  json: (b: unknown, s?: number) => Response
  fail: (status: number, code: string, msg: string) => never
  limit: (action: string, max: number, win: number) => Promise<void>
}
export const HANDLE_RE = /^[a-z0-9_]{3,20}$/
export const TAKEN = new Set(['admin', 'administrator', 'support', 'help', 'perks', 'offthebench', 'off_the_bench', 'official', 'staff', 'mod', 'moderator', 'root', 'system', 'null', 'undefined', 'me', 'you'])
export const cleanHandle = (v: unknown) => typeof v === 'string' ? v.trim().replace(/^@/, '').toLowerCase() : ''
const MAX_FRIENDS = 200
const pair = (x: string, y: string) => x < y ? [x, y] : [y, x]
const str = (v: unknown, n: number) => typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').slice(0, n) : ''
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e5 ? v : null
const LG = /^(nba|nfl|cbb|cfb)$/

export interface Pick { k: string; pid: string; n: string; tm: string; lg: string; st: string; line: number; over: boolean; md: 'live'; gid?: string; bk?: string; hit?: number; res?: 'W' | 'L' | 'V'; v?: number }
/** Only known fields, only sane values, so nobody can store junk that lands on a friend's screen */
export function cleanState(s: any) {
  const o = s && typeof s === 'object' && !Array.isArray(s) ? s : {}
  const arr = (v: unknown, n: number): any[] => Array.isArray(v) ? v.slice(0, n) : []
  const picks: Pick[] = []; const seen = new Set<string>()
  for (const p of arr(o.picks, 400)) {
    if (!p || typeof p !== 'object') continue
    const k = str(p.k, 40), line = num(p.line), lg = str(p.lg, 3)
    if (!k || seen.has(k) || line === null || !LG.test(lg) || !str(p.n, 60) || !str(p.st, 12)) continue
    seen.add(k)
    const q: Pick = { k, pid: str(String(p.pid ?? ''), 20), n: str(p.n, 60), tm: str(p.tm, 8), lg, st: str(p.st, 12), line, over: !!p.over, md: 'live' }
    if (/^\w{1,24}$/.test(String(p.gid ?? ''))) q.gid = String(p.gid)
    if (/^[A-Z0-9]{1,5}$/.test(String(p.bk ?? ''))) q.bk = p.bk
    const hit = num(p.hit), v = num(p.v)
    if (hit !== null && hit >= 0 && hit <= 1) q.hit = hit
    if (p.res === 'W' || p.res === 'L' || p.res === 'V') q.res = p.res
    if (v !== null) q.v = v
    picks.push(q)
  }
  const stars = arr(o.stars, 200).filter(t => t && LG.test(String(t.lg)) && str(t.ab, 8)).map(t => ({ ab: str(t.ab, 8), lg: t.lg, ...(/^\d{1,9}$/.test(String(t.id ?? '')) ? { id: String(t.id), n: str(t.n, 40) } : {}) }))
  const saved = arr(o.saved, 100).map(String).filter(x => /^\w{1,24}$/.test(x))
  const svt: Record<string, number> = {}
  for (const id of saved) { const t = num2(o.svt?.[id]); if (t) svt[id] = t }
  return { stars, saved, svt, picks, fan: cleanFan(o.fan) }
}
const DAY = /^20\d{6}$/, QUIZ = /^(d|(nba|nfl|cbb|cfb)\d{1,9})$/, KEY = /^\w{1,40}$/, CALL = /^(nba|nfl|cbb|cfb)\.\w{1,24}\.\w{1,12}$/, OPT = /^\w{1,20}$/
const dec = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : Math.max(lo, 0)
const int = (v: unknown, hi: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(hi, Math.round(v))) : 0
const pairs = (v: unknown, n: number) => v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v as Record<string, any>).slice(0, n) : []
/** Games watched, trivia scores, settled picks and badges. Same rule: known fields and sane values only. */
export function cleanFan(f: any) {
  if (!f || typeof f !== 'object' || Array.isArray(f)) return undefined
  const w: any[] = []; const seen = new Set<string>()
  for (const g of Array.isArray(f.w) ? f.w.slice(0, 600) : []) {
    const id = String(g?.g ?? '')
    if (!/^\w{1,24}$/.test(id) || seen.has(id) || !LG.test(String(g.l)) || !str(g.a, 8) || !str(g.h, 8) || !num2(g.d)) continue
    seen.add(id)
    w.push({ g: id, l: g.l, a: str(g.a, 8), h: str(g.h, 8), d: g.d, ...(g.n ? { n: 1 } : {}), ...(Array.isArray(g.s) ? { s: [int(g.s[0], 400), int(g.s[1], 400)] } : {}), ...(g.x ? { x: 1 } : {}) })
  }
  const t: Record<string, Record<string, any>> = {}, k: Record<string, number> = {}, b: Record<string, number> = {}
  for (const [day, q] of pairs(f.t, 400)) {
    if (!DAY.test(day)) continue
    const o: Record<string, any> = {}
    for (const [id, r] of pairs(q, 40)) if (QUIZ.test(id) && Array.isArray(r) && /^[01]{5}$/.test(String(r[2]))) o[id] = [int(r[0], 500), int(r[1], 5), String(r[2])]
    if (Object.keys(o).length) t[day] = o
  }
  for (const [id, v] of pairs(f.k, 1000)) if (KEY.test(id)) k[id] = int(v, 2)
  for (const [id, v] of pairs(f.b, 80)) if (/^\w{1,8}$/.test(id) && num2(v)) b[id] = v
  // Live calls: what was picked, how it came out, when. Challenges: which of the day's three are done.
  const c: Record<string, any[]> = {}, m: Record<string, Record<string, number>> = {}
  for (const [id, v] of pairs(f.c, 500)) if (CALL.test(id) && Array.isArray(v) && OPT.test(String(v[0])) && num2(v[2])) c[id] = [String(v[0]), v[1] === 1 || v[1] === 0 || v[1] === -1 ? v[1] : null, v[2], ...(v.length > 3 ? [int(v[3], 500), dec(v[4], 1, 12), str(v[5], 90)] : [])]
  for (const [day, q] of pairs(f.m, 400)) { if (!DAY.test(day)) continue; const o = Object.fromEntries(pairs(q, 6).filter(([id]) => /^[a-z]{2,8}$/.test(id)).slice(0, 3).map(([id]) => [id, 1])); if (Object.keys(o).length) m[day] = o }
  // Perks, the play money: what each day handed out, and the running total of calls too old to keep one by one
  const d: Record<string, number> = {}
  for (const [day, v] of pairs(f.d, 420)) if (DAY.test(day)) d[day] = int(v, 350)
  const y = Array.isArray(f.y) ? [dec(f.y[0], -1e7, 1e7), num2(f.y[1]), int(f.y[2], 1e7), int(f.y[3], 1e6), int(f.y[4], 1e6)] : null
  return { w, t, k, b, c, m, d, y, v: int(f.v, 1e8), z: int(f.z, 21000000), f: int(f.f, MAX_FRIENDS), p: int(f.p, 9999), x: int(f.x, 1e7) }
}
/** What a friend gets to see: level, badges, how many games, and trivia from the last few days. Never the watch log itself. */
function fanCard(f: any) {
  if (!f) return undefined
  const days = Object.keys(f.t ?? {}).sort().slice(-3)
  return { x: f.x ?? 0, ...(f.v ? { v: f.v } : {}), n: (f.w ?? []).length, b: Object.keys(f.b ?? {}).sort((x, y) => f.b[y] - f.b[x]), t: Object.fromEntries(days.map(d => [d, f.t[d]])) }
}
const num2 = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e14 ? v : 0

export async function profileOf(env: Env, uid: string) {
  const p = await env.DB.prepare('SELECT handle, share_picks FROM profiles WHERE user_id = ?').bind(uid).first<{ handle: string; share_picks: number }>()
  return { handle: p?.handle ?? '', share: p ? !!p.share_picks : true }
}

export async function friends(t: Tools): Promise<Response | null> {
  const { env, uid, path: p, method: M, json, fail } = t
  const idOf = async (h: string) => HANDLE_RE.test(h) ? (await env.DB.prepare('SELECT user_id FROM profiles WHERE handle = ?').bind(h).first<{ user_id: string }>())?.user_id ?? '' : ''
  const needHandle = async () => { const h = cleanHandle((await t.body(1024)).handle); const id = await idOf(h); if (!id || id === uid) fail(404, 'no_user', 'No one has that username.'); return id }

  if (p === '/me/profile' && M === 'PUT') {
    await t.limit('profile-user', 30, 3600)
    const b = await t.body(2048), now = Date.now(), cur = await profileOf(env, uid)
    let handle = cur.handle
    if (b.handle !== undefined) {
      handle = cleanHandle(b.handle)
      if (!HANDLE_RE.test(handle)) fail(400, 'bad_handle', 'Use 3 to 20 letters, numbers or underscores.')
      if (TAKEN.has(handle)) fail(409, 'handle_taken', 'That username is taken.')
    }
    if (!handle) fail(400, 'bad_handle', 'Pick a username first.')
    const share = typeof b.share === 'boolean' ? b.share : cur.share
    const owner = await idOf(handle)
    if (owner && owner !== uid) fail(409, 'handle_taken', 'That username is taken.')
    try {
      await env.DB.prepare('INSERT INTO profiles (user_id, handle, share_picks, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET handle = excluded.handle, share_picks = excluded.share_picks, updated_at = excluded.updated_at')
        .bind(uid, handle, share ? 1 : 0, now).run()
    } catch { fail(409, 'handle_taken', 'That username is taken.') }
    if (typeof b.name === 'string') await env.DB.prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?').bind(str(b.name, 40).trim() || null, now, uid).run()
    return json({ ok: true, handle, share })
  }

  if (p === '/me/app' && M === 'GET') {
    const r = await env.DB.prepare('SELECT json, v FROM app_state WHERE user_id = ?').bind(uid).first<{ json: string; v: number }>()
    return json({ ok: true, v: r?.v ?? 0, state: r ? JSON.parse(r.json) : null })
  }
  if (p === '/me/app' && M === 'PUT') {
    await t.limit('app-user', 600, 3600)
    const s = JSON.stringify(cleanState((await t.body(200_000)).state))
    const r = await env.DB.prepare('INSERT INTO app_state (user_id, json, v, updated_at) VALUES (?, ?, 1, ?) ON CONFLICT(user_id) DO UPDATE SET json = excluded.json, v = v + 1, updated_at = excluded.updated_at RETURNING v').bind(uid, s, Date.now()).first<{ v: number }>()
    return json({ ok: true, v: r?.v ?? 1 })
  }

  if (p === '/calls' && M === 'POST') {
    await t.limit('calls-user', 300, 3600)
    const b = await t.body(512), g = String(b.g ?? ''), q = String(b.q ?? ''), o = String(b.o ?? '')
    if (!/^\w{1,24}$/.test(g) || !/^\w{1,12}$/.test(q) || !OPT.test(o)) fail(400, 'bad_call', 'That call did not go through.')
    await env.DB.prepare('INSERT INTO calls (g, q, user_id, o, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(g, q, user_id) DO NOTHING').bind(g, q, uid, o, Date.now()).run()
    return json({ ok: true })
  }
  if (p === '/calls' && M === 'GET') {
    const g = t.query('g')
    if (!/^\w{1,24}$/.test(g)) fail(400, 'bad_call', 'No such game.')
    const V = (await env.DB.prepare('SELECT q, o, COUNT(*) AS n FROM calls WHERE g = ? GROUP BY q, o').bind(g).all<any>()).results ?? [], votes: Record<string, Record<string, number>> = {}
    for (const r of V) (votes[r.q] ??= {})[r.o] = r.n
    const fr = (await env.DB.prepare(`SELECT c.q, c.o, p.handle AS h FROM calls c JOIN profiles p ON p.user_id = c.user_id AND p.share_picks = 1
      WHERE c.g = ?1 AND c.user_id IN (SELECT CASE WHEN a = ?2 THEN b ELSE a END FROM friendships WHERE ok = 1 AND (a = ?2 OR b = ?2)) ORDER BY c.at LIMIT 200`).bind(g, uid).all<any>()).results ?? []
    return json({ ok: true, votes, friends: fr })
  }

  if (p === '/friends' && M === 'GET') {
    const rows = ((await env.DB.prepare(
      `SELECT f.ok, f.by_id, f.created_at AS since, p.handle, p.share_picks AS share, u.name, CASE WHEN f.ok = 1 AND p.share_picks = 1 THEN s.json END AS json
       FROM friendships f JOIN users u ON u.id = CASE WHEN f.a = ?1 THEN f.b ELSE f.a END
       JOIN profiles p ON p.user_id = u.id LEFT JOIN app_state s ON s.user_id = u.id
       WHERE f.a = ?1 OR f.b = ?1 ORDER BY p.handle`).bind(uid).all<any>()).results ?? [])
    const who = (r: any) => ({ handle: r.handle, name: r.name ?? '' })
    const list = rows.filter(r => r.ok).map(r => {
      let picks: Pick[] = [], fan: any
      if (r.json) try { const s = JSON.parse(r.json); picks = s.picks ?? []; fan = fanCard(s.fan) } catch { /* skip */ }
      return { ...who(r), since: r.since, share: !!r.share, picks: picks.slice(0, 60), ...(fan ? { fan } : {}) }
    })
    const blocked = ((await env.DB.prepare('SELECT p.handle FROM blocks b JOIN profiles p ON p.user_id = b.blocked_id WHERE b.user_id = ? ORDER BY p.handle').bind(uid).all<{ handle: string }>()).results ?? []).map(r => r.handle)
    return json({ ok: true, friends: list, incoming: rows.filter(r => !r.ok && r.by_id !== uid).map(who), outgoing: rows.filter(r => !r.ok && r.by_id === uid).map(who), blocked })
  }

  if (p === '/friends/request' && M === 'POST') {
    await t.limit('friend-req', 40, 3600)
    if (!(await profileOf(env, uid)).handle) fail(400, 'no_handle', 'Pick a username first.')
    const id = await needHandle(), [a, b] = pair(uid, id)
    const mine = await env.DB.prepare('SELECT 1 AS x FROM blocks WHERE user_id = ? AND blocked_id = ?').bind(uid, id).first()
    if (mine) fail(409, 'blocked', 'You blocked them. Unblock them first.')
    // Someone who blocked you is never told apart from someone who has not answered yet
    if (await env.DB.prepare('SELECT 1 AS x FROM blocks WHERE user_id = ? AND blocked_id = ?').bind(id, uid).first()) return json({ ok: true, status: 'sent' })
    const cur = await env.DB.prepare('SELECT ok, by_id FROM friendships WHERE a = ? AND b = ?').bind(a, b).first<{ ok: number; by_id: string }>()
    if (cur?.ok) return json({ ok: true, status: 'friends' })
    if (cur && cur.by_id !== uid) { await env.DB.prepare('UPDATE friendships SET ok = 1, created_at = ? WHERE a = ? AND b = ?').bind(Date.now(), a, b).run(); return json({ ok: true, status: 'friends' }) }
    if (!cur) {
      const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM friendships WHERE a = ?1 OR b = ?1').bind(uid).first<{ n: number }>()
      if ((n?.n ?? 0) >= MAX_FRIENDS) fail(409, 'full', `You can have up to ${MAX_FRIENDS} friends.`)
      await env.DB.prepare('INSERT INTO friendships (a, b, by_id, ok, created_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(a, b) DO NOTHING').bind(a, b, uid, Date.now()).run()
    }
    return json({ ok: true, status: 'sent' })
  }
  if (p === '/friends/respond' && M === 'POST') {
    const body = await t.body(1024), id = await idOf(cleanHandle(body.handle)), [a, b] = pair(uid, id)
    const cur = id ? await env.DB.prepare('SELECT ok, by_id FROM friendships WHERE a = ? AND b = ?').bind(a, b).first<{ ok: number; by_id: string }>() : null
    if (!cur || cur.ok || cur.by_id === uid) fail(404, 'no_request', 'That request is gone.')
    await env.DB.prepare(body.accept === true ? 'UPDATE friendships SET ok = 1 WHERE a = ? AND b = ?' : 'DELETE FROM friendships WHERE a = ? AND b = ?').bind(a, b).run()
    return json({ ok: true })
  }
  if (p === '/friends/remove' && M === 'POST') {
    const [a, b] = pair(uid, await needHandle())
    await env.DB.prepare('DELETE FROM friendships WHERE a = ? AND b = ?').bind(a, b).run()
    return json({ ok: true })
  }
  if (p === '/friends/block' && M === 'POST') {
    const id = await needHandle(), [a, b] = pair(uid, id)
    await env.DB.batch([
      env.DB.prepare('DELETE FROM friendships WHERE a = ? AND b = ?').bind(a, b),
      env.DB.prepare('INSERT INTO blocks (user_id, blocked_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').bind(uid, id, Date.now()),
    ])
    return json({ ok: true })
  }
  if (p === '/friends/unblock' && M === 'POST') {
    await env.DB.prepare('DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?').bind(uid, await needHandle()).run()
    return json({ ok: true })
  }
  return null
}

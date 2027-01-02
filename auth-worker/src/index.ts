/**
 * otb-auth: accounts for Off the Bench. Bearer sessions (the app is on here.now, this Worker on workers.dev, so a cookie here would be a
 * third party cookie that Safari blocks). Only a SHA-256 of each session token is stored.
 *  GET    /auth/config                 which sign in methods are on (Google client id is public)
 *  POST   /auth/signup                 { email, password, name? }            -> { token, user }
 *  POST   /auth/login                  { email, password }                   -> { token, user }
 *  POST   /auth/google                 { credential }  (GIS ID token)        -> { token, user }
 *  POST   /auth/logout                 Bearer
 *  GET    /auth/me                     Bearer                                -> { user }
 *  POST   /auth/reset/request          { email }        always { ok: true }, mails a link when a sender is set
 *  POST   /auth/reset/confirm          { token, password }                   -> { token, user }, other sessions signed out
 *  POST   /auth/password               Bearer { current?, password }  set or change a password
 *  GET    /me/data                     Bearer -> { teams, slip, alerts }
 *  PUT    /me/teams | /me/slip | /me/alerts   Bearer, replace that set
 *  DELETE /me                          Bearer { confirm: "DELETE" }  deletes the account and everything saved
 *  Friends, usernames and app sync: see friends.ts
 *  GET    /health
 */
import { DUMMY_HASH, hashPassword, randomToken, sha256, verifyPassword } from './crypto'
import { verifyGoogleIdToken, type KeyFetch } from './google'
import { mailReady, resetMail, sendMail } from './mail'
import { HANDLE_RE, TAKEN, cleanHandle, friends, profileOf } from './friends'

export interface Env {
  DB: D1Database
  ALLOWED_ORIGINS: string
  APP_URL: string
  GOOGLE_CLIENT_ID?: string
  MAIL_FROM?: string
  EMAIL?: SendEmail
  RESEND_API_KEY?: string
  PBKDF2_ITER?: string
  /** tests only: stub Google's keys */
  _googleKeys?: KeyFetch
}
interface UserRow { id: string; email: string; email_verified: number; name: string | null; avatar: string | null; pw_hash: string | null; google_sub: string | null; created_at: number }

const SESSION_MS = 90 * 864e5
const RESET_MS = 30 * 60e3
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/
const SPORT_RE = /^[a-z]{2,4}$/

function cors(req: Request, env: Env): Record<string, string> {
  const o = req.headers.get('Origin') ?? ''
  const ok = (env.ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).includes(o) || LOCAL.test(o)
  return ok ? { 'Access-Control-Allow-Origin': o, Vary: 'Origin', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' } : { Vary: 'Origin' }
}
class HttpError extends Error { constructor(public status: number, public code: string, msg: string) { super(msg) } }
const fail = (status: number, code: string, msg: string): never => { throw new HttpError(status, code, msg) }

const pubUser = (u: UserRow) => ({ id: u.id, email: u.email, name: u.name ?? '', avatar: u.avatar ?? '', hasPassword: !!u.pw_hash, google: !!u.google_sub, createdAt: u.created_at })
const normEmail = (e: unknown) => typeof e === 'string' ? e.trim().toLowerCase() : ''
function checkPassword(p: unknown, email: string): string {
  if (typeof p !== 'string' || p.length < 8) fail(400, 'weak_password', 'Use at least 8 characters.')
  const s = p as string
  if (s.length > 128) fail(400, 'weak_password', 'Use 128 characters or fewer.')
  if (s.toLowerCase() === email) fail(400, 'weak_password', 'Your password cannot be your email.')
  return s
}
const iter = (env: Env) => Number(env.PBKDF2_ITER) || 100_000

async function body(req: Request, max = 65536): Promise<any> {
  const t = await req.text()
  if (t.length > max) fail(413, 'too_large', 'Too much data.')
  try { return t ? JSON.parse(t) : {} } catch { return fail(400, 'bad_json', 'Bad request.') }
}

/** Fixed window counter in D1. Returns false once `max` hits land inside `win` seconds. */
async function allow(env: Env, action: string, ident: string, max: number, win: number): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000)
  const k = `${action}:${await sha256(`otb-rl:${ident}`)}`
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (k, n, reset_at) VALUES (?1, 1, ?2)
     ON CONFLICT(k) DO UPDATE SET n = CASE WHEN reset_at <= ?3 THEN 1 ELSE n + 1 END, reset_at = CASE WHEN reset_at <= ?3 THEN ?2 ELSE reset_at END
     RETURNING n`).bind(k, now + win, now).first<{ n: number }>()
  return (row?.n ?? 1) <= max
}
const ip = (req: Request) => req.headers.get('CF-Connecting-IP') ?? 'local'
async function limit(env: Env, action: string, ident: string, max: number, win: number) {
  if (!(await allow(env, action, ident, max, win))) fail(429, 'rate_limited', 'Too many tries. Wait a few minutes and try again.')
}

async function newSession(env: Env, req: Request, userId: string) {
  const token = randomToken(32), now = Date.now()
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen, ua) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(await sha256(token), userId, now, now + SESSION_MS, now, (req.headers.get('User-Agent') ?? '').slice(0, 160)).run()
  // keep the table small: drop this user's expired sessions
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at < ?').bind(userId, now).run()
  return token
}
async function authed(env: Env, req: Request): Promise<UserRow & { th: string }> {
  const m = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(req.headers.get('Authorization') ?? '')
  if (!m) return fail(401, 'signed_out', 'Sign in again.')
  const th = await sha256(m[1]), now = Date.now()
  const row = await env.DB.prepare('SELECT u.*, s.last_seen AS seen, s.expires_at AS exp FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?')
    .bind(th).first<UserRow & { seen: number; exp: number }>()
  if (!row || row.exp < now) return fail(401, 'signed_out', 'Sign in again.')
  if (now - row.seen > 3600e3) await env.DB.prepare('UPDATE sessions SET last_seen = ?, expires_at = ? WHERE token_hash = ?').bind(now, now + SESSION_MS, th).run()
  return { ...row, th }
}
const userBy = (env: Env, col: 'email' | 'google_sub' | 'id', v: string) => env.DB.prepare(`SELECT * FROM users WHERE ${col} = ?`).bind(v).first<UserRow>()

// Saved data: validated so the account never holds junk the app cannot read
function cleanTeams(v: unknown) {
  if (!Array.isArray(v)) fail(400, 'bad_teams', 'Bad team list.')
  const out = new Map<string, { sport: string; id: string; abbr: string; name: string; logo: string | null }>()
  for (const t of (v as any[]).slice(0, 300)) {
    if (!t || typeof t !== 'object') continue
    const sport = String(t.sport ?? ''), id = String(t.id ?? '').slice(0, 40), abbr = String(t.abbr ?? '').slice(0, 12), name = String(t.name ?? '').slice(0, 80)
    const logo = typeof t.logo === 'string' && /^https:\/\/[^\s"'<>]{1,300}$/.test(t.logo) ? t.logo : null
    if (!SPORT_RE.test(sport) || !id) continue
    out.set(`${sport}:${id}`, { sport, id, abbr, name: name || abbr, logo })
  }
  return [...out.values()].slice(0, 200)
}

async function handle(req: Request, env: Env, url: URL): Promise<Response> {
  const p = url.pathname, M = req.method
  const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } })

  if (p === '/health') return j({ ok: true, friends: true })
  if (p === '/auth/config' && M === 'GET') return j({ ok: true, email: true, google: !!env.GOOGLE_CLIENT_ID, googleClientId: env.GOOGLE_CLIENT_ID || '', reset: mailReady(env), friends: true })

  if (p === '/auth/signup' && M === 'POST') {
    const b = await body(req, 4096)
    const email = normEmail(b.email)
    if (!EMAIL_RE.test(email) || email.length > 254) fail(400, 'bad_email', 'Enter a valid email.')
    const pw = checkPassword(b.password, email)
    await limit(env, 'signup-ip', ip(req), 10, 3600)
    const name = typeof b.name === 'string' ? b.name.trim().slice(0, 60) : ''
    const handle = b.handle === undefined ? '' : cleanHandle(b.handle)
    if (b.handle !== undefined) {
      if (!HANDLE_RE.test(handle)) fail(400, 'bad_handle', 'Use 3 to 20 letters, numbers or underscores.')
      if (TAKEN.has(handle) || await env.DB.prepare('SELECT 1 AS x FROM profiles WHERE handle = ?').bind(handle).first()) fail(409, 'handle_taken', 'That username is taken.')
    }
    const ex = await userBy(env, 'email', email)
    if (ex) fail(409, 'exists', ex.pw_hash ? 'That email already has an account. Sign in instead.' : 'That email signed up with Google. Use Continue with Google.')
    const now = Date.now(), id = crypto.randomUUID()
    await env.DB.prepare('INSERT INTO users (id, email, email_verified, name, pw_hash, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?, ?)')
      .bind(id, email, name || null, await hashPassword(pw, iter(env)), now, now).run()
    const u = (await userBy(env, 'id', id))!
    if (handle) await env.DB.prepare('INSERT INTO profiles (user_id, handle, share_picks, updated_at) VALUES (?, ?, 1, ?) ON CONFLICT DO NOTHING').bind(id, handle, now).run()
    return j({ ok: true, token: await newSession(env, req, id), user: pubUser(u) }, 201)
  }

  if (p === '/auth/login' && M === 'POST') {
    const b = await body(req, 4096)
    const email = normEmail(b.email), pw = typeof b.password === 'string' ? b.password.slice(0, 128) : ''
    if (!email || !pw) fail(400, 'missing', 'Enter your email and password.')
    await limit(env, 'login-ip', ip(req), 20, 900)
    await limit(env, 'login-email', email, 8, 900)
    const u = await userBy(env, 'email', email)
    const ok = await verifyPassword(pw, u?.pw_hash ?? DUMMY_HASH)
    if (!u || !ok) fail(401, 'bad_login', u && !u.pw_hash ? 'That email signed up with Google. Use Continue with Google.' : 'Email or password is wrong.')
    return j({ ok: true, token: await newSession(env, req, u!.id), user: pubUser(u!) })
  }

  if (p === '/auth/google' && M === 'POST') {
    if (!env.GOOGLE_CLIENT_ID) fail(503, 'google_off', 'Google sign in is not set up yet.')
    await limit(env, 'google-ip', ip(req), 30, 900)
    const b = await body(req, 8192)
    let c
    try { c = await verifyGoogleIdToken(String(b.credential ?? ''), env.GOOGLE_CLIENT_ID!, env._googleKeys) } catch { return fail(401, 'bad_google', 'Google sign in failed. Try again.') }
    const email = normEmail(c.email), now = Date.now()
    let u = await userBy(env, 'google_sub', c.sub)
    if (!u) {
      const ex = await userBy(env, 'email', email)
      if (ex) {
        // Google verified this address, so the Google login joins the existing email account
        await env.DB.prepare('UPDATE users SET google_sub = ?, email_verified = 1, avatar = COALESCE(avatar, ?), name = COALESCE(name, ?), updated_at = ? WHERE id = ?').bind(c.sub, c.picture ?? null, c.name ?? null, now, ex.id).run()
        u = await userBy(env, 'id', ex.id)
      } else {
        const id = crypto.randomUUID()
        await env.DB.prepare('INSERT INTO users (id, email, email_verified, name, avatar, google_sub, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?)').bind(id, email, c.name ?? null, c.picture ?? null, c.sub, now, now).run()
        u = await userBy(env, 'id', id)
      }
    }
    return j({ ok: true, token: await newSession(env, req, u!.id), user: pubUser(u!) })
  }

  if (p === '/auth/reset/request' && M === 'POST') {
    const b = await body(req, 2048)
    const email = normEmail(b.email)
    if (!EMAIL_RE.test(email)) fail(400, 'bad_email', 'Enter a valid email.')
    await limit(env, 'reset-ip', ip(req), 6, 3600)
    if (!mailReady(env)) return j({ ok: false, error: 'reset_off', message: 'Password reset by email is not set up yet.' }, 503)
    // Same answer whether or not the account exists
    if (await allow(env, 'reset-email', email, 3, 3600)) {
      const u = await userBy(env, 'email', email)
      if (u) {
        const t = randomToken(32)
        await env.DB.prepare('INSERT INTO reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256(t), u.id, Date.now() + RESET_MS).run()
        const m = resetMail(`${env.APP_URL}#/more?reset=${t}`)
        await sendMail(env, email, m.subject, m.text, m.html).catch(() => false)
      }
    }
    return j({ ok: true })
  }

  if (p === '/auth/reset/confirm' && M === 'POST') {
    const b = await body(req, 4096)
    await limit(env, 'reset-confirm-ip', ip(req), 10, 900)
    const th = await sha256(String(b.token ?? ''))
    const r = await env.DB.prepare('SELECT * FROM reset_tokens WHERE token_hash = ?').bind(th).first<{ user_id: string; expires_at: number; used: number }>()
    if (!r || r.used || r.expires_at < Date.now()) fail(400, 'bad_reset', 'That reset link expired. Ask for a new one.')
    const u = (await userBy(env, 'id', r!.user_id))!
    const pw = checkPassword(b.password, u.email)
    await env.DB.batch([
      env.DB.prepare('UPDATE reset_tokens SET used = 1 WHERE user_id = ?').bind(u.id),
      env.DB.prepare('UPDATE users SET pw_hash = ?, email_verified = 1, updated_at = ? WHERE id = ?').bind(await hashPassword(pw, iter(env)), Date.now(), u.id),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id),
    ])
    return j({ ok: true, token: await newSession(env, req, u.id), user: pubUser((await userBy(env, 'id', u.id))!) })
  }

  // Everything below needs a session
  const u = await authed(env, req)
  if (p === '/auth/me' && M === 'GET') return j({ ok: true, user: { ...pubUser(u), ...(await profileOf(env, u.id)) } })
  if (p === '/me/profile' || p === '/me/app' || p === '/me/pic' || p === '/pics' || p === '/calls' || p.startsWith('/friends')) {
    const r = await friends({ env, uid: u.id, path: p, method: M, json: j, fail, query: k => new URL(req.url).searchParams.get(k) ?? '', body: max => body(req, max), limit: (a, max, win) => limit(env, a, u.id, max, win) })
    if (r) return r
  }
  if (p === '/auth/logout' && M === 'POST') { await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(u.th).run(); return j({ ok: true }) }
  if (p === '/auth/password' && M === 'POST') {
    const b = await body(req, 4096)
    await limit(env, 'pw-user', u.id, 8, 900)
    if (u.pw_hash && !(await verifyPassword(String(b.current ?? '').slice(0, 128), u.pw_hash))) fail(401, 'bad_login', 'Current password is wrong.')
    const pw = checkPassword(b.password, u.email)
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET pw_hash = ?, updated_at = ? WHERE id = ?').bind(await hashPassword(pw, iter(env)), Date.now(), u.id),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(u.id, u.th),
    ])
    return j({ ok: true, user: pubUser((await userBy(env, 'id', u.id))!) })
  }
  if (p === '/me/data' && M === 'GET') {
    const [t, s, a] = await env.DB.batch([
      env.DB.prepare('SELECT sport, team_id AS id, abbr, name, logo FROM saved_teams WHERE user_id = ? ORDER BY created_at, sport, team_id').bind(u.id),
      env.DB.prepare('SELECT json, updated_at FROM saved_slips WHERE user_id = ?').bind(u.id),
      env.DB.prepare('SELECT json, updated_at FROM alert_prefs WHERE user_id = ?').bind(u.id),
    ])
    const one = (r: D1Result) => (r.results?.[0] as { json: string } | undefined)?.json
    const teams = ((t.results ?? []) as any[]).map(x => ({ sport: x.sport, id: x.id, abbr: x.abbr, name: x.name, ...(x.logo ? { logo: x.logo } : {}) }))
    return j({ ok: true, teams, slip: one(s) ? JSON.parse(one(s)!) : null, alerts: one(a) ? JSON.parse(one(a)!) : null })
  }
  if (p === '/me/teams' && M === 'PUT') {
    await limit(env, 'write-user', u.id, 240, 3600)
    const teams = cleanTeams((await body(req)).teams), now = Date.now()
    await env.DB.batch([
      env.DB.prepare('DELETE FROM saved_teams WHERE user_id = ?').bind(u.id),
      ...teams.map((t, i) => env.DB.prepare('INSERT INTO saved_teams (user_id, sport, team_id, abbr, name, logo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(u.id, t.sport, t.id, t.abbr, t.name, t.logo, now + i)),
    ])
    return j({ ok: true, count: teams.length })
  }
  if ((p === '/me/slip' || p === '/me/alerts') && M === 'PUT') {
    await limit(env, 'write-user', u.id, 240, 3600)
    const b = await body(req, 65536), now = Date.now()
    const slip = p === '/me/slip'
    const v = slip ? b.slip : b.prefs
    if (slip ? !Array.isArray(v) || v.length > 20 : !v || typeof v !== 'object' || Array.isArray(v)) fail(400, 'bad_data', 'Bad request.')
    const s = JSON.stringify(v)
    await env.DB.prepare(`INSERT INTO ${slip ? 'saved_slips' : 'alert_prefs'} (user_id, json, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`).bind(u.id, s, now).run()
    return j({ ok: true })
  }
  if (p === '/me' && M === 'DELETE') {
    const b = await body(req, 1024)
    if (b.confirm !== 'DELETE') fail(400, 'confirm', 'Type DELETE to confirm.')
    await env.DB.prepare('DELETE FROM friendships WHERE a = ?1 OR b = ?1').bind(u.id).run()
    await env.DB.prepare('DELETE FROM blocks WHERE user_id = ?1 OR blocked_id = ?1').bind(u.id).run()
    await env.DB.batch(['saved_teams', 'saved_slips', 'alert_prefs', 'reset_tokens', 'sessions', 'profiles', 'app_state', 'calls', 'pics'].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(u.id)).concat(env.DB.prepare('DELETE FROM users WHERE id = ?').bind(u.id)))
    return j({ ok: true })
  }
  return fail(404, 'not_found', 'Not found.')
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    const h = cors(req, env)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h })
    let res: Response
    try { res = await handle(req, env, url) } catch (e) {
      const he = e instanceof HttpError ? e : null
      if (!he) console.error('otb-auth error', (e as Error)?.message)
      res = new Response(JSON.stringify({ ok: false, error: he?.code ?? 'server', message: he?.message ?? 'Something went wrong. Try again.' }), { status: he?.status ?? 500, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } })
    }
    for (const [k, v] of Object.entries(h)) res.headers.set(k, v)
    return res
  },
}

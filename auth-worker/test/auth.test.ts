import { describe, expect, it, beforeEach } from 'vitest'
import worker, { type Env } from '../src/index'
import { hashPassword, verifyPassword, b64u } from '../src/crypto'
import { verifyGoogleIdToken, _resetKeys } from '../src/google'
import { memoryD1 } from './d1shim'

const ORIGIN = 'https://lilac-cipher-r42e.here.now'
const CLIENT = 'test-client.apps.googleusercontent.com'
let env: Env
let keys: CryptoKeyPair, jwk: JsonWebKey
async function mkKeys() {
  keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']) as CryptoKeyPair
  jwk = await crypto.subtle.exportKey('jwk', keys.publicKey)
}
async function idToken(claims: Record<string, unknown>, kid = 'k1') {
  const enc = (o: unknown) => b64u(new TextEncoder().encode(JSON.stringify(o)))
  const h = enc({ alg: 'RS256', kid, typ: 'JWT' }), p = enc(claims)
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(`${h}.${p}`))
  return `${h}.${p}.${b64u(sig)}`
}
const gclaims = (o: Record<string, unknown> = {}) => ({ iss: 'https://accounts.google.com', aud: CLIENT, sub: 'g-123', email: 'Fan@Example.com', email_verified: true, name: 'Fan One', picture: 'https://lh3.googleusercontent.com/a/x', exp: Math.floor(Date.now() / 1000) + 600, ...o })

async function call(method: string, path: string, body?: unknown, token?: string, ipAddr = '1.1.1.1') {
  const r = await worker.fetch(new Request(`https://otb-auth.test${path}`, {
    method, headers: { Origin: ORIGIN, 'CF-Connecting-IP': ipAddr, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env)
  return { status: r.status, body: await r.json() as any, headers: r.headers }
}

beforeEach(async () => {
  if (!keys) await mkKeys()
  _resetKeys()
  env = { DB: memoryD1(new URL('../schema.sql', import.meta.url).pathname), ALLOWED_ORIGINS: ORIGIN, APP_URL: `${ORIGIN}/`, GOOGLE_CLIENT_ID: CLIENT, PBKDF2_ITER: '20000', _googleKeys: async () => ({ keys: [{ ...(jwk as any), kid: 'k1' }], ttl: 3600e3 }) }
})

describe('passwords', () => {
  it('hashes and verifies with PBKDF2', async () => {
    const h = await hashPassword('correct horse', 20000)
    expect(h).toMatch(/^pbkdf2\$sha256\$20000\$/)
    expect(await verifyPassword('correct horse', h)).toBe(true)
    expect(await verifyPassword('correct horsE', h)).toBe(false)
    expect(await verifyPassword('x', 'garbage')).toBe(false)
  })
})

describe('email accounts', () => {
  it('signs up, signs in, reads me, logs out', async () => {
    const s = await call('POST', '/auth/signup', { email: ' Austin@Example.com ', password: 'hunter22!', name: 'Austin' })
    expect(s.status).toBe(201)
    expect(s.body.user).toMatchObject({ email: 'austin@example.com', name: 'Austin', hasPassword: true, google: false })
    expect(s.body.user.pw_hash).toBeUndefined()
    expect(s.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    expect((await call('POST', '/auth/signup', { email: 'austin@example.com', password: 'another1!' })).status).toBe(409)
    expect((await call('POST', '/auth/login', { email: 'austin@example.com', password: 'wrongpass' })).status).toBe(401)
    const l = await call('POST', '/auth/login', { email: 'AUSTIN@example.com', password: 'hunter22!' })
    expect(l.status).toBe(200)
    expect((await call('GET', '/auth/me', undefined, l.body.token)).body.user.email).toBe('austin@example.com')
    expect((await call('POST', '/auth/logout', {}, l.body.token)).status).toBe(200)
    expect((await call('GET', '/auth/me', undefined, l.body.token)).status).toBe(401)
    expect((await call('GET', '/auth/me', undefined, s.body.token)).status).toBe(200) // other session still fine
  })
  it('rejects weak passwords and bad emails', async () => {
    expect((await call('POST', '/auth/signup', { email: 'a@b.co', password: 'short' })).body.error).toBe('weak_password')
    expect((await call('POST', '/auth/signup', { email: 'nope', password: 'longenough' })).body.error).toBe('bad_email')
  })
  it('stores only a hash of the session token', async () => {
    const s = await call('POST', '/auth/signup', { email: 'h@x.io', password: 'hunter22!' })
    const row = await env.DB.prepare('SELECT token_hash FROM sessions').first<{ token_hash: string }>()
    expect(row!.token_hash).not.toBe(s.body.token)
    expect(row!.token_hash).toMatch(/^[0-9a-f]{64}$/)
  })
  it('rate limits logins per email', async () => {
    await call('POST', '/auth/signup', { email: 'rl@x.io', password: 'hunter22!' })
    const codes: number[] = []
    for (let i = 0; i < 10; i++) codes.push((await call('POST', '/auth/login', { email: 'rl@x.io', password: 'nope-nope' }, undefined, `9.9.9.${i}`)).status)
    expect(codes.slice(0, 8).every(c => c === 401)).toBe(true)
    expect(codes.slice(8)).toEqual([429, 429])
  })
  it('CORS only for the app and localhost', async () => {
    const r = await worker.fetch(new Request('https://otb-auth.test/auth/config', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env)
    expect(r.headers.get('Access-Control-Allow-Origin')).toBeNull()
    const ok = await worker.fetch(new Request('https://otb-auth.test/auth/config', { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173' } }), env)
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173')
    expect(ok.headers.get('Access-Control-Allow-Headers')).toContain('Authorization')
  })
})

describe('saved data', () => {
  it('replaces and reads teams, slip and alerts; deletes the account', async () => {
    const { body: { token } } = await call('POST', '/auth/signup', { email: 'd@x.io', password: 'hunter22!' })
    const teams = [{ sport: 'nba', id: '13', abbr: 'LAL', name: 'Los Angeles Lakers', logo: 'https://a.espncdn.com/i/teamlogos/nba/500/lal.png' }, { sport: 'nfl', id: '25', abbr: 'SF', name: '49ers', logo: 'javascript:alert(1)' }, { sport: 'BAD!', id: '1' }]
    expect((await call('PUT', '/me/teams', { teams }, token)).body.count).toBe(2)
    await call('PUT', '/me/slip', { slip: [{ k: 'nba|1|2|pts|over', line: 24.5 }] }, token)
    await call('PUT', '/me/alerts', { prefs: { alerts: { start: false } } }, token)
    const d = (await call('GET', '/me/data', undefined, token)).body
    expect(d.teams).toEqual([teams[0], { sport: 'nfl', id: '25', abbr: 'SF', name: '49ers' }])
    expect(d.slip[0].line).toBe(24.5)
    expect(d.alerts.alerts.start).toBe(false)
    expect((await call('PUT', '/me/teams', { teams: [] }, token)).body.count).toBe(0)
    expect((await call('GET', '/me/data', undefined, token)).body.teams).toEqual([])
    expect((await call('DELETE', '/me', { confirm: 'nope' }, token)).status).toBe(400)
    expect((await call('DELETE', '/me', { confirm: 'DELETE' }, token)).status).toBe(200)
    expect((await call('GET', '/me/data', undefined, token)).status).toBe(401)
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first()).toEqual({ n: 0 })
  })
  it('needs a session', async () => {
    expect((await call('GET', '/me/data')).status).toBe(401)
    expect((await call('PUT', '/me/teams', { teams: [] }, 'x'.repeat(43))).status).toBe(401)
  })
})

describe('google', () => {
  it('verifies a GIS ID token and creates then reuses the account', async () => {
    const a = await call('POST', '/auth/google', { credential: await idToken(gclaims()) })
    expect(a.status).toBe(200)
    expect(a.body.user).toMatchObject({ email: 'fan@example.com', google: true, hasPassword: false, name: 'Fan One' })
    const b = await call('POST', '/auth/google', { credential: await idToken(gclaims()) })
    expect(b.body.user.id).toBe(a.body.user.id)
    // a Google only account cannot be signed into with a password
    expect((await call('POST', '/auth/login', { email: 'fan@example.com', password: 'whatever1' })).body.message).toMatch(/Google/)
  })
  it('links Google to an existing email account with the same verified address', async () => {
    const s = await call('POST', '/auth/signup', { email: 'fan@example.com', password: 'hunter22!' })
    const g = await call('POST', '/auth/google', { credential: await idToken(gclaims()) })
    expect(g.body.user.id).toBe(s.body.user.id)
    expect(g.body.user).toMatchObject({ google: true, hasPassword: true })
  })
  it('rejects wrong audience, issuer, expiry, unverified email and bad signatures', async () => {
    const get = env._googleKeys!
    await expect(verifyGoogleIdToken(await idToken(gclaims({ aud: 'other' })), CLIENT, get)).rejects.toThrow('audience')
    await expect(verifyGoogleIdToken(await idToken(gclaims({ iss: 'evil.com' })), CLIENT, get)).rejects.toThrow('issuer')
    await expect(verifyGoogleIdToken(await idToken(gclaims({ exp: 1000 })), CLIENT, get)).rejects.toThrow('expired')
    await expect(verifyGoogleIdToken(await idToken(gclaims({ email_verified: false })), CLIENT, get)).rejects.toThrow('verified')
    const t = await idToken(gclaims())
    const forged = t.slice(0, t.lastIndexOf('.') + 1) + b64u(new Uint8Array(256))
    await expect(verifyGoogleIdToken(forged, CLIENT, get)).rejects.toThrow('signature')
    expect((await call('POST', '/auth/google', { credential: forged })).status).toBe(401)
  })
  it('is off without a client id', async () => {
    env.GOOGLE_CLIENT_ID = ''
    expect((await call('GET', '/auth/config')).body).toMatchObject({ google: false, googleClientId: '', email: true, reset: false })
    expect((await call('POST', '/auth/google', { credential: 'x' })).status).toBe(503)
  })
})

describe('password reset', () => {
  it('says it is not set up without a sender', async () => {
    expect((await call('POST', '/auth/reset/request', { email: 'a@b.co' })).status).toBe(503)
  })
  it('mails a one time link and resets the password', async () => {
    const sent: any[] = []
    env.MAIL_FROM = 'no-reply@offthebench.test'
    env.EMAIL = { send: async (m: any) => { sent.push(m); return { messageId: 'm1' } } }
    const s = await call('POST', '/auth/signup', { email: 'r@x.io', password: 'hunter22!' })
    expect((await call('POST', '/auth/reset/request', { email: 'nobody@x.io' })).body.ok).toBe(true)
    expect(sent.length).toBe(0)
    expect((await call('POST', '/auth/reset/request', { email: 'r@x.io' })).body.ok).toBe(true)
    expect(sent.length).toBe(1)
    const tok = /reset=([A-Za-z0-9_-]+)/.exec(sent[0].text)![1]
    expect(sent[0].text).toContain(`${ORIGIN}/#/more?reset=`)
    const c = await call('POST', '/auth/reset/confirm', { token: tok, password: 'brandnew99' })
    expect(c.status).toBe(200)
    expect((await call('GET', '/auth/me', undefined, s.body.token)).status).toBe(401) // old sessions signed out
    expect((await call('POST', '/auth/reset/confirm', { token: tok, password: 'again12345' })).status).toBe(400) // single use
    expect((await call('POST', '/auth/login', { email: 'r@x.io', password: 'brandnew99' })).status).toBe(200)
  })
})

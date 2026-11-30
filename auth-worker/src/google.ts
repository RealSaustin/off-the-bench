/** Google Identity Services ID token check (RS256 JWT signed by Google, keys from the JWKS endpoint). */
import { unb64u } from './crypto'

const JWKS = 'https://www.googleapis.com/oauth2/v3/certs'
const ISS = new Set(['accounts.google.com', 'https://accounts.google.com'])
export interface GoogleClaims { sub: string; email: string; email_verified: boolean; name?: string; picture?: string; aud: string; iss: string; exp: number; iat?: number }
interface Jwk { kid: string; kty: string; n: string; e: string; alg?: string }

let cached: { at: number; ttl: number; keys: Jwk[] } | null = null
export type KeyFetch = () => Promise<{ keys: Jwk[]; ttl: number }>
const fetchKeys: KeyFetch = async () => {
  const r = await fetch(JWKS, { cf: { cacheTtl: 3600 } } as RequestInit)
  if (!r.ok) throw new Error(`jwks ${r.status}`)
  const m = /max-age=(\d+)/.exec(r.headers.get('Cache-Control') ?? '')
  return { keys: ((await r.json()) as { keys: Jwk[] }).keys, ttl: m ? Number(m[1]) * 1000 : 3600e3 }
}
async function keyFor(kid: string, get: KeyFetch): Promise<Jwk | undefined> {
  if (!cached || Date.now() - cached.at > cached.ttl || !cached.keys.some(k => k.kid === kid)) {
    const k = await get(); cached = { at: Date.now(), ttl: k.ttl, keys: k.keys }
  }
  return cached.keys.find(k => k.kid === kid)
}
export const _resetKeys = () => { cached = null }

/** Returns the verified claims, or throws with a short reason. Checks signature, iss, aud, exp (60 s skew) and a verified email. */
export async function verifyGoogleIdToken(token: string, clientId: string, get: KeyFetch = fetchKeys, now = Date.now()): Promise<GoogleClaims> {
  if (!clientId) throw new Error('google not configured')
  const parts = token.split('.')
  if (parts.length !== 3) throw new Error('malformed')
  const dec = (s: string) => JSON.parse(new TextDecoder().decode(unb64u(s)))
  let head: { alg: string; kid: string }, claims: GoogleClaims
  try { head = dec(parts[0]); claims = dec(parts[1]) } catch { throw new Error('malformed') }
  if (head.alg !== 'RS256' || !head.kid) throw new Error('bad alg')
  const jwk = await keyFor(head.kid, get)
  if (!jwk) throw new Error('unknown key')
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, unb64u(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`))
  if (!ok) throw new Error('bad signature')
  if (!ISS.has(claims.iss)) throw new Error('bad issuer')
  if (claims.aud !== clientId) throw new Error('bad audience')
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < now - 60e3) throw new Error('expired')
  if (!claims.sub || !claims.email) throw new Error('no email')
  if (claims.email_verified !== true && (claims.email_verified as unknown) !== 'true') throw new Error('email not verified')
  return { ...claims, email_verified: true }
}

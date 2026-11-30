/** Password hashing (PBKDF2-SHA256 via WebCrypto), random tokens and helpers. Runs in Workers and Node 20+. */
const enc = new TextEncoder()

export const b64u = (b: ArrayBuffer | Uint8Array) => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b)
  let s = ''
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i])
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export const unb64u = (s: string): Uint8Array<ArrayBuffer> => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4))
  return Uint8Array.from(b, c => c.charCodeAt(0))
}
export const randomToken = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)))
export async function sha256(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))
  return [...d].map(x => x.toString(16).padStart(2, '0')).join('')
}
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]
  return d === 0
}

/** Workers caps PBKDF2 at 100,000 iterations */
export const MAX_ITER = 100_000
async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iter: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256))
}
export async function hashPassword(password: string, iter = MAX_ITER): Promise<string> {
  const it = Math.min(Math.max(10_000, iter | 0), MAX_ITER)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return `pbkdf2$sha256$${it}$${b64u(salt)}$${b64u(await derive(password, salt, it))}`
}
/** Constant time compare. A malformed stored hash never matches. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const p = stored.split('$')
  if (p.length !== 5 || p[0] !== 'pbkdf2' || p[1] !== 'sha256') return false
  const it = Number(p[2])
  if (!Number.isInteger(it) || it < 1 || it > MAX_ITER) return false
  return sameBytes(await derive(password, unb64u(p[3]), it), unb64u(p[4]))
}
/** Used for unknown emails so a login takes the same time whether or not the account exists */
export const DUMMY_HASH = 'pbkdf2$sha256$100000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'

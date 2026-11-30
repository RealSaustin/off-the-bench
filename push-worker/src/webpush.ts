/**
 * Web Push with WebCrypto only (runs in Workers, Node 20+ and browsers).
 *  - Payload encryption: RFC 8291 (Message Encryption for Web Push) with RFC 8188 "aes128gcm".
 *  - Sender identity: RFC 8292 VAPID (ES256 JWT in the Authorization header).
 * No dependencies. Private keys never leave this module except as CryptoKeys.
 */
export interface PushSubscriptionJSON { endpoint: string; keys: { p256dh: string; auth: string } }
export interface Vapid { publicKey: string; privateKey: string; subject: string }

const te = new TextEncoder()
export const b64u = {
  enc(b: ArrayBuffer | Uint8Array): string {
    const u = b instanceof Uint8Array ? b : new Uint8Array(b)
    let s = ''; for (const x of u) s += String.fromCharCode(x)
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  },
  dec(s: string): Uint8Array {
    const t = s.replace(/-/g, '+').replace(/_/g, '/'), p = t + '='.repeat((4 - (t.length % 4)) % 4)
    const bin = atob(p), out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  },
}
const concat = (...a: Uint8Array[]) => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of a) { out.set(x, o); o += x.length } return out }
const buf = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', buf(ikm), 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: buf(salt), info: buf(info) }, k, bytes * 8))
}

/** P-256 private key from its raw scalar d plus the uncompressed public point. */
function jwkFor(d: string | undefined, pub: Uint8Array): JsonWebKey {
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('bad P-256 public key')
  return { kty: 'EC', crv: 'P-256', x: b64u.enc(pub.slice(1, 33)), y: b64u.enc(pub.slice(33, 65)), ...(d ? { d } : {}), ext: true }
}

export interface EncryptOpts { /** test vectors only */ salt?: Uint8Array; asPrivate?: string; asPublic?: Uint8Array; recordSize?: number }

/** RFC 8291 §3-4: one aes128gcm record (payloads here are far below 4 KB). */
export async function encryptPayload(sub: PushSubscriptionJSON, plaintext: Uint8Array, o: EncryptOpts = {}): Promise<Uint8Array> {
  const uaPublic = b64u.dec(sub.keys.p256dh), authSecret = b64u.dec(sub.keys.auth)
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error('bad subscription keys')
  let asPriv: CryptoKey, asPublic: Uint8Array
  if (o.asPrivate && o.asPublic) {
    asPriv = await crypto.subtle.importKey('jwk', jwkFor(o.asPrivate, o.asPublic), { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])
    asPublic = o.asPublic
  } else {
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair
    asPriv = kp.privateKey
    asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey) as ArrayBuffer)
  }
  const uaKey = await crypto.subtle.importKey('raw', buf(uaPublic), { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as any, asPriv, 256))
  const ikm = await hkdf(authSecret, ecdh, concat(te.encode('WebPush: info\0'), uaPublic, asPublic), 32)
  const salt = o.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12)
  const rs = o.recordSize ?? 4096
  if (plaintext.length + 17 > rs) throw new Error('payload too large for one record')
  const key = await crypto.subtle.importKey('raw', buf(cek), 'AES-GCM', false, ['encrypt'])
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buf(nonce) }, key, buf(concat(plaintext, new Uint8Array([2])))))
  const header = new Uint8Array(21 + asPublic.length)
  header.set(salt, 0); new DataView(header.buffer).setUint32(16, rs); header[20] = asPublic.length; header.set(asPublic, 21)
  return concat(header, ct)
}

const jwtCache = new Map<string, { jwt: string; exp: number }>()
/** RFC 8292 VAPID JWT for one push service origin; reused for ~11 hours within an isolate. */
export async function vapidJwt(audience: string, v: Vapid, now = Date.now()): Promise<string> {
  const hit = jwtCache.get(audience)
  if (hit && hit.exp - now / 1000 > 3600) return hit.jwt
  const exp = Math.floor(now / 1000) + 12 * 3600
  const enc = (o: object) => b64u.enc(te.encode(JSON.stringify(o)))
  const unsigned = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({ aud: audience, exp, sub: v.subject })}`
  const key = await crypto.subtle.importKey('jwk', jwkFor(v.privateKey, b64u.dec(v.publicKey)), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(unsigned)) // raw r||s = JWS ES256 format
  const jwt = `${unsigned}.${b64u.enc(sig)}`
  jwtCache.set(audience, { jwt, exp })
  return jwt
}

export interface SendResult { status: number; gone: boolean; ok: boolean; detail?: string }
/** Encrypt and POST one push. 404/410 mean the subscription is dead and should be deleted. */
export async function sendPush(sub: PushSubscriptionJSON, payload: object, v: Vapid, opts: { ttl?: number; topic?: string; urgency?: 'very-low' | 'low' | 'normal' | 'high'; fetcher?: typeof fetch } = {}): Promise<SendResult> {
  const body = await encryptPayload(sub, te.encode(JSON.stringify(payload)))
  const aud = new URL(sub.endpoint).origin
  const headers: Record<string, string> = {
    Authorization: `vapid t=${await vapidJwt(aud, v)}, k=${v.publicKey}`,
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(opts.ttl ?? 3600),
    Urgency: opts.urgency ?? 'high',
  }
  if (opts.topic) headers.Topic = opts.topic.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32)
  const r = await (opts.fetcher ?? fetch)(sub.endpoint, { method: 'POST', headers, body: buf(body) })
  const ok = r.status >= 200 && r.status < 300
  // push services explain rejections in a short text body (bad VAPID, payload too big, ...)
  const detail = ok ? undefined : (await r.text().catch(() => '')).slice(0, 160)
  return { status: r.status, gone: r.status === 404 || r.status === 410, ok, detail }
}

import { describe, expect, it } from 'vitest'
import { b64u, encryptPayload, vapidJwt } from '../src/webpush'

const j = (s: string) => s.replace(/\s+/g, '')
// RFC 8291 Section 5 / Appendix A (published test vector)
const V = {
  plaintext: 'V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24',
  asPublic: j('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIg Dll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'),
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  uaPublic: j('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV- JvLexhqUzORcx aOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'),
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  header: j('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z 9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml mlMoZIIgDll6e3vCYLocInmYWAmS6Tlz AC8wEqKK6PBru3jl7A8'),
  ciphertext: j('8pfeW0KbunFT06SuDKoJH9Ql87S1QUrd irN6GcG7sFz1y1sqLgVi1VhjVkHsUoEs bI_0LpXMuGvnzQ'),
}

describe('RFC 8291 aes128gcm encryption', () => {
  it('matches the published test vector byte for byte', async () => {
    const out = await encryptPayload({ endpoint: 'https://push.example.net/x', keys: { p256dh: V.uaPublic, auth: V.auth } }, b64u.dec(V.plaintext),
      { salt: b64u.dec(V.salt), asPrivate: V.asPrivate, asPublic: b64u.dec(V.asPublic) })
    const header = b64u.dec(V.header), ct = b64u.dec(V.ciphertext)
    expect(out.length).toBe(header.length + ct.length)
    expect(b64u.enc(out.slice(0, header.length))).toBe(V.header)
    expect(b64u.enc(out.slice(header.length))).toBe(V.ciphertext)
  })
  it('uses a fresh salt and server key each time', async () => {
    const sub = { endpoint: 'https://push.example.net/x', keys: { p256dh: V.uaPublic, auth: V.auth } }
    const a = await encryptPayload(sub, new TextEncoder().encode('hi')), b = await encryptPayload(sub, new TextEncoder().encode('hi'))
    expect(b64u.enc(a.slice(0, 16))).not.toBe(b64u.enc(b.slice(0, 16)))
    expect(a[20]).toBe(65)
  })
})

describe('RFC 8292 VAPID', () => {
  it('signs an ES256 JWT that verifies with the public key', async () => {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair
    const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey) as ArrayBuffer)
    const d = (await crypto.subtle.exportKey("jwk", kp.privateKey) as JsonWebKey).d!
    const jwt = await vapidJwt('https://fcm.googleapis.com', { publicKey: b64u.enc(pub), privateKey: d, subject: 'mailto:test@example.com' }, 1_800_000_000_000)
    const [h, c, s] = jwt.split('.')
    expect(JSON.parse(new TextDecoder().decode(b64u.dec(h)))).toEqual({ typ: 'JWT', alg: 'ES256' })
    const claims = JSON.parse(new TextDecoder().decode(b64u.dec(c)))
    expect(claims.aud).toBe('https://fcm.googleapis.com'); expect(claims.sub).toBe('mailto:test@example.com'); expect(claims.exp).toBe(1_800_000_000 + 43200)
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, kp.publicKey, b64u.dec(s), new TextEncoder().encode(`${h}.${c}`))
    expect(ok).toBe(true)
  })
})

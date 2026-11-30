// Generate a VAPID key pair. Writes the private key ONLY to a file outside the repo (chmod 600)
// and prints the public key. Refuses to overwrite an existing file (rotating keys breaks every subscription).
import { writeFileSync, existsSync, mkdirSync, chmodSync } from 'node:fs'
import { dirname } from 'node:path'
const out = process.argv[2] ?? 'secrets/otb-vapid.json'
if (existsSync(out)) { console.error(`exists, not overwriting: ${out}`); process.exit(1) }
const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))
const b64u = u => Buffer.from(u).toString('base64url')
const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey)
mkdirSync(dirname(out), { recursive: true, mode: 0o700 })
writeFileSync(out, JSON.stringify({ publicKey: b64u(raw), privateKey: jwk.d, subject: 'https://lilac-cipher-r42e.here.now', created: new Date().toISOString() }, null, 1) + '\n', { mode: 0o600 })
chmodSync(out, 0o600)
console.log(`wrote ${out} (600). Public key: ${b64u(raw)}`)

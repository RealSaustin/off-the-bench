// Throwaway VAPID pair for local `wrangler dev` only (never the production key).
// Writes secrets/otb-push.dev.vars (mode 600). Prints only the public key.
import { writeFileSync, existsSync, chmodSync } from 'node:fs'
const out = process.argv[2] || 'secrets/otb-push.dev.vars'
const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])
const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey)
const pub = Buffer.from(await crypto.subtle.exportKey('raw', kp.publicKey)).toString('base64url')
if (!existsSync(out)) { writeFileSync(out, `VAPID_PUBLIC=${pub}\nVAPID_PRIVATE=${jwk.d}\n`, { mode: 0o600 }); chmodSync(out, 0o600) }
console.log(existsSync(out) ? 'dev vars at ' + out : '')

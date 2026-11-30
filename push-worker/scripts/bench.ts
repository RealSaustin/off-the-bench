// Rough CPU estimate for a busy cron tick (V8 like workerd): parse + diff + encrypt/sign.
import { readFileSync } from 'node:fs'
import { parseEvent, parsePlays, parseSchedule } from '../src/espn'
import { encryptPayload, vapidJwt, b64u } from '../src/webpush'
const ev = readFileSync('test/fixtures/nfl-sb-event-401873066-final.json', 'utf8'), sch = readFileSync('test/fixtures/nfl-team-8-schedule.json', 'utf8')
const playsAll = JSON.parse(readFileSync('test/fixtures/nfl-core-plays-401873066.json', 'utf8')); const plays10 = JSON.stringify({ ...playsAll, items: playsAll.items.slice(0, 10) })
const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair
const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: b64u.enc(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey) as ArrayBuffer)), auth: b64u.enc(crypto.getRandomValues(new Uint8Array(16))) } }
const sk = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']) as CryptoKeyPair
const vapid = { publicKey: b64u.enc(new Uint8Array(await crypto.subtle.exportKey('raw', sk.publicKey) as ArrayBuffer)), privateKey: (await crypto.subtle.exportKey('jwk', sk.privateKey) as JsonWebKey).d!, subject: 'https://x' }
const t = async (label: string, f: () => Promise<unknown> | unknown, n = 20) => { await f(); const a = performance.now(); for (let i = 0; i < n; i++) await f(); const ms = (performance.now() - a) / n; console.log(label.padEnd(36), ms.toFixed(3), 'ms'); return ms }
const e = await t('parse 1 event (20KB)', () => parseEvent(JSON.parse(ev), 'nfl'))
const s = await t('parse 1 team schedule', () => parseSchedule(JSON.parse(sch)))
const p = await t('parse 1 plays page (10)', () => parsePlays(JSON.parse(plays10), 1, 10))
const x = await t('encrypt 1 push', () => encryptPayload(sub, new TextEncoder().encode('{"title":"TD HOU 🏈","body":"IND 3, HOU 7 · Q1 2:14","tag":"otb-nfl:1","url":"./#/scores/nfl/1"}')))
let i = 0; const j = await t('sign VAPID JWT (uncached)', () => vapidJwt('https://a' + (i++) + '.example', vapid))
console.log('busy tick estimate (15 events, 1 schedule, 8 plays pages, 20 pushes, 3 JWTs):', (15 * e + s + 8 * p + 20 * x + 3 * j).toFixed(1), 'ms CPU')

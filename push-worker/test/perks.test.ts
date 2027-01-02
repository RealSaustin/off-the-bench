import { beforeEach, describe, expect, it } from 'vitest'
import worker, { tick, type Env } from '../src/index'
import { callPick, parseBox, pickNote, plain, statOf, triviaNote, type PickPref } from '../src/perks'
import { cleanPrefs } from '../src/prefs'
import { b64u } from '../src/webpush'
import { memoryD1 } from '../../auth-worker/test/d1shim'
import nba from './fixtures/nba-summary.json'
import nfl from './fixtures/nfl-summary-min-det.json'

const NOW = Date.UTC(2027, 0, 3, 2, 10), START = NOW - 3600e3, ID = '11111111-1111-4111-8111-111111111111'
const pick = (o: Partial<PickPref> = {}): PickPref => ({ k: 'a1', pid: '1', n: 'Jalen Green', sport: 'nba', st: 'pts', line: 22.5, over: true, gid: '401', start: START, ...o })
const box = (state: string, line: Record<string, number> | null) => ({ state, where: '', by: new Map(line ? [['1', line]] : []) })
const none = new Set<string>()

describe('reading box scores', () => {
  it('matches every NBA stat to the right column', () => {
    const g = (nba as any).boxscore.players[0].statistics[0], a = g.athletes.find((x: any) => x.stats?.length), me = parseBox(nba, 'nba').by.get(String(a.athlete.id))!
    expect(me.pts).toBe(+a.stats[g.keys.indexOf('points')]); expect(me.reb).toBe(+a.stats[g.keys.indexOf('rebounds')]); expect(me.tpm).toBe(parseInt(a.stats[3]))
    expect(statOf(me, 'pra')).toBe(me.pts + me.reb + me.ast)
  })
  it('joins a football player across groups', () => {
    const b = parseBox(nfl, 'nfl'), T = (nfl as any).boxscore.players[0].statistics, r = T.find((x: any) => x.name === 'rushing').athletes[0], me = b.by.get(String(r.athlete.id))!
    expect(me.ry).toBe(+r.stats[1]); expect(statOf(me, 'scrim')).toBe(me.ry + (me.cy || 0)); expect(b.by.size).toBeGreaterThan(5)
  })
})
describe('calling picks', () => {
  it('over wins the moment it gets there, once', () => {
    expect(callPick(pick(), box('in', { pts: 22 }), none)).toBe(null)
    const c = callPick(pick(), box('in', { pts: 23 }), none)!
    expect(c.title).toBe('Won: Jalen Green over 22.5 points'); expect(c.mark).toEqual(['a1:f'])
    expect(callPick(pick(), box('post', { pts: 30 }), new Set(c.mark))).toBe(null)
  })
  it('under loses live, wins only at the final', () => {
    expect(callPick(pick({ over: false }), box('in', { pts: 23 }), none)!.res).toBe('L')
    expect(callPick(pick({ over: false }), box('in', { pts: 3 }), none)).toBe(null)
    expect(callPick(pick({ over: false }), box('post', { pts: 3 }), none)!.title).toBe('Won: Jalen Green under 22.5 points')
  })
  it('yards say past the line, then settle at the final even if they drop back', () => {
    const p = pick({ st: 'ry', line: 60.5 }), c = callPick(p, box('in', { ry: 64 }), none)!
    expect(c.res).toBe('past'); expect(callPick(p, box('in', { ry: 70 }), new Set(c.mark))).toBe(null)
    expect(callPick(p, box('post', { ry: 58 }), new Set(c.mark))!.res).toBe('L')
  })
  it('pushes on the number and stays quiet about someone who did not play', () => {
    expect(callPick(pick({ line: 20 }), box('post', { pts: 20 }), none)!.res).toBe('P')
    const c = callPick(pick(), box('post', null), none)!; expect(c.title).toBe(''); expect(pickNote([c])).toBe(null)
  })
  it('rolls several into one', () => {
    const a = callPick(pick(), box('post', { pts: 30 }), none)!, b = callPick(pick({ k: 'b', over: false }), box('post', { pts: 30 }), none)!
    expect(pickNote([a, b])).toEqual({ title: 'Your picks: 1 won, 1 lost', body: 'Jalen Green over 22.5, Jalen Green under 22.5' })
  })
})
describe('wording', () => {
  it('has no emoji, dots or long dashes', () => {
    expect(plain('FINAL 🏀 BOS 121, UTAH 107')).toBe('Final: BOS 121, UTAH 107'); expect(plain('⏰ UTAH @ LAL in 10 min')).toBe('UTAH at LAL in 10 min'); expect(plain('41-yd pass · BUF 7, KC 3 · Q1 4:12')).toBe('41 yard pass, BUF 7, KC 3, Q1 4:12')
    expect(plain('🚑 UTAH · Keyonte George (G): Out')).toBe('UTAH, Keyonte George (G): Out')
  })
})
describe('trivia nudge', () => {
  const p = (o: object) => cleanPrefs({ app: 'perks', tz: 'America/Denver', ...o }), at = Date.UTC(2027, 0, 3, 1, 30) // 6:30 pm Saturday in Provo
  it('warns about a run, only at 6:30, only if today is not played, and gives up after three days', () => {
    expect(triviaNote(p({ tq: '20270101', run: 5 }), at)!.title).toBe('Your 5 day trivia run ends tonight')
    expect(triviaNote(p({ tq: '20270102', run: 5 }), at)).toBe(null); expect(triviaNote(p({ tq: '20270101', run: 5 }), at + 3600e3)).toBe(null)
    expect(triviaNote(p({ tq: '20261231', run: 5 }), at)!.title).toBe("Today's trivia is waiting"); expect(triviaNote(p({ tq: '20261225', run: 5 }), at)).toBe(null)
    expect(triviaNote(p({}), at)).toBe(null); expect(triviaNote(p({ tq: '20270101', alerts: { trivia: false } }), at)).toBe(null)
  })
})
describe('end to end', () => {
  let env: Env, sent: { url: string }[], sum: any, ev: any
  const net = (async (u: any) => { const url = String(u); if (/push\.apple/.test(url)) { sent.push({ url }); return new Response('', { status: 201 }) } if (/summary/.test(url)) return Response.json(sum); if (/scoreboard\//.test(url)) return Response.json(ev); return Response.json({}) }) as typeof fetch
  const call = async (path: string, body: object, origin = 'https://realsaustin.github.io') => { const r = await worker.fetch(new Request('https://x.test' + path, { method: 'POST', headers: { Origin: origin }, body: JSON.stringify(body) }), env); return { s: r.status, b: await r.json().catch(() => null) as any } }
  let subscription: any
  beforeEach(async () => {
    const pair = async () => { const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']) as CryptoKeyPair; return { pub: b64u.enc(await crypto.subtle.exportKey('raw', k.publicKey) as ArrayBuffer), d: (await crypto.subtle.exportKey('jwk', k.privateKey) as JsonWebKey).d! } }
    const v = await pair(), u = await pair(); sent = []
    env = { DB: memoryD1(new URL('../schema.sql', import.meta.url).pathname), VAPID_PUBLIC: v.pub, VAPID_PRIVATE: v.d, VAPID_SUBJECT: 'https://x.test', ALLOWED_ORIGINS: 'https://lilac-cipher-r42e.here.now,https://realsaustin.github.io' }
    subscription = { endpoint: 'https://web.push.apple.com/Qabc', keys: { p256dh: u.pub, auth: 'AAAAAAAAAAAAAAAAAAAAAA' } }
    sum = { header: { competitions: [{ status: { type: { state: 'in' } } }] }, boxscore: { players: [{ statistics: [{ keys: ['minutes', 'points'], athletes: [{ athlete: { id: '1' }, stats: ['30', '25'] }] }] }] } }
    ev = { id: '401', date: new Date(START).toISOString(), status: { period: 2, displayClock: '5:00', type: { state: 'in', shortDetail: 'Q2' } }, competitions: [{ competitors: [{ homeAway: 'home', score: '50', team: { id: '1', abbreviation: 'UTAH' } }, { homeAway: 'away', score: '48', team: { id: '2', abbreviation: 'LAL' } }] }] }
  })
  const clock = Date.now
  const at = async <T>(t: number, f: () => Promise<T>) => { Date.now = () => t; try { return await f() } finally { Date.now = clock } }
  it('sends a pick alert once and only to Perks', async () => {
    expect((await at(NOW, () => call('/subscribe', { deviceId: ID, subscription, prefs: { app: 'perks', tz: 'America/Denver', picks: [pick()] } }))).s).toBe(200)
    const a = await at(NOW, () => tick(env, NOW, net)); expect(a.errors).toEqual([]); expect(a.perks!.notes).toEqual([{ title: 'Won: Jalen Green over 22.5 points', body: '25 already.', status: 201 }]); expect(sent.length).toBe(1)
    const b = await at(NOW + 6e4, () => tick(env, NOW + 6e4, net)); expect(b.perks!.notes).toEqual([]); expect(b.perks!.boxes).toEqual([]); expect(sent.length).toBe(1)
  })
  it('keeps trying if the phone company hiccups', async () => {
    await at(NOW, () => call('/subscribe', { deviceId: ID, subscription, prefs: { app: 'perks', picks: [pick()] } }))
    const bad = (async (u: any) => /push\.apple/.test(String(u)) ? new Response('later', { status: 503 }) : net(u)) as typeof fetch
    await at(NOW, () => tick(env, NOW, bad)); const b = await at(NOW + 6e4, () => tick(env, NOW + 6e4, net)); expect(b.perks!.notes.length).toBe(1)
  })
  it('a saved game gets lead changes in Perks, like a followed team', async () => {
    const games = [{ sport: 'nba', id: '401', start: START, away: 'LAL', home: 'UTAH' }]
    await at(NOW, () => call('/subscribe', { deviceId: ID, subscription, prefs: { app: 'perks', games } }))
    await at(NOW, () => tick(env, NOW, net)); ev.status.period = 4; ev.status.displayClock = '6:00'; ev.competitions[0].competitors[1].score = '99'
    const r = await at(NOW + 12e4, () => tick(env, NOW + 12e4, net)); expect(r.sent.map(x => x.title)).toEqual(['🔁 LAL takes the lead']); expect(sent.length).toBe(1)
  })
  it('the old site works the way it did', async () => {
    const games = [{ sport: 'nba', id: '401', start: START, away: 'LAL', home: 'UTAH' }]
    await at(NOW, () => call('/subscribe', { deviceId: ID, subscription, prefs: { games, picks: [pick()], tq: '20270101' } }, 'https://lilac-cipher-r42e.here.now'))
    expect(JSON.parse((await env.DB.prepare('SELECT prefs FROM devices').first<any>()).prefs).picks).toBeUndefined()
    await at(NOW, () => tick(env, NOW, net)); ev.status.period = 4; ev.status.displayClock = '6:00'; ev.competitions[0].competitors[1].score = '99'
    const r = await at(NOW + 12e4, () => tick(env, NOW + 12e4, net)); expect(r.perks).toBeUndefined(); expect(r.sent).toEqual([])
  })
  it('turns strangers away', async () => { expect((await call('/subscribe', { deviceId: ID, subscription }, 'https://evil.test')).s).toBe(403) })
})

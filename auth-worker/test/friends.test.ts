import { beforeEach, describe, expect, it } from 'vitest'
import worker, { type Env } from '../src/index'
import { memoryD1 } from './d1shim'

const ORIGIN = 'https://realsaustin.github.io'
let env: Env
async function call(method: string, path: string, body?: unknown, token?: string, origin = ORIGIN) {
  const r = await worker.fetch(new Request(`https://otb-auth.test${path}`, {
    method, headers: { Origin: origin, 'CF-Connecting-IP': '1.1.1.1', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined,
  }), env)
  return { status: r.status, body: await r.json() as any, headers: r.headers }
}
const join = async (handle: string) => (await call('POST', '/auth/signup', { email: `${handle}@example.com`, password: 'hunter22!', handle })).body.token as string
const pick = (k: string, o: object = {}) => ({ k, pid: '1', n: 'Jalen Green', tm: 'PHX', lg: 'nba', st: 'pts', line: 22.5, over: true, md: 'live', ...o })
beforeEach(() => { env = { DB: memoryD1(new URL('../schema.sql', import.meta.url).pathname), ALLOWED_ORIGINS: `https://lilac-cipher-r42e.here.now,${ORIGIN}`, APP_URL: `${ORIGIN}/`, PBKDF2_ITER: '1000' } })

describe('usernames', () => {
  it('signs up with one, keeps them unique and hides emails', async () => {
    const t = await join('austin')
    const me = (await call('GET', '/auth/me', undefined, t)).body.user
    expect(me.handle).toBe('austin'); expect(me.share).toBe(true)
    const dup = await call('POST', '/auth/signup', { email: 'x@example.com', password: 'hunter22!', handle: 'AUSTIN' })
    expect(dup.status).toBe(409); expect(dup.body.error).toBe('handle_taken')
    // the failed try must not leave an account behind
    expect((await call('POST', '/auth/login', { email: 'x@example.com', password: 'hunter22!' })).status).toBe(401)
    expect((await call('POST', '/auth/signup', { email: 'y@example.com', password: 'hunter22!', handle: 'admin' })).status).toBe(409)
    expect((await call('POST', '/auth/signup', { email: 'z@example.com', password: 'hunter22!', handle: 'no spaces' })).status).toBe(400)
  })
  it('lets an older account add and change one', async () => {
    const t = (await call('POST', '/auth/signup', { email: 'old@example.com', password: 'hunter22!' })).body.token
    expect((await call('GET', '/auth/me', undefined, t)).body.user.handle).toBe('')
    expect((await call('PUT', '/me/profile', { share: false }, t)).status).toBe(400)
    expect((await call('PUT', '/me/profile', { handle: '@Old_Head', share: false }, t)).body).toMatchObject({ handle: 'old_head', share: false })
    await join('taken1')
    expect((await call('PUT', '/me/profile', { handle: 'taken1' }, t)).status).toBe(409)
  })
})
describe('friends', () => {
  it('asks, accepts, shares picks, then unfriends', async () => {
    const a = await join('austin'), b = await join('bobby')
    await call('PUT', '/me/app', { state: { picks: [pick('p1', { res: 'W', v: 30 })] } }, b)
    expect((await call('POST', '/friends/request', { handle: 'nobody1' }, a)).status).toBe(404)
    expect((await call('POST', '/friends/request', { handle: 'austin' }, a)).status).toBe(404)
    expect((await call('POST', '/friends/request', { handle: '@Bobby' }, a)).body.status).toBe('sent')
    // nothing is shared before it is accepted
    let f = (await call('GET', '/friends', undefined, a)).body
    expect(f.friends).toEqual([]); expect(f.outgoing).toEqual([{ handle: 'bobby', name: '' }]); expect(JSON.stringify(f)).not.toContain('Jalen')
    // you cannot accept your own request
    expect((await call('POST', '/friends/respond', { handle: 'bobby', accept: true }, a)).status).toBe(404)
    expect((await call('GET', '/friends', undefined, b)).body.incoming[0].handle).toBe('austin')
    expect((await call('POST', '/friends/respond', { handle: 'austin', accept: true }, b)).status).toBe(200)
    f = (await call('GET', '/friends', undefined, a)).body
    expect(f.friends[0]).toMatchObject({ handle: 'bobby', share: true }); expect(f.friends[0].picks[0]).toMatchObject({ n: 'Jalen Green', res: 'W', v: 30 })
    expect(JSON.stringify(f)).not.toContain('@example.com')
    await call('PUT', '/me/profile', { share: false }, b)
    f = (await call('GET', '/friends', undefined, a)).body
    expect(f.friends[0]).toMatchObject({ share: false, picks: [] })
    await call('POST', '/friends/remove', { handle: 'austin' }, b)
    expect((await call('GET', '/friends', undefined, a)).body.friends).toEqual([])
  })
  it('two people asking each other become friends', async () => {
    const a = await join('austin'), b = await join('bobby')
    await call('POST', '/friends/request', { handle: 'bobby' }, a)
    expect((await call('POST', '/friends/request', { handle: 'austin' }, b)).body.status).toBe('friends')
  })
  it('block ends the friendship and stays quiet about it', async () => {
    const a = await join('austin'), b = await join('bobby')
    await call('POST', '/friends/request', { handle: 'bobby' }, a); await call('POST', '/friends/respond', { handle: 'austin', accept: true }, b)
    await call('POST', '/friends/block', { handle: 'austin' }, b)
    expect((await call('GET', '/friends', undefined, a)).body.friends).toEqual([])
    expect((await call('POST', '/friends/request', { handle: 'bobby' }, a)).body.status).toBe('sent')
    const f = (await call('GET', '/friends', undefined, b)).body
    expect(f.incoming).toEqual([]); expect(f.blocked).toEqual(['austin'])
    expect((await call('POST', '/friends/request', { handle: 'austin' }, b)).status).toBe(409)
    await call('POST', '/friends/unblock', { handle: 'austin' }, b)
    expect((await call('GET', '/friends', undefined, b)).body.blocked).toEqual([])
  })
})
describe('sync and safety', () => {
  it('keeps teams, saved games and picks, and drops junk', async () => {
    const t = await join('austin')
    expect((await call('GET', '/me/app', undefined, t)).body).toMatchObject({ v: 0, state: null })
    const r = await call('PUT', '/me/app', { state: { stars: [{ ab: 'UTAH', lg: 'nba', evil: 1 }, { ab: 'X', lg: 'zzz' }], saved: ['401910240', 'bad id!'], svt: { '401910240': 1798862630859, nope: 4 }, picks: [pick('a'), pick('a'), pick('b', { line: 'x' }), pick('c', { n: '<img src=x onerror=1>', extra: 'z' }), null], other: 5 } }, t)
    expect(r.body.v).toBe(1)
    const s = (await call('GET', '/me/app', undefined, t)).body.state
    expect(s.stars).toEqual([{ ab: 'UTAH', lg: 'nba' }]); expect(s.saved).toEqual(['401910240']); expect(s.svt).toEqual({ '401910240': 1798862630859 })
    expect(s.picks.map((p: any) => p.k)).toEqual(['a', 'c']); expect(JSON.stringify(s)).not.toMatch(/[<>]|extra|other/)
    expect((await call('PUT', '/me/app', { state: s }, t)).body.v).toBe(2)
  })
  it('needs a session and allows the new site only', async () => {
    for (const [m, p] of [['GET', '/friends'], ['GET', '/me/app'], ['PUT', '/me/profile'], ['POST', '/friends/request']]) expect((await call(m, p, m === 'GET' ? undefined : {})).status).toBe(401)
    expect((await call('GET', '/health')).headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    expect((await call('GET', '/health', undefined, undefined, 'https://evil.example')).headers.get('Access-Control-Allow-Origin')).toBe(null)
    expect((await call('GET', '/auth/config')).body.friends).toBe(true)
  })
  it('deleting an account clears everything and frees the username', async () => {
    const a = await join('austin'), b = await join('bobby')
    await call('POST', '/friends/request', { handle: 'bobby' }, a); await call('PUT', '/me/app', { state: { picks: [pick('a')] } }, a)
    await call('POST', '/friends/block', { handle: 'austin' }, b)
    expect((await call('DELETE', '/me', { confirm: 'DELETE' }, a)).status).toBe(200)
    expect((await call('GET', '/friends', undefined, b)).body).toMatchObject({ friends: [], incoming: [], blocked: [] })
    expect((await call('GET', '/auth/me', undefined, a)).status).toBe(401)
    expect(await join('austin')).toBeTruthy()
  })
  it('schema can run twice on a live database', async () => {
    const { readFileSync } = await import('node:fs'); const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(':memory:'), q = readFileSync(new URL('../schema.sql', import.meta.url).pathname, 'utf8'); db.exec(q); db.exec(q)
  })
})

describe('fan stuff', () => {
  const fan = { w: [{ g: '401', l: 'nba', a: 'BOS', h: 'UTAH', d: 1798900000000, s: [121, 107], evil: '<b>' }, { g: '401', l: 'nba', a: 'BOS', h: 'UTAH', d: 1 }, { g: '<x>', l: 'nba', a: 'A', h: 'B', d: 1 }], t: { 20270102: { d: [430, 5, '11111'], nba26: [900, 9, '11011'], bad: [1, 1, '11111'] }, nope: {} }, k: { abc: 1, 'a b': 1 }, b: { w1: 1798900000000, x: 'no' }, f: 2, p: 14, x: 420 }
  it('keeps clean fan data, and college teams keep their id', async () => {
    const a = await join('austin')
    await call('PUT', '/me/app', { state: { fan, stars: [{ ab: 'BYU', lg: 'cfb', id: '252', n: 'BYU' }, { ab: 'UTAH', lg: 'nba' }] } }, a)
    const s = (await call('GET', '/me/app', undefined, a)).body.state
    expect(s.stars).toEqual([{ ab: 'BYU', lg: 'cfb', id: '252', n: 'BYU' }, { ab: 'UTAH', lg: 'nba' }])
    expect(s.fan).toEqual({ w: [{ g: '401', l: 'nba', a: 'BOS', h: 'UTAH', d: 1798900000000, s: [121, 107] }], t: { 20270102: { d: [430, 5, '11111'], nba26: [500, 5, '11011'] } }, k: { abc: 1 }, b: { w1: 1798900000000 }, c: {}, m: {}, d: {}, y: null, s: {}, q: null, v: 0, z: 0, f: 2, p: 14, x: 420 })
  })
  it('shows friends the card, never the log, and nothing once sharing is off', async () => {
    const a = await join('austin'), b = await join('bobby')
    await call('PUT', '/me/app', { state: { fan } }, b)
    await call('POST', '/friends/request', { handle: 'bobby' }, a); await call('POST', '/friends/respond', { handle: 'austin', accept: true }, b)
    const f = (await call('GET', '/friends', undefined, a)).body.friends[0]
    expect(f.fan).toEqual({ x: 420, n: 1, b: ['w1'], t: { 20270102: { d: [430, 5, '11111'], nba26: [500, 5, '11011'] } }, r: [0, 0, 0, 0], s: {} })
    await call('PUT', '/me/profile', { share: false }, b)
    expect((await call('GET', '/friends', undefined, a)).body.friends[0].fan).toBeUndefined()
  })
})

describe('live calls and challenges', () => {
  it('counts votes, keeps the first answer, and shows friends only', async () => {
    const a = await join('austin'), b = await join('bobby'), c = await join('carla')
    expect((await call('POST', '/calls', { g: '401', q: 'ns3', o: 'h' })).status).toBe(401)
    for (const [t, o] of [[a, 'h'], [b, 'a'], [c, 'h'], [a, 'a']]) expect((await call('POST', '/calls', { g: '401', q: 'ns3', o }, t)).status).toBe(200)
    expect((await call('GET', '/calls?g=401', undefined, a)).body).toMatchObject({ votes: { ns3: { h: 2, a: 1 } }, friends: [] })
    await call('POST', '/friends/request', { handle: 'bobby' }, a); await call('POST', '/friends/respond', { handle: 'austin', accept: true }, b)
    expect((await call('GET', '/calls?g=401', undefined, a)).body.friends).toEqual([{ q: 'ns3', o: 'a', h: 'bobby' }])
    await call('PUT', '/me/profile', { share: false }, b)
    expect((await call('GET', '/calls?g=401', undefined, a)).body.friends).toEqual([])
    for (const x of [{ g: '4;1', q: 'ns3', o: 'h' }, { g: '401', q: '<b>', o: 'h' }, { g: '401', q: 'ns3', o: '' }, {}]) expect((await call('POST', '/calls', x, a)).status).toBe(400)
    expect((await call('GET', '/calls?g=%27', undefined, a)).status).toBe(400)
    expect((await call('DELETE', '/me', { confirm: 'DELETE' }, c)).status).toBe(200)
    expect((await call('GET', '/calls?g=401', undefined, a)).body.votes).toEqual({ ns3: { h: 1, a: 1 } })
  })
  it('syncs calls and challenges, and drops junk', async () => {
    const a = await join('austin')
    await call('PUT', '/me/app', { state: { fan: { c: { 'nba.401.ns3': ['h', 1, 1798900000000], 'nba.401.qw2': ['a', null, 1798900000000], 'nba.401.x': ['<b>', 1, 1], 'mlb.1.x': ['h', 1, 1] }, m: { 20270102: { who: 1, play: 1, '<b>': 1 }, bad: { who: 1 } }, z: 20270102 } } }, a)
    expect((await call('GET', '/me/app', undefined, a)).body.state.fan).toMatchObject({ c: { 'nba.401.ns3': ['h', 1, 1798900000000], 'nba.401.qw2': ['a', null, 1798900000000] }, m: { 20270102: { who: 1, play: 1 } }, z: 20270102 })
  })
  it('keeps the perks balance and shows friends the total only', async () => {
    const a = await join('austin'), b = await join('bobby')
    const fan = { c: { 'nba.401.ot3_57': ['o', 1, 1798900000000, 100, 1.9, 'Total points in the 3rd quarter: Over 57.5'], 'nba.401.du': ['a', 0, 1798900000000, 9e9, 99, '<b>x'] }, d: { 20270102: 100, 20270103: 9999, x: 5 }, y: [-240.5, 1798000000000, 90, 4, 6], v: 1390 }
    await call('PUT', '/me/app', { state: { fan } }, b)
    expect((await call('GET', '/me/app', undefined, b)).body.state.fan).toMatchObject({ c: { 'nba.401.ot3_57': fan.c['nba.401.ot3_57'], 'nba.401.du': ['a', 0, 1798900000000, 500, 12, 'bx'] }, d: { 20270102: 100, 20270103: 350 }, y: fan.y, v: 1390 })
    await call('POST', '/friends/request', { handle: 'bobby' }, a); await call('POST', '/friends/respond', { handle: 'austin', accept: true }, b)
    const f = (await call('GET', '/friends', undefined, a)).body.friends[0]
    expect(f.fan.v).toBe(1390); expect(f.fan.c).toBeUndefined()
  })
})

describe('bets, photos and teams', () => {
  const leg = (o: object = {}) => ({ kd: 'sp', lg: 'nba', gid: '401', sd: 1, line: -3.5, od: 1.909, n: 'Cavaliers', tm: 'CLE', ti: '5', op: 'OKC', d: 1798900000000, ...o })
  const befriend = async (a: string, b: string) => { await call('POST', '/friends/request', { handle: 'bobby' }, a); await call('POST', '/friends/respond', { handle: 'austin', accept: true }, b) }
  it('keeps bets, and friends never see a real money one', async () => {
    const a = await join('austin'), b = await join('bobby')
    const s = { x1: { t: 1798900000000, md: 'p', st: 50, od: 3.6, L: [leg(), leg({ kd: 'pp', pid: '9', st: 'pts', over: true, n: 'Jalen Green', line: 22.5, sd: undefined, res: 'W', evil: 1 })], r: null }, x2: { t: 1798900000001, md: 'r', st: 20.5, od: 7.5, bk: 'FD', co: 35, L: [leg(), { kd: 'tx', n: 'UFC <b>Jones' }], r: 1, mr: 1 }, 'bad id': { t: 1, md: 'p', st: 1, od: 2, L: [leg()], r: null }, x3: { t: 1, md: 'p', st: 9e9, od: 9e9, L: [], r: 1 } }
    await call('PUT', '/me/app', { state: { fan: { s, q: [1, 2, 3, 4, 5, 6, 7], me: { t: 'nba|UTAH' } }, picks: [pick('a', { b: 'x1' }), pick('p', { b: 'x2', pv: 1 })], stars: [{ ab: 'UTAH', lg: 'nba' }] } }, b)
    const f0 = (await call('GET', '/me/app', undefined, b)).body.state
    expect(Object.keys(f0.fan.s)).toEqual(['x1', 'x2']); expect(f0.fan.s.x2).toMatchObject({ st: 20.5, od: 7.5, bk: 'FD', co: 35, r: 1, mr: 1 }); expect(f0.fan.s.x2.L[1].n).toBe('UFC bJones'); expect(f0.fan.s.x1.L[1].evil).toBeUndefined(); expect(f0.fan.q).toEqual([1, 2, 3, 4, 5, 6, 7]); expect(f0.picks.length).toBe(2)
    await befriend(a, b); const f = (await call('GET', '/friends', undefined, a)).body.friends[0]
    expect(Object.keys(f.fan.s)).toEqual(['x1']); expect(f.picks.map((p: any) => p.k)).toEqual(['a']); expect(f.teams).toEqual([{ ab: 'UTAH', lg: 'nba' }]); expect(f.fan.me).toEqual({ t: 'nba|UTAH' }); expect(f.fan.r).toEqual([0, 0, 0, 0]); expect(JSON.stringify(f).includes('UFC')).toBe(false)
  })
  it('photos go to friends only, and nothing but a jpeg gets in', async () => {
    const a = await join('austin'), b = await join('bobby'), d = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
    for (const x of ['data:image/svg+xml;base64,PHN2Zz4=', 'data:image/jpeg;base64,PHN2Zz4=', 'https://x.test/a.jpg', 5, d + '"onerror=']) expect((await call('PUT', '/me/pic', { d: x }, b)).status).toBe(400)
    const v = (await call('PUT', '/me/pic', { d }, b)).body.v; expect(v > 0).toBe(true)
    expect((await call('GET', '/pics?h=bobby', undefined, b)).body.pics).toEqual({ bobby: [v, d] })
    expect((await call('GET', '/pics?h=bobby', undefined, a)).body.pics).toEqual({})
    await call('POST', '/friends/request', { handle: 'bobby' }, a); expect((await call('GET', '/pics?h=bobby', undefined, a)).body.pics).toEqual({})
    await call('POST', '/friends/respond', { handle: 'austin', accept: true }, b)
    expect((await call('GET', '/friends', undefined, a)).body.friends[0].pic).toBe(v); expect((await call('GET', '/pics?h=bobby,nobody', undefined, a)).body.pics).toEqual({ bobby: [v, d] })
    await call('PUT', '/me/pic', { d: '' }, b); expect((await call('GET', '/pics?h=bobby', undefined, a)).body.pics).toEqual({})
    await call('PUT', '/me/pic', { d }, b); expect((await call('DELETE', '/me', { confirm: 'DELETE' }, b)).status).toBe(200)
  })
})

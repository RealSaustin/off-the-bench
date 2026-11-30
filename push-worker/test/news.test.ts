import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { injuryChanges, isBreaking, newsItem, parseInjuries, parseNews, planNews, seedInjuries, NEWS, NEWS_RATE, type NewsItem } from '../src/news'
import { cleanPrefs } from '../src/prefs'
import { DEFAULT_PREFS } from '../src/alerts'
import { tick, type Env } from '../src/index'
import { b64u } from '../src/webpush'

// Real ESPN captures, Nov 22 2026 about 1:00 PM PST (article images dropped to keep them small)
const fx = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url).pathname, 'utf8'))
const NOW = Date.parse('2026-11-22T21:02:00Z')
/** Each item judged an hour after ESPN published it (the age limit has its own test) */
const headlines = (f: string, team: string) => parseNews(fx(f)).filter(a => isBreaking(a, team, a.published + 3600e3)).map(a => a.headline)

describe('team news filter (real ESPN feeds)', () => {
  it('NFL: Bucs feed keeps the Mayfield report, drops highlights, arrivals, uniforms and betting', () => {
    expect(headlines('news-nfl-team-27', '27')).toEqual(["Sources: Bucs' Baker Mayfield has plantar fasciitis, determined to keep playing"])
  })
  it('NFL league feed: ejection, IR moves, injuries, police; not milestones or quotes', () => {
    expect(headlines('news-nfl-league', '23')).toEqual(['Steelers WR DK Metcalf ejected from game against Eagles', 'Steelers activate WR Roman Wilson off IR for Eagles game'])
    expect(headlines('news-nfl-league', '11')).toHaveLength(2) // Daniel Jones signing report, Alec Pierce shut down
    expect(headlines('news-nfl-league', '12')).toEqual([]) // Kelce passes Gronk (milestone), recap, media
    expect(headlines('news-nfl-league', '13')).toEqual([]) // Mark Davis unhappy with a movie
  })
  it('CFB: coaching moves and extensions; no AP poll (54 teams), CFP odds or clinch stories', () => {
    expect(headlines('news-cfb-league', '2628')).toEqual(['TCU fires coach Sonny Dykes; expected to be owed more than $20M, per sources'])
    expect(headlines('news-cfb-league', '154')).toEqual(['Wake Forest rewards DC Scottie Hazelton with contract extension'])
    expect(headlines('news-cfb-league', '254')).toEqual([]) // 'Utah extends longest active winning streak'
    expect(headlines('news-cfb-team-252', '252')).toEqual([])
  })
  it('NBA: injury and lineup news; no 50-point games or fantasy', () => {
    expect(headlines('news-nba-league', '4')).toContain('Bulls G Norman Powell sidelined by mild hamstring injury')
    expect(headlines('news-nba-league', '20')).toEqual(["76ers' Jaylen Brown, Dean Wade out, Tyrese Maxey starting vs. Bucks"])
    expect(headlines('news-nba-league', '24')).toEqual([])
    expect(headlines('news-nba-team-26', '26')).toEqual([]) // Jazz: recap, preview, highlights, NBA Cup explainer
  })
  it('CBB: eligibility ruling counts; power rankings, recaps, previews and bracketology do not', () => {
    const godfrey = parseNews(fx('news-cbb-team-12')).find(a => /Godfrey/.test(a.headline))!
    expect(isBreaking(godfrey, '12', godfrey.published + 3600e3)).toBe(true)
    expect(headlines('news-cbb-team-252', '252')).toEqual([])
  })
  it('old items never alert (more than 6 hours since ESPN published)', () => {
    const may = parseNews(fx('news-nfl-team-27')).find(a => /Mayfield/.test(a.headline))!
    expect(isBreaking(may, '27', may.published + NEWS.maxAgeMs - 1)).toBe(true)
    expect(isBreaking(may, '27', may.published + NEWS.maxAgeMs + 1)).toBe(false)
  })
  it('notification text is ESPN verbatim: headline in the title, description in the body, the ESPN link', () => {
    const may = parseNews(fx('news-nfl-team-27')).find(a => /Mayfield/.test(a.headline))!
    const n = newsItem(may, 'TB')
    expect(n.title).toBe(`📰 TB · ${may.headline}`)
    expect(n.body).toBe(fx('news-nfl-team-27').articles.find((a: any) => a.headline === may.headline).description)
    expect(n.link).toMatch(/^https:\/\/www\.espn\.com\/nfl\/story\/_\/id\/50550285\//)
  })
})


describe('injury changes (real ESPN injury lists)', () => {
  const tb = parseInjuries(fx('inj-nfl-team-27'))
  it('keeps the newest entry per player and reads ruled-out, IR and inactive', () => {
    const by = (n: string) => tb.find(p => p.name === n)!
    expect(by('Benjamin Morrison')).toMatchObject({ pos: 'CB', eff: 'Ruled out', rank: 2 })
    expect(by('Josh Hayes')).toMatchObject({ eff: 'Injured Reserve', rank: 3 })
    expect(by('Antoine Winfield Jr.')).toMatchObject({ eff: 'Inactive', rank: 0 }) // game-day inactive list
    expect(by('Baker Mayfield')).toMatchObject({ rank: 0 })
  })
  it('seeded list: nothing alerts; a change to Out alerts once with ESPN comment verbatim', () => {
    const memo = seedInjuries(tb)
    expect(injuryChanges(tb, memo, NOW, 'TB').items).toEqual([])
    const before = { ...memo, '4816107': 0 } // Morrison was questionable at the previous check
    const r = injuryChanges(tb, before, NOW, 'TB')
    expect(r.items.map(i => i.title)).toEqual(['🚑 TB · Benjamin Morrison (CB): Ruled out'])
    expect(r.items[0].body).toBe(fx('inj-nfl-team-27').injuries[0].shortComment)
    expect(injuryChanges(tb, r.memo, NOW + 600e3, 'TB').items).toEqual([])
  })
  it('NBA Out and day-to-day; CFB stale 2020 entries; CBB empty list', () => {
    const bulls = parseInjuries(fx('inj-nba-team-4'))
    const r = injuryChanges(bulls, {}, NOW, 'CHI') // a check where none of them were listed before
    expect(r.items.map(i => i.title)).toEqual(expect.arrayContaining(['🚑 CHI · Nic Claxton (C): Out']))
    expect(r.items.some(i => /Jalen Smith|Patrick Williams/.test(i.title))).toBe(false) // day-to-day: no alert
    expect(r.items.some(i => /Caleb Wilson/.test(i.title))).toBe(false) // listed Nov 12: too old
    expect(injuryChanges(parseInjuries(fx('inj-cfb-team-57')), {}, NOW, 'FLA').items).toEqual([])
    expect(parseInjuries(fx('inj-cbb-team-252'))).toEqual([])
  })
})

describe('news rate limit and merge', () => {
  const item = (id: string, at = NOW - 60e3, kind: NewsItem['kind'] = 'news'): NewsItem => ({ id, kind, at, title: `📰 TB · Headline ${id}`, body: `Body ${id}.`, link: 'https://www.espn.com/x' })
  it('merges a burst into one note, news first', () => {
    const p = planNews([item('i1', NOW - 30e3, 'injury'), item('a'), item('b', NOW - 120e3)], { sent: [], times: [] }, NOW, false)
    expect(p.note!.title).toBe('📰 TB · Headline a')
    expect(p.note!.body).toBe('Body a. +2 more: Headline b · Headline i1')
    expect(p.mark.sort()).toEqual(['a', 'b', 'i1'])
  })
  it('never repeats, holds inside the 30 min gap, caps at 3 a day, holds through quiet hours', () => {
    expect(planNews([item('a')], { sent: ['a'], times: [] }, NOW, false).note).toBeNull()
    const gap = planNews([item('c')], { sent: [], times: [NOW - 10 * 60e3] }, NOW, false)
    expect(gap).toEqual({ note: null, mark: [] }) // kept pending, merged into the next note
    expect(planNews([item('c')], { sent: [], times: [NOW - 31 * 60e3] }, NOW, false).note).not.toBeNull()
    const cap = planNews([item('d')], { sent: [], times: [NOW - 5e6, NOW - 4e6, NOW - 3e6] }, NOW, false)
    expect(cap).toEqual({ note: null, mark: ['d'] }) // dropped, not sent late
    expect(planNews([item('e')], { sent: [], times: [] }, NOW, true)).toEqual({ note: null, mark: [] })
    expect(planNews([item('f', NOW - NEWS_RATE.keepMs - 1)], { sent: [], times: [] }, NOW, false).note).toBeNull()
  })
  it('prefs: news defaults on; older prefs without it stay on; off is kept', () => {
    expect(DEFAULT_PREFS.alerts.news).toBe(true)
    expect(cleanPrefs({ alerts: { start: true, score: 'all', big: true, final: true } }).alerts.news).toBe(true)
    expect(cleanPrefs({ alerts: { news: false } }).alerts.news).toBe(false)
  })
})

// ---- the cron end to end on a SQLite stand-in for D1 ----
function fakeD1() {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url).pathname, 'utf8'))
  const stmt = (sql: string, args: any[] = []): any => ({
    bind: (...a: any[]) => stmt(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } } },
  })
  return { db, d1: { prepare: (sql: string) => stmt(sql), batch: async (l: any[]) => { for (const s of l) await s.run() } } as any }
}
async function keys() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair
  const vapidPub = b64u.enc(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey) as ArrayBuffer))
  const d = (await crypto.subtle.exportKey('jwk', kp.privateKey) as JsonWebKey).d!
  const ua = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair
  const p256dh = b64u.enc(new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey) as ArrayBuffer))
  return { vapidPub, d, p256dh, auth: b64u.enc(crypto.getRandomValues(new Uint8Array(16))) }
}
async function setup(prefs: any) {
  const { db, d1 } = fakeD1()
  const k = await keys()
  const env: Env = { DB: d1, VAPID_PUBLIC: k.vapidPub, VAPID_PRIVATE: k.d, VAPID_SUBJECT: 'https://lilac-cipher-r42e.here.now', ALLOWED_ORIGINS: '' }
  db.prepare('INSERT INTO devices (id, endpoint, p256dh, auth, prefs, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, 0)')
    .run('11111111-1111-4111-8111-111111111111', 'https://fcm.googleapis.com/fcm/send/test', k.p256dh, k.auth, JSON.stringify(cleanPrefs(prefs)))
  return { db, env }
}
const feedWithout = (id: string) => { const f = fx('news-nfl-team-27'); f.articles = f.articles.filter((a: any) => String(a.id) !== id); return f }
function fetcherFor(news: () => any, inj: () => any, log: string[]) {
  return (async (u: string, init?: any) => {
    log.push(u)
    if (u.startsWith('https://fcm.googleapis.com/')) return new Response('', { status: 201 })
    if (/\/news\?team=27$/.test(u)) return Response.json(news())
    if (/\/injuries\?team=27$/.test(u)) return Response.json(inj())
    if (/\/schedule$/.test(u)) return Response.json({ events: [] })
    return new Response('nope', { status: 404 })
  }) as unknown as typeof fetch
}
const TB = { alerts: { start: true, score: 'all', big: true, final: true }, tz: 'America/Los_Angeles', teams: [{ sport: 'nfl', id: '27', abbr: 'TB' }], games: [] }

describe('news cron (fake D1, real ESPN feeds)', () => {
  it('first check seeds silently; a new item alerts once; the next check is quiet', async () => {
    const { db, env } = await setup(TB)
    const log: string[] = []
    let feed = feedWithout('50550285') // before ESPN posted the Mayfield report
    const f = fetcherFor(() => feed, () => fx('inj-nfl-team-27'), log)
    const t0 = NOW - 20 * 60e3
    const r1 = await tick(env, t0, f)
    expect(r1.news).toMatchObject({ team: 'nfl:27', seeded: true, items: [], sent: 0 })
    expect(r1.sent).toEqual([])
    const r2 = await tick(env, t0 + 60e3, f) // too soon: no news fetch
    expect(r2.news).toBeUndefined()
    feed = fx('news-nfl-team-27')
    const r3 = await tick(env, t0 + 10 * 60e3, f)
    expect(r3.news).toMatchObject({ fresh: 1, sent: 1 })
    expect(r3.sent).toEqual([expect.objectContaining({ game: 'news:nfl:27', title: "📰 TB · Sources: Bucs' Baker Mayfield has plantar fasciitis, determined to keep playing", status: 201 })])
    const r4 = await tick(env, t0 + 20 * 60e3, f)
    expect(r4.sent).toEqual([])
    expect(log.filter(u => /news\?team=27/.test(u))).toHaveLength(3)
    const row = db.prepare("SELECT sent, times FROM news_log WHERE team_key = 'nfl:27'").get() as any
    expect(JSON.parse(row.sent)).toContain('n50550285')
    expect(JSON.parse(row.times)).toHaveLength(1)
  })
  it('a breaking item already in the feed at the first check is never sent (no backfill)', async () => {
    const { env } = await setup(TB)
    const f = fetcherFor(() => fx('news-nfl-team-27'), () => fx('inj-nfl-team-27'), [])
    expect((await tick(env, NOW, f)).sent).toEqual([])
    expect((await tick(env, NOW + 10 * 60e3, f)).sent).toEqual([])
  })
  it('toggle off: the team is not even fetched', async () => {
    const { env } = await setup({ ...TB, alerts: { ...TB.alerts, news: false } })
    const log: string[] = []
    const f = fetcherFor(() => fx('news-nfl-team-27'), () => fx('inj-nfl-team-27'), log)
    await tick(env, NOW, f); await tick(env, NOW + 10 * 60e3, f)
    expect(log.some(u => /news|injuries/.test(u))).toBe(false)
  })
  it('quiet hours hold the note and it goes out after', async () => {
    const quietNow = { ...TB, quiet: { on: true, from: '12:00', to: '13:05' } } // 12:42 PM PST is inside
    const { env } = await setup(quietNow)
    let feed = feedWithout('50550285')
    const f = fetcherFor(() => feed, () => fx('inj-nfl-team-27'), [])
    const t0 = NOW - 20 * 60e3
    await tick(env, t0, f)
    feed = fx('news-nfl-team-27')
    expect((await tick(env, t0 + 10 * 60e3, f)).sent).toEqual([])
    expect((await tick(env, t0 + 30 * 60e3, f)).sent.map(s => s.title)).toEqual(["📰 TB · Sources: Bucs' Baker Mayfield has plantar fasciitis, determined to keep playing"])
  })
})

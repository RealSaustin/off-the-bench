import { describe, expect, it } from 'vitest'
import fixture from './__fixtures__/xsearch-nfl-tb-det-20261122.json'
import { ago, gamePosts, mixAuthors, gamesForLeaguePost, LIMITS, mergeStore, pickForGame, planCalls, readSearch, teamKeyword, textParts, EMPTY_STORE, type Handles, type PlanGame, type XPost } from './xposts'

const teamOf = { lions: 'nfl:8', buccaneers: 'nfl:27' }
const all = readSearch(fixture, ['Lions', 'Buccaneers', 'NFL'], teamOf)

describe('readSearch (real search_posts_all answer, Bucs at Lions 2026-11-22)', () => {
  it('keeps every post from the asked accounts, verbatim, with x.com links', () => {
    expect(all).toHaveLength(fixture.data.length)
    for (const p of all) {
      const raw = fixture.data.find(d => d.id === p.id)!
      expect(p.text).toBe(raw.text)
      expect(p.at).toBe(raw.created_at)
      expect(p.url).toBe(`https://x.com/${p.handle}/status/${p.id}`)
    }
  })
  it('drops authors the call did not ask for', () => {
    const lionsOnly = readSearch(fixture, ['lions'], teamOf)
    expect(lionsOnly.length).toBeGreaterThan(0)
    expect(lionsOnly.every(p => p.handle === 'Lions' && p.team === 'nfl:8')).toBe(true)
    expect(all.filter(p => p.handle === 'NFL').every(p => p.team === undefined)).toBe(true)
  })
  it('flags media from the attachments', () => {
    const kerb = all.find(p => p.text.startsWith('Kerb out here'))!
    expect(kerb.media).toBe('video')
    expect(all.find(p => p.text === '#VictoryFormation')!.media).toBeNull()
    expect(all.some(p => p.media === 'photo')).toBe(true)
  })
  it('handles an empty answer', () => {
    expect(readSearch({ meta: { result_count: 0 } }, ['Lions'], teamOf)).toEqual([])
  })
})

describe('textParts', () => {
  it('drops only the trailing media link and links handles, tags and urls', () => {
    const kerb = all.find(p => p.text.startsWith('Kerb out here'))!
    expect(textParts(kerb).map(s => s.t).join('')).toBe('Kerb out here')
    const p = { text: 'FINAL: The @Lions win #OnePride https://t.co/abc https://t.co/xyz', media: 'photo' as const }
    const parts = textParts(p)
    expect(parts.map(s => s.t).join('')).toBe('FINAL: The @Lions win #OnePride https://t.co/abc')
    expect(parts.find(s => s.t === '@Lions')!.href).toBe('https://x.com/Lions')
    expect(parts.find(s => s.t === '#OnePride')!.href).toBe('https://x.com/hashtag/OnePride')
    expect(textParts({ text: 'read https://t.co/abc', media: null }).map(s => s.t).join('')).toBe('read https://t.co/abc')
  })
  it('ago', () => {
    const now = Date.parse('2026-11-22T23:00:00Z')
    expect(ago('2026-11-22T22:58:00Z', now)).toBe('2m')
    expect(ago('2026-11-22T20:00:00Z', now)).toBe('3h')
  })
})

describe('picking and merging', () => {
  it('balances both teams and caps the game', () => {
    const picked = pickForGame(all, ['nfl:27', 'nfl:8'])
    expect(picked.length).toBeLessThanOrEqual(LIMITS.perGame)
    expect(picked.some(p => p.team === 'nfl:27')).toBe(true)
    expect(picked.some(p => !p.team)).toBe(true)
    expect([...picked].sort((a, b) => b.at.localeCompare(a.at))).toEqual(picked)
  })
  it('display order lets accounts take turns', () => {
    const m = mixAuthors(pickForGame(all, ['nfl:27', 'nfl:8']))
    expect(new Set(m.slice(0, 3).map(p => p.handle)).size).toBe(3)
  })
  it('replaces refreshed games, keeps the rest for keepDays and drops stale posts', () => {
    const now = Date.parse('2026-11-23T00:00:00Z')
    const old: XPost = { id: '1', url: 'https://x.com/a/status/1', handle: 'a', text: 'old', at: '2026-11-10T00:00:00Z', media: null }
    const kept: XPost = { ...old, id: '2', text: 'kept', at: '2026-11-21T00:00:00Z' }
    const prev = { ...EMPTY_STORE, posts: { 1: old, 2: kept }, games: { 'nfl:1': ['1'], 'nfl:2': ['2'], 'nfl:3': ['2'] } }
    const s = mergeStore(prev, { games: { 'nfl:3': all.slice(0, 3) }, teams: {} }, now)
    expect(s.games['nfl:1']).toBeUndefined()
    expect(s.games['nfl:2']).toEqual(['2'])
    expect(s.games['nfl:3']).toEqual(all.slice(0, 3).map(p => p.id))
    expect(s.posts['1']).toBeUndefined()
    expect(gamePosts(s, 'nfl', '3').map(p => p.text)).toEqual(all.slice(0, 3).map(p => p.text))
  })
})

describe('planning', () => {
  const h: Handles = {
    teams: { nfl: { 8: { handle: 'Lions', abbr: 'DET', name: 'Detroit Lions', short: 'Lions' }, 27: { handle: 'Buccaneers', abbr: 'TB', name: 'Tampa Bay Buccaneers', short: 'Buccaneers' } }, nba: {}, cfb: {}, cbb: {} } as any,
    league: { nfl: ['NFL'], nba: ['NBA'], cfb: ['CFBPlayoff'], cbb: ['MarchMadnessMBB'] }, insiders: { nfl: ['AdamSchefter'], nba: [], cfb: [], cbb: [] },
  }
  const g: PlanGame = { key: 'nfl:401873072', sport: 'nfl', id: '401873072', start: '2026-11-22T18:00:00Z', state: 'post', label: 'TB @ DET', teams: [{ key: 'nfl:27', handle: 'Buccaneers', kw: 'Buccaneers' }, { key: 'nfl:8', handle: 'Lions', kw: 'Lions' }] }
  const now = Date.parse('2026-11-22T23:16:00Z')
  it('one league call per sport and one per team account, within the budget', () => {
    const { calls } = planCalls([g], h, now, 80)
    expect(calls.map(c => c.query)).toEqual(['(from:NFL OR from:AdamSchefter) (Buccaneers OR Lions) -is:retweet -is:reply', 'from:Buccaneers -is:retweet -is:reply', 'from:Lions -is:retweet -is:reply'])
    expect(calls[1].start_time).toBe('2026-11-22T15:00:00Z')
    expect(calls[1].end_time).toBe('2026-11-22T23:15:00Z')
    const small = planCalls([g], h, now, 2)
    expect(small.calls).toHaveLength(2)
    expect(small.skipped).toEqual(['nfl:401873072 Lions'])
  })
  it('keywords: nickname for pro, school for college', () => {
    expect(teamKeyword('nfl', 'Detroit Lions', 'Lions')).toBe('Lions')
    expect(teamKeyword('cfb', 'Ohio State Buckeyes', 'Buckeyes')).toBe('"Ohio State"')
    expect(teamKeyword('cbb', 'BYU Cougars', 'Cougars')).toBe('BYU')
  })
  it('maps league posts to the game they name', () => {
    const nfl = all.find(p => p.handle === 'NFL' && p.text.includes('@Lions'))!
    expect(gamesForLeaguePost(nfl, [g])).toEqual([g.key])
    expect(gamesForLeaguePost({ ...nfl, at: '2026-11-25T00:00:00Z' }, [g])).toEqual([])
  })
})

import media from './__fixtures__/xsearch-nfl-det-media-20261122.json'
import { bestMp4, mediaItem } from './xposts'
describe('native media (real answer with media.fields variants, Lions 2026-11-22)', () => {
  const posts = readSearch(media, ['Lions'], teamOf)
  it('keeps X URLs only: one mp4 at or under 720p plus the poster for clips, pbs photos', () => {
    const kerb = posts.find(p => p.text.startsWith('Kerb out here'))!
    expect(kerb.m).toEqual([{ kind: 'video', src: 'https://video.twimg.com/amplify_video/2124626272441569280/vid/avc1/720x1280/E-_BZxVaA4mxUhAO.mp4', poster: 'https://pbs.twimg.com/amplify_video_thumb/2124626272441569280/img/wBJrp73pO6-6Qro_.jpg', w: expect.any(Number), h: 1920, ms: 10880 }])
    const clark = posts.find(p => p.text.startsWith('Captain Clark'))!
    expect(clark.m).toEqual([{ kind: 'photo', src: 'https://pbs.twimg.com/media/HXwt2jSXwAA_F-l.jpg', w: 1080, h: 1350 }])
    for (const p of posts) for (const m of p.m ?? []) expect(m.src).toMatch(/^https:\/\/(video|pbs)\.twimg\.com\//)
    expect(posts.filter(p => p.media).every(p => p.m?.length)).toBe(true)
    expect(posts.filter(p => !p.media).every(p => !p.m)).toBe(true)
  })
  it('picks 720p (landscape or portrait), else a capped bit rate, and nothing without an mp4', () => {
    const v = (u: string, b = 0) => ({ content_type: 'video/mp4', url: `https://video.twimg.com/x/${u}.mp4`, bit_rate: b })
    expect(bestMp4([v('vid/1920x1080/a'), v('vid/1280x720/b'), v('vid/640x360/c'), { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/p.m3u8' }])).toContain('1280x720')
    expect(bestMp4([v('a', 10_000_000), v('b', 2_176_000), v('c', 632_000)])).toContain('/b.mp4')
    expect(bestMp4([{ content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/p.m3u8' }])).toBeUndefined()
    expect(bestMp4([{ content_type: 'video/mp4', url: 'https://evil.example/a.mp4' }])).toBeUndefined()
    expect(mediaItem({ type: 'photo' })).toBeUndefined()
    expect(mediaItem({ type: 'animated_gif', variants: [v('g', 0)], preview_image_url: 'https://pbs.twimg.com/tweet_video_thumb/g.jpg' })).toMatchObject({ kind: 'gif' })
  })
})

import { avatarUrl } from './xposts'
describe('authors (real includes.users)', () => {
  it('keeps the display name, the blue check and the profile picture at the bigger size', () => {
    const lions = all.find(p => p.handle === 'Lions')!
    expect(lions.au).toEqual({ name: 'Detroit Lions', img: 'https://pbs.twimg.com/profile_images/2123059463183552512/trJ0qtt2_bigger.jpg', v: true })
    expect(all.every(p => p.au?.img?.startsWith('https://pbs.twimg.com/profile_images/'))).toBe(true)
  })
  it('only pbs.twimg.com profile images, any size suffix', () => {
    expect(avatarUrl('https://pbs.twimg.com/profile_images/1/a_normal.png')).toBe('https://pbs.twimg.com/profile_images/1/a_bigger.png')
    expect(avatarUrl('https://pbs.twimg.com/profile_images/1/a_400x400.jpg')).toBe('https://pbs.twimg.com/profile_images/1/a_bigger.jpg')
    expect(avatarUrl('https://evil.example/profile_images/a_normal.png')).toBeUndefined()
    expect(readSearch({ data: [{ id: '1', author_id: '9', text: 'x' }], includes: { users: [{ id: '9', username: 'Lions' }] } }, ['Lions'], teamOf)[0].au).toBeUndefined()
  })
})

import fans from './__fixtures__/xsearch-fans-mia-buf-20261122.json'
import { FAN, fanBlocked, fanQuery, planFans, readFans } from './xposts'
describe('fan reactions (real relevancy search, Dolphins vs Bills 2026-11-22)', () => {
  const why: Record<string, number> = {}
  const got = readFans(fans, ['MiamiDolphins', 'BuffaloBills', 'NFL', 'AdamSchefter', 'RapSheet'], why)
  it('keeps only well-liked posts, verbatim, marked fan, best first, at most perGame', () => {
    expect(got.length).toBeGreaterThan(0)
    expect(got.length).toBeLessThanOrEqual(FAN.perGame)
    const likes = (id: string) => fans.data.find((d: any) => d.id === id)!.public_metrics.like_count
    for (const p of got) { expect(p.kind).toBe('fan'); expect(p.text).toBe(fans.data.find((d: any) => d.id === p.id)!.text); expect(likes(p.id)).toBeGreaterThanOrEqual(FAN.minLikes); expect(p.team).toBeUndefined() }
    expect(got.map(p => likes(p.id))).toEqual([...got.map(p => likes(p.id))].sort((a, b) => b - a))
  })
  it('drops possibly_sensitive posts and never keeps an excluded account', () => {
    expect(why.sensitive).toBe(1)
    const sensitive = fans.data.filter((d: any) => d.possibly_sensitive).map((d: any) => d.id)
    expect(got.some(p => sensitive.includes(p.id))).toBe(false)
    expect(readFans(fans, fans.includes.users.map((u: any) => u.username))).toEqual([])
  })
  it('word list: slurs and sexual content out, ordinary swearing stays, promo spam out', () => {
    expect(fanBlocked('what a fucking game, holy shit')).toBeUndefined()
    expect(fanBlocked('those refs are retarded')).toBe('words')
    expect(fanBlocked('check my onlyfans')).toBe('words')
    expect(fanBlocked('Gamecocks win!')).toBeUndefined()
    expect(fanBlocked('Use code BILLS for bonus bets')).toBe('promo')
    expect(fanBlocked('great game', ['https://sportsbook.draftkings.com/x'])).toBe('promo link')
    expect(fanBlocked('#a #b #c #d #e')).toBe('hashtags')
  })
  it('one fan search per game, favored teams first, capped', () => {
    const h: any = { league: { nfl: ['NFL'] }, insiders: { nfl: ['AdamSchefter'] } }
    const g = (id: string, keys: string[], start: string): any => ({ key: `nfl:${id}`, sport: 'nfl', id, start, state: 'post', label: '', teams: keys.map(k => ({ key: k, handle: k === 'nfl:27' ? 'Buccaneers' : 'Lions', kw: k === 'nfl:27' ? 'Buccaneers' : 'Lions' })) })
    const tags: any = { nfl: { 27: ['Bucs', '#GoBucs'], 8: ['#OnePride'] } }
    expect(fanQuery(g('1', ['nfl:27', 'nfl:8'], '2026-11-22T18:00:00Z'), h, tags)).toBe('(Buccaneers OR Bucs OR #GoBucs OR Lions OR #OnePride) -from:Buccaneers -from:Lions -from:NFL -from:AdamSchefter lang:en -is:retweet -is:reply -is:nullcast')
    const now = Date.parse('2026-11-23T00:00:00Z')
    const calls = planFans([g('2', ['nfl:8'], '2026-11-22T21:00:00Z'), g('1', ['nfl:27', 'nfl:8'], '2026-11-22T18:00:00Z'), { ...g('3', ['nfl:8'], '2026-11-23T03:00:00Z'), state: 'pre' }], h, tags, now, 2, ['nfl:27'])
    expect(calls.map(c => c.games[0])).toEqual(['nfl:1', 'nfl:2'])
    expect(calls[0]).toMatchObject({ kind: 'fan', start_time: '2026-11-22T17:00:00Z', end_time: '2026-11-22T23:00:00Z' })
    expect(planFans([g('1', ['nfl:27'], '2026-11-22T18:00:00Z')], h, tags, now, 0)).toEqual([])
  })
})

import jaxnyg from './__fixtures__/xsearch-fans-jax-nyg-20261122.json'
import { fanAbout, fanGame, mediaAccount } from './xposts'
describe('fan reactions: media accounts and generic nicknames', () => {
  const h: any = { league: { nfl: ['NFL'] }, insiders: { nfl: ['AdamSchefter'] }, teams: {} }
  const tags: any = { nfl: { 30: ['Jags', '#DUUUVAL'], 19: ['#TogetherBlue'], 24: ['Bolts', '#BoltUp'], 20: ['#TakeFlight'], 2: ['#BillsMafia'] }, generic: { nfl: ['Giants', 'Jets', 'Chargers', 'Bolts', 'Bills'] } }
  const T = (id: string, kw: string, handle: string, abbr: string) => ({ key: `nfl:${id}`, kw, handle, abbr })
  const game = (id: string, teams: any[]): any => ({ key: `nfl:${id}`, sport: 'nfl', id, start: '2026-11-22T21:25:00Z', state: 'post', label: '', teams })
  const jaxNyg = game('69', [T('30', 'Jaguars', 'Jaguars', 'JAX'), T('19', 'Giants', 'Giants', 'NYG')])
  const nyjLac = game('74', [T('20', 'Jets', 'nyjets', 'NYJ'), T('24', 'Chargers', 'chargers', 'LAC')])
  const buf = game('70', [T('15', 'Dolphins', 'MiamiDolphins', 'MIA'), T('2', 'Bills', 'BuffaloBills', 'BUF')])
  const all = [jaxNyg, nyjLac, buf]
  it('a generic nickname is only searched next to the opponent; abbreviations never alone', () => {
    const qy = fanQuery(nyjLac, h, tags)
    expect(qy.startsWith('(#TakeFlight OR (Jets (#BoltUp OR Chargers OR Bolts OR LAC)) OR #BoltUp OR (Chargers (#TakeFlight OR Jets OR NYJ)) OR (Bolts (#TakeFlight OR Jets OR NYJ))) ')).toBe(true)
    expect(fanQuery(jaxNyg, h, tags)).toContain('(Jaguars OR Jags OR #DUUUVAL OR #TogetherBlue OR (Giants (Jaguars OR Jags OR #DUUUVAL OR JAX)))')
    expect(fanQuery(jaxNyg, h, tags)).not.toMatch(/ OR NYG\b/)
  })
  it('known media accounts go into the query while it fits (handles over 15 characters are skipped)', () => {
    const qy = fanQuery(jaxNyg, h, tags, { nfl: ['art_stapleton', 'Pro_Football_Ref'], all: ['espn'] })
    expect(qy).toContain('-from:art_stapleton -from:espn lang:en')
    expect(qy).not.toContain('Pro_Football_Ref')
    const many = Array.from({ length: 200 }, (_, i) => `reporter${i}`)
    expect(fanQuery(jaxNyg, h, tags, { nfl: many }).length).toBeLessThanOrEqual(1000)
  })
  it('a post must be about this game; a post about another game that day only counts if it names this matchup', () => {
    const g = fanGame(nyjLac, all, h, tags)
    expect(fanAbout('Jets fans, how are we feeling?', g)).toBe('off game')
    expect(fanAbout('The Jets just cannot stop the Bolts', g)).toBeUndefined()
    expect(fanAbout('#TakeFlight let’s go', g)).toBeUndefined()
    expect(fanAbout('#TakeFlight but the Jaguars game is wild', g)).toBe('other game')
    expect(fanAbout('Jets beat the Chargers while the Dolphins lost', g)).toBeUndefined()
    expect(fanAbout('nyj and lac', g)).toBe('off game')
  })
  it('bios, names and handles that mark media are not fans; a fan bio passes', () => {
    expect(mediaAccount({ username: 'art_stapleton', name: 'Art Stapleton', description: 'Giants/NFL beat writer for @northjersey' })).toBe('media bio')
    expect(mediaAccount({ username: 'PewterReport', name: 'PewterReport' })).toBe('media name')
    expect(mediaAccount({ username: 'x1', name: 'Kingdom Says Podcast' })).toBe('show')
    expect(mediaAccount({ username: 'x2', name: 'Paul', description: 'Write at https://t.co/x' })).toBe('media bio')
    expect(mediaAccount({ username: 'x3', name: 'Former NFL WR', description: 'ex-NFL player, dad' })).toBe('media bio')
    expect(mediaAccount({ username: 'DuvalDan', name: 'Dan', description: 'Jags fan since 95. Season ticket holder. #DUUUVAL' })).toBeUndefined()
  })
  it('real Jags at Giants search: media accounts and posts not about the game are dropped', () => {
    const why: Record<string, number> = {}
    const got = readFans(jaxNyg && jaxnyg, ['Jaguars', 'Giants', 'NFL', 'AdamSchefter', 'RapSheet'], why, { media: ['art_stapleton'], game: fanGame(jaxNyg, all, h, tags) })
    const handles = got.map(p => p.handle)
    expect(handles).not.toContain('art_stapleton')
    expect(why['media list']).toBe(1)
    for (const p of got) expect(fanAbout(p.text, fanGame(jaxNyg, all, h, tags))).toBeUndefined()
    expect(handles).toEqual(['BengalsCaptain'])
  })
})

import { dropRepeatFans } from './xposts'
describe('fan tuning (2026-11-22 4:30 PM)', () => {
  it('likes threshold is 10, followers 100', () => { expect(FAN.minLikes).toBe(10); expect(FAN.minFollowers).toBe(100) })
  it('a fan bio passes even with podcast/host; reporters, writers, analysts and outlets never do', () => {
    expect(mediaAccount({ username: 'ian693', name: 'Big E', description: '2020 Miami Dolphins Fan of the Year aka Mr Positivity. Podcast weekly' })).toBeUndefined()
    expect(mediaAccount({ username: 'GetBucPodcast', name: 'Get BUC!!', description: 'Fan-driven discussion of the Tampa Bay Buccaneers' })).toBeUndefined()
    expect(mediaAccount({ username: 'x', name: 'Kingdom Says', description: 'Chiefs podcast. Hosted by Gary' })).toBe('show')
    expect(mediaAccount({ username: 'x', name: 'Kingdom Says', description: 'Chiefs podcast #ChiefsKingdom' }, ['#ChiefsKingdom'])).toBeUndefined()
    expect(mediaAccount({ username: 'x', name: 'Moran', description: 'Host of Talking Buffalo, every weekday' })).toBe('show')
    expect(mediaAccount({ username: 'x', name: 'Sheena', description: 'Mom, Panthers Beat Writer, huge fan of my kids' })).toBe('media bio')
    expect(mediaAccount({ username: 'x', name: 'Ryan', description: 'Sports columnist for The Florida Times-Union. Die hard Jags fan' })).toBe('media bio')
    expect(mediaAccount({ username: 'PanthersAnalyst', name: 'Edgar', description: 'Eat, sleep, breathe @Panthers' })).toBe('media name')
  })
  it('an account with fan posts in two games of one refresh is dropped everywhere', () => {
    const p = (handle: string, id: string): any => ({ id, handle, url: '', text: 'x', at: '', media: null, kind: 'fan' })
    const m = new Map([['nfl:1', [p('Nickisachamp96', '1'), p('fan1', '2')]], ['nfl:2', [p('nickisachamp96', '3'), p('fan2', '4')]]])
    expect(dropRepeatFans(m)).toEqual(['nickisachamp96'])
    expect([...m.values()].flat().map(x => x.handle)).toEqual(['fan1', 'fan2'])
  })
})

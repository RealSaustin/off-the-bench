// Scores redesign screenshots: screenshots/otb-real-*.png. node scripts/real-shot.mjs
// ESPN's API is mocked from the saved responses in scripts/fixtures/hub, rewound to a live state, for screenshots only. The app itself is unchanged.
// Usage: node scripts/hub-shot.mjs   (serves dist-static on :4883)
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
const raw = f => JSON.parse(readFileSync(`scripts/fixtures/hub/${f}`, 'utf8'))
const NOW = Date.parse('2026-11-04T19:40:00-07:00')
const at = (h, m = 0) => new Date(Date.parse(`2026-11-04T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00-07:00`)).toISOString().replace(':00.000Z', 'Z')
const sec = c => { const m = /^(\d+):(\d+)/.exec(c ?? ''); return m ? +m[1] * 60 + +m[2] : parseFloat(c) || 0 }
const ord = n => ['', '1st', '2nd', '3rd', '4th'][n] ?? `${n}th`
const inStatus = (period, clock, sport) => {
  const lab = sport === 'cbb' ? `${ord(period)} Half` : `${ord(period)} Quarter`
  return { clock: sec(clock), displayClock: clock, period, type: { id: '2', name: 'STATUS_IN_PROGRESS', state: 'in', completed: false, description: 'In Progress', detail: `${clock} - ${lab}`, shortDetail: `${clock} - ${sport === 'cbb' ? ord(period) + ' Half' : ord(period)}` } }
}
const preStatus = () => ({ clock: 0, displayClock: '0:00', period: 0, type: { id: '1', name: 'STATUS_SCHEDULED', state: 'pre', completed: false, description: 'Scheduled', detail: 'Scheduled', shortDetail: 'Scheduled' } })
function setLive(e, period, clock, sport, scores) {
  const c = e.competitions[0]
  e.status = c.status = inStatus(period, clock, sport)
  for (const t of c.competitors) { t.score = String(scores ? scores[t.homeAway] : Math.round((+t.score || 0) * 0.62)); delete t.winner }
}
function setPre(e, h, m) { const c = e.competitions[0]; e.status = c.status = preStatus(); e.date = c.date = c.startDate = at(h, m); for (const t of c.competitors) { delete t.score; delete t.winner } }

// ---- NBA: OKC @ CLE live in the 3rd, rewound from the saved final ----
const nbaSum = raw('nba-sum.json')
let cutIdx = nbaSum.plays.findIndex(p => p.period.number === 3 && sec(p.clock.displayValue) < 312)
while (cutIdx > 0 && !(nbaSum.plays[cutIdx - 1].scoringPlay && nbaSum.plays[cutIdx - 1].shootingPlay && !/free throw/i.test(nbaSum.plays[cutIdx - 1].type.text))) cutIdx--
nbaSum.plays = nbaSum.plays.slice(0, cutIdx)
const NBA_CLOCK = nbaSum.plays.at(-1).clock.displayValue
const lastNba = nbaSum.plays.at(-1)
const keep = new Set(nbaSum.plays.map(p => String(p.id)))
nbaSum.winprobability = (nbaSum.winprobability ?? []).filter(w => keep.has(String(w.playId)))
const nbaHc = nbaSum.header.competitions[0]
nbaHc.status = inStatus(3, NBA_CLOCK, 'nba')
for (const t of nbaHc.competitors) { t.score = String(t.homeAway === 'home' ? lastNba.homeScore : lastNba.awayScore); delete t.winner }
const nbaWp = nbaSum.winprobability.at(-1)?.homeWinPercentage
nbaSum.situation = { lastPlay: { text: lastNba.text, probability: { homeWinPercentage: nbaWp } } }
const nbaSb = raw('nba-sb.json')
nbaSb.events.forEach((e, i) => {
  const c = e.competitions[0]
  if (e.id === nbaSum.header.id) { setLive(e, 3, NBA_CLOCK, 'nba', { home: lastNba.homeScore, away: lastNba.awayScore }); e.date = c.date = at(18, 30); c.situation = { lastPlay: { text: lastNba.text, scoreValue: lastNba.scoreValue, team: lastNba.team, probability: { homeWinPercentage: nbaWp } } } }
  else if (i === 1) { setLive(e, 2, '3:40', 'nba'); e.date = c.date = at(19); for (const t of c.competitors) t.score = String(t.homeAway === 'home' ? 51 : 49); c.situation = { lastPlay: { text: 'Jalen Johnson makes 26-foot three point jumper (Trae Young assists)', scoreValue: 3, team: { id: c.competitors.find(x => x.homeAway === 'away').team.id }, probability: { homeWinPercentage: 0.56 } } } }
  else if (i === 2) { setLive(e, 4, '1:58', 'nba'); e.date = c.date = at(17, 30); for (const t of c.competitors) t.score = String(t.homeAway === 'home' ? 104 : 106); c.situation = { lastPlay: { text: 'Pascal Siakam makes driving layup', scoreValue: 2, team: { id: c.competitors.find(x => x.homeAway === 'home').team.id }, probability: { homeWinPercentage: 0.41 } } } }
  else if (i < 7) { e.date = c.date = at(17) }
  else setPre(e, 20 + (i % 2), i % 3 ? 0 : 30)
})

// Mock DraftKings line text on the scheduled NBA games (ESPN's odds field, screenshots only)
nbaSb.events.forEach((e, i) => { const c = e.competitions[0]; if (e.status?.type?.state === 'pre') { const h = c.competitors.find(x => x.homeAway === 'home').team.abbreviation; c.odds = [{ details: `${h} -${(i % 9) + 1.5}`, overUnder: 221.5 + i }] } })

// ---- NFL: MIN @ DET live in the 3rd, rewound by drives ----
const nflSum = raw('nfl-sum.json')
const prev = nflSum.drives.previous
const dIdx = Math.min(13, prev.length - 2)
const cur = { ...prev[dIdx], plays: prev[dIdx].plays.slice(0, Math.max(2, Math.ceil(prev[dIdx].plays.length / 2))) }
nflSum.drives = { previous: prev.slice(0, dIdx), current: cur }
const lastNfl = cur.plays.at(-1)
const nextNfl = prev[dIdx].plays[cur.plays.length] ?? lastNfl
const nflKeep = new Set([...nflSum.drives.previous, cur].flatMap(d => d.plays.map(p => String(p.id))))
nflSum.winprobability = (nflSum.winprobability ?? []).filter(w => nflKeep.has(String(w.playId)))
const nflHc = nflSum.header.competitions[0]
const nflPeriod = lastNfl.period.number, nflClock = (nextNfl.clock ?? lastNfl.clock).displayValue
nflHc.status = inStatus(nflPeriod, nflClock, 'nfl')
for (const t of nflHc.competitors) { t.score = String(t.homeAway === 'home' ? lastNfl.homeScore : lastNfl.awayScore); delete t.winner }
const posId = String(cur.team?.id ?? nextNfl.start?.team?.id ?? '')
const dd = nextNfl.start?.downDistanceText ?? '2nd & 6 at MIN 38'
const nflWp = nflSum.winprobability.at(-1)?.homeWinPercentage ?? 0.6
const nflSit = { downDistanceText: dd, shortDownDistanceText: nextNfl.start?.shortDownDistanceText, possession: posId, isRedZone: (nextNfl.start?.yardsToEndzone ?? 50) <= 20, lastPlay: { text: lastNfl.text, probability: { homeWinPercentage: nflWp } } }
nflSum.situation = nflSit
const nflSb = raw('nfl-sb.json')
nflSb.events.forEach((e, i) => {
  const c = e.competitions[0]
  if (e.id === nflSum.header.id) { setLive(e, nflPeriod, nflClock, 'nfl', { home: lastNfl.homeScore, away: lastNfl.awayScore }); e.date = c.date = at(18, 15); c.situation = nflSit }
  else if (i === 0) { setLive(e, 2, '0:47', 'nfl'); e.date = c.date = at(18, 15); for (const t of c.competitors) t.score = String(t.homeAway === 'home' ? 14 : 10); c.situation = { downDistanceText: '1st & 10 at GB 22', shortDownDistanceText: '1st & 10', possession: c.competitors.find(x => x.homeAway === 'away').id, isRedZone: false, lastPlay: { probability: { homeWinPercentage: 0.63 } } } }
  else if (i > 10) setPre(e, 18, 15)
})

// ---- College hoops: a few live ----
const cbbSb = raw('cbb-sb.json')
cbbSb.events.forEach((e, i) => {
  const c = e.competitions[0]
  if (i < 3) { setLive(e, 2, ['11:24', '6:05', '15:50'][i], 'cbb', [{ home: 61, away: 38 }, { home: 49, away: 52 }, { home: 40, away: 27 }][i]); e.date = c.date = at(18, 30); const t = c.competitors[i % 2]; c.situation = { lastPlay: { text: `${t.team.shortDisplayName} ${i === 1 ? 'makes jumper' : 'misses three point jumper'}`, scoreValue: i === 1 ? 2 : 0, team: { id: t.team.id } } } }
  else if (i < 9) { e.date = c.date = at(17); for (const t of c.competitors) t.score = String(t.homeAway === 'home' ? 70 + i * 3 : 64 + i * 2); e.status = c.status = { clock: 0, displayClock: '0:00', period: 2, type: { id: '3', name: 'STATUS_FINAL', state: 'post', completed: true, description: 'Final', detail: 'Final', shortDetail: 'Final' } } }
  else setPre(e, 20 + (i % 2), i % 3 ? 0 : 30)
})

const news = s => { const j = raw(`news-${s}.json`); j.articles.forEach((a, i) => { a.published = new Date(NOW - (i * 47 + (s === 'nfl' ? 11 : s === 'nba' ? 3 : 29)) * 60_000).toISOString() }); return j }
const NEWS = { nba: news('nba'), nfl: news('nfl'), 'mens-college-basketball': news('mens-college-basketball') }

function api(u) {
  const url = new URL(u)
  const p = url.pathname
  const sport = p.includes('/nfl/') ? 'nfl' : p.includes('mens-college') ? 'cbb' : 'nba'
  if (p.endsWith('/scoreboard')) return sport === 'nfl' ? nflSb : sport === 'cbb' ? cbbSb : nbaSb
  if (p.endsWith('/news')) return NEWS[sport === 'cbb' ? 'mens-college-basketball' : sport]
  if (p.endsWith('/summary')) { const id = url.searchParams.get('event'); return id === nbaSum.header.id ? nbaSum : id === nflSum.header.id ? nflSum : null }
  return null
}


const DIST = process.env.DIST ?? 'dist-static', PREFIX = process.env.PREFIX ?? 'otb-real', ONLY = process.env.ONLY?.split(',')
let srv = spawn('python3', ['-m', 'http.server', '4886', '-d', DIST], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const base = 'http://localhost:4886/'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const log = []
const settle = p => p.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]'), null, { timeout: 120000 }).catch(() => {})
const team = async p => { await p.locator('[role=tab]').nth(2).click(); await p.waitForSelector('[data-testid=team-player]'); await p.waitForTimeout(1200) }
const shots = [
  ['scores', '#/live', '[data-testid=game-tile]'],
  ['game-team', `#/live/nba/${nbaSum.header.id}`, '[data-testid=game-head]', null, team],
  ['game-feed', `#/live/nba/${nbaSum.header.id}`, '[data-testid=game-feed]', 'phone', async p => { await p.waitForTimeout(1200) }],
  ['nfl-game-team', `#/live/nfl/${nflSum.header.id}`, '[data-testid=game-head]', 'phone', team],
  ['nba-scores', '#/live?sport=nba', '[data-testid=game-tile]', 'check'],
  ['nfl-scores', '#/live?sport=nfl', '[data-testid=game-tile]', 'check'],
  ['nfl-feed', `#/live/nfl/${nflSum.header.id}`, '[data-testid=game-feed]', 'check'],
  ['game-tab', `#/live/nba/${nbaSum.header.id}`, '[data-testid=game-head]', 'check', async p => { await p.locator('[role=tab]').nth(1).click(); await p.waitForTimeout(1500) }],
]
const SIZES = [['desktop', { viewport: { width: 1440, height: 1000 } }], ['mobile', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }], ['360', { viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }]]
const KEEP360 = new Set(['scores', 'game-team'])
let nbaGid = null
for (const [size, opts] of SIZES) {
  const ctx = await b.newContext({ userAgent: UA, timezoneId: 'America/Denver', ...opts })
  await ctx.route(u => new URL(u).hostname === 'site.api.espn.com', r => { const j = api(r.request().url()); j ? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(j) }) : r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }) })
  await ctx.route(u => { const h = new URL(u).hostname; return h !== 'localhost' && !h.endsWith('espn.com') && !h.endsWith('espncdn.com') && !h.endsWith('akamaized.net') }, r => { log.push('BLOCKED ' + r.request().url()); r.abort() })
  const p = await ctx.newPage()
  await p.clock.setFixedTime(NOW)
  p.on('pageerror', e => log.push(`pageerror: ${String(e).slice(0, 200)}`))
  for (const [name, hash0, sel, only, act] of shots) {
    if (ONLY && !ONLY.includes(name)) continue
    if (only === 'phone' && size === 'desktop') continue
    const check = only === 'check'
    let hash = hash0
    await p.goto('about:blank')
    if (hash === 'NFL') {
      await p.goto(base + '#/nfl'); await p.waitForSelector('[data-testid=game-card]', { timeout: 60000 }); await settle(p)
      const gid = (await p.locator('a[href*="/nfl/game/"]').first().getAttribute('href')).split('/game/')[1].split('/')[0]
      hash = `#/nfl/game/${gid}/overview`
    }
    if (hash === 'NBA_PROPS') {
      if (!nbaGid) { await p.goto(base + '#/nba'); await p.waitForSelector('[data-testid=game-card]', { timeout: 60000 }); nbaGid = (await p.locator('a[href*="/game/"]').first().getAttribute('href')).split('/game/')[1].split('/')[0] }
      hash = `#/nba/game/${nbaGid}/players`
    }
    if (hash === 'AZ_PICK') {
      await p.goto(base + '#/nba/research'); await p.waitForSelector('[data-testid=az-pick]', { timeout: 90000 })
      await p.locator('[data-testid=az-pick]').first().click(); await p.waitForTimeout(800)
    } else await p.goto(base + hash)
    await p.waitForSelector(sel, { timeout: 90000 }).catch(() => log.push(`MISSING ${sel} on ${name} ${size}`))
    await settle(p)
    await p.waitForLoadState('networkidle').catch(() => {})
    await p.waitForTimeout(2000)
    if (act) await act(p).catch(e => log.push(`ACTION ${name} ${size}: ${String(e).slice(0, 160)}`))
    const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    const wide = await p.evaluate(() => [...document.querySelectorAll('main *')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1 && getComputedStyle(el).position !== 'fixed' && !el.closest('.overflow-x-auto, .scroll-row, .no-scrollbar, [class*=overflow-x], [class*=overflow-hidden]') }).slice(0, 3).map(el => `${el.tagName}.${String(el.className).slice(0, 60)} r=${Math.round(el.getBoundingClientRect().right)}`))
    const file = `screenshots/${PREFIX}-${name}-${size}.png`
    const keep = check ? process.env.CHECKS : (size !== '360' || KEEP360.has(name))
    if (keep && name === 'scores' && size !== 'desktop') { await p.screenshot({ path: `screenshots/${PREFIX}-scores-${size}-full.png`, fullPage: true }); await p.evaluate(() => { const g = document.querySelector('[data-testid=game-grid]'); window.scrollTo(0, g.getBoundingClientRect().top + window.scrollY - 150) }); await p.waitForTimeout(400) }
    if (keep) await p.screenshot({ path: check ? `/tmp/${PREFIX}-${name}-${size}.png` : file, fullPage: name.endsWith('scores') && size === 'desktop' })
    console.log(`${size.padEnd(7)} ${name.padEnd(15)} overflow ${over}px ${wide.length ? 'WIDE ' + wide.join(' | ') : ''} ${keep ? file : ''}`)
  }
  await ctx.close()
}
console.log([...new Set(log)].slice(0, 40).join('\n'))
await b.close(); srv.kill()

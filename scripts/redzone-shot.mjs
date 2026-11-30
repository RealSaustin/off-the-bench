// Fixture-based red zone screenshots: Scores card and game view (header + field).
// ESPN is mocked from scripts/fixtures/hub (MIN @ DET cut inside the red zone).
// Writes screenshots/otb-redzone-*-fixture-*.png. node scripts/redzone-shot.mjs
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'

const raw = f => JSON.parse(readFileSync(`scripts/fixtures/hub/${f}`, 'utf8'))
const NOW = Date.parse('2026-11-04T19:40:00-07:00')
const at = (h, m = 0) => new Date(Date.parse(`2026-11-04T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00-07:00`)).toISOString().replace(':00.000Z', 'Z')
const sec = c => { const m = /^(\d+):(\d+)/.exec(c ?? ''); return m ? +m[1] * 60 + +m[2] : parseFloat(c) || 0 }
const ord = n => ['', '1st', '2nd', '3rd', '4th'][n] ?? `${n}th`
const inStatus = (period, clock, sport) => {
  const lab = `${ord(period)} Quarter`
  return { clock: sec(clock), displayClock: clock, period, type: { id: '2', name: 'STATUS_IN_PROGRESS', state: 'in', completed: false, description: 'In Progress', detail: `${clock} - ${lab}`, shortDetail: `${clock} - ${ord(period)}` } }
}
function setLive(e, period, clock, scores) {
  const c = e.competitions[0]
  e.status = c.status = inStatus(period, clock, 'nfl')
  for (const t of c.competitors) { t.score = String(scores ? scores[t.homeAway] : Math.round((+t.score || 0) * 0.62)); delete t.winner }
}

const nflSum = raw('nfl-sum.json')
const nflSb = raw('nfl-sb.json')
const prev = nflSum.drives.previous
const dIdx = 3, k = 8
const cur = { ...prev[dIdx], plays: prev[dIdx].plays.slice(0, k + 1) }
nflSum.drives = { previous: prev.slice(0, dIdx), current: cur }
const lastNfl = cur.plays.at(-1)
const nextNfl = prev[dIdx].plays[cur.plays.length] ?? lastNfl
const keepIds = new Set([...nflSum.drives.previous, cur].flatMap(d => d.plays.map(p => String(p.id))))
nflSum.winprobability = (nflSum.winprobability ?? []).filter(w => keepIds.has(String(w.playId)))
const hc = nflSum.header.competitions[0]
const period = lastNfl.period.number, clock = (nextNfl.clock ?? lastNfl.clock).displayValue
hc.status = inStatus(period, clock, 'nfl')
for (const t of hc.competitors) { t.score = String(t.homeAway === 'home' ? lastNfl.homeScore : lastNfl.awayScore); delete t.winner }
const posId = String(nextNfl.start?.team?.id ?? cur.team?.id ?? '')
const dd = nextNfl.start?.downDistanceText ?? lastNfl.end?.downDistanceText ?? '2nd & 2 at MIN 4'
const wp = nflSum.winprobability.at(-1)?.homeWinPercentage ?? 0.6
const sit = {
  downDistanceText: dd,
  shortDownDistanceText: nextNfl.start?.shortDownDistanceText ?? lastNfl.end?.shortDownDistanceText,
  possession: posId,
  isRedZone: true,
  yardsToEndzone: nextNfl.start?.yardsToEndzone ?? lastNfl.end?.yardsToEndzone ?? 4,
  homeTimeouts: 3, awayTimeouts: 2,
  lastPlay: { text: lastNfl.text, probability: { homeWinPercentage: wp } },
}
nflSum.situation = sit
nflSb.events.forEach((e, i) => {
  const c = e.competitions[0]
  if (e.id === nflSum.header.id) {
    setLive(e, period, clock, { home: lastNfl.homeScore, away: lastNfl.awayScore })
    e.date = c.date = at(18, 15)
    c.situation = sit
  } else if (i === 0) {
    setLive(e, 2, '0:47', { home: 14, away: 10 })
    e.date = c.date = at(18, 15)
    c.situation = { downDistanceText: '1st & 10 at GB 22', shortDownDistanceText: '1st & 10', possession: c.competitors.find(x => x.homeAway === 'away').id, isRedZone: false, lastPlay: { probability: { homeWinPercentage: 0.63 } } }
  }
})

function api(u) {
  const url = new URL(u)
  const p = url.pathname
  if (p.endsWith('/scoreboard') && p.includes('/nfl/')) return nflSb
  if (p.endsWith('/summary') && url.searchParams.get('event') === String(nflSum.header.id)) return nflSum
  if (p.endsWith('/news')) return { articles: [] }
  if (p.endsWith('/scoreboard')) return { events: [] }
  return null
}

const PORT = 4897
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '-d', process.env.DIST ?? 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const base = `http://localhost:${PORT}/`
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const log = []
let bad = 0
const check = (ok, msg) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`) }

async function shot(size, w, h, mobile) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, timezoneId: 'America/Los_Angeles' })
  await ctx.route(u => new URL(u).hostname === 'site.api.espn.com', r => {
    const body = api(r.request().url())
    return body
      ? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
      : r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' })
  })
  await ctx.route(u => new URL(u).hostname === 'sports.core.api.espn.com', r => r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }))
  await ctx.route(u => { const hn = new URL(u).hostname; return hn !== 'localhost' && !hn.endsWith('espn.com') && !hn.endsWith('espncdn.com') }, r => r.abort())
  const p = await ctx.newPage()
  p.on('pageerror', e => log.push(`pageerror ${size}: ${String(e).slice(0, 300)}`))
  await p.clock.setFixedTime(NOW)

  await p.goto(base + '#/scores?sport=nfl')
  await p.waitForSelector('[data-testid=game-tile][data-red-zone="1"]', { timeout: 60000 })
  await p.waitForTimeout(800)
  const tileInfo = await p.evaluate(() => {
    const t = document.querySelector('[data-testid=game-tile][data-red-zone="1"]')
    return {
      pills: document.querySelectorAll('[data-testid=game-tile][data-red-zone="1"] [data-testid=red-zone-pill]').length,
      text: t?.querySelector('[data-testid=red-zone-pill]')?.textContent ?? null,
      yellow: /#FFD400/i.test(t ? getComputedStyle(t).boxShadow : ''),
    }
  })
  check(tileInfo.pills >= 1 && tileInfo.text === 'RED ZONE' && !tileInfo.yellow, `${size} scores ${JSON.stringify(tileInfo)}`)
  await p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important}' })
  const tile = p.locator('[data-testid=game-tile][data-red-zone="1"]').first()
  await tile.screenshot({ path: `screenshots/otb-redzone-scores-card-fixture-${size}.png` })
  await p.screenshot({ path: `screenshots/otb-redzone-scores-fixture-${size}.png` })

  await p.goto(base + `#/scores/nfl/${nflSum.header.id}`)
  await p.waitForSelector('[data-testid=game-head][data-red-zone="1"]', { timeout: 60000 })
  await p.waitForSelector('[data-testid=live-field]', { timeout: 30000 })
  await p.waitForTimeout(2000)
  const gameInfo = await p.evaluate(() => {
    const f = document.querySelector('[data-testid=live-field]')
    return {
      head: document.querySelector('[data-testid=game-head]')?.getAttribute('data-red-zone') === '1',
      pills: document.querySelectorAll('[data-testid=game-head] [data-testid=red-zone-pill]').length,
      text: document.querySelector('[data-testid=game-head] [data-testid=red-zone-pill]')?.textContent ?? null,
      rz: f?.getAttribute('data-red-zone') === '1',
      tint: !!f?.querySelector('[data-testid=red-zone]'),
      over: document.documentElement.scrollWidth - window.innerWidth,
    }
  })
  check(gameInfo.head && gameInfo.pills >= 1 && gameInfo.text === 'RED ZONE' && gameInfo.rz && gameInfo.tint && gameInfo.over <= 0, `${size} game ${JSON.stringify(gameInfo)}`)
  await p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important}' })
  await p.screenshot({ path: `screenshots/otb-redzone-game-fixture-${size}.png` })
  const field = p.locator('[data-testid=live-field]')
  if (await field.count()) await field.screenshot({ path: `screenshots/otb-redzone-field-fixture-${size}.png` })
  await ctx.close()
}

await shot('390', 390, 844, true)
await shot('desktop', 1440, 900, false)
if (log.length) console.log(log.join('\n'))
console.log(bad ? `${bad} FAILED` : 'all red zone fixture shots passed')
await b.close(); srv.kill(); process.exit(bad ? 1 : 0)

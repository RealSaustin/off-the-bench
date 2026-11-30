// Headless check of the live refresh on the built site. Run: npx tsx scripts/live-check.mjs
// Part 1 uses the real ESPN endpoints. Part 2 stubs ESPN with a changed injury report, a fast forwarded clock and a failure.
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import { teamByAbbr } from '../src/data/nbaTeams.ts'
const PORT = 4798
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
mkdirSync('screenshots', { recursive: true })
const slate = JSON.parse(readFileSync('public/data/slate.json', 'utf8'))
const base = `http://localhost:${PORT}/`
const out = n => `screenshots/otb-${n}.png`
// ESPN's CDN answers 403 to the HeadlessChrome user agent (no CORS header on the error), so the test browser uses a normal Chrome UA string.
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const ESPN = /^https:\/\/site(\.web)?\.api\.espn\.com\//
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
let failures = 0
const check = (ok, msg) => { console.log(ok ? 'PASS' : 'FAIL', msg); if (!ok) failures++ }
const countSims = `(() => { window.__sims = {}; const p = Worker.prototype.postMessage; Worker.prototype.postMessage = function (m, ...r) { if (m && m.game) window.__sims[m.game.id] = (window.__sims[m.game.id] || 0) + 1; return p.call(this, m, ...r) } })()`
async function ready(page) { await page.waitForSelector('[data-testid=game-card]', { timeout: 120000 }); await page.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]'), null, { timeout: 180000 }).catch(() => {}) }
const cards = page => page.$$eval('[data-testid=game-card]', els => els.map(e => ({ href: e.getAttribute('href'), text: e.innerText.replace(/\s+/g, ' ') })))
const winPct = t => t.match(/(\d+)%/g)?.slice(0, 2).join('/')
try {
  // Part 1: live ESPN
  {
    const page = await browser.newPage({ userAgent: UA, timezoneId: 'America/Denver', viewport: { width: 1440, height: 900 } })
    const other = [], espn = []
    page.on('pageerror', e => console.log('PAGEERROR', e.message))
    page.on('request', r => { const u = r.url(); if (u.startsWith(base) || u.startsWith('blob:') || u.startsWith('data:')) return; (ESPN.test(u) ? espn : other).push(u) })
    await page.addInitScript(countSims)
    await page.goto(base); await ready(page)
    await page.waitForSelector('[data-testid=live-updated]')
    await page.waitForFunction(() => /Updated/.test(document.querySelector('[data-testid=live-updated]')?.textContent || ''), null, { timeout: 15000 }).catch(() => {})
    await page.waitForTimeout(1500)
    const upd = await page.textContent('[data-testid=live-updated]')
    check(/Updated \d/.test(upd), `live updated label: ${upd}`)
    check(other.length === 0, `no outside requests except ESPN (${other.length})`)
    console.log('ESPN requests on load:', espn.length, espn.map(u => u.replace(/^https:\/\/[^/]+\/apis\/site\/v2\/sports\/basketball\/nba\//, '')))
    check(espn.filter(u => u.includes('/injuries')).length === 1, 'one injuries request')
    const sims = await page.evaluate(() => window.__sims)
    check(Object.values(sims).every(n => n === 1), `each game simulated once on load ${JSON.stringify(sims)}`)
    console.log('DK lines on slate:', await page.$$eval('[data-testid=dk-line]', e => e.length), 'of', (await cards(page)).length)
    await page.screenshot({ path: out('live-slate'), fullPage: true })
    // Refresh again inside 60 seconds: served from the cache
    const before = espn.length
    await page.click('[data-testid=live-refresh]'); await page.waitForTimeout(800)
    check(espn.length === before, 'refresh inside 60s makes no new ESPN requests')
    const first = (await cards(page))[0].href
    await page.goto(`${base}${first}/overview`); await page.waitForTimeout(2000)
    check(await page.$('[data-testid=live-bar]') !== null, 'live bar on the game page')
    console.log('dk table on game page:', await page.$('[data-testid=dk-table]') !== null)
    await page.screenshot({ path: out('live-game'), fullPage: true })
    await page.close()
  }
  // Part 2: stubbed ESPN
  {
    const g0 = slate.games[0]
    const home = slate.teams.find(t => t.id === g0.homeId)
    const star = [...home.players].sort((a, b) => b.minutes - a.minutes)[0]
    const espnId = teamByAbbr(home.abbr).espnId
    let mode = 'base'
    let injCalls = 0
    const page = await browser.newPage({ userAgent: UA, timezoneId: 'America/Denver', viewport: { width: 1440, height: 900 } })
    page.on('pageerror', e => console.log('PAGEERROR', e.message))
    await page.addInitScript(countSims)
    await page.clock.install({ time: new Date() })
    await page.route(ESPN, async route => {
      const url = route.request().url()
      if (mode === 'down') return route.abort('failed')
      if (url.includes('/injuries')) {
        injCalls++
        const res = await route.fetch()
        const j = await res.json()
        if (mode === 'changed') {
          let t = j.injuries.find(x => String(x.id) === espnId)
          if (!t) { t = { id: espnId, injuries: [] }; j.injuries.push(t) }
          t.injuries = t.injuries.filter(i => String(i.athlete?.id) !== star.id)
          t.injuries.push({ athlete: { id: star.id, displayName: star.name }, status: 'Out', shortComment: `${star.name} is out for tonight (stubbed test).`, details: { type: 'Knee' }, date: new Date().toISOString() })
        }
        return route.fulfill({ response: res, json: j })
      }
      return route.continue()
    })
    await page.goto(base); await ready(page); await page.waitForTimeout(1500)
    const c0 = await cards(page)
    const s0 = await page.evaluate(() => ({ ...window.__sims }))
    console.log('notice from real changes since the 2:16 PM bake:', (await page.textContent('[data-testid=live-notice]').catch(() => null)) ?? 'none')
    const lastName = star.name.split(' ').slice(-1)[0]
    // 1. injury changes: out player added for game 0's home team
    mode = 'changed'
    await page.clock.fastForward(61_000)
    await page.click('[data-testid=live-refresh]')
    await page.waitForFunction(n => (document.querySelector('[data-testid=live-notice]')?.textContent || '').includes(n), lastName, { timeout: 15000 })
    await page.waitForFunction(() => /re-simmed/.test(document.querySelector('[data-testid=live-notice]')?.textContent || '') && !document.body.innerText.includes('Re running'), null, { timeout: 60000 })
    await page.waitForTimeout(800)
    const s1 = await page.evaluate(() => ({ ...window.__sims }))
    const c1 = await cards(page)
    const noticeText = await page.textContent('[data-testid=live-notice]')
    console.log('notice:', noticeText)
    check(s1[g0.id] === (s0[g0.id] || 0) + 1, `affected game re-simmed once (${s0[g0.id]} to ${s1[g0.id]})`)
    const affected = id => { const g = slate.games.find(x => x.id === id); return g.homeId === home.abbr || g.awayId === home.abbr }
    check(slate.games.filter(g => !affected(g.id)).every(g => (s1[g.id] || 0) === (s0[g.id] || 0)), `only games with ${home.abbr} were re-simmed (${slate.games.filter(g => (s1[g.id] || 0) !== (s0[g.id] || 0)).map(g => g.awayId + '@' + g.homeId).join(', ')})`)
    const i0 = c0.findIndex(c => c.href.includes(g0.id))
    check(winPct(c0[i0].text) !== winPct(c1[i0].text), `win probability changed for the affected game ${winPct(c0[i0].text)} to ${winPct(c1[i0].text)}`)
    check(c1[i0].text.includes('Lineup changed') && c1[i0].text.includes(star.name.split(' ').slice(-1)[0]), 'card shows Lineup changed and the Out chip')
    await page.screenshot({ path: out('live-notice'), fullPage: true })
    // same report again: nothing re-simmed
    await page.clock.fastForward(61_000)
    await page.click('[data-testid=live-refresh]'); await page.waitForTimeout(2500)
    const s2 = await page.evaluate(() => ({ ...window.__sims }))
    check(JSON.stringify(s2) === JSON.stringify(s1), 'unchanged report on the next refresh re-simmed nothing')
    // user override still wins: mark the second best player out and make sure the sim re-runs
    await page.goto(`${base}#/game/${g0.id}/overview`); await page.waitForTimeout(1500)
    check(await page.$('[data-testid=lineup-chip]') !== null, 'game page shows Lineup changed, re-simmed')
    await page.screenshot({ path: out('live-game-changed'), fullPage: true })
    // user override on top of a live lineup change: re-sims that game, and the override wins
    {
      const second = [...home.players].filter(p => p.id !== star.id).sort((a, b) => b.minutes - a.minutes)[0]
      const pre = await page.evaluate(() => ({ ...window.__sims }))
      await page.selectOption(`[data-testid=avail-${second.id}]`, 'out')
      await page.waitForFunction(() => !document.body.innerText.includes('Re running'), null, { timeout: 60000 })
      await page.waitForTimeout(800)
      const post = await page.evaluate(() => ({ ...window.__sims }))
      check(post[g0.id] > pre[g0.id], `override re-simmed the game (${pre[g0.id]} to ${post[g0.id]})`)
      const rowText = await page.locator('tr', { hasText: second.name }).first().innerText()
      check(/out/i.test(rowText), `override shows ${second.name} out on top of the live lineup`)
      await page.screenshot({ path: out('live-override'), fullPage: true })
      await page.selectOption(`[data-testid=avail-${second.id}]`, 'default'); await page.waitForTimeout(1500)
    }
    // 2. always on: the next automatic check runs within its cadence (5 minutes at most while visible), no toggle
    const calls0 = injCalls
    await page.clock.fastForward(5 * 60_000 + 1000); await page.waitForTimeout(1500)
    check(injCalls > calls0, `automatic check fired within 5 minutes (${injCalls - calls0} injuries calls)`)
    check(await page.$('[data-testid=live-auto]') === null, 'no auto refresh toggle, it is always on')
    // 4. failure keeps the last live data and shows a message
    mode = 'down'
    await page.clock.fastForward(61_000)
    await page.goto(base); await ready(page)
    await page.click('[data-testid=live-refresh]'); await page.waitForSelector('[data-testid=live-message]', { timeout: 15000 })
    console.log('message:', await page.textContent('[data-testid=live-message]'))
    check((await cards(page)).length === slate.games.length, 'slate still shows every game on the baked snapshot when ESPN is down')
    await page.screenshot({ path: out('live-failure'), fullPage: true })
    await page.close()
  }
  // Mobile
  {
    const m = await browser.newPage({ userAgent: UA, timezoneId: 'America/Denver', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
    await m.goto(base); await ready(m); await m.waitForTimeout(2500)
    await m.screenshot({ path: out('mobile-live'), fullPage: false })
    await m.close()
  }
} finally { await browser.close(); srv.kill() }
console.log(failures ? `${failures} CHECK(S) FAILED` : 'ALL LIVE CHECKS PASSED')
process.exit(failures ? 1 : 0)

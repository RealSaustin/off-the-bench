// Headless check of the Research pages on the built site. Screenshots go to screenshots/otb-research-*.png. Usage: node scripts/research-shot.mjs
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const srv = spawn('python3', ['-m', 'http.server', '4802', '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const base = 'http://localhost:4802/'
const log = []
// OFFLINE=1 blocks every request that is not the local server, which tests the graceful fallback with baked data only.
const offline = process.env.OFFLINE === '1'
async function open(w, h) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, timezoneId: 'America/Denver' })
  if (offline) await ctx.route(u => !u.hostname.includes('localhost'), r => r.abort())
  const p = await ctx.newPage()
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') log.push(`console ${m.type()}: ${m.text().slice(0, 200)}`) })
  p.on('pageerror', e => log.push(`pageerror: ${String(e).slice(0, 160)}`))
  p.on('response', r => { if (r.url().includes('/apis/')) log.push(`api ${r.status()} ${r.url().replace(/^https:\/\//, '').slice(0, 110)}`) })
  return p
}
const out = n => `screenshots/otb-research-${n}.png`
const d = await open(1440, 900)
await d.goto(base + '#/research'); await d.waitForSelector('[data-testid=slate-player]', { timeout: 20000 })
await d.screenshot({ path: out('landing'), fullPage: false })
const href = await d.locator('[data-testid=slate-player]').first().getAttribute('href')
console.log('first player link', href)
await d.goto(base + href.replace(/line=[^&]*/, 'line=24.5'))
try { await d.waitForSelector('[data-testid=game-bars]', { timeout: 15000 }) } catch (e) { console.log('NO CHART. page text:', (await d.locator('main').innerText()).slice(0, 800)); console.log(log.join('\n')); await b.close(); srv.kill(); process.exit(1) }
await d.waitForTimeout(3500)
await d.screenshot({ path: out('player'), fullPage: true })
console.log('source line:', (await d.locator('[data-testid=research-source]').innerText()).slice(0, 400))
await d.goto(base + '#/research'); await d.waitForSelector('[data-testid=research-search]')
await d.fill('[data-testid=research-search]', 'Victor Wembanyama'); await d.waitForTimeout(2500)
await d.screenshot({ path: out('search'), fullPage: false })
console.log('search results:', (await d.locator('[data-testid=search-results]').innerText()).replace(/\n/g, ' | ').slice(0, 300))
await d.goto(base + '#/research'); await d.waitForSelector('[data-testid=research-search]')
await d.fill('[data-testid=research-search]', (process.env.PLAYER ?? 'Jaylen Brown')); await d.waitForTimeout(2500)
if (!offline) {
  await d.locator('[data-testid=search-results] a').first().click()
  await d.waitForSelector('[data-testid=game-bars]', { timeout: 25000 }); await d.waitForTimeout(2500)
  await d.screenshot({ path: out('not-baked-player'), fullPage: true })
  console.log('not baked player:', (await d.locator('[data-testid=research-name]').innerText()), '|', (await d.locator('[data-testid=research-source]').innerText()).slice(0, 260))
}
await d.goto(base + '#/'); await d.waitForTimeout(1500)
const gameHref = await d.locator('a[href*="/game/"]').first().getAttribute('href')
await d.goto(base + '#' + gameHref.replace(/\/[a-z]+$/, '').replace(/#/, '') + '/players')
await d.waitForSelector('[data-testid=prop-grid] tbody tr', { timeout: 30000 })
await d.waitForTimeout(2500)
await d.locator('[data-testid=prop-grid] tbody tr td').first().click()
try { await d.waitForSelector('[data-testid=game-research] [data-testid=game-bars]', { timeout: 20000 }) } catch (e) { console.log('NO PANEL. url', d.url(), 'text:', (await d.locator('main').innerText()).slice(0, 1200)); await d.screenshot({ path: out('debug'), fullPage: true }); await b.close(); srv.kill(); process.exit(1) }
await d.waitForTimeout(2500)
await d.locator('[data-testid=prop-grid]').scrollIntoViewIfNeeded()
await d.screenshot({ path: out('game-panel'), fullPage: true })
const m = await open(390, 844)
await m.goto(base + href.replace(/line=[^&]*/, 'line=24.5')); await m.waitForSelector('[data-testid=game-bars]', { timeout: 20000 }); await m.waitForTimeout(3000)
await m.screenshot({ path: out('mobile'), fullPage: true })
console.log('mobile horizontal overflow px:', await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
await m.goto(base + '#/research'); await m.waitForSelector('[data-testid=slate-player]'); await m.waitForTimeout(500)
await m.screenshot({ path: out('mobile-landing'), fullPage: false })
console.log('mobile landing overflow px:', await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
console.log(log.join('\n'))
await b.close(); srv.kill()

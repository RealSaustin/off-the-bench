// College check: one desktop and one mobile screenshot of /#/cbb, plus a click through (game page tabs, research, NBA still loads) with page errors logged.
// Usage: node scripts/cbb-shot.mjs -> screenshots/otb-cbb-desktop.png, otb-cbb-mobile.png
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const srv = spawn('python3', ['-m', 'http.server', '4893', '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const base = 'http://localhost:4893/'
const log = []
for (const [tag, w, h, mobile] of [['desktop', 1440, 900, false], ['mobile', 390, 844, true]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, timezoneId: 'America/Denver' })
  await ctx.route(u => { const x = new URL(u); return !x.hostname.includes('localhost') && !x.hostname.endsWith('espn.com') }, r => { log.push('BLOCKED ' + r.request().url()); r.abort() })
  const p = await ctx.newPage()
  p.on('pageerror', e => log.push(`pageerror ${tag}: ${String(e).slice(0, 300)}`))
  await p.goto(base + '#/cbb'); await p.waitForSelector('[data-testid=game-card]', { timeout: 60000 }); await p.waitForTimeout(2500)
  const o = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  console.log(tag, 'cards', await p.locator('[data-testid=game-card]').count(), 'overflow', o, 'switch', await p.locator('[data-testid=sim-sport-tabs]').innerText())
  await p.screenshot({ path: `screenshots/otb-cbb-${tag}.png` })
  if (tag !== 'desktop') continue
  await p.locator('[data-testid=game-card]').first().click(); await p.waitForTimeout(4000)
  console.log('game url', p.url())
  const body = await p.locator('main').innerText()
  console.log('game page has 1H/halves:', /1st half|By half|H1/.test(body), 'has Q1:', /\bQ1\b|1st quarter/.test(body))
  for (const t of ['players', 'replay', 'research']) {
    const u = p.url().replace(/\/game\/(\d+).*/, `/game/$1/${t}`); await p.goto(u); await p.waitForTimeout(3500)
    const tx = await p.locator('main').innerText(); console.log(t, tx.length, tx.replace(/\s+/g, ' ').slice(0, 160))
  }
  await p.goto(base + '#/cbb/research'); await p.waitForTimeout(2500); console.log('research', (await p.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 160))
  await p.goto(base + '#/'); await p.waitForSelector('[data-testid=game-card]', { timeout: 60000 }); console.log('nba cards', await p.locator('[data-testid=game-card]').count())
}
console.log(log.join('\n') || 'no page errors')
await b.close(); srv.kill()

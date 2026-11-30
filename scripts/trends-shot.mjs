// Trends feed check: screenshots at 390 and 360 (and a desktop width), overflow and tap target report.
// Usage: OUT=screenshots PREFIX=otb-trends node scripts/trends-shot.mjs
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const OUT = process.env.OUT ?? 'screenshots', PREFIX = process.env.PREFIX ?? 'otb-trends'
const srv = spawn('python3', ['-m', 'http.server', '4873', '-d', 'dist-static'], { stdio: 'ignore' })
for (let i = 0; i < 40; i++) { try { if ((await fetch('http://localhost:4873/')).ok) break } catch { await new Promise(r => setTimeout(r, 250)) } }
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const report = []
for (const [w, mobile] of [[390, true], [360, true], [1280, false]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: mobile ? 800 : 900 }, timezoneId: 'America/Denver', deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile })
  await ctx.route(u => !u.hostname.includes('localhost'), r => r.abort())
  const p = await ctx.newPage()
  p.on('pageerror', e => report.push(`pageerror: ${String(e).slice(0, 160)}`))
  await p.goto('http://localhost:4873/#/research'); await p.waitForSelector('[data-testid=trend-card]', { timeout: 30000 }).catch(() => report.push('NO TREND CARDS'))
  await p.waitForSelector('[data-testid=sim-progress]', { state: 'detached', timeout: 60000 }).catch(() => {})
  await p.waitForTimeout(1500)
  const stat = async (name) => report.push(`${name} @${w}: ` + JSON.stringify(await p.evaluate(() => {
    const iw = innerWidth, small = []
    for (const el of document.querySelectorAll('a, button, select, input')) { const r = el.getBoundingClientRect(); if (r.height && r.height < 40 && !el.closest('svg')) small.push(`${el.tagName.toLowerCase()}:${(el.textContent || '').trim().slice(0, 12)}:${Math.round(r.height)}`) }
    return { overflow: document.documentElement.scrollWidth - iw, cards: document.querySelectorAll('[data-testid=trend-card]').length, count: document.querySelector('[data-testid=trend-count]')?.textContent, small: small.length, smallEx: small.slice(0, 6) }
  })))
  const full = async (name) => {
    const st = await p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important} header.sticky{position:static!important}' })
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(150)
    await p.screenshot({ path: `${OUT}/${PREFIX}-${name}-${w}.png`, fullPage: true }); await st.evaluate(e => e.remove())
  }
  await p.screenshot({ path: `${OUT}/${PREFIX}-top-${w}.png` })
  await stat('feed'); await full('feed')
  // Filters: points only, last 5 trend type
  await p.getByRole('button', { name: 'PTS', exact: true }).first().click()
  await p.getByLabel('Trend type').selectOption('l5'); await p.waitForTimeout(300)
  await stat('pts-l5'); await full('pts-l5')
  await p.getByLabel('Minimum hit rate').selectOption('0.6'); await p.getByLabel('Trend type').selectOption('minutes'); await p.getByRole('button', { name: 'All stats' }).click(); await p.waitForTimeout(300)
  await stat('minutes'); await full('minutes')
  await p.getByLabel('Trend type').selectOption('any'); await p.getByLabel('Minimum hit rate').selectOption('0.8')
  await p.locator('[data-testid=game-chip]').first().click(); await p.waitForTimeout(300)
  await stat('one-game'); await full('one-game')
  await p.getByRole('tab', { name: 'Players tonight' }).click(); await p.waitForSelector('[data-testid=slate-player]'); await p.waitForTimeout(300)
  await stat('players'); await full('players')
  await ctx.close()
}
console.log(report.join('\n'))
await b.close(); srv.kill()

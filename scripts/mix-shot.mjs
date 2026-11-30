// Screenshots of the prop analyzer and replay deck: screenshots/otb-mix-{nba,nfl}-{analyzer,replay}-{desktop,mobile}.png
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const srv = spawn('python3', ['-m', 'http.server', '4891', '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const base = 'http://localhost:4891/'
const log = []
for (const [tag, w, h, mobile] of [['desktop', 1440, 900, false], ['mobile', 390, 844, true]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, timezoneId: 'America/Denver' })
  await ctx.route(u => !new URL(u).hostname.includes('localhost'), r => r.abort())
  const p = await ctx.newPage()
  p.on('pageerror', e => log.push(`${tag} pageerror: ${String(e).slice(0, 300)}`))
  const hide = () => p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important} header{position:static!important}' })
  const over = async n => log.push(`${tag} ${n} overflow ${await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)}px`)
  const shot = async n => { await hide(); await p.screenshot({ path: `screenshots/otb-mix-${n}-${tag}.png`, fullPage: !mobile }); await over(n) }
  for (const lg of ['nba', 'nfl']) {
    const pre = lg === 'nfl' ? 'nfl/' : ''
    await p.goto(base + '#/' + pre); await p.reload()
    await p.waitForSelector('[data-testid=game-card]', { timeout: 30000 })
    const gid = (await p.locator(`a[href*="/${pre}game/"]`).first().getAttribute('href')).split('/game/')[1].split('/')[0]
    await p.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]'), null, { timeout: 120000 })
    await p.goto(base + `#/${pre}research`); await p.waitForTimeout(2500)
    if (mobile) { const c = p.locator('[data-testid=az-pick]').first(); if (await c.count()) { await c.click(); await p.waitForTimeout(800) } else log.push(`${tag} ${lg} no az-pick`) }
    await shot(`${lg}-analyzer`)
    await p.goto(base + `#/${pre}game/${gid}/replay`); await p.waitForTimeout(2000)
    const wb = p.locator('[data-testid=watch-btn]'); if (await wb.count()) await wb.first().click()
    await p.waitForTimeout(1500)
    const fast = p.getByRole('button', { name: '8x' }); if (await fast.count()) await fast.first().click()
    await p.waitForTimeout(14000)
    const pr = p.getByRole('button', { name: 'Props' }); if (await pr.count() && !mobile) { await pr.first().click(); await p.waitForTimeout(300); await p.screenshot({ path: `screenshots/otb-mix-${lg}-replay-props-${tag}.png`, fullPage: true }); await p.getByRole('button', { name: 'Play-by-play' }).first().click().catch(() => {}) }
    await shot(`${lg}-replay`)
  }
  await ctx.close()
}
console.log(log.join('\n'))
await b.close(); srv.kill()

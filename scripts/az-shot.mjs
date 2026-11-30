import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const srv = spawn('python3', ['-m', 'http.server', '4892', '-d', 'dist-static'], { stdio: 'ignore', cwd: '/workspace/propedge' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const base = 'http://localhost:4892/'
for (const [tag, w, h, mobile] of [['desktop', 1440, 900, false], ['mobile', 390, 844, true]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, timezoneId: 'America/Denver' })
  await ctx.route(u => !new URL(u).hostname.includes('localhost'), r => r.abort())
  const p = await ctx.newPage()
  p.on('pageerror', e => console.log('pageerror', String(e).slice(0, 200)))
  for (const lg of ['nba', 'nfl']) {
    const pre = lg === 'nfl' ? 'nfl/' : ''
    await p.goto(base + '#/' + pre); await p.reload()
    await p.waitForSelector('[data-testid=game-card]', { timeout: 30000 })
    await p.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]'), null, { timeout: 120000 })
    await p.goto(base + `#/${pre}research`); await p.waitForTimeout(2500)
    if (!mobile) {
      const cards = await p.locator('[data-testid=az-pick]').allInnerTexts()
      const flags = await p.locator('[data-testid=az-flag]').count()
      console.log(`${lg}: ${cards.length} picks shown, ${flags} flagged`)
      cards.slice(0, 10).forEach((c, i) => console.log(`  ${i + 1}. ${c.replace(/\s*\n\s*/g, ' | ')}`))
    }
    if (mobile) { await p.locator('[data-testid=az-pick]').first().click(); await p.waitForTimeout(800) }
    await p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important} header{position:static!important}' })
    await p.screenshot({ path: `screenshots/otb-mix-${lg}-analyzer-${tag}.png`, fullPage: !mobile })
  }
  await ctx.close()
}
await b.close(); srv.kill()

// screenshots/otb-clean-*: NBA slate, NFL game overview, CBB slate, NBA prop analyzer at desktop and mobile
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const srv = spawn('python3', ['-m', 'http.server', '4894', '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const base = 'http://localhost:4894/'
const log = []
for (const [tag, w, h, mobile] of [['desktop', 1440, 900, false], ['mobile', 390, 844, true]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, timezoneId: 'America/Denver' })
  const p = await ctx.newPage()
  p.on('pageerror', e => log.push(`${tag} pageerror ${String(e).slice(0, 200)}`))
  const shot = async n => { await p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important} header{position:static!important}' }); await p.screenshot({ path: `screenshots/otb-clean-${n}-${tag}.png`, fullPage: false }); log.push(`${tag} ${n} overflow ${await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)}px`) }
  const settle = () => p.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]'), null, { timeout: 120000 }).catch(() => {})
  await p.goto(base + '#/'); await p.waitForSelector('[data-testid=game-card]', { timeout: 30000 }); await settle(); await p.waitForTimeout(800); await shot('nba-slate')
  await p.goto(base + '#/research'); await p.waitForTimeout(2500); await shot('nba-analyzer')
  await p.goto(base + '#/cbb'); await p.reload(); await p.waitForSelector('[data-testid=game-card]', { timeout: 30000 }); await settle(); await p.waitForTimeout(800); await shot('cbb-slate')
  await p.goto(base + '#/nfl'); await p.reload(); await p.waitForSelector('[data-testid=game-card]', { timeout: 30000 }); await settle()
  const gid = (await p.locator('a[href*="/nfl/game/"]').first().getAttribute('href')).split('/game/')[1].split('/')[0]
  await p.goto(base + `#/nfl/game/${gid}/overview`); await p.waitForTimeout(3000); await shot('nfl-overview')
  await ctx.close()
}
console.log(log.join('\n'))
await b.close(); srv.kill()

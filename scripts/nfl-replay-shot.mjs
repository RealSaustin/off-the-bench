// Screenshots of the NFL field on the Overview and the field replay: screenshots/otb-nfl-field-*.png at 1440, 390 and 360 wide.
// Usage: node scripts/nfl-replay-shot.mjs   (NTH picks the game on the slate, default 10)
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const srv = spawn('python3', ['-m', 'http.server', '4882', '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const base = 'http://localhost:4882/'
const log = []
const sizes = [['desktop', 1440, 900, false], ['mobile', 390, 844, true], ['mobile360', 360, 780, true]]
for (const [tag, w, h, mobile] of sizes) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, timezoneId: 'America/Denver' })
  await ctx.route(u => !new URL(u).hostname.includes('localhost'), r => { log.push('BLOCKED ' + r.request().url()); r.abort() })
  const p = await ctx.newPage()
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') log.push(`console ${m.type()}: ${m.text().slice(0, 200)}`) })
  p.on('pageerror', e => log.push(`pageerror: ${String(e).slice(0, 300)}`))
  await p.goto(base + '#/nfl'); await p.waitForSelector('[data-testid=game-card]', { timeout: 30000 })
  const gid = (await p.locator('a[href*="/nfl/game/"]').nth(Number(process.env.NTH ?? 10)).getAttribute('href')).split('/game/')[1]
  await p.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]'), null, { timeout: 90000 })
  const over = async name => console.log(`${tag} ${name.padEnd(12)} overflow ${await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)}px`)
  const hide = () => p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important} header{position:static!important}' })
  const shot = async name => { await hide(); await p.screenshot({ path: `screenshots/otb-nfl-field-${name}-${tag}.png`, fullPage: true }); await over(name); const st = p.locator('[data-testid=field-stage]'); if (await st.count()) await st.screenshot({ path: `screenshots/otb-nfl-field-${name}-${tag}-stage.png` }) }
  // overview
  await p.goto(base + `#/nfl/game/${gid}/overview`); await p.reload()
  await p.waitForSelector('[data-testid=overview-field]', { timeout: 60000 })
  await p.waitForTimeout(600)
  await shot('overview')
  // replay
  await p.goto(base + `#/nfl/game/${gid}/replay`); await p.reload()
  await p.waitForSelector('[data-testid=field-stage]', { timeout: 60000 })
  await p.waitForTimeout(4500)
  await shot('replay-start')
  await p.getByRole('button', { name: '8x' }).click()
  // wait for a touchdown banner
  try { await p.waitForFunction(() => [...document.querySelectorAll('.banner-pop')].some(e => e.textContent.includes('TOUCHDOWN')), null, { timeout: 90000, polling: 100 }); await p.waitForTimeout(500) } catch { log.push(`no TD banner ${tag}`) }
  await shot('replay-td')
  await p.getByRole('button', { name: '1x' }).click()
  await p.getByRole('button', { name: '4x' }).click()
  await p.waitForTimeout(9000)
  await shot('replay-mid')
  await p.getByRole('button', { name: 'Skip to final' }).click()
  await p.waitForSelector('[data-testid=final-overlay]')
  await p.waitForTimeout(700)
  await shot('replay-final')
  await ctx.close()
}
console.log(log.join('\n'))
await b.close(); srv.kill()

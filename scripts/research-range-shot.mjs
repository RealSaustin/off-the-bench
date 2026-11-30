// Research range selector check (5, 10, 20, Season, All, H2H) on NBA and NFL at 1440, 390 and 360 wide.
// Usage: node scripts/research-range-shot.mjs -> screenshots/otb-range-*.png, prints the header and footer text for each range and horizontal overflow.
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const srv = spawn('python3', ['-m', 'http.server', '4885', '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const base = 'http://localhost:4885/'
const log = []
const sizes = [['desktop', 1440, 900, false], ['mobile', 390, 844, true], ['mobile360', 360, 780, true]]
const chartSel = 'section:has([data-testid=trend-strip])'
for (const [tag, w, h, mobile] of sizes) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, timezoneId: 'America/Denver' })
  await ctx.route(u => { const x = new URL(u); return !x.hostname.includes('localhost') && !x.hostname.endsWith('espn.com') }, r => { log.push('BLOCKED ' + r.request().url()); r.abort() })
  const p = await ctx.newPage()
  p.on('pageerror', e => log.push(`pageerror ${tag}: ${String(e).slice(0, 300)}`))
  const over = async name => { const o = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); console.log(`${tag} ${name.padEnd(22)} overflow ${o}px`) }
  const hide = () => p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important} header{position:static!important}' })
  const texts = async name => console.log(`  ${name}: ${(await p.locator('[data-testid=range-avg]').first().innerText()).replace(/\s+/g, ' ')} | ${(await p.locator('[data-testid=range-footer]').first().innerText().catch(() => '')).trim() || (await p.locator('[data-testid=range-empty]').first().innerText().catch(() => '(none)'))}`)
  const pick = async (label, name, sport) => {
    await p.locator(`${chartSel} [role=group][aria-label="Games shown"] button`).filter({ hasText: new RegExp(`^${label}`) }).first().click()
    await p.waitForTimeout(500); await hide()
    await p.locator(chartSel).first().screenshot({ path: `screenshots/otb-range-${sport}-${name}-${tag}.png` })
    await texts(`${sport} ${name}`); await over(`${sport} ${name}`)
  }
  // NBA player page
  await p.goto(base + '#/research'); await p.waitForSelector('[data-testid=research-search]', { timeout: 30000 }); await p.waitForTimeout(1500)
  await hide(); await p.screenshot({ path: `screenshots/otb-range-nba-trends-${tag}.png`, fullPage: false }); await over('nba trends')
  await p.getByRole('tab', { name: 'Players tonight' }).or(p.getByRole('button', { name: 'Players tonight' })).first().click()
  await p.waitForSelector('[data-testid=slate-player]', { timeout: 30000 })
  await hide(); await p.screenshot({ path: `screenshots/otb-range-nba-landing-${tag}.png`, fullPage: false }); await over('nba landing')
  const href = await p.locator('[data-testid=slate-player]').first().getAttribute('href')
  await p.goto(base + href); await p.waitForSelector('[data-testid=game-bars]', { timeout: 30000 }); await p.waitForTimeout(2500)
  await pick('5', 'l5', 'nba')
  await pick('H2H', 'h2h', 'nba')
  await p.locator('[data-testid=hit-rows]').first().screenshot({ path: `screenshots/otb-range-nba-hitrows-${tag}.png` })
  await p.screenshot({ path: `screenshots/otb-range-nba-player-${tag}.png`, fullPage: true })
  // NFL: an offensive player, then a defender, and the same range kept across stat types
  await p.goto(base + '#/nfl/research'); await p.waitForSelector('[data-testid=slate-player]', { timeout: 30000 }); await p.waitForTimeout(800)
  await hide(); await p.screenshot({ path: `screenshots/otb-range-nfl-landing-${tag}.png`, fullPage: false }); await over('nfl landing')
  const nflHref = await p.locator('[data-testid=slate-player]').first().getAttribute('href')
  await p.goto(base + '#' + nflHref.replace(/^#/, '')); await p.waitForSelector('[data-testid=game-bars], [data-testid=range-empty]', { timeout: 30000 }); await p.waitForTimeout(1500)
  await pick('5', 'l5', 'nfl')
  await pick('H2H', 'h2h', 'nfl')
  const statSel = p.locator('select').first()
  const opts = await statSel.locator('option').allInnerTexts()
  if (opts.length > 1) { await statSel.selectOption({ index: 1 }); await p.waitForTimeout(500); await pick('5', `l5-${opts[1].toLowerCase().replace(/[^a-z]+/g, '-')}`, 'nfl') }
  await p.locator('[data-testid=hit-rows]').first().screenshot({ path: `screenshots/otb-range-nfl-hitrows-${tag}.png` })
  await p.screenshot({ path: `screenshots/otb-range-nfl-player-${tag}.png`, fullPage: true })
  await p.goto(base + '#/nfl/research'); await p.waitForSelector('[data-testid=slate-player]'); await p.locator('[aria-label=Position] button', { hasText: /^LB$/ }).click(); await p.waitForTimeout(400)
  const lb = await p.locator('[data-testid=slate-player]').first().getAttribute('href')
  await p.goto(base + '#' + lb.replace(/^#/, '')); await p.waitForSelector('[data-testid=trend-strip]', { timeout: 30000 }); await p.waitForTimeout(800)
  await pick('5', 'l5-defender', 'nfl')
  await pick('H2H', 'h2h-defender', 'nfl')
  await ctx.close()
}
console.log(log.join('\n'))
await b.close(); srv.kill()

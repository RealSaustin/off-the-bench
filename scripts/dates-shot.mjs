// Games date picker (NBA days, NFL weeks and days) and the spoiler free live sim, at 1440, 390 and 360 wide.
// Usage: node scripts/dates-shot.mjs -> screenshots/otb-dates-*.png and otb-live-*.png, prints overflow and checks.
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const srv = spawn('python3', ['-m', 'http.server', '4886', '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const base = 'http://localhost:4886/'
const log = []
const sizes = [['desktop', 1440, 900, false], ['mobile', 390, 844, true], ['mobile360', 360, 780, true]]
for (const [tag, w, h, mobile] of sizes) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, timezoneId: 'America/Denver' })
  await ctx.route(u => { const x = new URL(u); return !x.hostname.includes('localhost') && !x.hostname.endsWith('espn.com') }, r => { log.push('BLOCKED ' + r.request().url()); r.abort() })
  const p = await ctx.newPage()
  p.on('pageerror', e => log.push(`pageerror ${tag}: ${String(e).slice(0, 300)}`))
  const over = async name => { const o = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); console.log(`${tag} ${name.padEnd(24)} overflow ${o}px`) }
  const hide = () => p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important} header{position:static!important}' })
  const shot = async (name, full = false) => { await hide(); await p.screenshot({ path: `screenshots/${name}-${tag}.png`, fullPage: full }); await over(name) }
  const openList = sel => p.evaluate(s => { const el = document.querySelector(s); el.size = Math.min(el.options.length, 12); el.style.height = 'auto'; el.style.backgroundImage = 'none' }, sel)
  const closeList = sel => p.evaluate(s => { const el = document.querySelector(s); el.size = 0; el.style.height = ''; el.style.backgroundImage = '' }, sel)
  const opts = sel => p.evaluate(s => [...document.querySelector(s).options].map(o => `${o.parentElement.tagName === 'OPTGROUP' ? o.parentElement.label + ' > ' : ''}${o.textContent}${o.selected ? ' [selected]' : ''}`), sel)

  // NBA
  await p.goto(base + '#/'); await p.waitForSelector('[data-testid=day-select]', { timeout: 30000 }); await p.waitForSelector('[data-testid=game-card]', { timeout: 30000 }); await p.waitForTimeout(1500)
  if (tag === 'desktop') console.log('NBA options:', (await opts('[data-testid=day-select]')).join(' | '))
  await shot('otb-dates-nba')
  await openList('[data-testid=day-select]'); await shot('otb-dates-nba-open'); await closeList('[data-testid=day-select]')
  const nbaFuture = await p.evaluate(() => [...document.querySelector('[data-testid=day-select]').options].map(o => o.value)[2])
  await p.selectOption('[data-testid=day-select]', nbaFuture)
  await p.waitForSelector('[data-testid=future-note]', { timeout: 10000 }); await p.waitForTimeout(400)
  await p.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]'), null, { timeout: 120000 })
  await shot('otb-dates-nba-future')
  console.log(`${tag} NBA ${nbaFuture}: ${await p.locator('[data-testid=game-card]').count()} cards, future chips ${await p.locator('[data-testid=future-chip]').count()}`)
  await p.locator('[data-testid=game-card]').first().click()
  await p.waitForSelector('[data-testid=future-note]', { timeout: 10000 })
  await p.waitForFunction(() => !document.body.innerText.includes('Simulating this game'), null, { timeout: 120000 }); await p.waitForTimeout(500)
  await shot('otb-dates-nba-futuregame')
  const nbaGame = p.url().split('#')[1]
  await p.goto(base + '#' + nbaGame + '/replay'); await p.waitForTimeout(3500)
  if (tag !== 'mobile360') await shot('otb-live-nba-playing')

  // NFL
  await p.goto(base + '#/nfl'); await p.waitForSelector('[data-testid=day-select]', { timeout: 30000 }); await p.waitForSelector('[data-testid=game-card]', { timeout: 30000 }); await p.waitForTimeout(1500)
  if (tag === 'desktop') console.log('NFL options:', (await opts('[data-testid=day-select]')).join(' | '))
  await shot('otb-dates-nfl')
  await openList('[data-testid=day-select]'); await shot('otb-dates-nfl-open'); await closeList('[data-testid=day-select]')
  const wk = await p.evaluate(() => [...document.querySelector('[data-testid=day-select]').options].map(o => o.value).filter(v => v.startsWith('w')).pop())
  await p.selectOption('[data-testid=day-select]', wk)
  await p.waitForSelector('[data-testid=future-note]', { timeout: 10000 })
  await p.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]'), null, { timeout: 240000 })
  await shot('otb-dates-nfl-nextweek')
  console.log(`${tag} NFL ${wk}: ${await p.locator('[data-testid=game-card]').count()} cards`)
  await p.locator('[data-testid=game-card]').first().click()
  await p.waitForSelector('[data-testid=future-note]', { timeout: 10000 })
  await p.waitForFunction(() => !document.body.innerText.includes('Simulating this game'), null, { timeout: 120000 }); await p.waitForTimeout(500)
  await shot('otb-dates-nfl-futuregame')
  // Live sim: nothing played and no score anywhere before Watch, no list of run scores, the final only at the end
  const g = p.url().split('#')[1]
  await p.goto(base + '#' + g + '/replay'); await p.waitForSelector('[data-testid=watch-start]', { timeout: 30000 }); await p.waitForTimeout(400)
  const pre = await p.evaluate(() => ({ runs: document.querySelectorAll('[aria-label="Pick a simulated game"]').length, strip: !!document.querySelector('[data-testid=scorestrip]'), final: !!document.querySelector('[data-testid=final-overlay],[data-testid=final-results]') }))
  console.log(`${tag} NFL live before Watch: run list ${pre.runs}, scorestrip ${pre.strip}, final ${pre.final}`)
  await shot('otb-live-nfl-start')
  await p.click('[data-testid=watch-btn]'); await p.waitForSelector('[data-testid=scorestrip]'); await p.waitForTimeout(500)
  console.log(`${tag} NFL live at kickoff: score ${(await p.locator('[data-testid=scorestrip]').innerText()).replace(/\s+/g, ' ')}, final shown ${await p.locator('[data-testid=final-overlay]').count()}, sim-another ${await p.locator('[data-testid=sim-another]').count()}`)
  await p.waitForTimeout(5000)
  await shot('otb-live-nfl-playing')
  await p.getByRole('button', { name: 'Skip to the end' }).click(); await p.waitForSelector('[data-testid=final-overlay]'); await p.waitForTimeout(600)
  console.log(`${tag} NFL live after the end: ${(await p.locator('[data-testid=scorestrip]').innerText()).replace(/\s+/g, ' ')}, sim-another ${await p.locator('[data-testid=sim-another]').count()}`)
  await shot('otb-live-nfl-final')
  await ctx.close()
}
await b.close(); srv.kill()
console.log(log.length ? log.join('\n') : 'no page errors, no blocked requests')

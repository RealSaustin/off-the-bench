// Mobile pass check: full page screenshots at 390 and 360 for each major page, horizontal overflow and tap target report.
// Usage: OUT=screenshots PREFIX=otb-m2 node scripts/m2-shot.mjs
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const OUT = process.env.OUT ?? 'screenshots', PREFIX = process.env.PREFIX ?? 'otb-m2'
const srv = spawn('python3', ['-m', 'http.server', '4871', '-d', 'dist-static'], { stdio: 'ignore' })
for (let i = 0; i < 40; i++) { try { if ((await fetch('http://localhost:4871/')).ok) break } catch { await new Promise(r => setTimeout(r, 250)) } }
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const base = 'http://localhost:4871/'
const report = []
async function measure(p, name, w) {
  const r = await p.evaluate(() => {
    const iw = window.innerWidth
    const over = document.documentElement.scrollWidth - iw
    const wide = []
    for (const el of document.querySelectorAll('body *')) {
      const b = el.getBoundingClientRect()
      if (b.width > 0 && b.right > iw + 1 && !el.closest('[data-scroll]') && !el.closest('.overflow-x-auto') && !el.closest('.no-scrollbar') && !el.closest('.scroll-row') && !el.closest('svg') && getComputedStyle(el).position !== 'fixed') wide.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 50)} r=${Math.round(b.right)}`)
    }
    const small = []
    for (const el of document.querySelectorAll('a, button, select, input, [role=tab]')) {
      const b = el.getBoundingClientRect(), cs = getComputedStyle(el)
      if (b.width === 0 || b.height === 0 || cs.visibility === 'hidden' || el.closest('svg') || el.type === 'hidden') continue
      if (b.height < 40) small.push(`${el.tagName.toLowerCase()}:${(el.textContent || el.getAttribute('aria-label') || el.placeholder || '').trim().slice(0, 14)}:${Math.round(b.height)}`)
    }
    const tiny = [...document.querySelectorAll('body *')].filter(el => !el.closest('svg') && el.childNodes.length && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(el).fontSize) < 11).length
    return { over, wide: wide.slice(0, 4), small: small.length, smallEx: small.slice(0, 5), tiny }
  })
  report.push(`${name} @${w}: overflow ${r.over}px, small taps ${r.small} ${JSON.stringify(r.smallEx)}, text under 11px: ${r.tiny}${r.wide.length ? ' WIDE ' + r.wide.join(' ; ') : ''}`)
}
for (const w of [390, 360]) {
  const ctx = await b.newContext({ viewport: { width: w, height: 800 }, timezoneId: 'America/Denver', deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  await ctx.route(u => !u.hostname.includes('localhost'), r => r.abort())
  const p = await ctx.newPage()
  p.on('pageerror', e => report.push(`pageerror: ${String(e).slice(0, 160)}`))
  const shot = async (name, { wait = 1200, full = true, before } = {}) => {
    await p.waitForTimeout(wait)
    if (before) await before()
    await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(150)
    await measure(p, name, w)
    // A full page capture would draw the fixed bottom bar and sticky header mid page, so park them for it. The viewport shots show them in place.
    const st = await p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important} header.sticky{position:static!important}' })
    await p.screenshot({ path: `${OUT}/${PREFIX}-${name}-${w}.png`, fullPage: full })
    await st.evaluate(e => e.remove())
  }
  await p.goto(base + '#/'); await p.waitForSelector('a[href*="/game/"]', { timeout: 20000 })
  await p.waitForSelector('[data-testid=sim-progress]', { state: 'detached', timeout: 90000 }).catch(() => {})
  await p.screenshot({ path: `${OUT}/${PREFIX}-slate-viewport-${w}.png` })
  await shot('slate')
  const gh = (await p.locator('a[href*="/game/"]').first().getAttribute('href')).replace(/^#/, '').replace(/\/[a-z]+$/, '')
  const go = async (path, sel) => { await p.goto(base + '#' + path); if (sel) await p.waitForSelector(sel, { timeout: 25000 }) }
  await go(gh); await shot('game-overview', { wait: 2500 })
  await go(gh + '/players', '[data-testid=prop-card]'); await shot('props-grid', { wait: 2500 })
  await shot('props-open', { wait: 300, before: async () => { await p.locator('[data-testid=prop-card] button[aria-expanded]').first().click(); await p.waitForSelector('[data-testid=game-research] [data-testid=game-bars]', { timeout: 20000 }); await p.waitForTimeout(500) } })
  await p.evaluate(() => window.scrollTo(0, 0)); await p.screenshot({ path: `${OUT}/${PREFIX}-props-viewport-${w}.png` })
  await go(gh + '/game'); await shot('game-props', { wait: 2000 })
  await go(gh + '/sgp'); await shot('parlay', { wait: 2000 })
  await go(gh + '/replay'); await shot('replay', { wait: 3500 })
  await go('/model'); await shot('model', { wait: 2000 })
  await go('/about'); await shot('about')
  await go('/research', '[data-testid=trend-card]'); await shot('research-landing', { wait: 800 })
  await p.getByRole('tab', { name: 'Players tonight' }).click(); await p.waitForSelector('[data-testid=slate-player]')
  await shot('research-players', { wait: 500 })
  const rh = (await p.locator('[data-testid=slate-player]').first().getAttribute('href'))
  await go(rh.replace(/^#/, ''), '[data-testid=game-bars]'); await shot('research-player', { wait: 2000 })
  await ctx.close()
}
console.log(report.join('\n'))
await b.close(); srv.kill()

// Home games first checks against the built site with real ESPN data: guest startup, mobile scrolling, game page destinations,
// the lineup card and a lineup change. node scripts/home-check.mjs [dir]
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const DIR = process.argv[2] || 'dist-static', PORT = 4961, URL0 = `http://127.0.0.1:${PORT}/`
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '-d', DIR], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const fails = [], ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails.push(m) }
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const relay = async route => { try { const r = await fetch(route.request().url()); const acao = r.headers.get('access-control-allow-origin'); route.fulfill({ status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/json', ...(acao ? { 'access-control-allow-origin': acao } : {}) }, body: Buffer.from(await r.arrayBuffer()) }) } catch { route.abort() } }
const mk = async (w, extra = {}) => { const ctx = await b.newContext({ viewport: { width: w, height: 844 }, timezoneId: 'America/Denver', isMobile: w < 600, hasTouch: w < 600, ...extra }); await ctx.route(/espn(cdn)?\.com|open-meteo\.com|otb-auth/, relay); return ctx }
const errs = []
// 1. Guest startup: no gate, games tappable, no intro
for (const w of [390, 1280]) {
  const ctx = await mk(w), p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)))
  await p.goto(URL0); const got = await p.waitForSelector('[data-testid=home-row]', { timeout: 20000 }).then(() => true).catch(() => false)
  ok(got, `${w}: signed-out first visit shows game rows`)
  ok(!(await p.$('[data-testid=sign-gate]')), `${w}: no sign-in gate on launch`)
  ok(!(await p.$('#otb-intro:not([hidden])')), `${w}: no intro overlay by default`)
  const first = await p.$eval('[data-testid=home] section', s => s.getAttribute('data-testid')).catch(() => '')
  ok(['home-live', 'home-next', 'home-favs'].includes(first), `${w}: first section is ${first}`)
  const cols = await p.$$eval('[data-testid=home-row]', rs => new Set(rs.slice(0, 6).map(r => Math.round(r.getBoundingClientRect().left))).size)
  ok(w < 600 ? cols === 1 : cols === 2, `${w}: ${cols} column(s) of rows`)
  if (w < 600) {
    ok(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 0, '390: no sideways overflow')
    const full = await p.$eval('[data-testid=home-row]', r => r.getBoundingClientRect().width)
    ok(full >= 340, `390: rows are full width (${Math.round(full)}px)`)
    await p.mouse.wheel(0, 2500); await p.waitForTimeout(400)
    ok(await p.evaluate(() => scrollY > 300), '390: Home scrolls vertically')
    ok(!(await p.$('[data-testid=fav-empty]')) || await p.$eval('[data-testid=fav-empty]', e => { const all = [...document.querySelectorAll('[data-testid=home] > *')]; return all.indexOf(e) > 1 }), '390: empty favorites prompt is not on top')
    // Account sign in still reachable from More
    await p.goto(URL0 + '#/more'); ok(await p.waitForSelector('[data-testid=account-signin]', { timeout: 10000 }).then(() => true).catch(() => false), 'More: Sign in still available')
    ok(!!(await p.$('[data-testid=intro-switch]')), 'More: raccoon intro toggle')
    await p.click('[data-testid=account-signin]'); ok(await p.waitForSelector('[data-testid=sign-gate]', { timeout: 5000 }).then(() => true).catch(() => false), 'Sign in opens on request')
    await p.click('[data-testid=continue-guest]'); ok(!(await p.$('[data-testid=sign-gate]')), 'Sign in can be dismissed')
  }
  // 2. Destinations by status
  if (w >= 600) {
    for (const st of ['pre', 'in', 'post']) {
      await p.goto(URL0); await p.waitForSelector('[data-testid=home-row]', { timeout: 20000 }).catch(() => {})
      const row = await p.$(`[data-testid=home-row][data-state=${st}]`)
      if (!row) { console.log(`skip no ${st} game on Home right now`); continue }
      await row.click(); await p.waitForSelector('[data-testid=game-tabs] [aria-selected=true]', { timeout: 15000 }).catch(() => {})
      await p.waitForTimeout(1500)
      const sel = await p.$eval('[data-testid=game-tabs] [aria-selected=true]', e => e.textContent).catch(() => '')
      const want = st === 'pre' ? 'Preview' : st === 'in' ? 'Feed' : 'Recap'
      ok(sel === want, `${st} game opens on ${want} (got ${sel})`)
      if (st === 'pre') ok(await p.waitForSelector('[data-testid=sim-cta]', { timeout: 8000 }).then(() => true).catch(() => false) || !!(await p.$('[data-testid=sim-link]')), 'pregame: Simulate this game on top of the preview')
      // a picked tab sticks in the link and is honored on reload
      const tabs = await p.$$('[data-testid=game-tabs] [role=tab]')
      const last = tabs[tabs.length - 1]; const lbl = await last.textContent(); await last.click(); await p.waitForTimeout(300)
      ok(/[?&]tab=home/.test(await p.evaluate(() => location.hash)), `${st}: picked tab goes in the link`)
      await p.reload(); await p.waitForSelector('[data-testid=game-tabs] [aria-selected=true]', { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(1200)
      ok(await p.$eval('[data-testid=game-tabs] [aria-selected=true]', e => e.textContent).catch(() => '') === lbl, `${st}: linked tab not overridden on open`)
    }
    // 3. Lineup card and lineup change
    await p.goto(URL0); await p.waitForSelector('[data-testid=home-row]', { timeout: 20000 }).catch(() => {})
    await p.waitForTimeout(1500)
    const card = await p.$('[data-testid=lineup-card]')
    if (!card) console.log('skip no pregame sim matchup for the lineup card right now')
    else {
      const order = await p.evaluate(() => { const kids = [...document.querySelectorAll('[data-testid=home] > *')]; const c = kids.findIndex(k => k.matches('[data-testid=lineup-card]')); const g = kids.findIndex(k => k.querySelector('[data-testid=home-row]')); return { c, g } })
      ok(order.g >= 0 && order.c > order.g, 'lineup card sits below the first games')
      await card.click()
      const open = await p.waitForSelector('[data-testid=lineup-toggle][aria-expanded=true]', { timeout: 60000 }).then(() => true).catch(() => false)
      ok(open, 'lineup card opens the sim with the lineup list open')
      await p.waitForSelector('text=Simulating this game', { state: 'detached', timeout: 90000 }).catch(() => {})
      const sw = await p.$('[data-testid=lineup-panel] li button:not([disabled])')
      if (sw) {
        await sw.click()
        const imp = await p.waitForSelector('[data-testid=lineup-impact]', { timeout: 30000 }).then(() => true).catch(() => false)
        ok(imp, 'lineup change shows the win chance panel')
        await p.waitForFunction(() => document.querySelector('[data-testid=impact-delta]'), null, { timeout: 90000 }).catch(() => {})
        const t = await p.$$eval('[data-testid=impact-row]', rs => rs.map(r => r.textContent)).catch(() => [])
        console.log('     impact:', t.join(' | '))
        ok(t.length === 2 && t.every(x => /%.*→.*%/.test(x) && /(pts|No change)/.test(x)), 'baseline, updated and point change shown for both teams')
        ok(!!(await p.$('[data-testid=watch-sim]')) && /replay/i.test(await p.$eval('[data-testid=watch-sim]', e => e.textContent)), 'Watch replay is a separate, labeled action')
      } else ok(false, 'found a player switch')
    }
  }
  await ctx.close()
}
ok(!errs.length, `no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' / ') : ''}`)
await b.close(); srv.kill()
console.log(fails.length ? `${fails.length} FAILED` : 'ALL OK')

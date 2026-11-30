// Headless screenshots of the built static site. Usage: node scripts/screenshots.mjs [stage]
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
const PORT = 4799
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
mkdirSync('screenshots', { recursive: true })
const slate = JSON.parse(readFileSync('public/data/slate.json', 'utf8'))
const games = slate.games
const gid = process.env.GAME ?? games[0].id
const base = `http://localhost:${PORT}/`
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const ESPN = /^https:\/\/site(\.web)?\.api\.espn\.com\//
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const out = (n) => `screenshots/otb-${n}.png`
async function ready(page) { await page.waitForSelector('[data-testid=game-card]', { timeout: 120000 }); await page.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]'), null, { timeout: 180000 }).catch(() => {}) }
try {
  const page = await browser.newPage({ userAgent: UA, timezoneId: 'America/Denver', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  page.on('pageerror', e => console.log('PAGEERROR', e.message))
  page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text()) })
  const reqs = []; page.on('request', r => { const u = r.url(); if (!u.startsWith(base) && !u.startsWith('blob:') && !u.startsWith('data:') && !ESPN.test(u)) reqs.push(u) })
  await page.goto(base); await ready(page); await page.waitForTimeout(1500)
  await page.screenshot({ path: out('home'), fullPage: true })
  const go = async (tab, name, after) => { await page.goto(`${base}#/game/${gid}/${tab}`); await page.waitForTimeout(1500); if (after) await after(); await page.screenshot({ path: out(name), fullPage: true }) }
  await go('overview', 'game-overview')
  await go('players', 'player-props')
  await go('players', 'first-basket', async () => { await page.getByRole('button', { name: /First basket and first events/ }).click(); await page.waitForTimeout(500) })
  await go('game', 'game-props')
  await go('replay', 'replay', async () => { await page.waitForTimeout(2500) })
  await go('sgp', 'parlay', async () => { const b = page.getByRole('button', { name: /Load an example/ }); await b.waitFor({ timeout: 120000 }); await b.click(); await page.waitForTimeout(800) })
  await go('replay', 'replay-top', async () => { await page.waitForTimeout(2500); await page.getByRole('button', { name: /top down/i }).click(); await page.waitForTimeout(2500) })
  await page.goto(`${base}#/model`); await page.waitForTimeout(800); await page.screenshot({ path: out('model-report'), fullPage: true })
  const m = await browser.newPage({ userAgent: UA, timezoneId: 'America/Denver', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  await m.goto(base); await ready(m); await m.waitForTimeout(1000); await m.screenshot({ path: out('mobile-home'), fullPage: false })
  await m.goto(`${base}#/game/${gid}/players`); await m.waitForTimeout(1500); await m.screenshot({ path: out('mobile-props'), fullPage: false })
  await m.goto(`${base}#/game/${gid}/replay`); await m.waitForTimeout(4000); await m.screenshot({ path: out('mobile-replay'), fullPage: false })
  await m.goto(`${base}#/model`); await m.waitForTimeout(1200); await m.screenshot({ path: out('mobile-model'), fullPage: false })
  console.log('outside requests other than ESPN:', reqs.length, reqs.slice(0, 5))
} finally { await browser.close(); srv.kill() }

// Screenshot of the About page from the built site. Usage: node scripts/about-shot.mjs
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const srv = spawn('python3', ['-m', 'http.server', '4801', '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, timezoneId: 'America/Denver' })
await p.goto('http://localhost:4801/#/about'); await p.waitForTimeout(1500)
await p.screenshot({ path: 'screenshots/otb-about.png', fullPage: true })
await b.close(); srv.kill()

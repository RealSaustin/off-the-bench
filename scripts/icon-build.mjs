// Builds the OTB monogram app icon as SVG and renders the PNG sizes with Chrome. node scripts/icon-build.mjs
import { chromium } from 'playwright-core'
import { writeFileSync } from 'node:fs'
const BONE = '#F6F1E6', ORANGE = '#FF6700', BG = '#1d1d1d'
// Letters drawn upright on a 150 tall baseline, then slanted and tilted like the wordmark
const O = 'M26,0 H94 Q120,0 120,26 V124 Q120,150 94,150 H26 Q0,150 0,124 V26 Q0,0 26,0 Z M50,40 H70 Q76,40 76,46 V104 Q76,110 70,110 H50 Q44,110 44,104 V46 Q44,40 50,40 Z'
const T = 'M130,0 H240 V42 H206 V150 H164 V42 H130 Z'
const B = 'M250,0 H330 Q356,0 356,26 V44 Q356,62 342,70 Q364,80 364,102 V124 Q364,150 338,150 H250 Z M292,32 H310 Q316,32 316,38 V52 Q316,58 310,58 H292 Z M292,92 H314 Q320,92 320,98 V114 Q320,120 314,120 H292 Z'
const BENCH = 'M-8,170 H376 L368,194 H-2 Z M22,194 H50 L42,252 H12 Z M316,194 H344 L370,252 H340 Z'
const mark = (s) => `<g transform="translate(256 262) scale(${s}) rotate(-5) skewX(-11) translate(-184 -126)">
  <path d="${O}" fill="${ORANGE}" fill-rule="evenodd"/>
  <path d="${T}" fill="${BONE}"/>
  <path d="${B}" fill="${BONE}" fill-rule="evenodd"/>
  <path d="${BENCH}" fill="${BONE}"/>
</g>`
const svg = (s = 0.86) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
<defs><radialGradient id="glow" cx="50%" cy="40%" r="62%"><stop offset="0" stop-color="${ORANGE}" stop-opacity=".26"/><stop offset=".55" stop-color="${ORANGE}" stop-opacity=".07"/><stop offset="1" stop-color="${ORANGE}" stop-opacity="0"/></radialGradient></defs>
<rect width="512" height="512" fill="${BG}"/><rect width="512" height="512" fill="url(#glow)"/>
${mark(s)}
</svg>`
// Favicon: tighter, so it reads at 16 to 32 px
const fav = svg(1.12)
writeFileSync('public/brand/otb-icon.svg', svg())
writeFileSync('public/brand/otb-icon-maskable.svg', svg(0.78))
writeFileSync('public/favicon.svg', fav)
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const p = await b.newPage()
const shot = async (src, n, out) => { await p.setViewportSize({ width: n, height: n }); await p.setContent(`<style>*{margin:0}svg{display:block;width:${n}px;height:${n}px}</style>${src}`); await p.screenshot({ path: out, clip: { x: 0, y: 0, width: n, height: n } }) }
await shot(svg(), 192, 'public/brand/icon-192.png')
await shot(svg(), 512, 'public/brand/icon-512.png')
await shot(svg(0.78), 512, 'public/brand/icon-maskable-512.png')
await shot(svg(), 180, 'public/brand/apple-touch-icon-180.png')
for (const n of [16, 32, 48, 64]) await shot(fav, n, `/workspace/xm/fav-${n}.png`)
await b.close()

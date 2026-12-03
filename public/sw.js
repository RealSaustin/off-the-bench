/* Off the Bench service worker.
   App shell and hashed static files are cached so the app opens fast and offline.
   Live data is never served stale: ESPN APIs and any other cross-origin JSON go straight to the network. */
const SHELL = 'otb-shell-v12', STATIC = 'otb-static-v10', DATA = 'otb-data-v1'
const KEEP = [SHELL, STATIC, DATA]
const BASE = new URL('./', self.location).href
const PRECACHE = ['./', './index.html', './manifest.webmanifest', './brand/icon-192.png', './brand/icon-512.png', './brand/apple-touch-icon-180.png', './brand/favicon-32.png', './brand/wordmark-240.webp', './brand/raccoon-160.webp']
// Intro images live in STATIC (where the fetch handler looks for images), so the Low Power Mode fallback is instant from the second launch
// The intro is opt in now (home-games-first-2026-12-03), so nothing of it is downloaded at install; it caches on first play instead
const PRESTATIC = []

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL)
    await Promise.all(PRECACHE.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => null)))
    // The built bundles named in index.html, so the first offline open works too
    const html = await (await c.match('./index.html'))?.text().catch(() => '') ?? ''
    const files = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map(m => m[1]).concat(PRESTATIC)
    const st = await caches.open(STATIC)
    await Promise.all(files.map(u => st.add(new Request(u, { cache: 'reload' })).catch(() => null)))
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => !KEEP.includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()))
})

async function trim(name, max) {
  const c = await caches.open(name), ks = await c.keys()
  for (let i = 0; i < ks.length - max; i++) await c.delete(ks[i])
}
async function networkFirst(req, name, fallback) {
  const c = await caches.open(name)
  try {
    // no-cache revalidates with the CDN, so baked JSON (proptrack, research) cannot sit on
    // max-age / stale-while-revalidate for hours after a morning grade.
    const r = await fetch(req, { cache: 'no-cache' })
    if (r.ok) c.put(fallback ?? req, r.clone())
    return r
  } catch (err) {
    const hit = await c.match(fallback ?? req)
    if (hit) return hit
    throw err
  }
}
async function cacheFirst(req, name, max) {
  const c = await caches.open(name), hit = await c.match(req)
  // An opaque copy (from a plain <img>) cannot answer a CORS fetch (share images draw ESPN art on a canvas): go to the network
  if (hit && !(req.mode === 'cors' && hit.type === 'opaque')) return hit
  const r = await fetch(req)
  if (r.ok || r.type === 'opaque') { c.put(req, r.clone()); trim(name, max) }
  return r
}

self.addEventListener('fetch', e => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  // Pages (hash routes all load index.html): network first, cached shell when offline
  // Privacy and Terms are real static HTML. Do not fall back to the app shell, or a crawler or a signed-in PWA would get the app instead of the policy.
  if (req.mode === 'navigate') { if (/\/(privacy|terms)(\/|$)/.test(url.pathname)) return; e.respondWith(networkFirst(req, SHELL, new URL('./index.html', BASE).href)); return }
  if (url.origin === self.location.origin) {
    if (!url.href.startsWith(BASE)) return
    // The intro clip: left to the browser (media range requests do not mix with a cache-first worker)
    if (/\.(mp4|webm)$/.test(url.pathname)) {
      // The intro clip read with fetch() (no Range header): cache first, so the second launch plays it instantly. Media element range requests stay with the browser.
      if (/\/intro\//.test(url.pathname) && !req.headers.has('range') && req.destination !== 'video') e.respondWith(cacheFirst(req, STATIC, 120))
      return
    }
    // Hashed bundles, fonts and brand art never change under the same name
    if (/\/(assets|brand)\//.test(url.pathname) || /\.(woff2?|png|svg|ico|webp|jpg)$/.test(url.pathname)) { e.respondWith(cacheFirst(req, STATIC, 120)); return }
    // Baked sim data: fresh when online, last copy when offline
    if (/\.json$/.test(url.pathname)) { e.respondWith(networkFirst(req, DATA)); return }
    return
  }
  // ESPN team logos and headshots only; ESPN score and play APIs are left to the network (never cached)
  if (/(^|\.)espncdn\.com$/.test(url.hostname) && /\.(png|jpg|jpeg|webp|svg)$/i.test(url.pathname)) { e.respondWith(cacheFirst(req, STATIC, 400)); return }
})

/* Game alerts (Web Push from the Off the Bench push worker). Payload: { title, body, tag, url, ts, silent?, link? }.
   One notification per game (tag), replaced as the game moves on; a tap opens that game. */
self.addEventListener('push', e => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch { d = { body: e.data ? e.data.text() : '' } }
  const title = d.title || 'Off the Bench'
  e.waitUntil(self.registration.showNotification(title, {
    // silent: a period break replacing the score alert sent moments earlier (same tag, no second buzz)
    body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag && !d.silent, silent: !!d.silent, timestamp: d.ts || Date.now(),
    icon: './brand/icon-192.png?v=4', badge: './brand/favicon-32.png', data: { url: d.url || './', link: /^https:\/\/([a-z0-9-]+\.)*espn\.com\//.test(d.link || '') ? d.link : undefined },
  }))
})
self.addEventListener('notificationclick', e => {
  e.notification.close()
  // Team news: the ESPN story opens in its own tab; the app stays where it was
  if (e.notification.data?.link) { e.waitUntil(self.clients.openWindow(e.notification.data.link)); return }
  const url = new URL(e.notification.data?.url || './', BASE).href
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const w = wins.find(c => c.url.startsWith(BASE))
    if (w) { await w.focus().catch(() => null); if ('navigate' in w) { const r = await w.navigate(url).catch(() => null); if (r) return } w.postMessage({ type: 'otb-open', url }); return }
    await self.clients.openWindow(url)
  })())
})

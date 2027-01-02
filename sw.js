/* Perks service worker. It only does alerts. Nothing is cached here, so the app is always the newest one. */
const BASE = self.registration.scope;
const hashOf = u => { const s = String(u || ''), g = s.match(/#\/scores\/\w+\/(\d+)/), t = s.match(/#\/team\/(\w+)\/(\d+)/); return g ? '#game-' + g[1] : t ? `#team-${t[1]}-${t[2]}` : (s.match(/#[\w-]+$/) || ['#home'])[0]; };
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { }
  e.waitUntil(self.registration.showNotification(String(d.title || 'Perks'), { body: String(d.body || ''), tag: d.tag || 'perks', renotify: !d.silent, silent: !!d.silent, icon: BASE + 'icon-192.png', timestamp: d.ts || Date.now(), data: { h: hashOf(d.url), link: /^https:\/\/([a-z0-9-]+\.)*espn\.com\//.test(d.link || '') ? d.link : '' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const { h = '#home', link } = e.notification.data || {};
  e.waitUntil((async () => {
    if (link) return self.clients.openWindow(link);
    const w = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find(c => c.url.startsWith(BASE)); if (!w) return self.clients.openWindow(BASE + h);
    w.postMessage({ go: h }); return w.focus();
  })());
});

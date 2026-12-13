// Network-first service worker: always tries the server, falls back to cache offline.
// /api/ requests are never cached, so light states are always live.
const CACHE = 'usage-v106';
const SHELL = ['/', '/app.css', '/app.js', '/worldmap.js', '/terminal-demo.css', '/terminal-demo.js', '/mascot.css', '/mascot.js', '/livefeed.css', '/livefeed.js', '/syspage.css', '/syspage.js', '/homeedit.css', '/homeedit.js', '/apple.css', '/manifest.webmanifest', '/icon-192.png', '/shift', '/shift.css', '/shift.js', '/shift.webmanifest', '/shift-icon-192.png', '/whatsnew.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && new URL(e.request.url).origin === location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match(new URL(e.request.url).pathname.startsWith('/shift') ? '/shift' : '/')))
  );
});

// Alerts from the server (heat, Railway, Claude usage)
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Jarvis', {
    body: d.body || '', tag: d.tag || undefined, icon: '/icon-192.png', badge: '/icon-192.png', data: { url: d.url || '/' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) return c.focus(); }
    return self.clients.openWindow(url);
  }));
});

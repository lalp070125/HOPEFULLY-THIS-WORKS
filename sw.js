// Network-first service worker: always tries the server, falls back to cache offline.
// On bad WiFi the server may not answer at all, so after SLOW_MS the saved copy is used instead (the network
// answer still refreshes the cache for next time): Shift Board and HOME open from the phone instead of a black screen.
// /api/ requests are never cached, so light states are always live (Shift Board keeps its own copy of its data).
const SLOW_MS = 3000;
let slowUntil = 0; // after one slow or failed answer, the next ones (the page's own files) come from the phone at once for a while
const CACHE = 'usage-v159';
const SHELL = ['/', '/app.css', '/app.js', '/worldmap.js', '/terminal-demo.css', '/terminal-demo.js', '/mascot.css', '/mascot.js', '/livefeed.css', '/livefeed.js', '/syspage.css', '/syspage.js', '/homeedit.css', '/homeedit.js', '/apple.css', '/manifest.webmanifest', '/icon-192.png', '/shift', '/shift.css', '/shift.js', '/shift.webmanifest', '/shift-icon-192.png', '/shift-touch-icon.png', '/shift-lab', '/shift-lab.css', '/shift-lab.js', '/whatsnew.js', '/shift-study.html', '/fonts/anton.woff2', '/fonts/montserrat.woff2', '/fonts/montserrat-i800.woff2'];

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
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const page = req.mode === 'navigate';
  // the saved copy; a page falls back to its app's start page, anything else to nothing
  const saved = () => caches.match(req, { ignoreSearch: true }).then((hit) => hit || (page ? caches.match(url.pathname.startsWith('/shift-lab') ? '/shift-lab' : url.pathname.startsWith('/shift') ? '/shift' : '/') : undefined));
  const net = fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  });
  e.waitUntil(net.then(() => {}, () => {})); // let a slow answer finish and refresh the cache
  e.respondWith(new Promise((resolve) => {
    let done = false;
    const give = (res) => { if (!done && res) { done = true; resolve(res); } return !!res; };
    const bad = () => { slowUntil = Date.now() + 15000; };
    const timer = setTimeout(() => { bad(); saved().then(give); }, Date.now() < slowUntil ? 0 : SLOW_MS); // slow: use the saved copy if there is one, else keep waiting
    net.then((res) => { clearTimeout(timer); if (res.status >= 502 && res.status <= 504) { bad(); saved().then((s) => give(s || res)); } else { if (!done) slowUntil = 0; give(res); } }, // server down: the saved copy
      () => { clearTimeout(timer); bad(); saved().then((res) => { if (!give(res) && !done) { done = true; resolve(Response.error()); } }); });
  }));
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

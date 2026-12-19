// Offline support: try the network first (so updates show at once), fall back to the cache when offline.
const CACHE = 'steadfast-v3';
const FILES = ['./', 'index.html', 'app.css', 'data.js', 'prayer.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const timeout = new Promise(res => setTimeout(res, 3000));
  const net = fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  });
  e.respondWith(
    Promise.race([net, timeout])
      .then(res => res || caches.match(e.request, { ignoreSearch: true }).then(hit => hit || net))
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

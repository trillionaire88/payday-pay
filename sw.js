const CACHE='paydaypay-v5';
// Relative paths so the app also works from a sub-folder address such as
// https://<user>.github.io/payday-pay/
const ASSETS=['./', './index.html', './lib.js', './manifest.json', './icon-192.png', './icon-512.png', './icon-192-maskable.png', './icon-512-maskable.png', './privacy.html'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  // Only answer same-origin GET requests from the cache.
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: e.request.mode === 'navigate' }).then(r => r || fetch(e.request).catch(() =>
      // Offline and not cached: any page address falls back to the app itself.
      e.request.mode === 'navigate' ? caches.match('./index.html') : Response.error()))
  );
});

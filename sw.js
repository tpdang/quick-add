// Keeps the app's own files on the phone so it still opens offline.
// The page itself is always checked for a newer version first (GitHub Pages answers in a blink);
// the saved copy is used only when the network is slow (over 2 seconds) or offline.
// Data always comes fresh from the Apps Script; only these files are cached.
const VERSION = 'qa-7';
const FILES = ['./', 'index.html', 'parse.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async cache => {
    const network = fetch(e.request, { cache: 'no-cache' }).then(res => {
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    });
    const saved = await cache.match(e.request, { ignoreSearch: true });
    if (!saved) return network;
    const slow = new Promise(r => setTimeout(() => r(saved), 2000));
    return Promise.race([network.catch(() => saved), slow]);
  }));
});

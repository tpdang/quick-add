// Keeps the app's own files on the phone so it opens instantly, and offline.
// The saved copy is shown at once; a fresh copy is fetched behind it and saved for next time. When this file
// changes (VERSION below), the new version is fetched and the page switches to it right after opening.
// Data always comes fresh from the Apps Script; only these files are cached.
const VERSION = 'qa-91';
const FILES = ['./', 'index.html', 'parse.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png',
  'gym/', 'gym/index.html', 'gym/manifest.webmanifest', 'gym/icon-180.png', 'gym/icon-512.png', 'gym/archivo.woff2']; // (the Gym page too)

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
  if (e.request.method !== 'GET' || url.origin !== location.origin || /widget\.js$/.test(url.pathname)) return; // widget code: always fresh
  e.respondWith(caches.open(VERSION).then(async cache => {
    const network = fetch(e.request, { cache: 'no-cache' }).then(res => {
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    });
    const saved = await cache.match(e.request, { ignoreSearch: true });
    if (!saved) return network;
    e.waitUntil(network.catch(() => {}));
    return saved;
  }));
});

// Keeps the app itself on the phone, so it opens without a connection.
// Change VERSION with every release: phones then fetch the new files.
const VERSION = 'music-1.10';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'player.js', 'queue.js', 'library.js', 'importer.js', 'tags.js', 'lang.js', 'server.js', 'discover.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('music-') && name !== VERSION) await caches.delete(name);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/samples/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    return await cache.match(e.request, { ignoreSearch: true }) ?? fetch(e.request);
  })());
});

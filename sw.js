// Keeps the app working offline. Change VERSION with every release so phones
// download the new files. It never touches the user's data, which is in IndexedDB.
const VERSION = 'katori-12';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/add.js', 'js/app.js', 'js/backup.js', 'js/calc.js', 'js/chart.js', 'js/dish-form.js', 'js/dishes.js', 'js/dom.js', 'js/fields.js', 'js/foods.js', 'js/gemini.js', 'js/history.js',
  'js/kitchen.js', 'js/nutrition.js', 'js/photo.js', 'js/progress.js', 'js/reading.js', 'js/setup.js', 'js/sheet.js', 'js/spring.js', 'js/store.js', 'js/targets.js',
  'js/today.js', 'js/trend.js', 'js/you.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith('katori-') && n !== VERSION).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'update-now') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(event.request, { ignoreSearch: true });
    if (hit) return hit;
    if (event.request.mode === 'navigate') return (await cache.match('index.html')) ?? fetch(event.request);
    return fetch(event.request);
  })());
});

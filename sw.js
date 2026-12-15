// Service worker : met l'app en cache pour fonctionner sans réseau sur le terrain.
// Changer VERSION à chaque mise à jour pour que les appareils récupèrent la nouvelle version.
const VERSION = 'v1.10.0';
const CACHE = `drone-checklist-${VERSION}`;
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/checklists.js',
  './js/rules.js',
  './js/store.js',
  './js/ui.js',
  './js/geo.js',
  './js/map.js',
  './js/airdata.js',
  './js/sync.js',
  './vendor/leaflet/leaflet.js',
  './vendor/leaflet/leaflet.css',
  './vendor/leaflet/images/marker-icon.png',
  './vendor/leaflet/images/layers.png',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/icon-512-maskable.png',
];

self.addEventListener('install', (e) => {
  // Chaque fichier est mis en cache séparément : un fichier manquant ne bloque plus la mise à jour.
  e.waitUntil(caches.open(CACHE)
    .then((c) => Promise.allSettled(ASSETS.map((a) => c.add(new Request(a, { cache: 'reload' })))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('drone-checklist-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Réseau d'abord (toujours la dernière version quand il y a du réseau), avec un délai court :
// sans réseau ou si le réseau traîne sur le terrain, on sert la copie en cache.
const NET_TIMEOUT_MS = 3000;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const net = fetch(req, { cache: 'no-cache' }).then((res) => {
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    });
    const timeout = new Promise((resolve) => setTimeout(resolve, NET_TIMEOUT_MS));
    try {
      const res = await Promise.race([net, timeout]);
      if (res) return res;
    } catch (err) { /* hors ligne */ }
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try { return await net; } catch (err) { return (await cache.match('./index.html')) || Response.error(); }
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'version') e.source.postMessage({ version: VERSION });
});

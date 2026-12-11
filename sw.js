// Caches game covers and game HTML so repeat visits skip the network.
// Bump CACHE to force everything to re-download (e.g. if covers change).
const CACHE = 'gn-cache-v1';
const SOURCES = [
  ['raw.githubusercontent.com', '/freebuisness/covers/'],
  ['raw.githack.com', '/freebuisness/html/'],
];

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('gn-cache-') && k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!SOURCES.some(([host, path]) => url.hostname === host && url.pathname.startsWith(path))) return;
  event.respondWith(cacheFirst(req, url));
});

async function cacheFirst(req, url) {
  const cache = await caches.open(CACHE);
  const key = url.origin + url.pathname; // ignore ?t= and other query strings
  const hit = await cache.match(key);
  if (hit) return hit;
  try {
    // cors mode avoids opaque responses, which count ~7 MB each against storage quota
    const res = await fetch(key, { mode: 'cors' });
    if (res.ok) await cache.put(key, res.clone());
    return res;
  } catch (err) {
    return fetch(req);
  }
}

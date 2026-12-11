// Offline support: caches the page itself, game covers and game HTML.
// Bump CACHE to force everything to re-download (e.g. if covers change).
const CACHE = 'gn-cache-v1';
const SCOPE = self.registration.scope;
const SHELL = ['games.html', 'gn-mathtitle.png', 'refresh-icon.png', 'setting.png', 'favicon.png', 'info.svg'];
const SOURCES = [
  ['raw.githubusercontent.com', '/freebuisness/covers/'],
  ['raw.githack.com', '/freebuisness/html/'],
];
const GAME_BASE = 'https://raw.githack.com/freebuisness/html/main/';
const GAME_ROUTE = new URL('__game/', SCOPE).pathname;
const BASE_TAG_RE = /<base\b[^>]*>/i;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(SHELL.map((f) => cache.add(new URL(f, SCOPE).href).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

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

  // Games are opened from a same-origin path so they can be served from the cache offline.
  if (url.origin === location.origin && url.pathname.startsWith(GAME_ROUTE)) {
    event.respondWith(serveGame(url));
    return;
  }
  // The page itself and its images: network first, cache when offline.
  if (url.origin === location.origin && url.pathname.startsWith(new URL(SCOPE).pathname)) {
    event.respondWith(networkFirst(req));
    return;
  }
  // Covers and game files: cache first.
  if (SOURCES.some(([host, path]) => url.hostname === host && url.pathname.startsWith(path))) {
    event.respondWith(cacheFirst(req, url));
  }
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

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const page = await cache.match(new URL('games.html', SCOPE).href, { ignoreSearch: true });
      if (page) return page;
    }
    throw err;
  }
}

// Serves a game's HTML from the cache (downloading it first if needed) and adds a <base> tag
// so its relative links still point at the original host. The source repo is never changed.
async function serveGame(url) {
  const file = url.pathname.slice(GAME_ROUTE.length);
  const key = GAME_BASE + file;
  const cache = await caches.open(CACHE);
  let res = await cache.match(key);
  if (!res) {
    try {
      res = await fetch(key, { mode: 'cors' });
      if (res.ok) await cache.put(key, res.clone());
    } catch (err) {
      return new Response('This game is not cached and you are offline. Press "Cache all" while online.', {
        status: 503, headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      });
    }
  }
  if (!res.ok) return res;
  const html = await res.text();
  const folder = key.slice(0, key.lastIndexOf('/') + 1);
  const tag = '<base href="' + folder + '">';
  let out;
  if (BASE_TAG_RE.test(html)) out = html.replace(BASE_TAG_RE, tag);
  else if (/<head[^>]*>/i.test(html)) out = html.replace(/<head[^>]*>/i, (m) => m + tag);
  else if (/<html[^>]*>/i.test(html)) out = html.replace(/<html[^>]*>/i, (m) => m + tag);
  else out = tag + html;
  return new Response(out, { headers: { 'Content-Type': 'text/html;charset=utf-8' } });
}

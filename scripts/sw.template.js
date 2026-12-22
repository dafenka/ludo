// Ludo service worker, written by scripts/sw.mjs at the end of every build.
// The page itself comes from the network first, so updates arrive; without a connection the whole
// game comes from this cache. Every build has its own cache, so page and code always belong together.
const CACHE = 'ludo-__VERSION__';
const HOME = './';
const FILES = __FILES__;

self.addEventListener('install', (e) => {
  const fresh = FILES.map((f) => (f === HOME ? new Request(f, { cache: 'reload' }) : f));
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(fresh)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  const old = (k) => k.startsWith('ludo-') && k !== CACHE;
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter(old).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') e.respondWith(fetch(req).catch(() => caches.match(HOME)));
  else e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});

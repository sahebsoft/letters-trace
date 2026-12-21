// Network-first with a short timeout; keeps recent same-origin files so the app opens offline.
const CACHE = 'letters-trace-v3';
const MAX = 80; // hashed bundles change every release: keep the cache from growing forever
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
));
async function remember(req, res) {
  const c = await caches.open(CACHE);
  await c.put(req, res);
  const keys = await c.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX))) await c.delete(k);
}
const fallback = (req) => caches.match(req, { ignoreSearch: true })
  .then((hit) => hit || (req.mode === 'navigate' ? caches.match(self.registration.scope) : undefined));
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const net = fetch(req).then((res) => { if (res.ok) remember(req, res.clone()); return res; });
    // On a weak connection, don't hold the app hostage: use the cached copy after 4 s.
    const slow = new Promise((r) => setTimeout(r, 4000)).then(() => fallback(req));
    try {
      const first = await Promise.race([net, slow]);
      return first || (await net);
    } catch {
      return (await fallback(req)) || Response.error();
    }
  })());
});

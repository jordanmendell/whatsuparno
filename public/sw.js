// DanteKnows service worker: always tries the network first, so the site never shows stale listings while online.
// It keeps the last copy of the page and the listings, so the site still opens (showing the last listings it saw) without signal.
const CACHE = 'dk-v1';
const KEEP = ['/', '/api/florence', '/api/florence/feed'];
self.addEventListener('install', (e) => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin || u.pathname.startsWith('/api/admin') || u.pathname.startsWith('/admin')) return;
  const page = r.mode === 'navigate';
  const key = page ? '/' : KEEP.includes(u.pathname) ? u.pathname : /\.(js|png|woff2|webmanifest)$/.test(u.pathname) ? r : null;
  if (!key) return;
  e.respondWith(fetch(r).then((res) => {
    if (res.ok && !res.redirected) { const c = res.clone(); caches.open(CACHE).then((ca) => ca.put(key, c)); }
    return res;
  }).catch(() => caches.match(key).then((hit) => hit || (page ? new Response('<!doctype html><meta name="viewport" content="width=device-width"><body style="background:#121212;color:#fff;font:17px system-ui;padding:40px 24px;text-align:center"><h1 style="font-weight:400">DanteKnows</h1><p>You’re offline. Connect to the internet and try again.</p>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }) : Response.error()))));
});

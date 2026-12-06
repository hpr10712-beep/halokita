/* HaloKita: simpan aplikasi di perangkat supaya bisa dibuka tanpa internet.
   Letakkan di folder yang sama dengan halokita.html (bukan di hk-notif/). */
const C = 'hk-shell-v1';
const CDN = u => (u.hostname == 'www.gstatic.com' && u.pathname.startsWith('/firebasejs/')) || u.hostname == 'fonts.googleapis.com' || u.hostname == 'fonts.gstatic.com';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('hk-shell-') && k != C) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method != 'GET') return;
  const same = u.origin == location.origin;
  if (!same && !CDN(u)) return;
  if (same && u.pathname.includes('/hk-notif/')) return;
  const nav = r.mode == 'navigate', key = nav ? new Request(u.origin + u.pathname) : r;
  e.respondWith((async () => {
    const c = await caches.open(C);
    if (!same) {
      const h = await c.match(r); if (h) return h;
      const n = await fetch(r); if (n.ok || n.type == 'opaque') c.put(r, n.clone()); return n;
    }
    try { const n = await fetch(r); if (n.ok) c.put(key, n.clone()); return n; }
    catch (err) { const h = await c.match(key, {ignoreSearch: !nav}); if (h) return h; throw err; }
  })());
});

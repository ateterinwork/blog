/* Multiverse PM — service worker (PWA) */
const VERSION = 'mp-v1';
const SHELL  = VERSION + '-shell';
const POSTSC = VERSION + '-posts';
const IMGC   = VERSION + '-img';
const FONTS  = VERSION + '-fonts';

const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    await Promise.all(CORE.map(u => c.add(u).catch(() => {})));
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => !k.startsWith(VERSION)).map(k => caches.delete(k)));
    await self.clients.claim();
    const all = await self.clients.matchAll({ type: 'window' });
    all.forEach(cl => cl.postMessage({ type: 'SW_ACTIVATED' }));
  })());
});

self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

async function trim(cache, cap){
  const keys = await cache.keys();
  if (keys.length <= cap) return;
  await Promise.all(keys.slice(0, keys.length - cap).map(k => cache.delete(k)));
}
async function networkFirst(req, cacheName){
  const c = await caches.open(cacheName);
  try {
    const r = await fetch(req);
    if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone());
    return r;
  } catch (e) {
    const hit = await c.match(req);
    if (hit) return hit;
    throw e;
  }
}
async function cacheFirst(req, cacheName, cap){
  const c = await caches.open(cacheName);
  const hit = await c.match(req);
  if (hit) return hit;
  try {
    const r = await fetch(req);
    if (r && (r.ok || r.type === 'opaque')) { c.put(req, r.clone()); if (cap) trim(c, cap); }
    return r;
  } catch (e) { return hit || Response.error(); }
}
async function staleWhileRevalidate(req, cacheName){
  const c = await caches.open(cacheName);
  const hit = await c.match(req);
  const net = fetch(req).then(r => { if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r; }).catch(() => hit);
  return hit || net;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  /* навигация: сеть → офлайн-фолбэк на shell */
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const r = await fetch(req);
        const c = await caches.open(SHELL);
        c.put('./index.html', r.clone());
        return r;
      } catch (err) {
        const hit = (await caches.match('./index.html')) || (await caches.match('./'));
        if (hit) return hit;
        return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
      }
    })());
    return;
  }

  if (url.origin === self.location.origin) {
    const p = url.pathname;
    if (p.endsWith('.json')) { e.respondWith(networkFirst(req, POSTSC)); return; }        /* статьи: свежие, офлайн — из кэша */
    if (/\.(png|jpe?g|webp|svg|gif|avif)$/i.test(p)) { e.respondWith(cacheFirst(req, IMGC, 140)); return; } /* обложки */
    e.respondWith(staleWhileRevalidate(req, SHELL));                                       /* остальной shell */
    return;
  }

  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(cacheFirst(req, FONTS, 60));
  }
});
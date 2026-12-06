// The service worker, built with this deployment's version so each deploy refreshes its caches.
// Pages: network first, with the last copy kept for offline use. Hashed scripts, fonts and icons:
// cache first. Engine files (pdf.js, OCR, archives): cache first, refreshed on each deploy.
import type { APIRoute } from 'astro';

const VERSION = Date.now().toString(36);

const worker = `/* Locraft service worker ${VERSION}: files you process never pass through here, only the site's own pages and code. */
const VERSION = '${VERSION}';
const PAGES = 'locraft-pages-' + VERSION;
const ENGINES = 'locraft-engines-' + VERSION;
const ASSETS = 'locraft-assets';
const PRECACHE = ['/', '/offline', '/history', '/fonts/InstrumentSans-Variable.woff2', '/fonts/BricolageGrotesque-Variable.woff2', '/fonts/InstrumentSerif-Italic.woff2', '/icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(PAGES).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // Navigation preload: the browser starts fetching the page while this worker wakes up,
    // so a sleeping worker never delays a page change.
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    for (const key of await caches.keys()) if (key.startsWith('locraft-') && ![PAGES, ENGINES, ASSETS].includes(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

const cacheFirst = async (req, name) => {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') (await caches.open(name)).put(req, res.clone());
  return res;
};

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // The admin area and the API always go straight to the network, never into a cache.
  if (req.method !== 'GET' || url.origin !== location.origin || /^\\/(admin|api)(\\/|$)/.test(url.pathname)) return;
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const res = (await e.preloadResponse) || (await fetch(req));
        // Keep a copy for offline use without making the page wait for it.
        if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(PAGES).then((c) => c.put(url.pathname, copy))); }
        return res;
      } catch {
        return (await caches.match(url.pathname)) || (await caches.match('/offline')) || Response.error();
      }
    })());
    return;
  }
  if (/^\\/(_astro|fonts|icons|illustrations)\\//.test(url.pathname)) { e.respondWith(cacheFirst(req, ASSETS)); return; }
  if (/^\\/(vendor|figures)\\//.test(url.pathname)) { e.respondWith(cacheFirst(req, ENGINES)); return; }
});
`;

export const GET: APIRoute = () => new Response(worker, { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } });

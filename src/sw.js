const root = new URL(self.registration.scope);
const prefix = `block81:${root.pathname}:`;
const cacheName = prefix + version;
const urls = new Set(files.map(path => new URL(path, root).href));
const index = new URL('index.html', root).href;
const isPreview = /^\/block81\/test\/pr-\d+\/$/.test(root.pathname);
const testPath = new URL('test/', root).pathname;

async function previewNavigation(request) {
  try {
    return await fetch(request, { cache: 'no-store' });
  } catch {
    const cached = await caches.match(index, { cacheName });
    if (!cached) return Response.error();
    const html = (await cached.text()).replace('id="offline-test" hidden', 'id="offline-test"');
    return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll([...urls].map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== root.origin) return;
  if (!isPreview && url.pathname.startsWith(testPath)) return;
  const isHome = request.mode === 'navigate' &&
    (url.pathname === root.pathname || url.pathname === new URL(index).pathname);
  if (isPreview && isHome) {
    event.respondWith(previewNavigation(request));
    return;
  }
  const key = isHome ? index : url.href;
  if (!urls.has(key)) return;
  event.respondWith(caches.open(cacheName).then(cache =>
    cache.match(key).then(response => response ?? fetch(request))));
});

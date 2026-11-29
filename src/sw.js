const root = new URL(self.registration.scope);
const prefix = `block81:${root.pathname}:`;
const cacheName = prefix + version;
const urls = new Map(files.map(([path, digest]) => [new URL(path, root).href, digest]));
const index = new URL('index.html', root).href;
const isPreview = /^\/block81\/test\/pr-\d+\/$/.test(root.pathname);
const testPath = new URL('test/', root).pathname;

async function previewNavigation(request) {
  const cached = await caches.match(index, { cacheName });
  try {
    const response = await fetch(request, { cache: 'no-store' });
    if (response.status === 404 || response.status === 410) return response;
    if (response.ok) return cached ?? response;
  } catch {
  }
  if (!cached) return Response.error();
  const html = (await cached.text()).replace('id="offline-test" hidden', 'id="offline-test"');
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

async function fetchVerified(url, expected) {
  const response = await fetch(url, { cache: 'reload' });
  if (!response.ok) throw new Error(`Failed to fetch ${url}: ${response.status}`);
  const bytes = await response.clone().arrayBuffer();
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  if (digest !== expected) throw new Error(`Invalid content for ${url}`);
  return [url, response];
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const verified = await Promise.all(Array.from(urls, ([url, digest]) => fetchVerified(url, digest)));
    try {
      const cache = await caches.open(cacheName);
      for (const [url, response] of verified) await cache.put(url, response);
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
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

self.addEventListener('message', event => {
  if (event.data !== 'offline-status') return;
  event.waitUntil((async () => {
    const cached = await Promise.all(Array.from(urls.keys(), url => caches.match(url, { cacheName })));
    event.source?.postMessage({ offlineReady: cached.every(Boolean) });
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
  event.respondWith(caches.match(key, { cacheName }).then(response => response ?? fetch(request)));
});

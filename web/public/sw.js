// App-shell service worker. Only static shell assets are cached;
// machine API, shot logs and realtime data are network-only.
// WebSocket traffic is never intercepted by service workers.
// Bump CACHE_VERSION whenever the caching strategy changes; hashed
// asset filenames make stale JS/CSS unreachable after an update.
//
// Update policy: no skipWaiting / clients.claim. A new worker waits
// until every old page is closed, so an open page is never taken
// over mid-session and old hashed chunks stay reachable from the
// old cache until then. Updates take effect on next open.
const CACHE_VERSION = 'v2';
const CACHE_PREFIX = 'gaggimate-shell-';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;
// Core shell: install fails (worker goes redundant, old worker keeps
// serving) if these cannot be precached — never activate empty.
const CORE_URLS = ['/', '/index.html'];
// Best-effort shell extras: cached individually, a single miss does
// not block the update.
const EXTRA_URLS = ['/app.webmanifest', '/gm.svg', '/icon-192.png', '/apple-touch-icon.png'];
const NEVER_CACHE = [/^\/api\//, /\.slog($|\?)/, /^\/ws($|\/)/, /^\/sw\.js$/];
// Vite emits assets/[hash].[ext]; only those immutable files may be
// served cache-first. Everything else (manifest, icons, favicon)
// is stale-while-revalidate so it can change without a version bump.
const HASHED_ASSET = /^\/assets\/[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?|png|svg)$/;
const STATIC_ASSET = /\.(?:js|css|woff2?|png|svg|webmanifest)$/;

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      await cache.addAll(CORE_URLS);
      await Promise.allSettled(EXTRA_URLS.map(url => cache.add(url)));
    }),
  );
});

self.addEventListener('activate', event => {
  // Activation only happens after old clients close (no
  // skipWaiting), so dropping older shell caches here also clears
  // accumulated stale hashed assets. Foreign caches are untouched.
  event.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
            .map(k => caches.delete(k)),
        ),
      ),
  );
});

function offlineResponse() {
  return new Response('离线且本地无缓存，请连接咖啡机网络后重试。', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (NEVER_CACHE.some(re => re.test(url.pathname))) return; // network-only

  // Navigations: network-first so a firmware update is picked up at
  // once; fall back to the cached shell when offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put('/index.html', copy));
          }
          return response;
        })
        .catch(async () => (await caches.match('/index.html')) || offlineResponse()),
    );
    return;
  }

  if (!STATIC_ASSET.test(url.pathname)) return;

  // Hashed assets are immutable: cache-first, fill on miss.
  if (HASHED_ASSET.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        cached =>
          cached ||
          fetch(request).then(response => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
    return;
  }

  // Non-hashed static files: stale-while-revalidate.
  event.respondWith(
    caches.match(request).then(cached => {
      const network = fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached || offlineResponse());
      if (cached) {
        event.waitUntil(network.catch(() => {}));
        return cached;
      }
      return network;
    }),
  );
});

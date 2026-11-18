const CACHE_NAME = "earth-orbit-lab-v10.0.1";
const CORE_SHELL = [
  "/",
  "/index.html",
  "/styles.css",
  "/dist/app.js",
  "/dist/orbit-worker.js",
  "/fonts/space-grotesk-latin.woff2",
  "/fonts/jetbrains-mono-latin.woff2",
  "/favicon.svg",
  "/manifest.webmanifest"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(cache => cache.addAll(CORE_SHELL))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Immutable hashed code-split chunks -> Cache First
  if (url.pathname.startsWith("/dist/chunks/")) {
    event.respondWith(
      caches.match(req).then(
        cached =>
          cached ||
          fetch(req).then(resp => {
            if (resp.ok) {
              const copy = resp.clone();
              caches.open(CACHE_NAME).then(c => c.put(req, copy));
            }
            return resp;
          })
      )
    );
    return;
  }

  // Offline-capable Satellite Catalog & TLE Cache -> Network First with last-known catalog fallback
  if (url.pathname === "/api/satellites" || url.pathname === "/api/tle") {
    event.respondWith(
      fetch(req)
        .then(resp => {
          if (resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy));
          }
          return resp;
        })
        .catch(() =>
          caches.match(req).then(exact => exact || caches.match("/api/satellites?q=&limit=40"))
        )
    );
    return;
  }

  // Everything else (HTML, CSS, entry bundle, GET APIs) -> Network First with offline cache fallback
  event.respondWith(
    fetch(req)
      .then(resp => {
        if (resp.ok && !url.pathname.startsWith("/api/share")) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, copy));
        }
        return resp;
      })
      .catch(() => caches.match(req).then(cached => cached || caches.match("/index.html")))
  );
});

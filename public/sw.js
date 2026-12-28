// App-shell cache: makes Sajra open even with no signal (rural/low-network use), on top of the
// app's own local-only fallback (see loadState in src/lib.ts) once it has the data cached locally.
// Strategy: network-first, falling back to whatever was cached from the last successful visit.
// Only same-origin GET requests are cached, Supabase calls always go straight to the network.
const CACHE_NAME = "sajra-shell-v3";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  if (new URL(request.url).origin !== self.location.origin) return;

  // Static app assets rarely change between navigations. Serve the last good
  // copy immediately, then refresh it in the background for the next launch.
  if (["script", "style", "image", "font"].includes(request.destination)) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      const refresh = fetch(request).then(async (response) => {
        if (response.ok) await (await caches.open(CACHE_NAME)).put(request, response.clone());
        return response;
      });
      if (cached) { event.waitUntil(refresh.catch(() => undefined)); return cached; }
      try { return await refresh; } catch { return Response.error(); }
    })());
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") {
          const shell = await caches.match(self.registration.scope);
          if (shell) return shell;
        }
        return Response.error();
      })
  );
});

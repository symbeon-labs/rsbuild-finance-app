/* RSBUILD OS service worker.
 * Security boundary: only immutable, same-origin Next.js build assets are cached.
 * Navigations, APIs, auth, Supabase and all application data always use the network.
 */
"use strict";

const CACHE_PREFIX = "rsbuild-static-";
const CACHE_NAME = "rsbuild-static-v1";
const STATIC_PATH_PREFIX = "/_next/static/";

function isEligibleStaticRequest(request, url) {
  return (
    request.method === "GET" &&
    request.mode !== "navigate" &&
    url.origin === self.location.origin &&
    url.pathname.startsWith(STATIC_PATH_PREFIX)
  );
}

function isPublicImmutableAsset(response) {
  if (!response || response.status !== 200 || response.type !== "basic") return false;

  const cacheControl = response.headers.get("cache-control") || "";
  const contentType = response.headers.get("content-type") || "";
  const vary = response.headers.get("vary") || "";

  return (
    /\bpublic\b/i.test(cacheControl) &&
    /\bimmutable\b/i.test(cacheControl) &&
    vary.trim() !== "*" &&
    /^(?:text\/css|text\/javascript|application\/javascript|application\/font-woff2?|font\/|image\/)/i.test(contentType)
  );
}

self.addEventListener("install", (event) => {
  // Activate new builds automatically; the client defers its reload until safe.
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "RSBUILD_SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (!isEligibleStaticRequest(request, url)) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      if (cached) return cached;

      const response = await fetch(request);
      if (isPublicImmutableAsset(response)) {
        await cache.put(request, response.clone());
      }
      return response;
    })
  );
});

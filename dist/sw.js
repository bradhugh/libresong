const CACHE = "libresong-shell-486c212597b2";
const ASSETS = [
  "./",
  "./index.html",
  "./app.mjs",
  "./core.mjs",
  "./themes.mjs",
  "./storage.mjs",
  "./backup.mjs",
  "./webdav.mjs",
  "./styles.css",
  "./vendor/fflate.mjs",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
];
self.addEventListener("install", (event) =>
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS))),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (k) =>
                (k.startsWith("songstage-shell-") ||
                  k.startsWith("libresong-shell-")) &&
                k !== CACHE,
            )
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (
    request.method !== "GET" ||
    new URL(request.url).origin !== self.location.origin
  )
    return;
  event.respondWith(
    caches
      .match(request)
      .then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (
              response.ok &&
              ASSETS.some(
                (asset) =>
                  new URL(asset, self.location).pathname ===
                  new URL(request.url).pathname,
              )
            ) {
              const copy = response.clone();
              caches.open(CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      )
      .catch(() =>
        request.mode === "navigate"
          ? caches.match("./index.html")
          : Response.error(),
      ),
  );
});

const cache = "sonora-shell-1";
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(cache)
      .then((c) => c.addAll(["/offline.html", "/small.png", "/icon.png"])),
  ),
);
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate")
    e.respondWith(fetch(e.request).catch(() => caches.match("/offline.html")));
  else if (["/small.png", "/icon.png"].includes(u.pathname))
    e.respondWith(
      caches.match(e.request).then((hit) => hit || fetch(e.request)),
    );
});

// Offline cache. Bump VERSION whenever an app file changes so phones pick it up.
const VERSION = "squat-v7";
const SHELL = ["./", "index.html", "style.css", "app.js", "pipeline.js", "chart.js",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// App files: network first, so updates show up; cache when offline.
// MediaPipe code and model (pinned versions, never change): cache first.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  const pinned = url.hostname === "cdn.jsdelivr.net" || url.hostname === "storage.googleapis.com";
  e.respondWith(pinned ? cacheFirst(e.request) : networkFirst(e.request));
});

async function cacheFirst(req) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) (await caches.open(VERSION)).put(req, res.clone());
  return res;
}

async function networkFirst(req) {
  try {
    // "no-cache": always revalidate with the server. Without it the browser's
    // HTTP cache (GitHub Pages: 10 min) can hand back an old file right after
    // an update, mixing old and new modules.
    const res = await fetch(req, { cache: "no-cache" });
    if (res.ok) (await caches.open(VERSION)).put(req, res.clone());
    return res;
  } catch {
    return (await caches.match(req)) || Response.error();
  }
}

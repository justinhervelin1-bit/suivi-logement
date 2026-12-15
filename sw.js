// Service worker : le réseau d'abord (pour toujours avoir la dernière version), le cache en secours hors ligne.
const CACHE = "suivi-logement-v2";
const SHELL = ["./", "index.html", "app.js", "vendor/xlsx.full.min.js", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "data/annonces.json"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // la synchronisation et les polices passent en direct
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request).then((r) => r || caches.match("index.html"))));
});

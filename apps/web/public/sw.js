// SYNQ offline shell: keeps the app's own files on the phone so it opens with
// no network, and the phone screen can still check in (the check-ins wait in
// the phone's queue). It never caches any /api/ answer: no personal data is
// stored by this worker.
const CACHE = "synq-shell-v1";
const SHELL = ["./", "./index.html", "./manifest.webmanifest", "./favicon.png", "./synq-logo-192.png", "./synq-logo.png"];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL);
    // Also the current build's scripts and styles named in index.html.
    const html = await (await fetch("./index.html", { cache: "no-store" })).text();
    const assets = [...html.matchAll(/(?:src|href)="(\.?\/assets\/[^"]+)"/g)].map((m) => m[1]);
    await cache.addAll(assets);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.includes("/api/") || url.pathname.includes("/__demo")) return; // always the network
  if (req.mode === "navigate") {
    // Network first, so a new version is picked up; the cached page when offline.
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(CACHE);
        cache.put("./index.html", fresh.clone());
        return fresh;
      } catch {
        return (await caches.match("./index.html")) || Response.error();
      }
    })());
    return;
  }
  // Built files never change under the same name: cache first.
  event.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && url.pathname.includes("/assets/")) (await caches.open(CACHE)).put(req, res.clone());
    return res;
  })());
});

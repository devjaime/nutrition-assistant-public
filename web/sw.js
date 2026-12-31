/* CACHE_NAME and SHELL_FILES are filled in by build.mjs. Keeps the screens on the phone so the app opens without a connection. It never keeps answers from the API: app.js saves the last copy itself.
   It also shows Rulo's reminders, whose text comes written from the server. */
const CACHE = CACHE_NAME, SHELL = SHELL_FILES;
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || !SHELL.includes(url.pathname)) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(url.pathname, copy))); } return r; }).catch(() => caches.match(url.pathname)));
});
self.addEventListener("push", (e) => {
  let m = {}; try { m = e.data.json(); } catch { /* shown empty rather than not at all: browsers require it */ }
  e.waitUntil(self.registration.showNotification(m.title || "Rulo", { body: m.body, tag: m.tag, lang: m.lang, icon: "/icons/rulo-192.png", badge: "/icons/rulo-badge.png", data: { url: m.url || "/" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.url, location.origin), to = url.origin === location.origin ? url.href : location.origin;
  e.waitUntil(self.clients.matchAll({ type: "window" }).then(async (cs) => { const c = cs.find((w) => !new URL(w.url).pathname.startsWith("/backoffice")); if (!c) return self.clients.openWindow(to); await c.focus(); return c.navigate(to); }));
});

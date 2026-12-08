const CACHE_NAME = "nighters-static-v5";
const STATIC_ASSETS = new Set([
  "/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg",
  "/manifest.webmanifest"
]);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll([...STATIC_ASSETS])));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("nighters-") && key !== CACHE_NAME)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const requestUrl = new URL(event.request.url);
  if (event.request.method !== "GET" || requestUrl.origin !== self.location.origin ||
      !STATIC_ASSETS.has(requestUrl.pathname)) return;
  event.respondWith(caches.open(CACHE_NAME).then(async (cache) => {
    const cached = await cache.match(requestUrl.pathname);
    if (cached) return cached;
    const response = await fetch(event.request);
    if (response.ok) await cache.put(requestUrl.pathname, response.clone());
    return response;
  }));
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data?.json() || {};
  } catch {
    payload = { body: event.data?.text() || "" };
  }
  event.waitUntil(self.registration.showNotification(payload.title || "Nighters update", {
    body: payload.body || "There is an update for your shift.",
    tag: payload.tag || "nighters-staff",
    data: { url: payload.url || "/" },
    icon: "/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg",
    badge: "/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg",
    requireInteraction: true
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
    const existing = clients.find((client) => new URL(client.url).origin === self.location.origin);
    if (existing) {
      await existing.navigate(target);
      return existing.focus();
    }
    return self.clients.openWindow(target);
  }));
});

self.addEventListener("notificationclose", (event) => {
  const tag = event.notification.tag;
  if (!tag) return;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
    for (const client of clients) {
      client.postMessage({ type: "staff-notification-closed", tag });
    }
  }));
});

const CACHE_NAME = "rio-gestion-static-v5";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./vendor/supabase.js",
  "./manifest.json",
  "./LOGO_RIO_EDITABLE_PNG-removebg-preview.png",
  "./pwa/icon-192.svg",
  "./pwa/icon-512.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data?.json() || {};
  } catch (error) {
    payload = { body: event.data?.text() || "" };
  }
  const title = payload.title || "Río Gestión";
  event.waitUntil(self.registration.showNotification(title, {
    body: payload.body || payload.message || "Tienes una actualización pendiente.",
    icon: "./pwa/icon-192.svg",
    badge: "./pwa/icon-192.svg",
    tag: payload.tag || "rio-gestion-push",
    data: { url: payload.url || "./" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const requestedUrl = new URL(event.notification.data?.url || "./", self.location.origin);
  const targetUrl = requestedUrl.origin === self.location.origin
    ? requestedUrl.href
    : self.location.origin;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
    const existing = clients.find((client) => new URL(client.url).origin === self.location.origin);
    return existing ? existing.focus() : self.clients.openWindow(targetUrl);
  }));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      url.pathname.includes("/rest/") || url.pathname.includes("/auth/") ||
      url.pathname.includes("/storage/") || url.pathname.includes("/functions/")) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok && [".js", ".css", ".json", ".html", ".svg"].some((extension) =>
        url.pathname.endsWith(extension)
      )) {
        const cacheCopy = response.clone();
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, cacheCopy)));
      }
      return response;
    } catch (error) {
      const cached = await caches.match(request, { ignoreSearch: true });
      if (cached) return cached;
      if (request.mode === "navigate") {
        const appShell = await caches.match("./index.html");
        if (appShell) return appShell;
      }
      throw error;
    }
  })());
});

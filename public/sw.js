const CACHE_NAME = 'relay-v21';
const SHELL_ASSETS = ['/', '/index.html', '/style.css?v=21', '/app-picker.js?v=21', '/app.js?v=21', '/manifest.json'];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);

    // Never cache live Socket.IO or API endpoints
    if (url.pathname.startsWith('/socket.io') || url.pathname.startsWith('/api/') || url.pathname === '/admin') {
        return;
    }

    // Network-first strategy so phone browsers never get stuck on stale JS/CSS
    event.respondWith(
        fetch(req)
            .then((res) => {
                if (res && res.ok) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
                }
                return res;
            })
            .catch(() => caches.match(req))
    );
});

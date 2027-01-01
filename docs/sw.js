// App-Dateien offline verfügbar halten; Karten und Straßen kommen immer aus dem Netz.
const N = 'flyer-11', F = ['./', 'index.html', 'app.css', 'leaflet.css', 'leaflet.js', 'capacitor.js', 'core.js', 'tiles.js', 'route.js', 'stats.js', 'config.js', 'sync.js', 'app.js', 'icon.svg', 'manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(N).then(c => c.addAll(F.map(u => new Request(u, { cache: 'reload' }))))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== N).map(x => caches.delete(x)))).then(() => clients.claim())));
self.addEventListener('fetch', e => { if (new URL(e.request.url).origin === location.origin && e.request.method === 'GET') e.respondWith(fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(r => { if (r.ok) { const c = r.clone(); caches.open(N).then(x => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request))); });

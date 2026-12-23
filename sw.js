/* Mes livres — garde l'appli disponible même sans réseau */
const C = 'mes-livres-v1';
const SHELL = ['./', 'index.html', 'lire.html', 'store.js', 'manifest.webmanifest', 'font/lexend.css',
  'font/lexend-400.woff2', 'font/lexend-600.woff2', 'font/lexend-800.woff2', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // réseau d'abord (pour recevoir les nouvelles versions), sinon la copie gardée
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});

/* Service worker: deixa o app funcionando sem internet (offline). */
const CACHE = 'info-falha-v2';
const ASSETS = ['./', './index.html', './styles.css', './app.js', './manifest.webmanifest',
  './lib/jspdf.umd.min.js', './lib/xlsx.full.min.js',
  './img/logo.jpg', './img/icon-192.png', './img/icon-512.png', './img/icon-maskable-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // Busca na rede e atualiza o cache; sem internet, usa o cache.
  e.respondWith(
    fetch(req).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(req, copy));
      return res;
    }).catch(() => caches.match(req, {ignoreSearch: true}).then(r => r || caches.match('./index.html')))
  );
});

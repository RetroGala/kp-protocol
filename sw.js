// KP // PROTOCOL service worker: offline app shell (cache-first), API calls always go to the network.
const CACHE = 'kp-protocol-v57';
const SHELL = [
  './', './index.html', './manifest.json', './favicon.svg', './css/styles.css',
  './js/app.js', './js/assets.js', './js/cursor.js', './js/ui.js', './js/store.js', './js/api.js', './js/apiKeyWizard.js', './js/charts.js', './js/cloud.js',
  './js/constants.js', './js/demoData.js', './js/guide.js', './js/i18n.js', './js/icons.js', './js/introShowcase.js', './js/shareCard.js', './js/squad.js', './js/weekly.js',
  './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (
    req.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/_vercel/')
  ) {
    return;
  }
  // Network-first so updates show up; fall back to cache when offline
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((hit) => {
          if (hit) return hit;
          if (req.mode === 'navigate') return caches.match('./index.html');
          return Response.error();
        })
      )
  );
});

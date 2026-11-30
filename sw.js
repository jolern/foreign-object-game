/* Service worker: keeps the page, font and images on the device so the game opens without internet.
   The videos are NOT handled here: the page keeps its own copy of them (Cache Storage 'fo-game-media-v2') and plays
   them from memory. Safari stalls and runs out of memory when a service worker answers its video byte-range requests.
   Bump CORE for every release; the open page then reloads into it by itself between two visitors. */
var CORE = 'fo-game-core-v10';  // v10 (1.5.1): video 'big screen' stays inside the page (no browser/iOS full-screen video mode), 720p, videos unloaded off the video page
var MEDIA = 'fo-game-media-v2';   // v2 = 720p videos (the 1080p copies in v1 are deleted on update)
var CORE_FILES = [
  './', './index.html', './manifest.webmanifest',
  './assets/logo.png', './assets/icon-180.png', './assets/icon-192.png',
  './assets/space-grotesk-latin.woff2', './assets/space-grotesk-latin-ext.woff2',
  './assets/poster-1.jpg', './assets/poster-2.jpg'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CORE)
      .then(function (c) { return c.addAll(CORE_FILES.map(function (u) { return new Request(u, { cache: 'reload' }); })); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf('fo-game-') === 0 && k !== CORE && k !== MEDIA; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;              // Tally API etc. go straight to the network
  if (/\.mp4$/i.test(url.pathname)) return;                      // videos: never through the worker (see top)
  if (req.cache === 'reload' || req.cache === 'no-store') return; // explicit re-downloads bypass the cache

  if (req.mode === 'navigate') {
    // Serve the stored page at once; refresh the stored copy in the background for next time.
    event.respondWith(
      caches.open(CORE).then(function (c) {
        return c.match('./index.html').then(function (hit) {
          var net = fetch(req).then(function (res) {
            if (res && res.ok) c.put('./index.html', res.clone());
            return res;
          }).catch(function () { return null; });
          if (hit) { event.waitUntil(net); return hit; }
          return net.then(function (res) { return res || new Response('Offline and not stored yet. Open once with internet.', { status: 503 }); });
        });
      })
    );
    return;
  }

  // Only the app's own files are served from storage; anything else goes to the network untouched.
  var scope = new URL(self.registration.scope).pathname;
  var rel = url.pathname.indexOf(scope) === 0 ? url.pathname.slice(scope.length) : url.pathname;
  if (!(rel === 'manifest.webmanifest' || /^assets\/[^/]+\.(png|jpg|woff2)$/.test(rel))) return;

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.ok && res.status === 200 && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CORE).then(function (c) { c.put(req, copy); });
        }
        return res;
      });
    })
  );
});

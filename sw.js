/* Service worker: keeps the page, font, images and videos on the device so the game opens and plays without internet.
   Bump CORE when index.html or the small assets change in a way that must reach the iPad at once
   (the page also refreshes itself in the background on every open). Videos live in MEDIA, which survives updates. */
var CORE = 'fo-game-core-v3';   // v3 (1.2.0): videos play from their own address via this worker, larger button
var MEDIA = 'fo-game-media-v1';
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

function rangeResponse(request) {
  return caches.match(request.url, { ignoreSearch: true }).then(function (cached) {
    if (!cached) return fetch(request);
    return cached.blob().then(function (blob) {
      var size = blob.size, m = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') || '');
      var start = 0, end = size - 1;
      if (m) {
        if (m[1] === '' && m[2] !== '') { start = Math.max(0, size - parseInt(m[2], 10)); }
        else { start = parseInt(m[1] || '0', 10); if (m[2] !== '') end = Math.min(parseInt(m[2], 10), size - 1); }
      }
      if (start >= size || start > end) {
        return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
      }
      return new Response(blob.slice(start, end + 1), {
        status: 206, statusText: 'Partial Content',
        headers: {
          'Content-Type': cached.headers.get('Content-Type') || 'video/mp4',
          'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
          'Content-Length': String(end - start + 1),
          'Accept-Ranges': 'bytes'
        }
      });
    });
  });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;            // Tally API etc. go straight to the network
  if (req.cache === 'reload' || req.cache === 'no-store') return; // explicit re-downloads bypass the cache

  if (req.headers.get('range')) { event.respondWith(rangeResponse(req)); return; }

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

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.ok && res.status === 200 && res.type === 'basic' && !/\.mp4$/i.test(url.pathname)) {
          var copy = res.clone();
          caches.open(CORE).then(function (c) { c.put(req, copy); });
        }
        return res;
      });
    })
  );
});

// Service Worker: Das Spiel startet auch ohne Netz, Höhendaten werden zwischengespeichert.
// Spieldateien: erst Netz (immer die neueste Version), sonst Zwischenspeicher.
// Höhenkacheln: erst Zwischenspeicher, sonst Netz.

const APP = 'skiresort-app-v2';
const KACHELN = 'skiresort-kacheln-v1';
const DATEIEN = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'js/main.js', 'js/game.js', 'js/sim.js', 'js/terrain.js', 'js/geo.js', 'js/rng.js', 'js/kacheln.js', 'js/auswahl.js',
  'js/render.js', 'js/ansicht3d.js', 'js/effekte.js', 'js/ton.js', 'js/ziele.js', 'js/speicher.js', 'js/gipfel.js', 'js/symbole.js',
  'js/fahren.js', 'js/fahrmodus.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(DATEIEN)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((namen) => Promise.all(namen.filter((n) => n !== APP && n !== KACHELN).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname.includes('elevation-tiles-prod')) {
    e.respondWith(
      caches.open(KACHELN).then(async (c) => {
        const treffer = await c.match(e.request);
        if (treffer) return treffer;
        const antwort = await fetch(e.request);
        if (antwort.ok) c.put(e.request, antwort.clone());
        return antwort;
      }),
    );
    return;
  }
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((antwort) => {
        if (antwort.ok) {
          const kopie = antwort.clone();
          caches.open(APP).then((c) => c.put(e.request, kopie));
        }
        return antwort;
      })
      .catch(() => caches.match(e.request).then((t) => t || caches.match('index.html'))),
  );
});

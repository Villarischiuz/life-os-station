/*
 * Service worker: l'interfaccia si avvia anche senza rete.
 * I dati NON passano da qui: l'ultimo snapshot è salvato da app.js nel localStorage.
 * Aumentare VERSION a ogni rilascio: i dispositivi aggiornano da soli e ricaricano.
 */
var VERSION = 'station-v14';
var SHELL = [
  './', 'index.html', 'styles.css', 'mac.css', 'study.js', 'plan.js', 'engine.js', 'demo.js', 'icons.js', 'app.js',
  'tools.js', 'manifest.webmanifest', 'icon.svg',
  'fonts/instrument-serif.woff2', 'fonts/instrument-serif-italic.woff2', 'fonts/inter-tight.woff2'
];

self.addEventListener('install', function (event) {
  // cache: 'reload' → si scarica dal server, mai dalla cache HTTP (altrimenti una nuova
  // versione potrebbe installarsi con i file vecchi: verificato sul P20 lite il 16/12/2026)
  var requests = SHELL.map(function (u) { return new Request(u, { cache: 'reload' }); });
  event.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(requests); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return; // dati esterni: rete diretta
  // stale-while-revalidate per i file dell'app
  event.respondWith(
    caches.open(VERSION).then(function (cache) {
      return cache.match(req, { ignoreSearch: true }).then(function (hit) {
        var net = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(function (res) {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        }).catch(function () { return hit; });
        return hit || net;
      });
    })
  );
});

const cacheName = 'sangraha-family-agenda-shell-v2';
const shell = ['./index.html', './styles.css', './app.js', './agenda.js', './manifest.webmanifest',
  './icon-180.png', './icon-192.png', './icon-512.png'];
const shellURLs = new Set(shell.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(shell.map(path => new Request(new URL(path, self.registration.scope), { cache: 'reload' })))
  ));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('sangraha-family-agenda-shell-') && key !== cacheName)
    .map(key => caches.delete(key)))));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const navigation = request.mode === 'navigate' &&
    [self.registration.scope, new URL('./index.html', self.registration.scope).href].includes(request.url);
  if (!navigation && !shellURLs.has(request.url)) return;
  event.respondWith(fetch(request).catch(async () => {
    const cache = await caches.open(cacheName);
    return (await cache.match(navigation ? new URL('./index.html', self.registration.scope).href : request))
      || Response.error();
  }));
});

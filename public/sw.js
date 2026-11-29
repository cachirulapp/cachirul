/* Cachirul: la app abre aunque la señal sea mala (los datos siempre se piden en vivo) */
const V = 'cachirul-v1', STATIC = ['/', '/index.html', '/supabase.js', '/config.js', '/icon.svg', '/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(STATIC)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request.mode === 'navigate' ? '/index.html' : e.request, c)); } return r; })
    .catch(() => caches.match(e.request.mode === 'navigate' ? '/index.html' : e.request)));
});

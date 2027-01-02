// Offline copy of the app files. Requests to other hosts are not touched.
const CACHE = 'budget-app-659c34cebee2', FILES = ["./","./assets/index-BqeGIkBq.js","./assets/conceal-D6_0OSJb.woff2","./assets/figtree-extra-wght-normal-sHE8hrTp.woff2","./assets/figtree-latin-ext-wght-normal-BIPWKNyR.woff2","./assets/figtree-latin-wght-normal-BotCrtXF.woff2","./assets/index-Qf1dSMbz.css","./manifest.webmanifest","./icons/evo-arch-round-autumn-180.png"]
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())))
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('budget-app-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())))
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return
  if (e.request.mode === 'navigate') return e.respondWith(fetch(e.request).catch(() => caches.match('./')))
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)))
})

import { createHash } from 'node:crypto'
import react from '@vitejs/plugin-react'
import { Plugin, defineConfig } from 'vite'

// Writes a service worker that knows all files of the build, so the app opens without network access
const serviceWorker = (): Plugin => ({
  name: 'service-worker', apply: 'build',
  generateBundle(_, bundle) {
    const files = Object.keys(bundle).filter(f => f.startsWith('assets/')), version = createHash('sha256').update(files.join() + JSON.stringify(bundle['index.html'] ?? '')).digest('hex').slice(0, 12)
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: `// Offline copy of the app files. Requests to other hosts are not touched.
const CACHE = 'budget-app-${version}', FILES = ${JSON.stringify(['./', ...files.map(f => `./${f}`), './manifest.webmanifest', './icon-180.png', './icon-192.png'])}
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())))
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('budget-app-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())))
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return
  if (e.request.mode === 'navigate') return e.respondWith(fetch(e.request).catch(() => caches.match('./')))
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)))
})
` })
  },
})
// GitHub Pages publishes the folder docs. Relative addresses work under any repository name.
export default defineConfig({ base: './', plugins: [react(), serviceWorker()], build: { outDir: 'docs', assetsInlineLimit: 0, emptyOutDir: true, target: 'safari16.4' } })

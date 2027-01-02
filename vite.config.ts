import { createHash } from 'node:crypto'
import fs from 'node:fs'
import react from '@vitejs/plugin-react'
import { Plugin, defineConfig } from 'vite'
import { textSize } from './tools/text-size'

const DEFAULT = 'evo-arch-round-autumn'
// Writes a service worker that knows all files of the build, so the app opens without network access
const serviceWorker = (): Plugin => ({
  name: 'service-worker', apply: 'build',
  generateBundle(_, bundle) {
    const files = Object.keys(bundle).filter(f => f.startsWith('assets/')), version = createHash('sha256').update(files.join() + JSON.stringify(bundle['index.html'] ?? '')).digest('hex').slice(0, 12)
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: `// Offline copy of the app files. Requests to other hosts are not touched.
const CACHE = 'budget-app-${version}', FILES = ${JSON.stringify(['./', ...files.map(f => `./${f}`), './manifest.webmanifest', `./icons/${DEFAULT}-180.png`])}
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
// Writes the icon files with one manifest and one start page per icon
const appIcons = (): Plugin => ({
  name: 'app-icons', apply: 'build',
  closeBundle() {
    const html = fs.readFileSync('docs/index.html', 'utf8'), icons: { id: string }[] = JSON.parse(fs.readFileSync('src/icons.json', 'utf8'))
    fs.mkdirSync('docs/icons', { recursive: true })
    for (const { id } of icons) {
      const manifest = id === DEFAULT ? 'manifest.webmanifest' : `${id}.webmanifest`
      for (const size of [180, 512]) fs.copyFileSync(`icons/${id}-${size}.png`, `docs/icons/${id}-${size}.png`)
      fs.writeFileSync(`docs/${manifest}`, JSON.stringify({ name: 'Budget', short_name: 'Budget', start_url: './', scope: './', display: 'standalone', background_color: '#ffffff', theme_color: '#ffffff', icons: [180, 512].map(n => ({ src: `icons/${id}-${n}.png`, sizes: `${n}x${n}`, type: 'image/png' })) }))
      const page = (name: string) => html.replace('</head>', `<link rel="manifest" href="./${manifest}">\n<link rel="icon" href="./icons/${id}-180.png">\n<link rel="apple-touch-icon" href="./icons/${id}-180.png">\n${name}</head>`)
      fs.writeFileSync(`docs/app-${id}.html`, page(`<meta name="budget-icon" content="${id}">\n`))
      if (id === DEFAULT) fs.writeFileSync('docs/index.html', page(''))
    }
  },
})

// GitHub Pages publishes the folder docs. Relative addresses work under any repository name.
export default defineConfig({ base: './', css: textSize, define: { __BUILT__: JSON.stringify(new Date().toISOString()) }, plugins: [react(), serviceWorker(), appIcons()], build: { outDir: 'docs', assetsInlineLimit: 0, emptyOutDir: true, target: 'safari16.4' } })

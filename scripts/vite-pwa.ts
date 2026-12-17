// PWA plugin: manifest.webmanifest, sw.js and icons next to the single-file index.html.
// Everything is emitted at build time and every path is relative, so the same Release works on
// https://<name>.eth.limo/, http://<cid>.ipfs.localhost:8082/ and http://127.0.0.1:8082/ipfs/<cid>/.
//
// Update protocol with the page: the new worker installs and then waits. The page shows
// ":reload" and, when the Listener confirms, posts `{ type: 'SKIP_WAITING' }` (the bare string
// 'SKIP_WAITING' also works) to `registration.waiting`; the worker then calls skipWaiting().
// Chat notifications: the page shows them; the worker only routes a click back as `{ type: 'OPEN_ROOM', uuid, name }`.
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin, ResolvedConfig } from 'vite'

const THEME = '#0d0208'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const ICON_FILES = [
  'icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-512-maskable.png',
]
const MANIFEST_FILE = 'manifest.webmanifest'

export function buildManifest(): string {
  const manifest = {
    id: './',
    name: 'MonkaleFM',
    short_name: 'MonkaleFM',
    description: 'A console-style web radio.',
    start_url: './',
    scope: './',
    display: 'standalone',
    orientation: 'any',
    lang: 'en',
    categories: ['music', 'entertainment'],
    theme_color: THEME,
    background_color: THEME,
    icons: [
      { src: './icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: './icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: './icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: './icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  }
  return JSON.stringify(manifest, null, 2) + '\n'
}

/**
 * The Content-Security-Policy of the page (audit L2), as a `<meta>`; a meta tag cannot set `frame-ancestors`, so the
 * page also checks `window.top` itself. `scriptHashes` are the sha256 digests (base64) of the inline module scripts.
 * Network sources stay wide because Stations are arbitrary hosts: streams (`media-src`), their favicons (`img-src`),
 * relays (`connect-src` wss) and the directory API. `img-src` keeps `http:` because Radio Browser favicons and covers are
 * often plain http (the bar thumbnail, Station page and full screen draw seeded art for any that are blocked, but the
 * real picture is the point); it stays on `<img>` only, with no credentials (`crossorigin=anonymous`) and no Referer.
 * What the policy closes: injected scripts, `<base>` hijacking,
 * forms, plugins, frames.
 */
export function buildCsp(scriptHashes: string[]): string {
  const hashes = scriptHashes.map((h) => `'sha256-${h}'`)
  return [
    "default-src 'self'",
    ['script-src', "'self'", ...hashes].join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https: http: data: blob:",
    "media-src 'self' https: http: blob:",
    "connect-src 'self' https: http: wss: ws://localhost:* ws://127.0.0.1:*",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
  ].join('; ')
}

/** Insert the CSP meta right after `<meta charset>`, hashing every inline `<script>` body. Returns the new HTML. */
export function injectCsp(html: string): string {
  const hashes: string[] = []
  for (const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
    if (/\bsrc\s*=/.test(m[0].slice(0, m[0].indexOf('>')))) continue
    hashes.push(createHash('sha256').update(m[1]).digest('base64'))
  }
  const meta = `<meta http-equiv="Content-Security-Policy" content="${buildCsp(hashes)}" />`
  if (/<meta charset[^>]*>/i.test(html)) return html.replace(/<meta charset[^>]*>/i, (m) => `${m}\n    ${meta}`)
  return html.replace(/<head[^>]*>/i, (h) => `${h}\n    ${meta}`)
}

export function buildServiceWorker(buildId: string): string {
  const precache = ['./', './index.html', `./${MANIFEST_FILE}`, ...ICON_FILES.map((f) => `./${f}`)]
  return `// monkale-fm service worker. Generated at build time, do not edit.
const BUILD_ID = ${JSON.stringify(buildId)}
const CACHE = 'monkale-' + BUILD_ID
const PRECACHE = ${JSON.stringify(precache)}
const NAV_TIMEOUT_MS = 3000

self.addEventListener('install', (event) => {
  // No skipWaiting here: the page decides (":reload") and posts SKIP_WAITING.
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' }))),
    ),
  )
})

self.addEventListener('message', (event) => {
  const data = event.data
  if (data === 'SKIP_WAITING' || (data && data.type === 'SKIP_WAITING')) self.skipWaiting()
})

// Chat notifications (opt-in, shown by the page): a click focuses a window and tells the page which Room to open.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = event.notification.data || {}
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const win = wins.find((w) => w.focused) || wins[0]
      if (!win) return self.clients.openWindow('./')
      return win
        .focus()
        .catch(() => win)
        .then(() => win.postMessage({ type: 'OPEN_ROOM', uuid: data.uuid, name: data.name }))
    }),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

async function cachedShell() {
  const cache = await caches.open(CACHE)
  return (await cache.match('./index.html', { ignoreSearch: true })) || (await cache.match('./'))
}

function navigate(request) {
  const network = fetch(request).then((response) => {
    if (response.ok) {
      const copy = response.clone()
      caches.open(CACHE).then((cache) => cache.put('./index.html', copy))
    }
    return response
  })
  const timeout = new Promise((resolve) => setTimeout(resolve, NAV_TIMEOUT_MS, null))
  // Network wins when it answers within 3 s; otherwise (or when it fails) serve the cached shell,
  // while the slow request still finishes and refreshes the cache.
  return Promise.race([network, timeout])
    .then((response) => response || cachedShell().then((shell) => shell || network))
    .catch(() => cachedShell().then((shell) => shell || Response.error()))
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request)
  if (hit) return hit
  const response = await fetch(request)
  if (response.ok && response.type === 'basic') cache.put(request, response.clone())
  return response
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  // Cross-origin requests (streams, APIs, relays) are never intercepted.
  if (new URL(request.url).origin !== self.location.origin) return
  if (request.headers.has('range')) return
  if (request.mode === 'navigate') {
    event.respondWith(navigate(request))
    return
  }
  event.respondWith(cacheFirst(request))
})
`
}

const headTags = [
  { tag: 'link', attrs: { rel: 'manifest', href: './manifest.webmanifest' }, injectTo: 'head' as const },
  { tag: 'meta', attrs: { name: 'theme-color', content: THEME }, injectTo: 'head' as const },
  { tag: 'link', attrs: { rel: 'apple-touch-icon', href: './icons/icon-192.png' }, injectTo: 'head' as const },
  { tag: 'link', attrs: { rel: 'icon', type: 'image/svg+xml', href: './icon.svg' }, injectTo: 'head' as const },
]

export function pwa(): Plugin {
  let config: ResolvedConfig
  return {
    name: 'monkale-pwa',
    apply: 'build',
    enforce: 'post',
    configResolved(c) {
      config = c
    },
    // Runs on the HTML template before vite-plugin-singlefile inlines scripts and styles.
    // The tags are plain <link>/<meta>, which the inliner leaves alone.
    transformIndexHtml: {
      order: 'post',
      handler: () => headTags,
    },
    // Runs after every file, including the singlefile output, is on disk.
    async closeBundle() {
      const outDir = resolve(config.root, config.build.outDir)
      const indexPath = join(outDir, 'index.html')
      if (!existsSync(indexPath)) return
      // The CSP carries the hash of the inlined script, so it can only be written once the bundle is in the file.
      const withCsp = injectCsp(await readFile(indexPath, 'utf8'))
      await writeFile(indexPath, withCsp)
      const html = Buffer.from(withCsp)

      for (const file of ICON_FILES) {
        const from = join(root, 'public', file)
        if (!existsSync(from)) {
          throw new Error(`monkale-pwa: missing public/${file}. Run: bun scripts/gen-icons.ts`)
        }
        const to = join(outDir, file)
        await mkdir(dirname(to), { recursive: true })
        await copyFile(from, to)
      }

      const buildId = createHash('sha256').update(html).digest('hex').slice(0, 12) + '-' + Date.now().toString(36)
      await writeFile(join(outDir, MANIFEST_FILE), buildManifest())
      await writeFile(join(outDir, 'sw.js'), buildServiceWorker(buildId))
      config.logger.info(`monkale-pwa: ${MANIFEST_FILE}, sw.js (BUILD_ID ${buildId}), icons`)
    },
  }
}

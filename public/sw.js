/*
 * Portracker service worker (D-02, NFR-02, ALERT-06). Plain JS — served as /sw.js, no build step.
 *
 * (a) Offline read cache
 *     - build assets (/_next/static, icons, fonts) → cache-first
 *     - page navigations → network-first; the last good HTML of every visited page is kept
 *       and served when the network is down; pages never visited fall back to /offline
 *     - note images (/api/files/*) → network-first with cached fallback
 *     - never touched: non-GET requests, /api/auth/*, every other /api/* call, RSC payloads
 *     - caches are versioned (bump VERSION to invalidate) and old ones are removed on activate
 *     - everything private (pages + files) is wiped on sign-out: when /login or /setup is
 *       served, or when a page posts { type: 'CLEAR_CACHES' }
 * (b) Web Push (contract with the ALERT module)
 *     - push payload JSON { title, body, href, tag } → showNotification
 *     - notificationclick → focus an open window and go to `href`, or open it
 *
 * Page ↔ worker messages: CLEAR_CACHES · CACHE_URLS { page?, urls? } · SKIP_WAITING  (see
 * src/modules/settings/swClient.ts).  Worker → page: { type: 'NAVIGATE', href }.
 */
const VERSION = 'v2'
const STATIC_CACHE = `pt-static-${VERSION}`
const PAGE_CACHE = `pt-pages-${VERSION}`
const DATA_CACHE = `pt-data-${VERSION}`
const CURRENT_CACHES = [STATIC_CACHE, PAGE_CACHE, DATA_CACHE]
const PRIVATE_CACHES = [PAGE_CACHE, DATA_CACHE]

const OFFLINE_URL = '/offline'
const AUTH_PAGES = ['/login', '/setup']
const PRECACHE = [
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/badge-96.png',
]
const MAX_PAGES = 60
const MAX_FILES = 80
const NAV_TIMEOUT_MS = 8000
const SNAPSHOT_MIN_AGE_MS = 20000
const CACHED_AT = 'x-pt-cached-at'

/** `?dev=1` (set by the dev-only opt-in) → build assets are network-first, because HMR rewrites them. */
const DEV = new URL(self.location.href).searchParams.get('dev') === '1'

/* ───────────────────────────── lifecycle ───────────────────────────── */

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE)
      await Promise.all(PRECACHE.map((u) => cache.add(u).catch(() => undefined)))
      await precacheOfflinePage(cache)
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      await Promise.all(names.filter((n) => n.startsWith('pt-') && !CURRENT_CACHES.includes(n)).map((n) => caches.delete(n)))
      await self.clients.claim()
    })(),
  )
})

/** The fallback page and the build assets it references, so it renders fully without a network. */
async function precacheOfflinePage(cache) {
  try {
    const res = await fetch(OFFLINE_URL, { credentials: 'same-origin', cache: 'no-store' })
    if (!res.ok || !isHtml(res)) return
    const html = await res.clone().text()
    await cache.put(OFFLINE_URL, res)
    await warmAssets(html)
  } catch {
    /* offline during install — retried the next time the worker installs */
  }
}

/* ───────────────────────────── helpers ───────────────────────────── */

function isHtml(response) {
  return (response.headers.get('content-type') || '').includes('text/html')
}

function isBuildAsset(url) {
  return url.pathname.startsWith('/_next/static/')
}

function isStaticAsset(url) {
  if (url.pathname.startsWith('/api/')) return false
  return (
    isBuildAsset(url) ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/favicon.ico' ||
    url.pathname === '/manifest.webmanifest' ||
    /\.(?:js|css|woff2?|ttf|png|jpe?g|gif|svg|webp|avif|ico)$/i.test(url.pathname)
  )
}

function pageKey(url) {
  return url.pathname + url.search
}

function isCacheablePage(url) {
  return (
    !AUTH_PAGES.includes(url.pathname) &&
    url.pathname !== OFFLINE_URL &&
    !url.pathname.startsWith('/api/') &&
    !url.pathname.startsWith('/_next/')
  )
}

async function clearPrivateCaches() {
  await Promise.all(PRIVATE_CACHES.map((n) => caches.delete(n)))
}

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName)
  const keys = await cache.keys()
  // cache.keys() is in insertion order → drop the oldest entries first
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i])
}

/** Response copy stamped with the time it was cached (used to rate-limit snapshots). */
async function stamped(response) {
  const headers = new Headers(response.headers)
  headers.set(CACHED_AT, String(Date.now()))
  return new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers })
}

/** Caches the build assets referenced by a page so the page also works offline on first visit. */
async function warmAssets(html) {
  const found = new Set()
  const re = /["'(](\/_next\/static\/[^"'()\s\\<>]+)/g
  let m
  while ((m = re.exec(html)) !== null) found.add(m[1])
  await cacheStaticUrls([...found])
}

async function cacheStaticUrls(urls) {
  const cache = await caches.open(STATIC_CACHE)
  await Promise.all(
    urls.map(async (raw) => {
      try {
        const url = new URL(raw, self.location.origin)
        if (url.origin !== self.location.origin || !isStaticAsset(url)) return
        if (await cache.match(url.href)) return
        const res = await fetch(url.href, { credentials: 'same-origin' })
        if (res.ok) await cache.put(url.href, res)
      } catch {
        /* best effort */
      }
    }),
  )
}

async function savePage(url, response) {
  const html = await response.clone().text()
  const cache = await caches.open(PAGE_CACHE)
  const key = pageKey(url)
  await cache.delete(key) // re-insert so the entry counts as the newest
  await cache.put(key, await stamped(response))
  await Promise.all([warmAssets(html), trim(PAGE_CACHE, MAX_PAGES)])
}

async function matchPage(url) {
  const cache = await caches.open(PAGE_CACHE)
  return (await cache.match(pageKey(url))) || (await cache.match(url.pathname, { ignoreSearch: true }))
}

async function offlineFallback() {
  const cache = await caches.open(STATIC_CACHE)
  const page = await cache.match(OFFLINE_URL)
  if (page) return page
  return new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Portracker</title>' +
      '<body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#F1F1F4;color:#15161A">' +
      '<div style="text-align:center;padding:24px"><h1 style="font-size:20px">ออฟไลน์ · Offline</h1><p>เชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่</p></div>',
    { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } },
  )
}

/* ───────────────────────────── fetch strategies ───────────────────────────── */

/** Network-first for page navigations, falling back to the last good copy, then /offline. */
async function handleNavigation(event) {
  const request = event.request
  const url = new URL(request.url)
  const cached = isCacheablePage(url) ? await matchPage(url) : undefined

  const network = (async () => {
    const response = await fetch(request)
    if (AUTH_PAGES.includes(url.pathname) && response.ok) {
      // the sign-in / first-run page was served → nobody is signed in → drop everything private
      await clearPrivateCaches()
      return response
    }
    if (response.ok && response.type === 'basic' && isHtml(response) && isCacheablePage(url)) {
      event.waitUntil(savePage(url, response.clone()).catch(() => undefined))
    }
    return response
  })()

  try {
    if (!cached) return await network
    // a saved copy exists: do not let a dead or crawling connection block the screen
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), NAV_TIMEOUT_MS))
    const response = await Promise.race([network, timeout])
    if (response === null) {
      network.catch(() => undefined)
      return cached
    }
    if (response.status >= 500) return cached
    return response
  } catch {
    return cached || offlineFallback()
  }
}

/** Build assets never change under the same URL → cache-first. Other static files → stale-while-revalidate. */
async function handleStatic(event) {
  const request = event.request
  const url = new URL(request.url)
  const cache = await caches.open(STATIC_CACHE)
  const cached = await cache.match(request, { ignoreVary: true })

  if (DEV) {
    // dev: always prefer the network (HMR rewrites chunks), keep a copy only for offline testing
    try {
      const response = await fetch(request)
      if (response.ok && response.type === 'basic') event.waitUntil(cache.put(request, response.clone()).catch(() => undefined))
      return response
    } catch (err) {
      if (cached) return cached
      throw err
    }
  }
  if (cached && isBuildAsset(url)) return cached

  const network = fetch(request).then((response) => {
    if (response.ok && response.type === 'basic') event.waitUntil(cache.put(request, response.clone()).catch(() => undefined))
    return response
  })
  if (cached) {
    event.waitUntil(network.catch(() => undefined))
    return cached
  }
  return network
}

/** Private files (note images): always ask the server (it checks the session); offline → last copy. */
async function handleFile(event) {
  const request = event.request
  const cache = await caches.open(DATA_CACHE)
  try {
    const response = await fetch(request)
    if (response.ok && response.type === 'basic') {
      event.waitUntil(
        cache
          .put(request, response.clone())
          .then(() => trim(DATA_CACHE, MAX_FILES))
          .catch(() => undefined),
      )
    }
    return response
  } catch (err) {
    const cached = await cache.match(request, { ignoreVary: true })
    if (cached) return cached
    throw err
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/auth/')) return

  if (request.mode === 'navigate') {
    if (url.pathname.startsWith('/api/')) return // downloads such as /api/export
    event.respondWith(handleNavigation(event))
    return
  }
  if (request.headers.get('RSC') || url.searchParams.has('_rsc')) return // router payloads: live only
  if (url.pathname.startsWith('/api/files/')) {
    event.respondWith(handleFile(event))
    return
  }
  if (url.pathname.startsWith('/api/')) return
  if (isStaticAsset(url)) event.respondWith(handleStatic(event))
})

/* ───────────────────────────── messages from pages ───────────────────────────── */

/**
 * Stores a fresh copy of a page the user is looking at. In-app navigations are client-side
 * (no document request), so pages ask for this after each route change.
 */
async function snapshotPage(path) {
  const url = new URL(path, self.location.origin)
  if (url.origin !== self.location.origin || !isCacheablePage(url)) return
  const existing = await matchPage(url)
  const cachedAt = Number(existing?.headers.get(CACHED_AT) || 0)
  if (existing && Date.now() - cachedAt < SNAPSHOT_MIN_AGE_MS) return
  const response = await fetch(url.href, { credentials: 'same-origin', headers: { accept: 'text/html' }, cache: 'no-store' })
  const finalPath = new URL(response.url || url.href).pathname
  if (AUTH_PAGES.includes(finalPath)) {
    await clearPrivateCaches() // the session ended
    return
  }
  if (response.ok && !response.redirected && isHtml(response)) await savePage(url, response)
}

self.addEventListener('message', (event) => {
  const data = event.data || {}
  const reply = (payload) => event.ports && event.ports[0] && event.ports[0].postMessage(payload)

  if (data.type === 'CLEAR_CACHES') {
    event.waitUntil(clearPrivateCaches().then(() => reply({ ok: true })))
  } else if (data.type === 'CACHE_URLS') {
    event.waitUntil(
      (async () => {
        if (Array.isArray(data.urls)) await cacheStaticUrls(data.urls.slice(0, 300))
        if (typeof data.page === 'string') await snapshotPage(data.page).catch(() => undefined)
        reply({ ok: true })
      })(),
    )
  } else if (data.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting())
  }
})

/* ───────────────────────────── web push (ALERT-02 / ALERT-06) ───────────────────────────── */

function safeHref(href) {
  try {
    const url = new URL(typeof href === 'string' && href ? href : '/', self.location.origin)
    return url.origin === self.location.origin ? url.href : self.location.origin + '/'
  } catch {
    return self.location.origin + '/'
  }
}

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  const title = data.title || 'Portracker'
  const options = {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    data: { href: safeHref(data.href) },
    lang: 'th',
  }
  if (data.tag) {
    options.tag = String(data.tag) // same tag → replaces the earlier notification instead of stacking
    options.renotify = true
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const href = safeHref(event.notification.data && event.notification.data.href)
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const client = windows.find((c) => new URL(c.url).origin === self.location.origin)
      if (!client) {
        await self.clients.openWindow(href)
        return
      }
      const focused = (await client.focus().catch(() => null)) || client
      if (focused.url === href) return
      try {
        await focused.navigate(href)
      } catch {
        focused.postMessage({ type: 'NAVIGATE', href }) // uncontrolled window → let the page route itself
      }
    })(),
  )
})

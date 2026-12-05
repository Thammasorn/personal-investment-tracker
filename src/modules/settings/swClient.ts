/**
 * Tiny client helpers for talking to the service worker (public/sw.js). Safe to call when no
 * worker is registered (dev, unsupported browsers) — they simply do nothing.
 */

/** Cache name prefixes that hold private data (pages the user saw, note images). */
const PRIVATE_CACHE_PREFIXES = ['pt-pages-', 'pt-data-']
const PAGE_CACHE_PREFIX = 'pt-pages-'

function controller(): ServiceWorker | null {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null
  return navigator.serviceWorker.controller
}

/**
 * Wipes everything private the app keeps for offline reading. Call it on sign-out, before
 * leaving the page (the worker also does this on its own when /login or /setup is served).
 */
export async function clearOfflineCache(): Promise<void> {
  try {
    controller()?.postMessage({ type: 'CLEAR_CACHES' })
    if (typeof caches !== 'undefined') {
      const names = await caches.keys()
      await Promise.all(names.filter((n) => PRIVATE_CACHE_PREFIXES.some((p) => n.startsWith(p))).map((n) => caches.delete(n)))
    }
  } catch {
    /* storage unavailable (private mode) — nothing was cached then */
  }
}

/** Asks the worker to keep a fresh copy of the current page (+ the build assets it loaded). */
export function snapshotCurrentPage(): void {
  const sw = controller()
  if (!sw || !navigator.onLine) return
  const origin = window.location.origin
  const urls = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .filter((u) => u.startsWith(`${origin}/_next/static/`))
  sw.postMessage({ type: 'CACHE_URLS', page: window.location.pathname + window.location.search, urls })
}

/** Paths of the pages that can be opened without a network, newest first. */
export async function listOfflinePages(): Promise<string[]> {
  try {
    if (typeof caches === 'undefined') return []
    const names = (await caches.keys()).filter((n) => n.startsWith(PAGE_CACHE_PREFIX))
    const paths: string[] = []
    for (const name of names) {
      const cache = await caches.open(name)
      for (const req of await cache.keys()) {
        const url = new URL(req.url)
        paths.push(url.pathname + url.search)
      }
    }
    return [...new Set(paths)].reverse()
  } catch {
    return []
  }
}

/**
 * PWA shell checks (D-02, NFR-02): the manifest points at icons that exist with the declared
 * sizes, and public/sw.js — loaded into a sandbox with a fake worker global — never intercepts
 * auth or non-GET requests, clears private caches on request, and turns push payloads into
 * notifications whose tap opens the given in-app link.
 */
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import manifest from '@/app/manifest'

const PUBLIC = path.resolve(__dirname, '../../../../public')
const ORIGIN = 'https://pt.example'

function pngSize(file: string): { w: number; h: number } {
  const buf = readFileSync(file)
  expect(buf.subarray(1, 4).toString('ascii')).toBe('PNG')
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
}

type Listener = (event: Record<string, unknown>) => void

function loadWorker() {
  const listeners: Record<string, Listener> = {}
  const deleted: string[] = []
  const shown: { title: string; options: Record<string, unknown> }[] = []
  const opened: string[] = []
  const cacheNames = ['pt-static-v2', 'pt-pages-v2', 'pt-data-v2', 'pt-pages-v0']
  const self = {
    location: { href: `${ORIGIN}/sw.js`, origin: ORIGIN },
    addEventListener: (type: string, fn: Listener) => (listeners[type] = fn),
    skipWaiting: vi.fn(async () => undefined),
    registration: { showNotification: async (title: string, options: Record<string, unknown>) => void shown.push({ title, options }) },
    clients: { claim: async () => undefined, matchAll: async () => [], openWindow: async (href: string) => void opened.push(href) },
  }
  const caches = {
    keys: async () => cacheNames,
    delete: async (name: string) => (deleted.push(name), true),
    open: async () => ({ match: async () => undefined, put: async () => undefined, keys: async () => [], add: async () => undefined, delete: async () => true }),
  }
  const context = vm.createContext({ self, caches, URL, Headers, Response, Promise, setTimeout, clearTimeout, console, fetch: vi.fn() })
  vm.runInContext(readFileSync(path.join(PUBLIC, 'sw.js'), 'utf8'), context)
  return { listeners, deleted, shown, opened, context }
}

/** Dispatches an event and waits for everything passed to respondWith / waitUntil. */
async function dispatch(listener: Listener, extra: Record<string, unknown>) {
  const pending: Promise<unknown>[] = []
  let responded = false
  listener({ ...extra, respondWith: (p: Promise<unknown>) => ((responded = true), pending.push(Promise.resolve(p).catch(() => undefined))), waitUntil: (p: Promise<unknown>) => pending.push(p) })
  await Promise.all(pending)
  return { responded }
}

function request(url: string, init: { method?: string; mode?: string } = {}) {
  return { url: `${ORIGIN}${url}`, method: init.method ?? 'GET', mode: init.mode ?? 'no-cors', headers: new Headers() }
}

describe('PWA manifest + icons (D-02)', () => {
  it('D-02: the manifest is installable — standalone, Thai, start URL inside scope', () => {
    const m = manifest()
    expect(m.display).toBe('standalone')
    expect(m.lang).toBe('th')
    expect(m.start_url).toBe('/')
    expect(m.scope).toBe('/')
    expect(m.name).toBeTruthy()
    expect(m.short_name).toBeTruthy()
  })

  it('D-02: every manifest icon exists with its declared size, incl. 192/512 and maskable', () => {
    const icons = manifest().icons ?? []
    for (const icon of icons) {
      const file = path.join(PUBLIC, icon.src)
      expect(existsSync(file), icon.src).toBe(true)
      if (icon.type === 'image/png') {
        const [w, h] = (icon.sizes ?? '').split('x').map(Number)
        expect(pngSize(file)).toEqual({ w, h })
      }
    }
    const sizes = icons.filter((i) => i.type === 'image/png').map((i) => `${i.sizes}:${i.purpose}`)
    expect(sizes).toEqual(expect.arrayContaining(['192x192:any', '512x512:any', '192x192:maskable', '512x512:maskable']))
  })

  it('D-02: apple-touch icon (180 px), favicon and notification badge are present', () => {
    expect(pngSize(path.join(PUBLIC, 'icons/apple-touch-icon.png'))).toEqual({ w: 180, h: 180 })
    expect(existsSync(path.join(PUBLIC, 'favicon.ico'))).toBe(true)
    expect(existsSync(path.join(PUBLIC, 'icons/badge-96.png'))).toBe(true)
  })
})

describe('service worker (NFR-02, ALERT-06)', () => {
  it('NFR-02: never intercepts non-GET, auth, API or cross-origin requests', async () => {
    const { listeners } = loadWorker()
    const fetchListener = listeners.fetch!
    for (const req of [
      request('/portfolios', { method: 'POST', mode: 'navigate' }),
      request('/api/auth/get-session'),
      request('/api/auth/sign-out', { method: 'POST' }),
      request('/api/export?format=json', { mode: 'navigate' }),
      request('/api/search?q=x'),
      { ...request('/'), url: 'https://other.example/x.js' },
    ]) {
      expect((await dispatch(fetchListener, { request: req })).responded, req.url).toBe(false)
    }
  })

  it('NFR-02: page navigations and build assets are handled (offline read cache)', async () => {
    const { listeners } = loadWorker()
    expect((await dispatch(listeners.fetch!, { request: request('/portfolios', { mode: 'navigate' }) })).responded).toBe(true)
    expect((await dispatch(listeners.fetch!, { request: request('/_next/static/chunks/app.js') })).responded).toBe(true)
  })

  it('NFR-02: caches are versioned — activate removes old pt-* caches only', async () => {
    const { listeners, deleted } = loadWorker()
    await dispatch(listeners.activate!, {})
    expect(deleted).toEqual(['pt-pages-v0'])
  })

  it('NFR-02: CLEAR_CACHES (sign-out) drops the private page and file caches, keeps static assets', async () => {
    const { listeners, deleted } = loadWorker()
    await dispatch(listeners.message!, { data: { type: 'CLEAR_CACHES' }, ports: [] })
    expect(deleted.sort()).toEqual(['pt-data-v2', 'pt-pages-v2'])
  })

  it('ALERT-06: a push payload {title, body, href, tag} becomes a notification; tapping opens href', async () => {
    const { listeners, shown, opened } = loadWorker()
    const payload = { title: 'พอร์ตเบี่ยง', body: 'ลองดูการปรับสมดุล', href: '/inbox?x=1', tag: 'drift:p1' }
    await dispatch(listeners.push!, { data: { json: () => payload, text: () => JSON.stringify(payload) } })
    expect(shown).toHaveLength(1)
    expect(shown[0]!.title).toBe(payload.title)
    expect(shown[0]!.options).toMatchObject({ body: payload.body, tag: payload.tag, data: { href: `${ORIGIN}/inbox?x=1` } })

    const close = vi.fn()
    await dispatch(listeners.notificationclick!, { notification: { close, data: shown[0]!.options.data } })
    expect(close).toHaveBeenCalled()
    expect(opened).toEqual([`${ORIGIN}/inbox?x=1`])
  })

  it('ALERT-06: a link to another site is never opened — it falls back to the app home', async () => {
    const { listeners, shown } = loadWorker()
    await dispatch(listeners.push!, { data: { json: () => ({ title: 'x', href: 'https://evil.example/' }) } })
    expect(shown[0]!.options).toMatchObject({ data: { href: `${ORIGIN}/` } })
  })
})

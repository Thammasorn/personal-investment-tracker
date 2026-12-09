'use client'
import CloudOffOutlinedIcon from '@mui/icons-material/CloudOffOutlined'
import Box from '@mui/material/Box'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useRef, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { settingsMessages } from './messages'
import { clearOfflineCache, snapshotCurrentPage } from './swClient'

/** localStorage flag that turns the worker on in development (off by default so HMR is not disturbed). */
const DEV_FLAG = 'ptSw'
const SNAPSHOT_DELAY_MS = 1500
/** Reaching one of these means nobody is signed in (e.g. right after sign-out, a client-side redirect). */
const SIGNED_OUT_PATHS = [routes.login(), routes.setup()]

function subscribeOnline(cb: () => void) {
  window.addEventListener('online', cb)
  window.addEventListener('offline', cb)
  return () => {
    window.removeEventListener('online', cb)
    window.removeEventListener('offline', cb)
  }
}

/** `navigator.onLine` as React state (true during SSR). */
export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  )
}

function swEnabled(): boolean {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false
  if (process.env.NODE_ENV === 'production') return true
  try {
    return window.localStorage.getItem(DEV_FLAG) === '1'
  } catch {
    return false
  }
}

/**
 * In-app navigations are client-side, so the worker never sees a document request for them.
 * After each route change (once the page has settled) ask it to keep a copy for offline use.
 */
function PageSnapshotter() {
  const pathname = usePathname()
  const search = useSearchParams().toString()
  useEffect(() => {
    // sign-out redirects on the client, so the worker never sees /login being served: wipe here
    if (SIGNED_OUT_PATHS.includes(pathname)) {
      void clearOfflineCache()
      return
    }
    if (!swEnabled()) return
    const id = window.setTimeout(snapshotCurrentPage, SNAPSHOT_DELAY_MS)
    return () => window.clearTimeout(id)
  }, [pathname, search])
  useEffect(() => {
    if (!swEnabled()) return
    // leaving the app (home button / app switcher): keep what is on screen right now
    const onHide = () => {
      if (document.visibilityState === 'hidden') snapshotCurrentPage()
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [])
  return null
}

/**
 * Registers /sw.js (offline read cache — NFR-02 — and push handlers) once on the client and
 * shows a discreet banner while the browser is offline. Mounted in the root Providers.
 * Production: always on. Development: only when `localStorage.ptSw === '1'`.
 */
export function ServiceWorkerRegister() {
  const t = useT(settingsMessages)
  const router = useRouter()
  const online = useOnline()
  const wasOffline = useRef(false)

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
    if (!swEnabled()) {
      // dev without the opt-in: remove a worker left over from an earlier opt-in
      void navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => void r.unregister()))
      return
    }
    const url = process.env.NODE_ENV === 'production' ? '/sw.js' : '/sw.js?dev=1'
    const register = () =>
      void navigator.serviceWorker
        .register(url, { scope: '/' })
        .then(() => navigator.serviceWorker.ready)
        .then(() => window.setTimeout(snapshotCurrentPage, SNAPSHOT_DELAY_MS))
        .catch((err) => console.warn('[sw] registration failed', err))
    if (document.readyState === 'complete') register()
    else window.addEventListener('load', register, { once: true })

    // ALERT-06: a notification was tapped while this window was open but not controlled
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; href?: string } | null
      if (data?.type !== 'NAVIGATE' || typeof data.href !== 'string') return
      try {
        const target = new URL(data.href, window.location.origin)
        if (target.origin === window.location.origin) router.push(target.pathname + target.search + target.hash)
      } catch {
        /* ignore malformed links */
      }
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('load', register)
      navigator.serviceWorker.removeEventListener('message', onMessage)
    }
  }, [router])

  useEffect(() => {
    if (!online) {
      wasOffline.current = true
      return
    }
    if (wasOffline.current) {
      wasOffline.current = false
      toast.success(t.pwa.backOnline)
      router.refresh() // replace the saved copy on screen with live data
    }
  }, [online, router, t.pwa.backOnline])

  return (
    <>
      <Suspense fallback={null}>
        <PageSnapshotter />
      </Suspense>
      {!online && (
        <Box
          role="status"
          aria-live="polite"
          className="no-print"
          data-testid="offline-banner"
          sx={{
            position: 'fixed',
            zIndex: 1400,
            pointerEvents: 'none',
            // phones: above the bottom navigation, left of the quick-add button · desktop: top centre
            left: { xs: 12, md: '50%' },
            transform: { md: 'translateX(-50%)' },
            bottom: { xs: 'calc(72px + env(safe-area-inset-bottom))', md: 'auto' },
            top: { md: 12 },
            maxWidth: { xs: 'calc(100vw - 104px)', md: 480 },
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            px: 1.5,
            py: 0.75,
            borderRadius: 999,
            fontSize: '0.78rem',
            fontWeight: 600,
            lineHeight: 1.35,
            color: 'var(--pt-butter-fg)',
            // opaque surface under the tint so page content never shows through
            background: 'linear-gradient(var(--pt-butter-bg), var(--pt-butter-bg)), var(--pt-surface)',
            border: '1px solid var(--pt-butter)',
            boxShadow: 'var(--pt-shadow)',
          }}
        >
          <CloudOffOutlinedIcon sx={{ fontSize: 16, flexShrink: 0 }} />
          {t.pwa.offlineBanner}
        </Box>
      )}
    </>
  )
}

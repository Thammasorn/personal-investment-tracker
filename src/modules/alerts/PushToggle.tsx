'use client'
import Alert from '@mui/material/Alert'
import AlertTitle from '@mui/material/AlertTitle'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { sendTestPushAction } from '@/server/alerts/actions'
import { PastelIcon } from '@/ui/Cards'
import { alertsMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

type State = 'loading' | 'unconfigured' | 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on'

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(padded)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

/** The registered service worker, waiting a little for it to become ready (it is registered by the PWA shell). */
async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  const existing = await navigator.serviceWorker.getRegistration()
  if (!existing) return null
  return Promise.race([navigator.serviceWorker.ready, new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000))])
}

/**
 * "Enable push on this device" (D-08). Web Push on iPhone only works for a PWA installed to
 * the Home Screen (iOS 16.4+), so Safari-in-a-tab gets the install steps instead of a button.
 */
export function PushToggle({ configured, publicKey, devices }: { configured: boolean; publicKey: string | null; devices: number }) {
  const t = useT(alertsMessages)
  const d = t.channels.device
  const [state, setState] = useState<State>('loading')
  const [busy, setBusy] = useState(false)
  const [isIos, setIsIos] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const ua = navigator.userAgent
      const ios = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1)
      const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
      const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
      let next: State
      if (!configured || !publicKey) next = 'unconfigured'
      else if (ios && !standalone) next = 'ios-install'
      else if (!supported) next = 'unsupported'
      else if (Notification.permission === 'denied') next = 'denied'
      else {
        const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined)
        const sub = await reg?.pushManager.getSubscription().catch(() => null)
        next = sub && Notification.permission === 'granted' ? 'on' : 'off'
      }
      if (!cancelled) {
        setIsIos(ios)
        setState(next)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [configured, publicKey])

  const enable = async () => {
    if (!publicKey) return
    setBusy(true)
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'off')
        return
      }
      const reg = await getRegistration()
      if (!reg) {
        toast.error(d.swMissing)
        return
      }
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) }))
      const res = await fetch('/api/push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sub.toJSON()) })
      if (!res.ok) throw new Error(`subscribe failed (${res.status})`)
      setState('on')
      toast.success(d.enabled)
    } catch (err) {
      console.error(err)
      toast.error(d.failed)
    } finally {
      setBusy(false)
    }
  }

  const disable = async () => {
    setBusy(true)
    try {
      const reg = await navigator.serviceWorker.getRegistration()
      const sub = await reg?.pushManager.getSubscription()
      if (sub) {
        await fetch('/api/push/subscribe', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) })
        await sub.unsubscribe()
      }
      setState('off')
      toast.success(d.disabled)
    } catch (err) {
      console.error(err)
      toast.error(d.failed)
    } finally {
      setBusy(false)
    }
  }

  const test = async () => {
    setBusy(true)
    const res = await sendTestPushAction()
    setBusy(false)
    if (res.ok) toast.success(d.testSent)
    else toast.error(res.error)
  }

  const iosSteps = (
    <Box component="ol" sx={{ m: 0, pl: 2.5, '& li': { fontSize: '0.875rem', lineHeight: 1.7 } }}>
      {d.iosSteps.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </Box>
  )

  return (
    <Stack spacing={1.5} data-testid="push-toggle" data-state={state}>
      {state === 'unconfigured' && (
        <Alert severity="info" data-testid="push-unconfigured">
          <AlertTitle sx={{ fontWeight: 600 }}>{d.notConfigured}</AlertTitle>
          {d.notConfiguredHint}
        </Alert>
      )}
      {state === 'unsupported' && (
        <Alert severity="warning">
          <AlertTitle sx={{ fontWeight: 600 }}>{d.unsupported}</AlertTitle>
          {d.unsupportedHint}
        </Alert>
      )}
      {state === 'denied' && (
        <Alert severity="warning">
          <AlertTitle sx={{ fontWeight: 600 }}>{d.denied}</AlertTitle>
          {d.deniedHint}
        </Alert>
      )}
      {state === 'ios-install' && (
        <Alert severity="info" icon={<Glyph icon="📲" />}>
          <AlertTitle sx={{ fontWeight: 600 }}>{d.iosNeedInstall}</AlertTitle>
          {iosSteps}
        </Alert>
      )}

      {(state === 'on' || state === 'off' || state === 'loading') && (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <PastelIcon tone={state === 'on' ? 'mint' : 'grey'} size={40}>
              {state === 'on' ? '🔔' : '🔕'}
            </PastelIcon>
            <Box>
              <Typography sx={{ fontWeight: 600 }}>{state === 'on' ? d.on : d.off}</Typography>
              <Typography variant="caption" color="text.secondary">
                {d.devices(devices)}
              </Typography>
            </Box>
          </Stack>
          <Stack direction="row" spacing={1}>
            {state === 'on' ? (
              <>
                <Button variant="outlined" onClick={test} disabled={busy} data-testid="push-test">
                  {d.test}
                </Button>
                <Button color="inherit" onClick={disable} disabled={busy} data-testid="push-disable">
                  {d.disable}
                </Button>
              </>
            ) : (
              <Button variant="contained" onClick={enable} loading={busy} disabled={state === 'loading'} data-testid="push-enable">
                {d.enable}
              </Button>
            )}
          </Stack>
        </Stack>
      )}

      {/* the iPhone steps stay one tap away for anyone setting up a phone from another device */}
      {state !== 'ios-install' && state !== 'unconfigured' && !isIos && (
        <Box component="details" sx={{ '& summary': { cursor: 'pointer', fontSize: '0.82rem', color: 'text.secondary' } }}>
          <summary><Glyph icon="📲" /> {d.iosTitle}</summary>
          <Box sx={{ mt: 1 }}>
            <Typography variant="body2" sx={{ mb: 0.5 }}>
              {d.iosNeedInstall}
            </Typography>
            {iosSteps}
          </Box>
        </Box>
      )}
      {state === 'unconfigured' && (
        <Box component="details" sx={{ '& summary': { cursor: 'pointer', fontSize: '0.82rem', color: 'text.secondary' } }}>
          <summary><Glyph icon="📲" /> {d.iosTitle}</summary>
          <Box sx={{ mt: 1 }}>{iosSteps}</Box>
        </Box>
      )}
    </Stack>
  )
}

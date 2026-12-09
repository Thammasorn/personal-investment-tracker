'use client'
import AddBoxOutlinedIcon from '@mui/icons-material/AddBoxOutlined'
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import InstallMobileOutlinedIcon from '@mui/icons-material/InstallMobileOutlined'
import IosShareOutlinedIcon from '@mui/icons-material/IosShareOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { pastel } from '@/theme/tokens'
import { PastelChip, PastelIcon, SectionCard } from '@/ui'
import { settingsMessages } from './messages'

const DISMISS_KEY = 'ptInstallHintDismissed'

export type InstallPlatform = 'server' | 'standalone' | 'ios-safari' | 'ios-other' | 'other'

/** Where the app is running — decides whether an "add to Home Screen" hint makes sense. Pure. */
export function detectInstallPlatform(env: { userAgent: string; maxTouchPoints: number; platform: string; standalone: boolean }): InstallPlatform {
  if (env.standalone) return 'standalone'
  const ua = env.userAgent
  // iPadOS 13+ reports itself as a Mac; the touch screen gives it away
  const ios = /iPad|iPhone|iPod/.test(ua) || (env.platform === 'MacIntel' && env.maxTouchPoints > 1)
  if (!ios) return 'other'
  // other iOS browsers and in-app web views cannot add to the Home Screen the Safari way
  return /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|FBAN|FBAV|Instagram|Line\//.test(ua) ? 'ios-other' : 'ios-safari'
}

const noSubscribe = () => () => {}

function readPlatform(): InstallPlatform {
  const nav = navigator as Navigator & { standalone?: boolean }
  const standalone = nav.standalone === true || window.matchMedia('(display-mode: standalone)').matches
  return detectInstallPlatform({ userAgent: nav.userAgent, maxTouchPoints: nav.maxTouchPoints ?? 0, platform: nav.platform ?? '', standalone })
}

export function useInstallPlatform(): InstallPlatform {
  return useSyncExternalStore(noSubscribe, readPlatform, () => 'server' as const)
}

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Dashboard hint (D-02): a small dismissible card that tells iPhone Safari users how to add
 * the app to the Home Screen. Renders nothing anywhere else — other browsers, desktop, or
 * when the app already runs standalone — and never again once dismissed on this device.
 */
export function InstallHint() {
  const t = useT(settingsMessages)
  const platform = useInstallPlatform()
  const storedDismissed = useSyncExternalStore(noSubscribe, readDismissed, () => true)
  const [dismissed, setDismissed] = useState(false)
  if (platform !== 'ios-safari' || storedDismissed || dismissed) return null

  return (
    <Paper
      variant="outlined"
      className="no-print"
      data-testid="install-hint"
      sx={{ p: 1.5, pr: 1, display: 'flex', alignItems: 'flex-start', gap: 1.5, bgcolor: pastel.accent.bg, borderColor: 'transparent' }}
    >
      <PastelIcon tone="accent" sx={{ bgcolor: 'var(--pt-surface)' }}>
        <InstallMobileOutlinedIcon />
      </PastelIcon>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
          {t.install.dashboardTitle}
        </Typography>
        <Typography variant="caption" color="text.secondary" component="div">
          {t.install.dashboardBody}
        </Typography>
        <Button component={Link} href={routes.settingsAbout()} size="small" sx={{ mt: 0.5, ml: -1 }}>
          {t.install.how}
        </Button>
      </Box>
      <IconButton
        size="small"
        aria-label={t.install.dismiss}
        onClick={() => {
          try {
            window.localStorage.setItem(DISMISS_KEY, '1')
          } catch {
            /* private mode: hide for this visit only */
          }
          setDismissed(true)
        }}
      >
        <CloseOutlinedIcon fontSize="small" />
      </IconButton>
    </Paper>
  )
}

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void> }

/** About page: the full "install on iPhone" walkthrough (always visible) + install status. */
export function InstallGuide() {
  const t = useT(settingsMessages)
  const platform = useInstallPlatform()
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null)

  useEffect(() => {
    // Chromium (Android / desktop) offers a one-tap install instead of the Share-menu steps
    const onPrompt = (e: Event) => {
      e.preventDefault()
      setPrompt(e as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  const icons: ReactNode[] = [null, <IosShareOutlinedIcon key="share" fontSize="inherit" />, <AddBoxOutlinedIcon key="add" fontSize="inherit" />, null]

  return (
    <SectionCard
      id="install"
      title={t.install.title}
      subtitle={t.install.subtitle}
      action={
        platform === 'standalone' ? (
          <PastelChip tone="mint" icon={<CheckCircleOutlinedIcon />}>
            {t.install.installed}
          </PastelChip>
        ) : prompt ? (
          <Button
            size="small"
            variant="contained"
            startIcon={<InstallMobileOutlinedIcon />}
            onClick={() => {
              void prompt.prompt()
              setPrompt(null)
            }}
          >
            {t.install.installButton}
          </Button>
        ) : undefined
      }
    >
      <Stack component="ol" spacing={1.5} sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {t.install.steps.map((step, i) => (
          <Stack key={step} component="li" direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <Box
              aria-hidden
              className="tnum"
              sx={{
                width: 28,
                height: 28,
                flexShrink: 0,
                borderRadius: '50%',
                display: 'grid',
                placeItems: 'center',
                fontSize: '0.8rem',
                fontWeight: 700,
                bgcolor: pastel.accent.bg,
                color: pastel.accent.fg,
              }}
            >
              {i + 1}
            </Box>
            <Typography variant="body2" sx={{ flex: 1 }}>
              {step}
            </Typography>
            {icons[i] && (
              <Box aria-hidden sx={{ fontSize: 22, color: 'primary.main', display: 'grid' }}>
                {icons[i]}
              </Box>
            )}
          </Stack>
        ))}
      </Stack>
      <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 2 }}>
        {t.install.shareHint} · {t.install.otherBrowser}
      </Typography>
    </SectionCard>
  )
}

'use client'
import CloudOffOutlinedIcon from '@mui/icons-material/CloudOffOutlined'
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useEffect, useState } from 'react'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { shellMessages } from '@/shell/messages'
import { NAV_GROUPS } from '@/shell/nav'
import { PastelIcon } from '@/ui'
import { settingsMessages } from './messages'
import { listOfflinePages } from './swClient'

/** Readable name for a cached path: the nav label when it is a top-level page, else the path. */
function useLabelFor() {
  const s = useT(shellMessages)
  const items = NAV_GROUPS.flatMap((g) => g.items)
  return (path: string) => {
    const pathname = path.split('?')[0]!
    const exact = items.find((i) => i.href === pathname)
    if (exact) return s.nav[exact.key]
    const parent = items.find((i) => i.href !== '/' && pathname.startsWith(`${i.href}/`))
    return parent ? `${s.nav[parent.key]} · ${decodeURIComponent(pathname.slice(parent.href.length + 1))}` : decodeURIComponent(path)
  }
}

/**
 * NFR-02 fallback screen. Lists the pages that do have a saved copy so the user can still get
 * to their latest data. Links are plain anchors on purpose: a full navigation is what the
 * service worker answers from its cache.
 */
export function OfflineScreen() {
  const t = useT(settingsMessages)
  const labelFor = useLabelFor()
  const [pages, setPages] = useState<string[] | null>(null)
  const homeCached = !!pages?.some((p) => p.split('?')[0] === routes.home())

  useEffect(() => {
    let alive = true
    void listOfflinePages().then((p) => alive && setPages(p))
    // back online → the page the user wanted can load now
    const retry = () => window.location.reload()
    window.addEventListener('online', retry)
    return () => {
      alive = false
      window.removeEventListener('online', retry)
    }
  }, [])

  return (
    <Box
      component="main"
      sx={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        p: 2,
        pt: 'calc(16px + env(safe-area-inset-top))',
        pb: 'calc(16px + env(safe-area-inset-bottom))',
        bgcolor: 'background.default',
      }}
    >
      <Paper sx={{ p: { xs: 3, sm: 4 }, width: '100%', maxWidth: 440 }}>
        <Stack spacing={2} sx={{ alignItems: 'center', textAlign: 'center' }}>
          <PastelIcon tone="butter" size={56}>
            <CloudOffOutlinedIcon />
          </PastelIcon>
          <Typography variant="h3" component="h1" data-testid="offline-title">
            {t.pwa.offlineTitle}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {t.pwa.offlineBody}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', justifyContent: 'center', rowGap: 1 }}>
            <Button variant="contained" startIcon={<RefreshOutlinedIcon />} onClick={() => window.location.reload()}>
              {t.pwa.offlineRetry}
            </Button>
            {/* the overview only opens offline when a copy of it is saved on this device */}
            {homeCached && (
              <Button component="a" href={routes.home()} variant="outlined">
                {t.pwa.offlineHome}
              </Button>
            )}
          </Stack>
        </Stack>

        {pages !== null && (
          <Box sx={{ mt: 3, pt: 2, borderTop: '1px solid var(--pt-border)' }}>
            <Typography variant="overline" color="text.secondary" component="h2" sx={{ display: 'block', mb: 0.5 }}>
              {t.pwa.offlineCached}
            </Typography>
            {pages.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                {t.pwa.offlineCachedEmpty}
              </Typography>
            ) : (
              <Stack component="ul" sx={{ listStyle: 'none', m: 0, p: 0, maxHeight: 240, overflowY: 'auto' }} data-testid="offline-pages">
                {pages.slice(0, 20).map((path) => (
                  <Box key={path} component="li">
                    <Button component="a" href={path} color="inherit" fullWidth sx={{ justifyContent: 'flex-start', fontWeight: 500, borderRadius: '12px' }}>
                      <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {labelFor(path)}
                      </Box>
                    </Button>
                  </Box>
                ))}
              </Stack>
            )}
          </Box>
        )}
      </Paper>
    </Box>
  )
}

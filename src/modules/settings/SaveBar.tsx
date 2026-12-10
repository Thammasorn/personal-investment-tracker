'use client'
import Box from '@mui/material/Box'
import Slide from '@mui/material/Slide'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { ReactNode } from 'react'

/**
 * Save bar for forms with explicit save. It only appears while there are unsaved changes.
 * Phones: docked full width at the very bottom (over the floating bottom nav — leaving means
 * saving or discarding first), never floating over page content. Desktop: sticky at the bottom
 * of the content column. Render `<SaveBarSpacer />` at the end of the form so the last field
 * is not hidden behind it.
 */
export function SaveBar({ show, message, children }: { show: boolean; message?: ReactNode; children: ReactNode }) {
  return (
    <Slide in={show} direction="up" mountOnEnter unmountOnExit>
      <Box
        className="no-print"
        role="region"
        aria-live="polite"
        sx={{
          position: { xs: 'fixed', md: 'sticky' },
          left: { xs: 0, md: 'auto' },
          right: { xs: 0, md: 'auto' },
          bottom: { xs: 0, md: 16 },
          zIndex: { xs: 1160, md: 5 },
          bgcolor: 'background.paper',
          borderTop: { xs: '1px solid var(--pt-border)', md: 0 },
          borderRadius: { xs: 0, md: 999 },
          boxShadow: { md: 'var(--pt-shadow)' },
          px: 2,
          pt: 1.25,
          pb: { xs: 'calc(10px + env(safe-area-inset-bottom))', md: 1.25 },
        }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="body2" color="text.secondary" sx={{ minWidth: 0 }}>
            {message}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
            {children}
          </Stack>
        </Stack>
      </Box>
    </Slide>
  )
}

/** Room at the end of a form so the docked phone bar never covers the last field. */
export function SaveBarSpacer({ show }: { show: boolean }) {
  return <Box aria-hidden sx={{ height: { xs: show ? 72 : 0, md: 0 }, flexShrink: 0 }} />
}

'use client'
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { createTaxYearAction } from '@/server/tax/actions'
import { EmptyState, SectionCard } from '@/ui'
import { taxMessages } from './messages'

/** D-11: the year's rules are still the unverified starting values. */
export function UnverifiedBanner({ year, showLink = true }: { year: number; showLink?: boolean }) {
  const t = useT(taxMessages)
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1.5}
      role="status"
      sx={{
        p: 2,
        mb: 2,
        borderRadius: 4,
        bgcolor: 'var(--pt-butter-bg)',
        color: 'var(--pt-butter-fg)',
        alignItems: { xs: 'flex-start', sm: 'center' },
      }}
    >
      <WarningAmberOutlinedIcon sx={{ flexShrink: 0 }} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
          {t.unverifiedTitle(year)}
        </Typography>
        <Typography variant="body2">{t.unverifiedBody}</Typography>
      </Box>
      {showLink && (
        <Button component={Link} href={routes.taxConfig(year)} variant="outlined" color="inherit" size="small" sx={{ flexShrink: 0 }}>
          {t.unverifiedCta}
        </Button>
      )}
    </Stack>
  )
}

/** BR-07: no rules for the year → explain, offer to create them, calculate nothing. */
export function NoConfigCard({ year, stay }: { year: number; stay: 'planner' | 'config' }) {
  const t = useT(taxMessages)
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const create = async () => {
    setBusy(true)
    const res = await createTaxYearAction({ taxYear: year })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(res.data.source === 'PREVIOUS' && res.data.copiedFrom ? t.createdFromPrevious(res.data.copiedFrom) : t.createdFromDefault)
    if (stay === 'planner') router.refresh()
    else router.replace(routes.taxConfig(year))
  }
  return (
    <SectionCard tone="butter">
      <EmptyState
        icon="📋"
        title={t.noConfigTitle(year)}
        description={t.noConfigBody}
        action={
          <Button variant="contained" onClick={create} loading={busy}>
            {t.noConfigCta}
          </Button>
        }
      />
    </SectionCard>
  )
}

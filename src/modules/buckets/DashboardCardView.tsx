'use client'
import Box from '@mui/material/Box'
import LinearProgress from '@mui/material/LinearProgress'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import type { BucketSummary } from '@/server/buckets/types'
import { pastel } from '@/theme/tokens'
import { LinkButton, Money, SectionCard, StatusChip } from '@/ui'
import { baht0, defaultIcon, dueIn, purposeTone, statusOf } from './helpers'
import { bucketMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

const MAX_ROWS = 3

/** Dashboard slot: total set aside, how many buckets need a look, the most urgent ones. */
export function DashboardCardView({ buckets }: { buckets: BucketSummary[] }) {
  const t = useT(bucketMessages)
  const rows = buckets.map((b) => ({ b, st: statusOf(t, b) }))
  const rank = { RED: 0, YELLOW: 1, GREEN: 2 } as const
  rows.sort((x, y) => rank[x.st.status] - rank[y.st.status] || x.b.daysLeft - y.b.daysLeft)
  const needs = rows.filter((r) => r.st.status !== 'GREEN').length
  const total = buckets.reduce((acc, b) => acc + b.balance, 0)
  const idle = buckets.reduce((acc, b) => acc + (b.rung.isMinimum ? 0 : b.idleCash), 0)

  return (
    <SectionCard
      title={t.dashTitle}
      action={
        <LinkButton href={routes.buckets()} size="small">
          {t.dashOpen}
        </LinkButton>
      }
      sx={{ height: '100%' }}
    >
      <Stack spacing={2}>
        <Box>
          <Money value={total} dp={0} sx={{ fontSize: '1.6rem', fontWeight: 700, lineHeight: 1.2 }} />
          <Typography variant="body2" sx={{ color: needs ? pastel.coral.fg : pastel.mint.fg, fontWeight: 600 }}>
            {needs ? t.dashNeeds(needs) : t.dashAllGood}
          </Typography>
          {idle >= 1000 && (
            <Typography variant="caption" color="text.secondary" data-private>
              {t.dashIdle(baht0(idle))}
            </Typography>
          )}
        </Box>
        <Stack spacing={1.5}>
          {rows.slice(0, MAX_ROWS).map(({ b, st }) => {
            const tone = purposeTone(b.purpose)
            return (
              <Box
                key={b.id}
                component={Link}
                href={routes.bucket(b.id)}
                sx={{ display: 'block', color: 'inherit', textDecoration: 'none', borderRadius: 2, '&:hover .bucket-name': { textDecoration: 'underline' } }}
              >
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', minWidth: 0 }}>
                  <Typography className="bucket-name" variant="body2" noWrap sx={{ fontWeight: 600, minWidth: 0 }}>
                    <Glyph icon={b.icon ?? defaultIcon(b.purpose)} /> {b.name}
                  </Typography>
                  <StatusChip status={st.status} label={st.label} />
                </Stack>
                <LinearProgress
                  variant="determinate"
                  value={Math.min(100, b.progressPct)}
                  sx={{ my: 0.75, height: 6, borderRadius: 999, bgcolor: pastel[tone].bg, '& .MuiLinearProgress-bar': { bgcolor: pastel[tone].main, borderRadius: 999 } }}
                />
                <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                  <Typography variant="caption" color="text.secondary" className="tnum">
                    <Money value={b.balance} dp={0} /> / <Money value={b.targetAmount} dp={0} />
                  </Typography>
                  <Typography variant="caption" color={b.overdue ? 'error' : 'text.secondary'}>
                    {dueIn(t, b)}
                  </Typography>
                </Stack>
              </Box>
            )
          })}
        </Stack>
      </Stack>
    </SectionCard>
  )
}

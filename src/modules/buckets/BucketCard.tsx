'use client'
import EventOutlinedIcon from '@mui/icons-material/EventOutlined'
import SavingsOutlinedIcon from '@mui/icons-material/SavingsOutlined'
import Box from '@mui/material/Box'
import CardActionArea from '@mui/material/CardActionArea'
import LinearProgress from '@mui/material/LinearProgress'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { BucketSummary } from '@/server/buckets/types'
import { pastel } from '@/theme/tokens'
import { Money, PastelChip, PastelIcon, StatusChip } from '@/ui'
import { baht0, defaultIcon, dueIn, purposeTone, rungRange, statusOf } from './helpers'
import { bucketMessages } from './messages'
import { SplitBar } from './SplitBar'

/** SINK-01: one bucket at a glance — how much, is it enough, when, where the money sits. */
export function BucketCard({ bucket: b }: { bucket: BucketSummary }) {
  const t = useT(bucketMessages)
  const locale = useLocale()
  const st = statusOf(t, b)
  const tone = purposeTone(b.purpose)
  return (
    <Paper variant="outlined" sx={{ height: '100%', overflow: 'hidden' }}>
      <CardActionArea component={Link} href={routes.bucket(b.id)} sx={{ height: '100%', p: 2.5, display: 'block' }}>
        <Stack spacing={2}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <PastelIcon tone={tone} size={44}>
              {b.icon ?? defaultIcon(b.purpose)}
            </PastelIcon>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography variant="h6" component="h3" noWrap>
                {b.name}
              </Typography>
              <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                {b.accountName ?? (b.recurrence === 'YEARLY' ? t.yearly : t.oneOff)}
              </Typography>
            </Box>
            <StatusChip status={st.status} label={st.label} />
          </Stack>

          <Box>
            <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
              <Money value={b.balance} dp={0} sx={{ fontSize: '1.6rem', fontWeight: 700, lineHeight: 1.2 }} />
              <Typography variant="body2" color="text.secondary" component="span">
                {t.of} <Money value={b.targetAmount} dp={0} />
              </Typography>
            </Stack>
            <LinearProgress
              variant="determinate"
              value={Math.min(100, b.progressPct)}
              sx={{ mt: 1, height: 8, borderRadius: 999, bgcolor: pastel[tone].bg, '& .MuiLinearProgress-bar': { bgcolor: pastel[tone].main, borderRadius: 999 } }}
            />
            <Typography variant="caption" sx={{ mt: 0.75, display: 'block', color: b.onTrack ? 'text.secondary' : pastel.coral.fg, fontWeight: b.onTrack ? 400 : 600 }}>
              {b.onTrack ? (
                <>
                  {t.projected} <Money value={b.projectedAtDue} dp={0} />
                  {b.projectedSurplus >= 1 && <> · <span data-private>{t.surplus(baht0(b.projectedSurplus))}</span></>}
                </>
              ) : (
                <>
                  {t.projected} <Money value={b.projectedAtDue} dp={0} /> · <span data-private>{t.short(baht0(b.projectedShortfall))}</span>
                </>
              )}
            </Typography>
          </Box>

          <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', columnGap: 2, rowGap: 1 }}>
            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', minWidth: 0 }}>
              <EventOutlinedIcon sx={{ fontSize: 18, color: 'text.secondary' }} />
              <Typography variant="body2">
                {formatDate(b.dueDate, locale)} · <b>{dueIn(t, b)}</b>
              </Typography>
            </Stack>
            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', minWidth: 0 }}>
              <SavingsOutlinedIcon sx={{ fontSize: 18, color: 'text.secondary' }} />
              <Typography variant="body2" component="span">
                {b.monthlyContribution > 0 ? (
                  <>
                    <Money value={b.monthlyContribution} dp={0} /> {t.perMonth}
                  </>
                ) : (
                  t.noMonthly
                )}
              </Typography>
            </Stack>
          </Stack>

          <Box>
            <SplitBar cash={b.idleCash} safe={b.safe} volatile={b.volatile} height={8} />
            <Stack direction="row" useFlexGap sx={{ mt: 1, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 1, rowGap: 0.75 }}>
              <Typography variant="caption" color="text.secondary" component="span">
                {t.earning} <Money value={b.earning} dp={0} sx={{ fontWeight: 600, color: 'text.primary' }} /> · {t.idle}{' '}
                <Money value={b.idleCash} dp={0} sx={{ fontWeight: 600, color: 'text.primary' }} />
              </Typography>
              <PastelChip tone={b.rung.maxRiskyPct > 0 ? 'peach' : 'sky'}>
                {rungRange(t, b.rung)} · {b.rung.maxRiskyPct > 0 ? t.rungRiskyUpTo(b.rung.maxRiskyPct) : t.rungSafeOnly}
              </PastelChip>
            </Stack>
          </Box>
        </Stack>
      </CardActionArea>
    </Paper>
  )
}

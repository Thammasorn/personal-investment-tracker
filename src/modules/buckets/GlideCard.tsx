'use client'
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined'
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { BucketSummary, GlideView } from '@/server/buckets/types'
import { pastel } from '@/theme/tokens'
import { Money, PastelChip, SectionCard } from '@/ui'
import { baht0 } from './helpers'
import { ASSET_CLASS_LABEL } from './labels'
import { bucketMessages } from './messages'

/** SINK-06 / BR-06: how much has to leave volatile assets now, and what is coming next. */
export function GlideCard({ glide, summary, shockPct }: { glide: GlideView; summary: BucketSummary; shockPct: number }) {
  const t = useT(bucketMessages)
  const locale = useLocale()
  const critical = glide.severity === 'CRITICAL'
  const active = glide.severity !== 'NONE'
  const tone = critical ? 'coral' : active ? 'butter' : 'mint'
  const loss = (glide.volatile * shockPct) / 100
  return (
    <SectionCard title={t.glideTitle} tone={active ? tone : undefined} sx={{ height: '100%' }} id="glide">
      <Stack spacing={1.5}>
        {active ? (
          <>
            <Box>
              <Typography variant="h5" component="p" sx={{ fontWeight: 700, color: pastel[tone].fg }} data-private>
                {critical ? t.glideCritical(baht0(glide.amountToMove)) : t.glideNormal(baht0(glide.amountToMove))}
              </Typography>
              <Typography variant="body2" sx={{ mt: 0.5 }}>
                {critical
                  ? summary.daysLeft > 0
                    ? t.glideCriticalBody(summary.daysLeft)
                    : t.glideCriticalOverdue
                  : t.glideNormalBody(glide.volatilePct, glide.capPct)}
              </Typography>
            </Box>
            <Stack spacing={0.75} sx={{ p: 1.5, borderRadius: 3, bgcolor: 'background.paper' }}>
              {glide.moves.map((m) => (
                <Stack key={m.instrumentId} direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 700, color: 'inherit', textDecoration: 'none' }} component={Link} href={routes.instrument(m.instrumentId)}>
                      {m.symbol}
                    </Typography>
                    <PastelChip tone="coral">{ASSET_CLASS_LABEL[locale][m.assetClass]}</PastelChip>
                  </Stack>
                  <Typography variant="body2" component="span" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
                    {t.glideMoveRow} <Money value={m.move} dp={0} sx={{ fontWeight: 700, color: 'text.primary' }} />
                  </Typography>
                </Stack>
              ))}
              <Typography variant="caption" color="text.secondary" data-private>
                {t.glideIfFall(shockPct, baht0(loss))}
              </Typography>
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">
                {t.glideHowTo}
              </Typography>
              {summary.portfolioId && (
                <Button
                  component={Link}
                  href={routes.transactions({ portfolioId: summary.portfolioId })}
                  variant="contained"
                  color={critical ? 'error' : 'primary'}
                  size="small"
                  startIcon={<SwapHorizOutlinedIcon />}
                  sx={{ flexShrink: 0 }}
                >
                  {t.recordTrade}
                </Button>
              )}
            </Stack>
          </>
        ) : (
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <CheckCircleOutlinedIcon sx={{ color: pastel.mint.main, fontSize: 36 }} />
            <Box>
              <Typography variant="body1" sx={{ fontWeight: 600 }}>
                {t.glideOkTitle}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {t.glideOkBody}
              </Typography>
            </Box>
          </Stack>
        )}

        {glide.outOfRung.length > 0 && (
          <Typography variant="body2" sx={{ p: 1.5, borderRadius: 3, bgcolor: active ? 'background.paper' : pastel.butter.bg, color: active ? 'text.primary' : pastel.butter.fg }}>
            {t.glideOutOfRung(glide.outOfRung.map((o) => o.symbol).join(', '))}
          </Typography>
        )}

        {glide.upcoming && !critical && (
          <Box sx={{ p: 1.5, borderRadius: 3, bgcolor: active ? 'background.paper' : pastel.sky.bg }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {t.glideUpcoming(formatDate(glide.upcoming.date, locale), glide.upcoming.daysUntil)}
            </Typography>
            <Typography variant="caption" color="text.secondary" data-private>
              {glide.upcoming.amountToMove >= 1 ? t.glideUpcomingMove(baht0(glide.upcoming.amountToMove)) : t.glideUpcomingOk}
            </Typography>
          </Box>
        )}
      </Stack>
    </SectionCard>
  )
}

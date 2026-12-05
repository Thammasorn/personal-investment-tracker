'use client'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatNumber, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { BucketDetail } from '@/server/buckets/types'
import { pastel } from '@/theme/tokens'
import { EmptyState, PastelChip, SectionCard } from '@/ui'
import { bucketMessages } from './messages'

/**
 * SINK-05 dividend capture calendar — only rendered while the ladder allows volatile assets.
 * Information to support a decision; it never tells the user to buy.
 */
export function DividendCalendarCard({ dividends, whtPct }: { dividends: BucketDetail['dividends']; whtPct: number }) {
  const t = useT(bucketMessages)
  const locale = useLocale()
  return (
    <SectionCard title={t.divTitle} subtitle={t.divSub}>
      {!dividends.visible ? (
        <Typography variant="body2" color="text.secondary">
          {t.divHidden}
        </Typography>
      ) : dividends.rows.length === 0 ? (
        <EmptyState compact icon="📅" title={t.divEmpty} />
      ) : (
        <Stack spacing={1.5}>
          <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
            {dividends.rows.map((r) => (
              <Box key={`${r.instrumentId}-${r.xdDate}`} sx={{ p: 1.5, borderRadius: 3, border: '1px solid', borderColor: 'divider' }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                    <Typography variant="body1" sx={{ fontWeight: 700, color: 'inherit', textDecoration: 'none' }} component={Link} href={routes.instrument(r.instrumentId)}>
                      {r.symbol}
                    </Typography>
                    <PastelChip tone={r.origin === 'BUCKET' ? 'lavender' : r.origin === 'HELD' ? 'mint' : 'grey'}>{t[`origin${r.origin}`]}</PastelChip>
                  </Stack>
                  <Typography variant="body2" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                    XD {formatDate(r.xdDate, locale, 'dayMonth')}
                  </Typography>
                </Stack>
                <Stack direction="row" spacing={2} useFlexGap sx={{ mt: 1, flexWrap: 'wrap', rowGap: 0.5 }} className="tnum">
                  <Typography variant="caption" color="text.secondary">
                    {t.divPerUnit} <b>{formatNumber(r.amountPerUnit, 4)}</b>
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {t.divNet} <b>{formatNumber(r.netPerUnit, 4)}</b>
                  </Typography>
                  {r.netYieldPct !== null && (
                    <Typography variant="caption" color="text.secondary">
                      {t.divYield} <b>{formatPct(r.netYieldPct)}</b>
                    </Typography>
                  )}
                </Stack>
                <Typography variant="caption" sx={{ display: 'block', mt: 0.5, color: r.payDate ? (r.paidBeforeDue ? pastel.mint.fg : pastel.coral.fg) : 'text.secondary' }}>
                  {r.payDate ? `${t.divPay} ${formatDate(r.payDate, locale)} · ${r.paidBeforeDue ? t.divInTime : t.divLate}` : t.divPayUnknown}
                </Typography>
              </Box>
            ))}
          </Box>
          <Typography variant="caption" sx={{ p: 1.5, borderRadius: 3, bgcolor: pastel.butter.bg, color: pastel.butter.fg, display: 'block' }}>
            {t.divCaution(whtPct)}
          </Typography>
        </Stack>
      )}
    </SectionCard>
  )
}

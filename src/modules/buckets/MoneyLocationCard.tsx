'use client'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useLocale, useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import type { BucketHoldingView, BucketSummary } from '@/server/buckets/types'
import { DataAsOf, Money, PastelChip, SectionCard } from '@/ui'
import { ASSET_CLASS_LABEL } from './labels'
import { bucketMessages } from './messages'
import { SPLIT_TONE, SplitBar, SplitLegend } from './SplitBar'

/** "ที่อยู่ของเงินตอนนี้" — idle cash / safe / volatile with the holdings behind each (SINK-03). */
export function MoneyLocationCard({ summary: b, holdings }: { summary: BucketSummary; holdings: BucketHoldingView[] }) {
  const t = useT(bucketMessages)
  const locale = useLocale()
  return (
    <SectionCard title={t.whereTitle} subtitle={t.whereSub} sx={{ height: '100%' }}>
      <Stack spacing={2}>
        <SplitBar cash={b.idleCash} safe={b.safe} volatile={b.volatile} height={14} />
        <SplitLegend cash={b.idleCash} safe={b.safe} volatile={b.volatile} />
        <Box sx={{ borderTop: '1px solid', borderColor: 'divider', pt: 1.5 }}>
          <Stack spacing={1.25}>
            {holdings.map((h) => (
              <Stack key={h.instrumentId} direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
                <Box sx={{ width: 4, alignSelf: 'stretch', borderRadius: 2, bgcolor: h.group === 'VOLATILE' ? SPLIT_TONE.volatile.main : SPLIT_TONE.safe.main }} />
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="body2" component={Link} href={routes.instrument(h.instrumentId)} sx={{ fontWeight: 600, color: 'inherit', textDecoration: 'none' }}>
                    {h.symbol}
                  </Typography>
                  <Stack direction="row" spacing={0.75} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.25 }}>
                    <Typography variant="caption" color="text.secondary">
                      {ASSET_CLASS_LABEL[locale][h.assetClass]}
                    </Typography>
                    {!h.allowedNow && <PastelChip tone={h.group === 'VOLATILE' ? 'coral' : 'butter'}>{t.notAllowedNow}</PastelChip>}
                  </Stack>
                </Box>
                <Box sx={{ textAlign: 'right' }}>
                  <Money value={h.valueThb} dp={0} sx={{ fontWeight: 600 }} component="div" />
                  <Typography variant="caption" color="text.secondary" className="tnum">
                    {h.weightPct.toFixed(0)}%
                  </Typography>
                </Box>
              </Stack>
            ))}
            {b.idleCash >= 1 && (
              <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
                <Box sx={{ width: 4, alignSelf: 'stretch', minHeight: 32, borderRadius: 2, bgcolor: SPLIT_TONE.cash.main }} />
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {t.cashRow}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {b.accountName ?? ASSET_CLASS_LABEL[locale].CASH}
                  </Typography>
                </Box>
                <Box sx={{ textAlign: 'right' }}>
                  <Money value={b.idleCash} dp={0} sx={{ fontWeight: 600 }} component="div" />
                  <Typography variant="caption" color="text.secondary" className="tnum">
                    {b.idlePct.toFixed(0)}%
                  </Typography>
                </Box>
              </Stack>
            )}
            {holdings.length === 0 && b.idleCash < 1 && (
              <Typography variant="body2" color="text.secondary">
                {t.noHoldings}
              </Typography>
            )}
          </Stack>
        </Box>
        {b.priceAsOf && <DataAsOf date={b.priceAsOf} locale={locale} />}
      </Stack>
    </SectionCard>
  )
}

'use client'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useState } from 'react'
import type { ISODate } from '@/domain/dates'
import { useLocale, useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import type { Performer, Performers } from '@/server/portfolio/insights'
import { DataAsOf, EmptyState, Money, Pct, SectionCard } from '@/ui'
import { portfolioMessages } from './messages'

type Metric = 'amount' | 'pct'

function Ranking({ title, rows, metric, empty }: { title: string; rows: Performer[]; metric: Metric; empty: string }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5, fontWeight: 600 }}>
        {title}
      </Typography>
      {rows.length === 0 ? (
        <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
          {empty}
        </Typography>
      ) : (
        <Stack component="ol" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {rows.map((r, i) => (
            <Stack
              key={r.instrumentId}
              component="li"
              direction="row"
              spacing={1.25}
              sx={{ alignItems: 'center', py: 0.75, borderTop: i ? '1px solid var(--pt-border)' : 'none' }}
            >
              <Typography variant="caption" color="text.secondary" className="tnum" sx={{ width: 14, flexShrink: 0 }}>
                {i + 1}
              </Typography>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography
                  variant="body2"
                  component={Link}
                  href={routes.instrument(r.instrumentId)}
                  noWrap
                  sx={{ display: 'block', fontWeight: 600, color: 'inherit', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
                >
                  {r.symbol}
                </Typography>
                <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                  {r.name}
                </Typography>
              </Box>
              <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                {metric === 'amount' ? (
                  <Money value={r.unrealizedThb} sign colored dp={0} component="div" sx={{ fontWeight: 600, fontSize: '0.875rem' }} />
                ) : (
                  <Pct value={r.unrealizedPct} sx={{ display: 'block', fontWeight: 600, fontSize: '0.875rem' }} />
                )}
                <Box sx={{ fontSize: '0.72rem', opacity: 0.85 }}>
                  {metric === 'amount' ? <Pct value={r.unrealizedPct} /> : <Money value={r.unrealizedThb} sign colored dp={0} />}
                </Box>
              </Box>
            </Stack>
          ))}
        </Stack>
      )}
    </Box>
  )
}

/** PORT-04: which holdings made and lost the most (on paper), by baht or by % of cost. */
export function PerformersCard({ performers, priceAsOf }: { performers: Performers; priceAsOf: ISODate | null }) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  const [metric, setMetric] = useState<Metric>('amount')
  const { up, down } = metric === 'amount' ? performers.byAmount : performers.byPct
  const none = up.length === 0 && down.length === 0

  return (
    <SectionCard
      title={t.performersTitle}
      subtitle={t.performersHelp}
      sx={{ height: '100%' }}
      action={
        none ? undefined : (
          <ToggleButtonGroup
            size="small"
            exclusive
            value={metric}
            onChange={(_e, v: Metric | null) => v && setMetric(v)}
            sx={{ '& .MuiToggleButton-root': { px: 1.1, py: 0.25, fontSize: '0.75rem', lineHeight: 1.6, whiteSpace: 'nowrap' } }}
          >
            <ToggleButton value="amount" data-testid="performers-amount">
              {t.performersByAmount}
            </ToggleButton>
            <ToggleButton value="pct" data-testid="performers-pct">
              {t.performersByPct}
            </ToggleButton>
          </ToggleButtonGroup>
        )
      }
    >
      {none ? (
        <EmptyState compact icon="📈" title={t.performersEmpty} />
      ) : (
        <>
          <Grid container columnSpacing={3} rowSpacing={2}>
            <Grid size={{ xs: 12, sm: 6 }}>
              <Ranking title={t.topGainers} rows={up} metric={metric} empty={t.noGainers} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <Ranking title={t.topLosers} rows={down} metric={metric} empty={t.noLosers} />
            </Grid>
          </Grid>
          <Stack direction="row" sx={{ mt: 1.5, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 2, rowGap: 0.5 }}>
            <Typography variant="caption" color="text.secondary">
              {t.performersFxNote}
            </Typography>
            <DataAsOf date={priceAsOf} locale={locale} />
          </Stack>
        </>
      )}
    </SectionCard>
  )
}

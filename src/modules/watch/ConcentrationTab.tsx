'use client'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import type { ConcentrationSlice } from '@/domain/health'
import { useT } from '@/i18n/client'
import { formatNumber, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { ConcentrationView } from '@/server/watch/health'
import { CHART_COLORS } from '@/theme/tokens'
import { EmptyState, SectionCard, StatCard } from '@/ui/Cards'
import { Money } from '@/ui/Money'
import { watchMessages, type WatchMessages } from './messages'

const MAX_ROWS = 12

function Bars({ slices, t, showCount }: { slices: ConcentrationSlice[]; t: WatchMessages; showCount?: boolean }) {
  const shown = slices.slice(0, MAX_ROWS)
  const rest = slices.slice(MAX_ROWS)
  const rows = rest.length
    ? [...shown, { key: t.conc.others(rest.length), valueThb: rest.reduce((a, s) => a + s.valueThb, 0), weightPct: rest.reduce((a, s) => a + s.weightPct, 0), count: rest.reduce((a, s) => a + s.count, 0) }]
    : shown
  const max = Math.max(...rows.map((r) => r.weightPct), 1)
  return (
    <Stack spacing={1.25}>
      {rows.map((s, i) => (
        <Box key={s.key}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', mb: 0.5 }}>
            <Typography variant="body2" sx={{ fontWeight: 600, minWidth: 0, flex: 1 }} noWrap>
              {s.key}
              {showCount && (
                <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 0.75 }}>
                  {t.conc.count(s.count)}
                </Typography>
              )}
            </Typography>
            <Money value={s.valueThb} dp={0} sx={{ fontSize: '0.8rem', color: 'text.secondary' }} />
            <Typography className="tnum" variant="body2" sx={{ fontWeight: 700, minWidth: 52, textAlign: 'right' }}>
              {formatPct(s.weightPct, { dp: 1 })}
            </Typography>
          </Stack>
          <Box sx={{ height: 8, borderRadius: 999, bgcolor: 'var(--pt-grey-bg)', overflow: 'hidden' }}>
            <Box sx={{ height: '100%', width: `${(s.weightPct / max) * 100}%`, borderRadius: 999, bgcolor: CHART_COLORS[i % CHART_COLORS.length] }} />
          </Box>
        </Box>
      ))}
    </Stack>
  )
}

/** WATCH-04 (light): weight per holding and per sector, top-N share, effective number of holdings. */
export function ConcentrationTab({ data }: { data: ConcentrationView }) {
  const t = useT(watchMessages)
  const router = useRouter()
  const [pending, start] = useTransition()

  const filter =
    data.scope.portfolios.length > 1 ? (
      <TextField
        select
        size="small"
        label={t.conc.scope}
        value={data.scope.portfolioId ?? ''}
        disabled={pending}
        onChange={(e) => start(() => router.replace(routes.watchTab('concentration', e.target.value || undefined), { scroll: false }))}
        sx={{ minWidth: 220 }}
        slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
        data-testid="conc-scope"
      >
        <MenuItem value="">{t.conc.all}</MenuItem>
        {data.scope.portfolios.map((p) => (
          <MenuItem key={p.id} value={p.id}>
            {p.name}
          </MenuItem>
        ))}
      </TextField>
    ) : null

  if (data.holdings.length === 0) {
    return (
      <Stack spacing={2}>
        {filter}
        <SectionCard>
          <EmptyState icon="🧩" title={t.conc.emptyTitle} description={t.conc.emptyBody} />
        </SectionCard>
      </Stack>
    )
  }

  return (
    <Stack spacing={2} sx={{ opacity: pending ? 0.6 : 1, transition: 'opacity .2s' }}>
      {filter && <Box sx={{ alignSelf: 'flex-start', maxWidth: '100%' }}>{filter}</Box>}
      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard label={t.conc.top1} value={<span className="tnum">{formatPct(data.top1Pct, { dp: 1 })}</span>} footer={data.holdings[0]?.key} tone="peach" />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard label={t.conc.top5} value={<span className="tnum">{formatPct(data.top5Pct, { dp: 1 })}</span>} tone="butter" />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard label={t.conc.top10} value={<span className="tnum">{formatPct(data.top10Pct, { dp: 1 })}</span>} tone="lavender" />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard
            label={t.conc.effective}
            value={<span className="tnum">{t.conc.effectiveValue(formatNumber(data.effectiveHoldings, 1))}</span>}
            footer={t.conc.effectiveHelp}
            tone="mint"
          />
        </Grid>
        <Grid size={{ xs: 12, md: 7 }}>
          <SectionCard title={t.conc.byHolding} subtitle={<Money value={data.totalThb} dp={0} />}>
            <Box>
              <Bars slices={data.holdings} t={t} />
            </Box>
          </SectionCard>
        </Grid>
        <Grid size={{ xs: 12, md: 5 }}>
          <SectionCard title={t.conc.bySector}>
            <Box>
              <Bars slices={data.sectors} t={t} showCount />
            </Box>
          </SectionCard>
        </Grid>
      </Grid>
      <Typography variant="caption" color="text.secondary">
        {t.conc.lookThrough}{' '}
        <Link href={routes.aiPortfolio()} style={{ color: 'inherit' }}>
          {t.conc.lookThroughLink}
        </Link>
      </Typography>
    </Stack>
  )
}

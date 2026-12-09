'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import BedtimeOutlinedIcon from '@mui/icons-material/BedtimeOutlined'
import EventOutlinedIcon from '@mui/icons-material/EventOutlined'
import SavingsOutlinedIcon from '@mui/icons-material/SavingsOutlined'
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined'
import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { todayBkk } from '@/domain/dates'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { restoreBucketAction } from '@/server/buckets/actions'
import type { BucketSummary } from '@/server/buckets/types'
import { DataAsOf, EmptyState, Money, PageHeader, PastelIcon, SectionCard, StatCard } from '@/ui'
import { BucketCard } from './BucketCard'
import { BucketFormDialog, bucketFormDefaults } from './BucketFormDialog'
import { defaultIcon, dueIn, purposeTone } from './helpers'
import { bucketMessages } from './messages'

export function BucketsOverview({
  buckets,
  archived,
  goalOptions,
  totals,
}: {
  buckets: BucketSummary[]
  archived: { id: string; name: string; icon: string | null; purpose: BucketSummary['purpose'] }[]
  goalOptions: { id: string; name: string; icon: string | null }[]
  /** Decimal-summed on the server */
  totals: { balance: number; earning: number; idle: number }
}) {
  const t = useT(bucketMessages)
  const locale = useLocale()
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const next = buckets[0]
  const asOf = buckets.map((b) => b.priceAsOf).filter((d): d is string => !!d).sort()[0] ?? null

  const restore = async (id: string) => {
    const res = await restoreBucketAction({ id })
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.restored)
    router.refresh()
  }

  const createButton = (
    <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={() => setCreating(true)}>
      {t.newBucket}
    </Button>
  )

  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} actions={createButton} />
      {buckets.length === 0 ? (
        <SectionCard>
          <EmptyState icon="🪣" title={t.emptyTitle} description={t.emptyBody} action={createButton} />
        </SectionCard>
      ) : (
        <Grid container spacing={2}>
          <Grid size={{ xs: 6, md: 3 }}>
            <StatCard tone="accent" icon={<SavingsOutlinedIcon />} label={t.statTotal} value={<Money value={totals.balance} dp={0} />} footer={t.statTotalHint(buckets.length)} />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <StatCard tone="mint" icon={<TrendingUpOutlinedIcon />} label={t.statEarning} value={<Money value={totals.earning} dp={0} />} footer={t.statEarningHint} />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <StatCard tone="grey" icon={<BedtimeOutlinedIcon />} label={t.statIdle} value={<Money value={totals.idle} dp={0} />} footer={t.statIdleHint} />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <StatCard
              tone="peach"
              icon={<EventOutlinedIcon />}
              label={t.statNextDue}
              value={next ? dueIn(t, next) : '–'}
              footer={next ? `${next.name} · ${formatDate(next.dueDate, locale)}` : undefined}
            />
          </Grid>
          {buckets.map((b) => (
            <Grid key={b.id} size={{ xs: 12, md: 6 }}>
              <BucketCard bucket={b} />
            </Grid>
          ))}
          {asOf && (
            <Grid size={12}>
              <DataAsOf date={asOf} locale={locale} />
            </Grid>
          )}
        </Grid>
      )}

      {archived.length > 0 && (
        <SectionCard title={t.archived(archived.length)} sx={{ mt: 2 }}>
          <Stack spacing={1}>
            {archived.map((a) => (
              <Stack key={a.id} direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                <PastelIcon tone={purposeTone(a.purpose)} size={32}>
                  {a.icon ?? defaultIcon(a.purpose)}
                </PastelIcon>
                <Typography variant="body2" sx={{ flex: 1 }} noWrap>
                  {a.name}
                </Typography>
                <Button size="small" onClick={() => restore(a.id)}>
                  {t.restore}
                </Button>
              </Stack>
            ))}
          </Stack>
        </SectionCard>
      )}

      {creating && <BucketFormDialog open onClose={() => setCreating(false)} initial={bucketFormDefaults(todayBkk())} goalOptions={goalOptions} />}
    </>
  )
}

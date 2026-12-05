'use client'
import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { BucketTxView } from '@/server/buckets/types'
import { Money, PastelChip, SectionCard } from '@/ui'
import { bucketMessages, type BucketT } from './messages'

const IN = new Set(['DEPOSIT', 'SELL', 'DIVIDEND', 'INTEREST'])
const label = (t: BucketT, type: string) => (`tx${type}` in t ? (t as unknown as Record<string, string>)[`tx${type}`]! : t.txOTHER)

export function RecentCard({ rows, portfolioId }: { rows: BucketTxView[]; portfolioId: string | null }) {
  const t = useT(bucketMessages)
  const locale = useLocale()
  return (
    <SectionCard
      title={t.recentTitle}
      sx={{ height: '100%' }}
      action={
        portfolioId && (
          <Button size="small" component={Link} href={routes.transactions({ portfolioId })}>
            {t.viewTransactions}
          </Button>
        )
      }
    >
      {rows.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          {t.recentEmpty}
        </Typography>
      ) : (
        <Stack spacing={1.25}>
          {rows.map((r) => (
            <Stack key={r.id} direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                <Typography variant="caption" color="text.secondary" sx={{ width: 56, flexShrink: 0 }}>
                  {formatDate(r.date, locale, 'dayMonth')}
                </Typography>
                <PastelChip tone={r.type === 'DEPOSIT' ? 'mint' : r.type === 'WITHDRAW' ? 'peach' : 'lavender'}>{label(t, r.type)}</PastelChip>
                <Typography variant="body2" noWrap color="text.secondary">
                  {r.symbol ?? ''}
                </Typography>
              </Stack>
              <Money value={IN.has(r.type) ? r.amount : -r.amount} dp={0} sign sx={{ fontWeight: 600 }} />
            </Stack>
          ))}
        </Stack>
      )}
    </SectionCard>
  )
}

import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { getLocale, getT } from '@/i18n/server'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { TaxLotView, TaxPlannerView } from '@/server/tax'
import { EmptyState, LinkButton, Money, PastelChip, SectionCard } from '@/ui'
import { LotsTable } from './LotsTable'
import { taxMessages } from './messages'

/** TAX-04: every purchase lot with the date it can be sold without breaching the rule. */
export async function LotsCard({ lots, summary }: { lots: TaxLotView[]; summary: TaxPlannerView['lotsSummary'] }) {
  const [t, locale] = await Promise.all([getT(taxMessages), getLocale()])
  if (lots.length === 0) {
    return (
      <SectionCard id="lots" title={t.lotsTitle}>
        <EmptyState
          compact
          icon="🌱"
          title={t.lotsEmptyTitle}
          description={t.lotsEmptyBody}
          action={
            <LinkButton href={routes.transactions()} variant="outlined">
              {t.lotsEmptyCta}
            </LinkButton>
          }
        />
      </SectionCard>
    )
  }
  return (
    <SectionCard id="lots" title={t.lotsTitle} subtitle={t.lotsSubtitle} dense>
      <Stack direction="row" sx={{ px: 2.5, pb: 1.5, gap: 1, flexWrap: 'wrap' }}>
        <PastelChip tone="peach" size="medium" icon={<LockOutlinedIcon />}>
          {t.lotsLocked} <Money value={summary.lockedValueThb} dp={0} />
        </PastelChip>
        <PastelChip tone="mint" size="medium" icon={<LockOpenOutlinedIcon />}>
          {t.lotsSellable} <Money value={summary.sellableValueThb} dp={0} />
        </PastelChip>
        {summary.nextUnlockDate && (
          <PastelChip tone="sky" size="medium">
            {t.lotsNextUnlock} {formatDate(summary.nextUnlockDate, locale)}
          </PastelChip>
        )}
      </Stack>

      <LotsTable lots={lots} />

      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 2.5, py: 1.5 }}>
        {t.lotsFootnote}
      </Typography>
    </SectionCard>
  )
}

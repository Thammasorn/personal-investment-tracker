import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { getT } from '@/i18n/server'
import { routes } from '@/lib/routes'
import { getBuyPlanForInstrument } from '@/server/watch/buy-plans'
import { requireUser } from '@/server/session'
import { SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { LinkButton } from '@/ui/LinkButton'
import { AddToBuyPlanButton } from './AddToBuyPlanButton'
import { BuyPlanCardBody } from './BuyPlanCardBody'
import { PLAN_STATUS_TONE } from './BuyPlanTones'
import { watchMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

/**
 * Slot (WATCH-07…16) shown on the instrument page: the buy plan for this instrument (conditions
 * with ✓ / ✗ / ?, distance, status, planned amount) or an "เพิ่มลงแผนซื้อ" button when there is none.
 */
export default async function BuyPlanCard({ instrumentId }: { instrumentId: string }) {
  const user = await requireUser()
  const [plan, t] = await Promise.all([getBuyPlanForInstrument(user.id, instrumentId), getT(watchMessages)])
  if (!plan) {
    return (
      <SectionCard title={t.tabs.watchlist}>
        <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }} data-testid="buy-plan-card">
          <Typography variant="body2" color="text.secondary">
            <Glyph icon="🛒" /> {t.plan.card.empty}
          </Typography>
          <AddToBuyPlanButton instrumentId={instrumentId} />
        </Stack>
      </SectionCard>
    )
  }
  return (
    <SectionCard
      title={t.tabs.watchlist}
      action={
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
          {plan.near && plan.status === 'WATCHING' && <PastelChip tone="butter"><Glyph icon="⏳" /> {t.plan.near}</PastelChip>}
          <PastelChip tone={PLAN_STATUS_TONE[plan.status]}>{t.plan.status[plan.status]}</PastelChip>
        </Stack>
      }
    >
      <Stack spacing={1.5} data-testid="buy-plan-card">
        <BuyPlanCardBody plan={plan} />
        <LinkButton href={routes.buyPlan(plan.id)} size="small" sx={{ alignSelf: 'flex-start' }}>
          {t.plan.card.openAll}
        </LinkButton>
      </Stack>
    </SectionCard>
  )
}

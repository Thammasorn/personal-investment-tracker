import Grid from '@mui/material/Grid'
import { getT } from '@/i18n/server'
import type { PlanView, TaxPositionView } from '@/server/tax'
import { Money, StatCard } from '@/ui'
import { taxMessages } from './messages'

/** TAX-02 headline: income, estimated tax, saved so far, and what is still left to buy. */
export async function SummaryStats({ position, plan }: { position: TaxPositionView; plan: PlanView | null }) {
  const t = await getT(taxMessages)
  const p = position
  return (
    <Grid container spacing={2}>
      <Grid size={{ xs: 6, md: 3 }}>
        <StatCard
          icon="💼"
          tone="sky"
          label={t.statIncome}
          value={<Money value={p.income} dp={0} />}
          footer={
            <>
              {t.statIncomeFoot} <Money value={p.netIncome} dp={0} />
            </>
          }
        />
      </Grid>
      <Grid size={{ xs: 6, md: 3 }}>
        <StatCard
          icon="🧾"
          tone="peach"
          label={t.statTax}
          value={<Money value={p.tax} dp={0} />}
          footer={t.statTaxFoot(p.marginalRatePct)}
        />
      </Grid>
      <Grid size={{ xs: 6, md: 3 }}>
        <StatCard icon="🌱" tone="mint" label={t.statSaved} value={<Money value={p.savedSoFar} dp={0} />} footer={t.statSavedFoot} />
      </Grid>
      <Grid size={{ xs: 6, md: 3 }}>
        {/* one "saved by the plan" figure; the full allowance is a different idea and says so */}
        {plan && plan.hasTargets && plan.remaining > 0 ? (
          <StatCard
            icon="🛒"
            tone="accent"
            label={t.statPlanSaving}
            value={<Money value={plan.remainingSaving} dp={0} />}
            footer={
              <>
                {t.statPlanSavingFoot} <Money value={plan.remaining} dp={0} />
                <br />
                {t.statPlanMaxFoot} <Money value={p.totalSaving} dp={0} />
              </>
            }
          />
        ) : (
          <StatCard
            icon="🛒"
            tone="accent"
            label={t.statRoom}
            value={<Money value={p.totalRoom} dp={0} />}
            footer={
              <>
                {t.statRoomFoot} <Money value={p.totalSaving} dp={0} />
              </>
            }
          />
        )}
      </Grid>
    </Grid>
  )
}

import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { getT } from '@/i18n/server'
import { formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { getDriftReport, getPolicy } from '@/server/goals'
import { requireUser } from '@/server/session'
import { pastel } from '@/theme/tokens'
import { KeyValue, SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { LinkButton } from '@/ui/LinkButton'
import { driftLabel } from './DriftTable'
import { goalsMessages } from './messages'
import { Term } from '@/ui/Term'

/**
 * Slot for the portfolio page (GOAL-03/05): IPS summary (objective, band, limits), current
 * drift status and a link to routes.strategy(id).
 */
export default async function PolicySummaryCard({ portfolioId }: { portfolioId: string }) {
  const user = await requireUser()
  const [t, policy] = await Promise.all([getT(goalsMessages), getPolicy(user.id, portfolioId).catch(() => null)])
  const href = routes.strategy(portfolioId)
  if (!policy) {
    return (
      <SectionCard title={<Term k="ips">{t.summaryCard.title}</Term>} action={<LinkButton href={href} size="small" variant="outlined">{t.summaryCard.write}</LinkButton>}>
        <Typography variant="body2" color="text.secondary">
          {t.summaryCard.none}
        </Typography>
      </SectionCard>
    )
  }
  const drift = await getDriftReport(user.id, portfolioId)
  const outCount = drift?.items.filter((i) => i.outOfBand).length ?? 0
  const status = !drift?.hasTargets
    ? { tone: 'grey' as const, text: t.summaryCard.driftNone }
    : outCount > 0
      ? { tone: 'peach' as const, text: t.summaryCard.driftOut(outCount) }
      : { tone: 'mint' as const, text: t.summaryCard.driftOk }
  const worst = drift?.worst ? drift.items.find((i) => i.label === drift.worst!.label && i.kind === drift.worst!.kind) : undefined
  return (
    <SectionCard
      title={<Term k="ips">{t.summaryCard.title}</Term>}
      subtitle={t.strategy.version(policy.version)}
      action={
        <LinkButton href={href} size="small" variant="outlined" data-testid="open-strategy">
          {t.summaryCard.open}
        </LinkButton>
      }
    >
      {policy.objective && (
        <Typography variant="body2" sx={{ mb: 1.5 }} color="text.secondary">
          {policy.objective}
        </Typography>
      )}
      <Stack useFlexGap direction="row" spacing={0.75} sx={{ mb: 1.5, flexWrap: 'wrap', rowGap: 0.75 }}>
        <PastelChip tone={status.tone}>{status.text}</PastelChip>
        {drift?.drawdownBreached && <PastelChip tone="coral">{t.strategy.drawdownBreached}</PastelChip>}
      </Stack>
      {worst && (
        <Typography variant="body2" sx={{ mb: 1.5, px: 1.25, py: 0.75, borderRadius: 2, bgcolor: pastel.peach.bg, color: pastel.peach.fg }}>
          {t.summaryCard.worst(driftLabel(t, worst), formatPct(Math.abs(worst.driftPct), { dp: 1 }), worst.driftPct > 0)}
        </Typography>
      )}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, columnGap: 4, rowGap: 1 }}>
        {policy.rebalanceBandPct !== null && <KeyValue label={t.strategy.band} value={<span className="tnum">±{formatPct(policy.rebalanceBandPct, { dp: 1 })}</span>} />}
        {policy.drawdownLimitPct !== null && (
          <KeyValue
            label={t.strategy.drawdownLimit}
            value={
              <span className="tnum">
                −{formatPct(policy.drawdownLimitPct, { dp: 0 })}
                {drift ? ` (${t.strategy.drawdownNow(formatPct(drift.drawdownPct, { dp: 1 }))})` : ''}
              </span>
            }
          />
        )}
        {policy.maxHoldings !== null && drift && <KeyValue label={t.strategy.maxHoldings} value={<PastelChip tone={drift.holdingCount > policy.maxHoldings ? 'coral' : 'grey'}>{t.strategy.holdingsOf(drift.holdingCount, policy.maxHoldings)}</PastelChip>} />}
        {policy.horizonMonths !== null && <KeyValue label={t.strategy.horizon} value={t.strategy.horizonValue(policy.horizonMonths)} />}
      </Box>
    </SectionCard>
  )
}

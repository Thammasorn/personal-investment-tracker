import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { Locale } from '@/domain/enums'
import { formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { PORTFOLIO_EMOJI, portfolioTone } from '@/modules/portfolio/meta'
import type { GoalChoice, PortfolioSplit } from '@/server/goals/allocations'
import type { DriftReportView } from '@/server/goals/drift'
import type { GoalSummary, LinkCandidate } from '@/server/goals/goals'
import type { PolicyView } from '@/server/goals/policy'
import type { PortfolioView } from '@/server/core/valuation'
import { EmptyState, PageHeader, PastelIcon, SectionCard, StatCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { Money } from '@/ui/Money'
import { AddGoalButton } from './GoalActions'
import { GoalCard } from './GoalBits'
import { LinkBox } from './links'
import type { GoalsMessages } from './messages'
import { SplitEditButton } from './PortfolioSplitDialog'
import { sharePctText } from './split-bits'
import { Term } from '@/ui/Term'

/** big totals must fit two-up on a 390 px phone */
const STAT_SX = { fontSize: { xs: '1.05rem', sm: 'inherit' }, whiteSpace: 'nowrap' } as const

export type StrategyRow = {
  portfolio: Pick<PortfolioView, 'id' | 'name' | 'type' | 'color' | 'valueThb'>
  policy: PolicyView | null
  drift: DriftReportView | null
}

/**
 * /goals — GOAL-01/02 goal cards, the money that has no goal yet (GOAL-08) and one line per
 * portfolio about its IPS (GOAL-03/05).
 */
export function GoalsOverview({
  goals,
  strategies,
  unassigned,
  goalChoices,
  candidates,
  t,
  locale,
}: {
  goals: GoalSummary[]
  strategies: StrategyRow[]
  /** ordinary portfolios with money that no goal owns yet */
  unassigned: PortfolioSplit[]
  goalChoices: GoalChoice[]
  /** portfolios / buckets the new-goal dialog can link right away */
  candidates?: LinkCandidate[]
  t: GoalsMessages
  locale: Locale
}) {
  const unassignedThb = unassigned.reduce((a, s) => a + s.unassignedThb, 0)
  const totalTarget = goals.reduce((a, g) => a + g.targetAmount, 0)
  const totalNow = goals.reduce((a, g) => a + Math.min(g.currentValueThb, g.targetAmount), 0)
  const onTrack = goals.filter((g) => g.verdict === 'ACHIEVED' || g.verdict === 'ON_TRACK').length
  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} actions={goals.length > 0 ? <AddGoalButton candidates={candidates} /> : undefined} />

      {goals.length === 0 ? (
        <SectionCard sx={{ mb: 2 }}>
          <EmptyState icon="🎯" title={t.emptyTitle} description={t.emptyBody} action={<AddGoalButton candidates={candidates} />} />
        </SectionCard>
      ) : (
        <>
          <Grid container spacing={2} sx={{ mb: 2 }}>
            <Grid size={{ xs: 6, md: 4 }}>
              <StatCard
                label={t.current}
                value={<Money value={totalNow} dp={0} sx={STAT_SX} />}
                footer={`${t.progress} ${formatPct(totalTarget > 0 ? (totalNow / totalTarget) * 100 : 0, { dp: 0 })}`}
                tone="mint"
                icon="💰"
              />
            </Grid>
            <Grid size={{ xs: 6, md: 4 }}>
              <StatCard
                label={t.target}
                value={<Money value={totalTarget} dp={0} sx={STAT_SX} />}
                footer={
                  <>
                    {t.remaining} <Money value={Math.max(0, totalTarget - totalNow)} dp={0} />
                  </>
                }
                tone="accent"
                icon="🎯"
              />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }} sx={{ display: { xs: 'none', md: 'block' } }}>
              <StatCard label={t.verdict.ON_TRACK} value={<span className="tnum">{`${onTrack} / ${goals.length}`}</span>} footer={t.goalsSection} tone="sky" icon="🧭" />
            </Grid>
            {/* phones: the on-track count is a one-line chip instead of a third full-width card */}
            <Grid size={12} sx={{ display: { xs: 'block', md: 'none' }, mt: -0.5 }}>
              <PastelChip tone="sky" size="medium">
                {t.onTrackLine(onTrack, goals.length)}
              </PastelChip>
            </Grid>
          </Grid>
          <Grid container spacing={2} sx={{ mb: 3 }}>
            {goals.map((g) => (
              <Grid key={g.id} size={{ xs: 12, sm: 6, lg: 4 }}>
                <GoalCard goal={g} t={t} locale={locale} />
              </Grid>
            ))}
          </Grid>
          {unassigned.length > 0 && (
            <SectionCard
              title={t.split.unassignedTitle}
              subtitle={t.split.unassignedHelp(unassigned.length)}
              action={<Money value={unassignedThb} dp={0} sx={{ fontWeight: 700, fontSize: '1.1rem' }} />}
              sx={{ mb: 3 }}
            >
              <Stack spacing={1.25}>
                {unassigned.map((s) => (
                  <Stack key={s.portfolioId} direction="row" spacing={1.5} sx={{ alignItems: 'center' }} data-testid="unassigned-row">
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                        {s.portfolioName}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        {s.shares.length === 0 ? t.split.empty : t.split.freeOf(sharePctText(s.unassignedPct))}
                      </Typography>
                    </Box>
                    <Money value={s.unassignedThb} dp={0} sx={{ fontWeight: 600 }} />
                    <SplitEditButton
                      portfolio={{ id: s.portfolioId, name: s.portfolioName, valueThb: s.valueThb, shares: s.shares.map((x) => ({ goalId: x.goalId, sharePct: x.sharePct })) }}
                      goals={goalChoices}
                      label={t.split.edit}
                    />
                  </Stack>
                ))}
              </Stack>
            </SectionCard>
          )}
        </>
      )}

      <SectionCard title={<Term k="ips">{t.strategy.section}</Term>} subtitle={t.strategy.sectionHelp} dense>
        {strategies.length === 0 ? (
          <Box sx={{ p: 2.5 }}>
            <EmptyState compact icon="🗂️" title={t.links.none} />
          </Box>
        ) : (
          <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {strategies.map((s) => (
              <StrategyLine key={s.portfolio.id} row={s} t={t} />
            ))}
          </Box>
        )}
      </SectionCard>
    </>
  )
}

function StrategyLine({ row: { portfolio: p, policy, drift }, t }: { row: StrategyRow; t: GoalsMessages }) {
  const pts = (n: number) => formatPct(Math.abs(n), { dp: 1 })
  let chip: { tone: 'mint' | 'butter' | 'coral' | 'grey' | 'peach'; text: string }
  if (!policy) chip = { tone: 'grey', text: t.strategy.noPolicy }
  else if (drift?.drawdownBreached) chip = { tone: 'coral', text: t.strategy.drawdownBreached }
  else if (!drift?.hasTargets) chip = { tone: 'peach', text: t.strategy.noTargets }
  else if (drift.outOfBand && drift.worst) chip = { tone: 'butter', text: t.strategy.outOfBand(drift.worst.label, pts(drift.worst.driftPct)) }
  else chip = { tone: 'mint', text: t.strategy.inBand }
  return (
    <Box
      component="li"
      sx={{ borderTop: '1px solid', borderColor: 'divider' }}
      data-testid="strategy-line"
    >
      <LinkBox
        href={routes.strategy(p.id)}
        sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2.5, py: 1.5, color: 'inherit', textDecoration: 'none', '&:hover': { bgcolor: 'action.hover' } }}
      >
        <PastelIcon tone={portfolioTone(p)} size={36}>
          {PORTFOLIO_EMOJI[p.type]}
        </PastelIcon>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', justifyContent: 'space-between' }}>
            <Typography variant="body2" sx={{ fontWeight: 600, minWidth: 0 }} noWrap>
              {p.name}
            </Typography>
            <Money value={p.valueThb} dp={0} sx={{ fontWeight: 600, display: { xs: 'inline', sm: 'none' }, flexShrink: 0, fontSize: '0.875rem' }} />
          </Stack>
          <Stack useFlexGap direction="row" spacing={0.75} sx={{ mt: 0.5, flexWrap: 'wrap', rowGap: 0.5 }}>
            <PastelChip tone={chip.tone}>{chip.text}</PastelChip>
            {policy && <PastelChip tone="grey">{t.strategy.version(policy.version)}</PastelChip>}
          </Stack>
        </Box>
        <Money value={p.valueThb} dp={0} sx={{ fontWeight: 600, display: { xs: 'none', sm: 'inline' } }} />
        <Typography variant="body2" color="primary" sx={{ fontWeight: 600, display: { xs: 'none', sm: 'block' }, whiteSpace: 'nowrap' }}>
          {policy ? t.strategy.open : t.strategy.write}
        </Typography>
        <ChevronRightOutlinedIcon fontSize="small" sx={{ color: 'text.secondary' }} />
      </LinkBox>
    </Box>
  )
}

import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined'
import Box from '@mui/material/Box'
import Divider from '@mui/material/Divider'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { ReactNode } from 'react'
import type { ISODate } from '@/domain/dates'
import type { Locale } from '@/domain/enums'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import RelatedNotes from '@/modules/notes/RelatedNotes'
import type { GoalChoice } from '@/server/goals/allocations'
import type { GoalSummary, LinkCandidate } from '@/server/goals/goals'
import type { GoalRiskModel } from '@/server/goals/risk'
import { KeyValue, PageHeader, PastelIcon, SectionCard } from '@/ui/Cards'
import { Money } from '@/ui/Money'
import { GoalHeaderActions } from './GoalActions'
import { GoalRing, VERDICT_TONE, VerdictChip, goalIcon } from './GoalBits'
import { GoalLinks } from './GoalLinks'
import { GoalPlanBoard } from './GoalPlanBoard'
import { LinkBox } from './links'
import type { GoalsMessages } from './messages'

/** GOAL-01/02/07 detail page body. */
export function GoalDetail({
  goal: g,
  candidates,
  goals,
  today,
  birthYear,
  risk,
  priceAsOf,
  aiCard,
  t,
  locale,
}: {
  goal: GoalSummary
  candidates: LinkCandidate[]
  /** every goal, for the split editor of a shared portfolio (GOAL-08) */
  goals: GoalChoice[]
  today: ISODate
  /** for the age column of the yearly table */
  birthYear: number | null
  /** GOAL-09: null when nothing is linked */
  risk: GoalRiskModel | null
  priceAsOf: ISODate | null
  /** GOAL-10: the AI review card (a server component) */
  aiCard?: ReactNode
  t: GoalsMessages
  locale: Locale
}) {
  const tone = VERDICT_TONE[g.verdict]
  return (
    <>
      <LinkBox
        href={routes.goals()}
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.5,
          mb: 1,
          color: 'text.secondary',
          textDecoration: 'none',
          fontSize: '0.85rem',
        }}
      >
        <ArrowBackOutlinedIcon sx={{ fontSize: 16 }} />
        {t.back}
      </LinkBox>
      <PageHeader
        icon={<PastelIcon tone={tone}>{goalIcon(g)}</PastelIcon>}
        title={g.name}
        subtitle={`${t.category[g.category] ?? g.category} · ${t.priorityLabel(t.priority[g.priority] ?? '')}`}
        actions={<GoalHeaderActions goal={g} />}
      />

      <Grid container spacing={2}>
        {/* the key holds the saved assumptions only, so adding an event keeps what the user is trying out */}
        <GoalPlanBoard
          key={`${g.expectedReturnPct}:${g.monthlyContribution}:${g.plan.contributionGrowthPct}:${g.plan.inflationPct}:${g.currentValueThb}`}
          goal={{
            id: g.id,
            currentValueThb: g.currentValueThb,
            targetAmount: g.targetAmount,
            targetDate: g.targetDate,
            expectedReturnPct: g.expectedReturnPct,
            monthlyContribution: g.monthlyContribution,
            plan: g.plan,
          }}
          today={today}
          birthYear={birthYear}
          risk={risk}
          priceAsOf={priceAsOf}
          links={g.links}
          progressCard={
            <SectionCard
              title={t.progress}
              action={<VerdictChip verdict={g.verdict} t={t} />}
              sx={{ height: '100%' }}
            >
              <Stack spacing={2} sx={{ alignItems: 'center', pt: 1 }}>
                <GoalRing pct={g.progressPct} tone={tone} size={148} thickness={4.5} />
                <Box sx={{ textAlign: 'center' }} data-testid="goal-current">
                  <Money
                    value={g.currentValueThb}
                    dp={0}
                    component="div"
                    sx={{ fontSize: '1.6rem', fontWeight: 700, lineHeight: 1.2 }}
                  />
                  <Typography variant="body2" color="text.secondary" component="div">
                    {t.of} <Money value={g.targetAmount} dp={0} />
                  </Typography>
                </Box>
              </Stack>
              <Divider sx={{ my: 2 }} />
              <Stack spacing={1}>
                <KeyValue label={t.remaining} value={<Money value={g.remainingThb} dp={0} />} />
                <KeyValue
                  label={t.targetDate}
                  value={`${formatDate(g.targetDate, locale)} · ${t.monthsLeft(g.monthsLeft)}`}
                />
                <KeyValue
                  label={t.form.monthly}
                  value={<Money value={g.monthlyContribution} dp={0} />}
                />
                {g.monthlyNow !== g.monthlyContribution && (
                  <KeyValue label={t.monthlyNow} value={<Money value={g.monthlyNow} dp={0} />} />
                )}
                <KeyValue
                  label={t.form.expectedReturn}
                  value={<span className="tnum">{g.expectedReturnPct.toFixed(1)}%</span>}
                />
              </Stack>
              {g.note && (
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{
                    mt: 2,
                    whiteSpace: 'pre-wrap',
                    bgcolor: 'var(--pt-surface-2)',
                    borderRadius: 2,
                    p: 1.5,
                  }}
                >
                  {g.note}
                </Typography>
              )}
            </SectionCard>
          }
          linksCard={
            <GoalLinks goalId={g.id} links={g.links} candidates={candidates} goals={goals} />
          }
        />
        {aiCard && <Grid size={{ xs: 12 }}>{aiCard}</Grid>}
        <Grid size={{ xs: 12 }}>
          <RelatedNotes entityType="GOAL" entityId={g.id} />
        </Grid>
      </Grid>
    </>
  )
}

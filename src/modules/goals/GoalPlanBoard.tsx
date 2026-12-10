'use client'
import Grid from '@mui/material/Grid'
import { useMemo, useState, type ReactNode } from 'react'
import type { ISODate } from '@/domain/dates'
import { planProgress } from '@/domain/goal-plan'
import type { GoalLink, GoalPlanView } from '@/server/goals/goals'
import type { GoalRiskModel } from '@/server/goals/risk'
import { GoalEventsCard } from './GoalEventsCard'
import { GoalNextStepCard } from './GoalNextStepCard'
import { GoalRiskCard, useGoalSim } from './GoalRiskCard'
import { ProjectionPanel } from './ProjectionPanel'
import { YearlyTable } from './YearlyTable'

export type PlanGoal = {
  id: string
  currentValueThb: number
  targetAmount: number
  targetDate: ISODate
  expectedReturnPct: number
  monthlyContribution: number
  plan: GoalPlanView
}

const clamp = (text: string, min: number, max: number) =>
  Math.min(max, Math.max(min, Number(text || 0) || 0))

/** The assumptions the user is playing with — nothing is saved until "บันทึกสมมติฐาน". */
function useWhatIf(goal: PlanGoal) {
  const [ret, setRet] = useState(goal.expectedReturnPct)
  const [monthly, setMonthly] = useState(String(goal.monthlyContribution))
  const [growth, setGrowth] = useState(String(goal.plan.contributionGrowthPct))
  const [inflation, setInflation] = useState(String(goal.plan.inflationPct))
  const [real, setReal] = useState(false)
  const monthlyNum = Number(monthly || 0)
  const growthNum = clamp(growth, 0, 30)
  const inflationNum = clamp(inflation, 0, 20)
  return {
    ret,
    setRet,
    monthly,
    setMonthly,
    monthlyNum,
    growth,
    setGrowth,
    growthNum,
    inflation,
    setInflation,
    inflationNum,
    real,
    setReal,
    dirty:
      ret !== goal.expectedReturnPct ||
      monthlyNum !== goal.monthlyContribution ||
      growthNum !== goal.plan.contributionGrowthPct ||
      inflationNum !== goal.plan.inflationPct,
    reset: () => {
      setRet(goal.expectedReturnPct)
      setMonthly(String(goal.monthlyContribution))
      setGrowth(String(goal.plan.contributionGrowthPct))
      setInflation(String(goal.plan.inflationPct))
    },
  }
}
export type WhatIf = ReturnType<typeof useWhatIf>

/**
 * GOAL-02/07/08: the cards that share one projection — chart + assumptions, the chance of
 * reaching the goal (Monte Carlo), the planned events, and the year-by-year table. Everything
 * recalculates in the browser while the user plays with the assumptions. Renders grid items
 * for the goal page's grid.
 */
export function GoalPlanBoard({
  goal,
  today,
  birthYear,
  risk,
  priceAsOf,
  links,
  progressCard,
  linksCard,
}: {
  goal: PlanGoal
  today: ISODate
  birthYear: number | null
  risk: GoalRiskModel | null
  priceAsOf: ISODate | null
  links: GoalLink[]
  /** the ring card, shown beside "what to do next" */
  progressCard: ReactNode
  /** the linked portfolios / buckets editor, kept near the top */
  linksCard: ReactNode
}) {
  const w = useWhatIf(goal)
  const progress = useMemo(
    () =>
      planProgress({
        currentValue: goal.currentValueThb,
        targetAmount: goal.targetAmount,
        targetDate: goal.targetDate,
        today,
        monthlyContribution: w.monthlyNum,
        annualReturnPct: w.ret,
        plan: {
          events: goal.plan.events,
          contributionGrowthPct: w.growthNum,
          inflationPct: w.inflationNum,
        },
      }),
    [goal, today, w.monthlyNum, w.ret, w.growthNum, w.inflationNum],
  )
  const sim = useGoalSim(goal, risk, w, today)
  return (
    <>
      <Grid size={{ xs: 12, md: 4 }}>{progressCard}</Grid>
      <Grid size={{ xs: 12, md: 8 }}>
        <GoalNextStepCard progress={progress} sim={sim} model={risk} whatIf={w} links={links} />
      </Grid>
      <Grid size={{ xs: 12, md: 6 }} id="links">
        {linksCard}
      </Grid>
      <Grid size={{ xs: 12, md: 6 }}>
        <GoalEventsCard
          goalId={goal.id}
          events={goal.plan.events}
          today={today}
          targetDate={goal.targetDate}
        />
      </Grid>
      <Grid size={{ xs: 12 }}>
        <ProjectionPanel goal={goal} progress={progress} whatIf={w} />
      </Grid>
      <Grid size={{ xs: 12 }}>
        <GoalRiskCard goal={goal} model={risk} whatIf={w} sim={sim} priceAsOf={priceAsOf} />
      </Grid>
      <Grid size={{ xs: 12 }}>
        <YearlyTable years={progress.years} real={w.real} birthYear={birthYear} />
      </Grid>
    </>
  )
}

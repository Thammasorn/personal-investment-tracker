import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { ReactNode } from 'react'
import { getT } from '@/i18n/server'
import { routes } from '@/lib/routes'
import { getPortfolioSplit, listGoalChoices } from '@/server/goals'
import { requireUser } from '@/server/session'
import { EmptyState, SectionCard } from '@/ui/Cards'
import { Glyph } from '@/ui/Glyph'
import { LinkButton } from '@/ui/LinkButton'
import { Money } from '@/ui/Money'
import { LinkText } from './links'
import { goalsMessages } from './messages'
import { SplitBar, SplitEditButton } from './PortfolioSplitDialog'
import { SPLIT_FREE_COLOR, sharePctText, splitColor } from './split-bits'

/**
 * Slot for the portfolio page (GOAL-08): the goals this portfolio holds money for — one bar, one
 * row per goal with its share and slice, what has no goal yet, and the split editor. Renders
 * nothing for a sinking-fund bucket's portfolio (its goal is set on the bucket).
 */
export default async function PortfolioGoalsCard({ portfolioId }: { portfolioId: string }) {
  const user = await requireUser()
  const [t, split, goals] = await Promise.all([getT(goalsMessages), getPortfolioSplit(user.id, portfolioId), listGoalChoices(user.id)])
  if (!split || split.bucketBacked) return null
  const editor = { id: split.portfolioId, name: split.portfolioName, valueThb: split.valueThb, shares: split.shares.map((s) => ({ goalId: s.goalId, sharePct: s.sharePct })) }
  const edit = goals.length > 0 ? <SplitEditButton portfolio={editor} goals={goals} label={t.split.edit} /> : undefined

  return (
    <SectionCard id="goals" title={t.split.cardTitle} subtitle={t.split.cardHelp} action={split.shares.length > 0 ? edit : undefined} sx={{ height: '100%' }}>
      {goals.length === 0 ? (
        <EmptyState compact icon="🎯" title={t.split.noGoals} action={<LinkButton href={routes.goals()} size="small" variant="contained">{t.split.createGoal}</LinkButton>} />
      ) : split.shares.length === 0 ? (
        <EmptyState compact icon="🎯" title={t.split.empty} action={<SplitEditButton portfolio={editor} goals={goals} label={t.split.edit} variant="contained" />} />
      ) : (
        <Stack spacing={1.5}>
          <SplitBar shares={split.shares.map((s) => s.sharePct)} />
          <Stack spacing={1}>
            {split.shares.map((s, i) => (
              <Row key={s.goalId} color={splitColor(i)} pct={s.sharePct} valueThb={s.valueThb}>
                <LinkText href={routes.goal(s.goalId)} variant="body2" noWrap sx={{ fontWeight: 600, color: 'inherit', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}>
                  <Glyph icon={s.goalIcon ?? '🎯'} /> {s.goalName}
                </LinkText>
              </Row>
            ))}
            {split.unassignedThb > 0 && (
              <Row color={SPLIT_FREE_COLOR} pct={split.unassignedPct} valueThb={split.unassignedThb}>
                <Typography variant="body2" color="text.secondary" noWrap>
                  {t.split.unassigned}
                </Typography>
              </Row>
            )}
          </Stack>
        </Stack>
      )}
    </SectionCard>
  )
}

function Row({ color, pct, valueThb, children }: { color: string; pct: number; valueThb: number; children: ReactNode }) {
  return (
    <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }} data-testid="portfolio-goal-row">
      <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: color, flexShrink: 0 }} />
      <Box sx={{ minWidth: 0, flex: 1 }}>{children}</Box>
      <Typography variant="body2" color="text.secondary" className="tnum" sx={{ flexShrink: 0 }}>
        {sharePctText(pct)}
      </Typography>
      <Money value={valueThb} dp={0} component="div" sx={{ fontWeight: 600, minWidth: 96, textAlign: 'right', flexShrink: 0 }} />
    </Stack>
  )
}

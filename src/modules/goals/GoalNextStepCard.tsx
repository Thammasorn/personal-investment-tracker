'use client'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { toNum } from '@/domain/money'
import type { PlanProgress } from '@/domain/goal-plan'
import { useLocale, useT } from '@/i18n/client'
import { formatMoney, formatPct } from '@/lib/format'
import type { GoalLink } from '@/server/goals/goals'
import type { GoalRiskModel } from '@/server/goals/risk'
import { pastel } from '@/theme/tokens'
import { SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { Glyph } from '@/ui/Glyph'
import { Money } from '@/ui/Money'
import { usePrivacy } from '@/ui/PrivacyProvider'
import { VERDICT_TONE, verdictLine } from './GoalBits'
import type { WhatIf } from './GoalPlanBoard'
import { chanceTone, type GoalSim } from './GoalRiskCard'
import { chanceMessages } from './chance-messages'
import { goalsMessages } from './messages'

/**
 * GOAL-02/09 "what to do next", at the top of the goal page: the plan under the user's return
 * assumption, the real chance (same assumption, with market swings), the contribution that gives
 * the confidence the user aims for, and the money that serves the goal.
 */
export function GoalNextStepCard({
  progress,
  sim,
  model,
  whatIf: w,
  links,
}: {
  progress: PlanProgress
  sim: GoalSim
  model: GoalRiskModel | null
  whatIf: WhatIf
  links: GoalLink[]
}) {
  const t = useT(chanceMessages)
  const tg = useT(goalsMessages)
  const locale = useLocale()
  const { hidden } = usePrivacy()
  const money = (v: number) => (hidden ? '••••' : formatMoney(v, { dp: 0 }))
  const view = {
    verdict: progress.verdict,
    reachDate: progress.reachDate,
    extraMonthlyNeeded: toNum(progress.extraMonthlyNeeded, 0),
    remainingThb: toNum(progress.remaining, 0),
  }
  const s = sim.sim
  const conf = model ? formatPct(model.confidencePct, { dp: 0 }) : ''
  return (
    <SectionCard title={t.summary.title} sx={{ height: '100%' }}>
      <Stack spacing={1.25}>
        <Box>
          <Typography variant="caption" color="text.secondary" component="div">
            {t.summary.planLine(formatPct(w.ret, { dp: 1 }))}
          </Typography>
          <Typography variant="body1" sx={{ fontWeight: 600, color: pastel[VERDICT_TONE[progress.verdict]].fg }}>
            {verdictLine(tg, view, locale, hidden)}
          </Typography>
        </Box>
        {s && model && progress.verdict !== 'ACHIEVED' && (
          <Box>
            <Typography variant="body2">
              {t.summary.chanceLine('')}
              <Box component="span" className="tnum" sx={{ fontWeight: 700, color: pastel[chanceTone(s.successPct, model)].fg }}>
                {formatPct(s.successPct, { dp: 0 })}
              </Box>
            </Typography>
            <Typography variant="body2" sx={{ mt: 0.5 }}>
              {sim.need === null
                ? t.summary.neverLine
                : sim.need - sim.monthly >= 100
                  ? t.summary.needLine(conf, money(sim.need), money(sim.monthly))
                  : t.summary.enoughLine(conf)}
              {sim.need !== null && sim.need - sim.monthly >= 100 && (
                <Button size="small" sx={{ ml: 1, py: 0 }} onClick={() => w.setMonthly(String(sim.need))}>
                  {t.useNeed}
                </Button>
              )}
            </Typography>
          </Box>
        )}
        <Box sx={{ pt: 0.5 }}>
          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
            <Typography variant="subtitle2">{t.summary.money}</Typography>
            <Button size="small" href="#links">
              {t.summary.manage}
            </Button>
          </Stack>
          {links.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {t.summary.noMoney}
            </Typography>
          ) : (
            <Stack direction="row" useFlexGap spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
              {links.map((l) => (
                <PastelChip key={`${l.kind}:${l.id}`} tone={l.kind === 'BUCKET' ? 'sky' : 'grey'} size="medium">
                  {l.icon ? <Glyph icon={l.icon} sx={{ mr: 0.5 }} /> : null}
                  {l.name} · <Money value={l.valueThb} dp={0} />
                </PastelChip>
              ))}
            </Stack>
          )}
        </Box>
      </Stack>
    </SectionCard>
  )
}

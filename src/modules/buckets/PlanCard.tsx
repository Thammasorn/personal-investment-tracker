'use client'
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined'
import ShowChartOutlinedIcon from '@mui/icons-material/ShowChartOutlined'
import WalletOutlinedIcon from '@mui/icons-material/WalletOutlined'
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import { useState, type ReactNode } from 'react'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import type { PlanView } from '@/server/buckets/types'
import { pastel, type PastelName } from '@/theme/tokens'
import { EmptyState, Money, PastelIcon, SectionCard } from '@/ui'
import { baht0 } from './helpers'
import { assetClassList } from './labels'
import { bucketMessages } from './messages'

function Row({ tone, icon, title, detail, amount, pct }: { tone: PastelName; icon: ReactNode; title: string; detail?: ReactNode; amount: number; pct?: number }) {
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', p: 1.5, borderRadius: 3, bgcolor: pastel[tone].bg }}>
      <PastelIcon tone={tone} size={36} sx={{ bgcolor: 'background.paper' }}>
        {icon}
      </PastelIcon>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 600, color: pastel[tone].fg }}>
          {title}
        </Typography>
        {detail && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            {detail}
          </Typography>
        )}
      </Box>
      <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
        <Money value={amount} dp={0} sx={{ fontWeight: 700, fontSize: '1.05rem' }} component="div" />
        {pct !== undefined && (
          <Typography variant="caption" color="text.secondary" className="tnum">
            {pct.toFixed(0)}%
          </Typography>
        )}
      </Box>
    </Stack>
  )
}

/** SINK-04: where this amount should wait, what it is expected to earn, and the worst case. */
export function PlanBody({ plan }: { plan: PlanView }) {
  const t = useT(bucketMessages)
  const locale = useLocale()
  const held = (list: PlanView['safeHeld']) => (list.length ? ` · ${t.planHeldExample(list.map((h) => h.symbol).join(', '))}` : '')
  return (
    <Stack spacing={1.5}>
      {plan.mode === 'HOLD_CASH' ? (
        <Row tone="grey" icon={<WalletOutlinedIcon />} title={t.planHoldCash} detail={t.planHoldCashWhy} amount={plan.amount} />
      ) : (
        <>
          <Row
            tone="mint"
            icon={<ShieldOutlinedIcon />}
            title={t.planSafeLine}
            detail={`${assetClassList(plan.safeClasses, locale)}${held(plan.safeHeld)}`}
            amount={plan.safeAmount}
            pct={plan.safePct}
          />
          {plan.volatileAmount > 0 && (
            <Row
              tone="peach"
              icon={<ShowChartOutlinedIcon />}
              title={`${t.planVolatileLine} ${plan.capPct}%`}
              detail={`${assetClassList(plan.volatileClasses, locale)}${held(plan.volatileHeld)}`}
              amount={plan.volatileAmount}
              pct={plan.volatilePct}
            />
          )}
        </>
      )}

      {plan.reasons.length > 0 && (
        <Stack spacing={0.25}>
          {plan.reasons.map((r) => (
            <Typography key={r} variant="caption" color="text.secondary">
              • {t[`reason${r}`]}
            </Typography>
          ))}
        </Stack>
      )}

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <Box sx={{ flex: 1, p: 1.5, borderRadius: 3, border: '1px solid', borderColor: 'divider' }}>
          <Typography variant="caption" color="text.secondary">
            {t.planExpected}
          </Typography>
          <Money value={plan.expectedReturn} dp={0} sign colored component="div" sx={{ fontWeight: 700, fontSize: '1.25rem' }} />
          <Typography variant="caption" color="text.secondary" component="div">
            {plan.extraVsBaseline >= 1 ? <span data-private>{t.planExpectedVs(baht0(plan.extraVsBaseline), plan.baselineRatePct)}</span> : null}
            {plan.extraVsBaseline >= 1 ? ' · ' : ''}
            {t.planYieldNote(plan.safeYieldPct, plan.volatileAmount > 0 ? plan.volatileYieldPct : 0)}
          </Typography>
        </Box>
        <Box sx={{ flex: 1, p: 1.5, borderRadius: 3, bgcolor: plan.worstCaseLoss > 0 ? pastel.coral.bg : pastel.grey.bg }}>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: plan.worstCaseLoss > 0 ? pastel.coral.fg : 'text.secondary' }}>
            <WarningAmberOutlinedIcon sx={{ fontSize: 16 }} />
            <Typography variant="caption" sx={{ fontWeight: 600 }}>
              {t.planWorst}
            </Typography>
          </Stack>
          {plan.worstCaseLoss > 0 ? (
            <>
              <Money value={-plan.worstCaseLoss} dp={0} component="div" sx={{ fontWeight: 700, fontSize: '1.25rem', color: pastel.coral.fg }} />
              <Typography variant="caption" color="text.secondary" component="div" data-private>
                {t.planWorstLine(plan.shockPct, baht0(plan.worstCaseLoss))} — {plan.worstCaseShortfall >= 1 ? <b>{t.planWorstShort(baht0(plan.worstCaseShortfall))}</b> : t.planWorstOk}
              </Typography>
            </>
          ) : (
            <Typography variant="body2" sx={{ mt: 0.5 }}>
              {t.planWorstNone}
            </Typography>
          )}
        </Box>
      </Stack>

      {plan.volatileAmount > 0 && (
        <Typography variant="caption" color="text.secondary" data-private>
          {t.planSafeAlt(baht0(plan.safeOnlyReturn))}
        </Typography>
      )}
      <Typography variant="caption" color="text.secondary" sx={{ fontStyle: 'italic' }}>
        {t.suggestionOnly}
      </Typography>
    </Stack>
  )
}

export function PlanCard({ planIdle, planNext, nextDate }: { planIdle: PlanView | null; planNext: PlanView | null; nextDate: string | null }) {
  const t = useT(bucketMessages)
  const locale = useLocale()
  const [tab, setTab] = useState<'idle' | 'next'>(planIdle && planIdle.amount >= 100 ? 'idle' : 'next')
  const plan = tab === 'idle' ? (planIdle ?? planNext) : (planNext ?? planIdle)
  return (
    <SectionCard title={t.planTitle} subtitle={t.planSub} sx={{ height: '100%' }}>
      {!plan ? (
        <EmptyState compact icon="🧺" title={t.planNothing} description={t.planNothingBody} />
      ) : (
        <Stack spacing={1.5}>
          {planIdle && planNext && (
            <ToggleButtonGroup exclusive fullWidth size="small" color="primary" value={tab} onChange={(_, v: 'idle' | 'next' | null) => v && setTab(v)}>
              <ToggleButton value="idle" sx={{ textTransform: 'none' }}>
                {t.planTabIdle}&nbsp;
                <Money value={planIdle.amount} dp={0} />
              </ToggleButton>
              <ToggleButton value="next" sx={{ textTransform: 'none' }}>
                {t.planTabNext}&nbsp;
                <Money value={planNext.amount} dp={0} />
              </ToggleButton>
            </ToggleButtonGroup>
          )}
          {!(planIdle && planNext) && (
            <Typography variant="body2" color="text.secondary" component="div">
              {plan.basis === 'IDLE_CASH' ? t.planTabIdle : t.planTabNext} <Money value={plan.amount} dp={0} sx={{ fontWeight: 700, color: 'text.primary' }} />
              {plan.basis === 'NEXT_CONTRIBUTION' && nextDate ? ` · ${t.planNextOn(formatDate(nextDate, locale, 'dayMonth'))}` : ''}
            </Typography>
          )}
          <PlanBody plan={plan} />
        </Stack>
      )}
    </SectionCard>
  )
}

'use client'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import FormControlLabel from '@mui/material/FormControlLabel'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import type { RebalanceMode } from '@/domain/drift'
import { useT } from '@/i18n/client'
import { formatMoney, formatPct, formatQty } from '@/lib/format'
import { routes } from '@/lib/routes'
import { draftRebalanceAction } from '@/server/goals/actions'
import type { DriftReportView, TradeView } from '@/server/goals/drift'
import { pastel } from '@/theme/tokens'
import { EmptyState, SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { Money } from '@/ui/Money'
import { usePrivacy } from '@/ui/PrivacyProvider'
import { driftLabel } from './DriftTable'
import { goalsMessages } from './messages'

type Props = Pick<DriftReportView, 'portfolioId' | 'planDcaFirst' | 'planSellFirst' | 'planFull' | 'dcaFirst' | 'monthlyDcaThb' | 'outOfBand' | 'bandPct'>

/** GOAL-05: amounts / units to buy and sell, with the "use DCA money first" option. */
export function RebalancePlan({ report }: { report: Props }) {
  const t = useT(goalsMessages)
  const { hidden } = usePrivacy()
  const [dcaFirst, setDcaFirst] = useState(report.dcaFirst && report.monthlyDcaThb > 0)
  // GOAL-05: by default only what is needed to get back inside the band; the full plan is the alternative
  const [mode, setMode] = useState<RebalanceMode>('BAND')
  const plan = mode === 'TARGET' ? (dcaFirst ? report.planFull.dcaFirst : report.planFull.sellFirst) : dcaFirst ? report.planDcaFirst : report.planSellFirst
  const money = (n: number) => (hidden ? '••••' : formatMoney(n, { dp: 0 }))
  const showPlan = plan.trades.length > 0 && (report.outOfBand || dcaFirst)
  const router = useRouter()
  const [drafting, setDrafting] = useState(false)

  // BR-08: the trades become drafts to confirm after the user has really traded
  const draft = async () => {
    setDrafting(true)
    const res = await draftRebalanceAction({ portfolioId: report.portfolioId, dcaFirst, mode })
    setDrafting(false)
    if (!res.ok) return void toast.error(res.error)
    if (res.data.drafts === 0) return void toast.info(t.plan.draftNone)
    toast.success(t.plan.drafted(res.data.drafts), {
      description: res.data.skipped > 0 ? t.plan.draftSkipped(res.data.skipped) : undefined,
      action: { label: t.plan.draftedView, onClick: () => router.push(routes.transactions({ status: 'PENDING_CONFIRM', portfolioId: report.portfolioId })) },
    })
  }

  return (
    <SectionCard
      title={dcaFirst && !report.outOfBand ? t.plan.titleDca : t.plan.title}
      subtitle={t.plan.subtitle}
      inverted={report.outOfBand}
    >
      {report.outOfBand && (
        <Box sx={{ mb: 1.5 }}>
          <ToggleButtonGroup exclusive size="small" value={mode} onChange={(_e, v: RebalanceMode | null) => v && setMode(v)} data-testid="rebalance-mode">
            <ToggleButton value="BAND" sx={{ textTransform: 'none' }}>
              {t.plan.modeBand(formatPct(report.bandPct, { dp: 0 }))}
            </ToggleButton>
            <ToggleButton value="TARGET" sx={{ textTransform: 'none' }}>
              {t.plan.modeTarget}
            </ToggleButton>
          </ToggleButtonGroup>
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.75 }}>
            {mode === 'BAND' ? t.plan.modeBandHelp : t.plan.modeTargetHelp}
          </Typography>
        </Box>
      )}
      <Box sx={{ p: 1.5, mb: 2, borderRadius: 2, bgcolor: 'var(--pt-surface-2)' }}>
        <FormControlLabel
          control={<Switch checked={dcaFirst} disabled={report.monthlyDcaThb <= 0} onChange={(_e, v) => setDcaFirst(v)} data-testid="dca-first" />}
          label={
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {t.plan.dcaFirst}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {report.monthlyDcaThb > 0 ? t.plan.dcaFirstHelp(money(report.monthlyDcaThb)) : t.plan.noDca}
              </Typography>
            </Box>
          }
          sx={{ alignItems: 'flex-start', mx: 0, '& .MuiSwitch-root': { mt: -0.5 } }}
        />
      </Box>

      {!showPlan ? (
        <EmptyState compact icon="✅" title={t.plan.nothing} description={report.monthlyDcaThb > 0 && !dcaFirst ? t.plan.nothingDca : undefined} />
      ) : (
        <>
          {plan.dcaOnly && (
            <Typography variant="body2" sx={{ mb: 1.5, px: 1.5, py: 1, borderRadius: 2, bgcolor: pastel.mint.bg, color: pastel.mint.fg }}>
              {t.plan.dcaOnly}
            </Typography>
          )}
          <Stack spacing={1} data-testid="rebalance-trades">
            {plan.trades.map((tr) => (
              <TradeRow key={`${tr.action}:${tr.key}`} tr={tr} money={money} band={mode === 'BAND'} />
            ))}
          </Stack>
          <Stack direction="row" spacing={3} sx={{ mt: 2, justifyContent: 'flex-end' }}>
            {plan.totalSellThb > 0 && (
              <Box sx={{ textAlign: 'right' }}>
                <Typography variant="caption" color="text.secondary" component="div">
                  {t.plan.totalSell}
                </Typography>
                <Money value={plan.totalSellThb} dp={0} sx={{ fontWeight: 700 }} />
              </Box>
            )}
            <Box sx={{ textAlign: 'right' }}>
              <Typography variant="caption" color="text.secondary" component="div">
                {t.plan.totalBuy}
              </Typography>
              <Money value={plan.totalBuyThb} dp={0} sx={{ fontWeight: 700 }} />
            </Box>
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mt: 2, alignItems: { sm: 'center' } }}>
            <Button variant="contained" onClick={draft} loading={drafting} sx={{ flexShrink: 0 }} data-testid="rebalance-draft">
              {t.plan.draft}
            </Button>
            <Typography variant="caption" color="text.secondary">
              {t.plan.draftHelp}
            </Typography>
          </Stack>
        </>
      )}
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>
        {t.plan.disclaimer}
      </Typography>
    </SectionCard>
  )
}

function TradeRow({ tr, money, band }: { tr: TradeView; money: (n: number) => string; band: boolean }) {
  const t = useT(goalsMessages)
  const sell = tr.action === 'SELL'
  const tone = sell ? 'peach' : 'mint'
  return (
    <Stack
      direction="row"
      spacing={1.5}
      sx={{ alignItems: 'center', p: 1.5, borderRadius: 3, bgcolor: 'var(--pt-surface-2)' }}
      data-testid="rebalance-trade"
    >
      <PastelChip tone={tone}>{sell ? t.plan.sell : t.plan.buy}</PastelChip>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
          {driftLabel(t, tr)}
        </Typography>
        <Typography variant="caption" color="text.secondary" component="div" className="tnum">
          {t.plan.weight(formatPct(tr.beforePct, { dp: 1 }), formatPct(tr.afterPct, { dp: 1 }))} · {tr.toTarget ? (band ? t.plan.toBand : t.plan.toTarget) : t.plan.balancing}
          {tr.kind !== 'INSTRUMENT' && tr.members.length > 0 ? ` · ${t.plan.pickInGroup}` : ''}
        </Typography>
        {tr.fromDcaThb > 0 && (
          <Typography variant="caption" sx={{ color: pastel.mint.fg }} component="div">
            {t.plan.fromDca(money(tr.fromDcaThb))}
          </Typography>
        )}
      </Box>
      <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
        <Money value={tr.amountThb} dp={0} component="div" sx={{ fontWeight: 700 }} />
        {tr.units !== null && (
          <Typography variant="caption" color="text.secondary" className="tnum" component="div">
            {t.plan.units(formatQty(tr.units))}
          </Typography>
        )}
        {tr.amountNative !== null && tr.currency && tr.currency !== 'THB' && (
          <Money value={tr.amountNative} currency={tr.currency} dp={2} component="div" sx={{ fontSize: '0.75rem', color: 'text.secondary' }} />
        )}
      </Box>
    </Stack>
  )
}

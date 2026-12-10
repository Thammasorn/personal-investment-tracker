import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { Locale } from '@/domain/enums'
import { formatDate, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { PORTFOLIO_EMOJI, portfolioTone } from '@/modules/portfolio/meta'
import type { PortfolioView } from '@/server/core/valuation'
import type { DriftReportView } from '@/server/goals/drift'
import type { PolicyView } from '@/server/goals/policy'
import { pastel } from '@/theme/tokens'
import { EmptyState, KeyValue, PageHeader, PastelIcon, SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { LinkButton } from '@/ui/LinkButton'
import { Money } from '@/ui/Money'
import { DataAsOf } from '@/ui/Notices'
import { DriftTable } from './DriftTable'
import { LinkBox } from './links'
import type { GoalsMessages } from './messages'
import { PolicyEditButton, PolicyTemplatePicker } from './PolicyEditor'
import type { PolicyHolding } from './PolicyFormDialog'
import { RebalancePlan } from './RebalancePlan'
import { IPS_TEMPLATES } from './templates'

type Props = {
  portfolio: Pick<PortfolioView, 'id' | 'name' | 'type' | 'color'>
  policy: PolicyView | null
  versions: PolicyView[]
  drift: DriftReportView | null
  holdings: PolicyHolding[]
  /** Settings → thresholds: the band a first plan starts with */
  defaultBandPct: number
  t: GoalsMessages
  locale: Locale
}

/** /strategy/[portfolioId] — GOAL-03 IPS, GOAL-04 templates, GOAL-05 drift + rebalance plan, GOAL-06 history. */
export function StrategyView({ portfolio: p, policy, versions, drift, holdings, defaultBandPct, t, locale }: Props) {
  return (
    <>
      <LinkBox
        href={routes.portfolio(p.id)}
        sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, mb: 1, color: 'text.secondary', textDecoration: 'none', fontSize: '0.85rem' }}
      >
        <ArrowBackOutlinedIcon sx={{ fontSize: 16 }} />
        {p.name}
      </LinkBox>
      <PageHeader
        icon={<PastelIcon tone={portfolioTone(p)}>{PORTFOLIO_EMOJI[p.type]}</PastelIcon>}
        title={t.strategy.pageTitle(p.name)}
        subtitle={t.strategy.pageSubtitle}
        actions={policy ? <PolicyEditButton portfolioId={p.id} policy={policy} holdings={holdings} defaultBandPct={defaultBandPct} /> : undefined}
      />

      {!policy ? (
        <SectionCard>
          <PolicyTemplatePicker portfolioId={p.id} holdings={holdings} portfolioType={p.type} defaultBandPct={defaultBandPct} />
        </SectionCard>
      ) : (
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, lg: 8 }}>
            <Stack spacing={2}>
              <SectionCard
                title={t.drift.title}
                subtitle={t.drift.subtitle(formatPct(drift?.bandPct ?? policy.rebalanceBandPct ?? 0, { dp: 0 }))}
                action={drift?.priceAsOf ? <DataAsOf date={drift.priceAsOf} locale={locale} /> : undefined}
                dense
              >
                {!drift || !drift.hasTargets ? (
                  <Box sx={{ p: 2.5 }}>
                    <EmptyState compact icon="🎯" title={t.drift.noTargetsTitle} description={t.drift.noTargetsBody} action={<PolicyEditButton portfolioId={p.id} policy={policy} holdings={holdings} defaultBandPct={defaultBandPct} />} />
                  </Box>
                ) : drift.totalThb <= 0 ? (
                  <Box sx={{ p: 2.5 }}>
                    <EmptyState
                      compact
                      icon="🌱"
                      title={t.drift.empty}
                      action={
                        <LinkButton href={routes.portfolio(p.id)} variant="outlined" size="small">
                          {t.drift.emptyCta}
                        </LinkButton>
                      }
                    />
                  </Box>
                ) : (
                  <>
                    <Box sx={{ px: 2.5, pb: 1.5 }}>
                      <Typography
                        variant="body2"
                        data-testid="drift-verdict"
                        sx={{
                          px: 1.5,
                          py: 1,
                          borderRadius: 2,
                          bgcolor: drift.outOfBand ? 'var(--pt-surface-2)' : pastel.mint.bg,
                          color: drift.outOfBand ? 'text.primary' : pastel.mint.fg,
                          fontWeight: drift.outOfBand ? 600 : 400,
                        }}
                      >
                        {drift.outOfBand ? t.drift.needs(drift.items.filter((i) => i.outOfBand).length) : t.drift.allGood}
                      </Typography>
                    </Box>
                    <DriftTable report={drift} t={t} />
                  </>
                )}
              </SectionCard>
              {drift && drift.hasTargets && drift.totalThb > 0 && <RebalancePlan report={drift} />}
            </Stack>
          </Grid>
          <Grid size={{ xs: 12, lg: 4 }}>
            <Stack spacing={2}>
              <PolicyCard policy={policy} drift={drift} holdings={holdings} t={t} locale={locale} />
              <PolicyHistory versions={versions} t={t} locale={locale} />
            </Stack>
          </Grid>
        </Grid>
      )}
    </>
  )
}

function PolicyCard({
  policy: pol,
  drift,
  holdings,
  t,
  locale,
}: {
  policy: PolicyView
  drift: DriftReportView | null
  holdings: PolicyHolding[]
  t: GoalsMessages
  locale: Locale
}) {
  const tpl = IPS_TEMPLATES.find((x) => x.key === pol.templateKey)
  const notSet = (
    <Typography variant="body2" color="text.secondary" component="span">
      {t.strategy.notSet}
    </Typography>
  )
  const overMax = pol.maxHoldings !== null && drift !== null && drift.holdingCount > pol.maxHoldings
  // facts only: the smallest positions — which to merge or cut is the user's (or the AI's) call
  const smallest = [...holdings]
    .sort((a, b) => a.weightPct - b.weightPct)
    .slice(0, Math.min(5, Math.max(3, (drift?.holdingCount ?? 0) - (pol.maxHoldings ?? 0))))
    .map((h) => `${h.symbol} ${formatPct(h.weightPct, { dp: 1 })}`)
    .join(', ')
  return (
    <SectionCard title={t.strategy.policyCard} subtitle={`${t.strategy.version(pol.version)} · ${t.strategy.updatedOn(formatDate(pol.createdAt.slice(0, 10), locale))}`}>
      {pol.objective && (
        <Typography variant="body2" sx={{ mb: 2, p: 1.5, borderRadius: 2, bgcolor: pastel.accent.bg, color: pastel.accent.fg }}>
          {pol.objective}
        </Typography>
      )}
      <Stack spacing={1.25}>
        {tpl && <KeyValue label={t.strategy.template} value={tpl.name[locale]} />}
        <KeyValue label={t.strategy.horizon} value={pol.horizonMonths ? t.strategy.horizonValue(pol.horizonMonths) : notSet} />
        <KeyValue label={t.strategy.band} value={pol.rebalanceBandPct !== null ? <span className="tnum">±{formatPct(pol.rebalanceBandPct, { dp: 1 })}</span> : notSet} />
        <KeyValue
          label={t.strategy.maxHoldings}
          value={
            pol.maxHoldings !== null ? (
              <PastelChip tone={overMax ? 'peach' : 'grey'}>{t.strategy.holdingsOf(drift?.holdingCount ?? 0, pol.maxHoldings)}</PastelChip>
            ) : (
              notSet
            )
          }
        />
        <KeyValue
          label={t.strategy.drawdownLimit}
          value={
            pol.drawdownLimitPct !== null ? (
              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                <span className="tnum">−{formatPct(pol.drawdownLimitPct, { dp: 0 })}</span>
                {drift && <PastelChip tone={drift.drawdownBreached ? 'coral' : 'grey'}>{t.strategy.drawdownNow(formatPct(drift.drawdownPct, { dp: 1 }))}</PastelChip>}
              </Stack>
            ) : (
              notSet
            )
          }
        />
        <KeyValue label={t.strategy.dca} value={pol.monthlyDca ? <DcaValue amount={pol.monthlyDca} day={pol.dcaDay} t={t} /> : notSet} />
        <KeyValue label={t.strategy.dcaFirst} value={pol.dcaFirst ? t.strategy.yes : t.strategy.no} />
      </Stack>
      <Typography variant="subtitle2" sx={{ mt: 2, mb: 1, fontWeight: 600 }}>
        {t.strategy.allocation}
      </Typography>
      {pol.targetAllocation.length === 0 ? (
        notSet
      ) : (
        <Stack useFlexGap direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
          {pol.targetAllocation.map((a) => (
            <PastelChip key={`${a.kind}:${a.key}`} tone={a.kind === 'INSTRUMENT' ? 'sky' : 'lilac'}>
              {a.kind === 'ASSET_CLASS' ? (t.assetClass[a.key] ?? a.key) : (a.label ?? '?')} {formatPct(a.targetPct, { dp: a.targetPct % 1 ? 1 : 0 })}
            </PastelChip>
          ))}
          {pol.targetAllocation.reduce((s, a) => s + a.targetPct, 0) < 99.995 && (
            <PastelChip tone="grey">
              {t.strategy.unallocated} {formatPct(100 - pol.targetAllocation.reduce((s, a) => s + a.targetPct, 0), { dp: 0 })}
            </PastelChip>
          )}
        </Stack>
      )}
    </SectionCard>
  )
}

function DcaValue({ amount, day, t }: { amount: number; day: number | null; t: GoalsMessages }) {
  if (!day) return <Money value={amount} dp={0} />
  // the amount is private, the day is not
  const [before, after] = t.strategy.dcaValue('\u0000', day).split('\u0000')
  return (
    <span>
      {before}
      <Money value={amount} dp={0} />
      {after}
    </span>
  )
}

/** GOAL-06: every saved version with its reason. */
function PolicyHistory({ versions, t, locale }: { versions: PolicyView[]; t: GoalsMessages; locale: Locale }) {
  return (
    <SectionCard title={t.history.title} subtitle={t.history.subtitle}>
      <Stack spacing={0} component="ol" sx={{ listStyle: 'none', m: 0, p: 0 }} data-testid="policy-history">
        {versions.map((v, idx) => (
          <Box
            component="li"
            key={v.id}
            sx={{ position: 'relative', pl: 3, pb: idx === versions.length - 1 ? 0 : 2, '&::before': { content: '""', position: 'absolute', left: 6, top: 6, bottom: 0, width: 2, bgcolor: idx === versions.length - 1 ? 'transparent' : 'divider' } }}
          >
            <Box sx={{ position: 'absolute', left: 0, top: 4, width: 14, height: 14, borderRadius: '50%', bgcolor: v.isCurrent ? pastel.accent.main : pastel.grey.bg, border: '2px solid', borderColor: 'background.paper' }} />
            <Stack useFlexGap direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {t.strategy.version(v.version)}
              </Typography>
              {v.isCurrent && <PastelChip tone="accent">{t.history.current}</PastelChip>}
              <Typography variant="caption" color="text.secondary">
                {formatDate(v.createdAt.slice(0, 10), locale)}
              </Typography>
            </Stack>
            <Typography variant="body2" sx={{ mt: 0.25 }} color={v.changeReason ? 'text.primary' : 'text.secondary'}>
              {v.changeReason ?? (v.version === 1 ? t.history.first : t.history.noReason)}
            </Typography>
            <Typography variant="caption" color="text.secondary" className="tnum">
              {t.history.summary(formatPct(v.rebalanceBandPct ?? 0, { dp: 0 }), v.targetAllocation.length)}
              {v.monthlyDca ? (
                <>
                  {' · DCA '}
                  <Money value={v.monthlyDca} dp={0} />
                </>
              ) : null}
            </Typography>
          </Box>
        ))}
      </Stack>
    </SectionCard>
  )
}

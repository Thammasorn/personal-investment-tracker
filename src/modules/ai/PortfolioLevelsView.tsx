'use client'
/**
 * AI-15 (proposed): /ai/portfolio — exposure level by level (all portfolios → one portfolio):
 * weights by asset class / sector / country / currency / company with the user's thresholds,
 * look-through of ETFs and funds, the AI's view of the level and the rotation plan.
 */
import ArrowForwardOutlinedIcon from '@mui/icons-material/ArrowForwardOutlined'
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined'
import DonutSmallOutlinedIcon from '@mui/icons-material/DonutSmallOutlined'
import GroupWorkOutlinedIcon from '@mui/icons-material/GroupWorkOutlined'
import ReportProblemOutlinedIcon from '@mui/icons-material/ReportProblemOutlined'
import SavingsOutlinedIcon from '@mui/icons-material/SavingsOutlined'
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined'
import Box from '@mui/material/Box'
import Chip from '@mui/material/Chip'
import Grid from '@mui/material/Grid'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import type { ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { RotationItem } from '@/domain/ai-research'
import { EXPOSURE_DIMENSIONS, type ActionStatus, type ExposureDimension } from '@/domain/enums'
import type { ExposureLevel, ExposureSlice } from '@/domain/exposure'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { AllocationReviewView } from '@/server/ai/reports'
import type { ExposureOverview } from '@/server/watch/exposure'
import { AiDisclaimer, DataAsOf, EmptyState, LinkButton, Money, NoMatch, PageHeader, PastelChip, ReadableText, SectionCard, SortCell, StatCard, StatusChip, TableToolbar, useTableView } from '@/ui'
import { pastel } from '@/theme/tokens'
import { RISK_TONE, STATUS_TONE as ACTION_STATUS_TONE } from './labels'
import { aiMessages } from './messages'
import { researchMessages, type ResearchMessages } from './research-messages'
import { Glyph } from '@/ui/Glyph'

const PORTFOLIO_FLAG_DIMS: readonly ExposureDimension[] = ['SINGLE_NAME', 'SECTOR']
const ASSET_CLASS_TH: Record<string, string> = {
  EQUITY: 'หุ้นรายตัว',
  ETF: 'ETF',
  FUND_EQUITY: 'กองทุนหุ้น',
  FUND_MIXED: 'กองทุนผสม',
  FUND_FIXED_INCOME: 'กองตราสารหนี้',
  FUND_SHORT_BOND: 'ตราสารหนี้ระยะสั้น',
  MONEY_MARKET: 'ตลาดเงิน',
  DEPOSIT: 'เงินฝาก',
  CASH: 'เงินสด',
  OTHER: 'อื่น ๆ',
}

function limitOf(dim: ExposureDimension, o: ExposureOverview, isTotal: boolean): number | null {
  if (!isTotal && !PORTFOLIO_FLAG_DIMS.includes(dim)) return null
  switch (dim) {
    case 'SINGLE_NAME':
      return o.thresholds.maxSingleNamePct
    case 'SECTOR':
      return o.thresholds.maxSectorPct
    case 'COUNTRY':
      return o.thresholds.maxCountryPct
    case 'CURRENCY':
      return o.thresholds.maxCurrencyPct
    default:
      return null
  }
}

function Bars({ slices, limit, flagged, t, labelOf }: { slices: ExposureSlice[]; limit: number | null; flagged: Set<string>; t: ResearchMessages; labelOf?: (k: string) => string }) {
  const top = slices.slice(0, 8)
  const max = Math.max(limit ?? 0, ...top.map((s) => s.weightPct), 1)
  const scale = (v: number) => `${Math.min(100, (v / max) * 100)}%`
  return (
    <Stack spacing={1}>
      {top.map((s) => {
        const over = flagged.has(s.key)
        const tone = over ? pastel.coral : pastel.accent
        return (
          <Box key={s.key}>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', mb: 0.25 }}>
              <Typography variant="body2" sx={{ fontWeight: over ? 700 : 500, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', pr: 1 }}>
                {labelOf ? labelOf(s.key) : s.key}
                {over && (
                  <Box component="span" sx={{ ml: 0.75, color: pastel.coral.fg, fontSize: '0.72rem' }}>
                    {t.overLimit}
                  </Box>
                )}
              </Typography>
              <Typography variant="body2" className="tnum" sx={{ fontWeight: 600, flexShrink: 0 }}>
                {formatPct(s.weightPct, { dp: 1 })}
              </Typography>
            </Stack>
            <Box sx={{ position: 'relative', height: 10, borderRadius: 999, bgcolor: 'action.hover', overflow: 'visible' }}>
              <Box sx={{ position: 'absolute', inset: 0, width: scale(s.weightPct), borderRadius: 999, bgcolor: tone.main }} />
              {s.viaPct > 0 && (
                <Box
                  sx={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: scale(s.weightPct - s.viaPct),
                    width: scale(s.viaPct),
                    borderRadius: 999,
                    backgroundImage: `repeating-linear-gradient(45deg, transparent 0 3px, ${tone.bg} 3px 6px)`,
                  }}
                />
              )}
              {limit !== null && (
                <Box aria-hidden sx={{ position: 'absolute', top: -3, bottom: -3, left: scale(limit), width: 2, bgcolor: pastel.coral.fg, opacity: 0.7, borderRadius: 1 }} />
              )}
            </Box>
            {s.viaPct > 0 && (
              <Typography variant="caption" color="text.secondary" className="tnum">
                {t.viaFunds(formatPct(s.viaPct, { dp: 1 }))}
              </Typography>
            )}
          </Box>
        )
      })}
      {slices.length > top.length && (
        <Typography variant="caption" color="text.secondary">
          {t.others(slices.length - top.length)}
        </Typography>
      )}
      {limit !== null && (
        <Typography variant="caption" color="text.secondary">
          ┃ {t.limitLine(formatPct(limit, { dp: 0 }))}
        </Typography>
      )}
    </Stack>
  )
}

/** The look-through list is long: only the top rows show until the user searches for a name. */
const LOOK_THROUGH_ROWS = 12

function LookThrough({ level, t }: { level: ExposureLevel; t: ResearchMessages }) {
  const view = useTableView(level.lookThrough, {
    sort: {
      asset: (r) => r.key,
      direct: (r) => (r.directPct > 0 ? r.directPct : null),
      via: (r) => r.viaPct,
      total: (r) => r.totalPct,
    },
    // the company itself, or the ETF / fund it sits in
    search: (r) => [r.key, ...r.via.map((v) => v.symbol)],
  })
  if (level.lookThrough.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary">
        {t.lookThroughNone}
      </Typography>
    )
  }
  const rows = view.q.trim() ? view.rows : view.rows.slice(0, LOOK_THROUGH_ROWS)
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <TableToolbar flush view={view} placeholder={t.lookThroughSearch} />
      {rows.length === 0 && <NoMatch view={view} />}
      <Table size="small" sx={{ display: rows.length ? undefined : 'none', '& td, & th': { px: 1 }, '& td:not(:first-of-type), & th': { whiteSpace: 'nowrap' } }}>
        <TableHead>
          <TableRow>
            <SortCell view={view} col="asset">
              {t.colAsset}
            </SortCell>
            <SortCell view={view} col="direct" align="right">
              {t.lookThroughDirect}
            </SortCell>
            <SortCell view={view} col="via" align="right">
              {t.lookThroughVia}
            </SortCell>
            <SortCell view={view} col="total" align="right">
              {t.lookThroughTotal}
            </SortCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.key}>
              <TableCell>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {r.key}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {r.via.map((v) => `${v.symbol} ${formatPct(v.pct, { dp: 1 })}`).join(' · ')}
                </Typography>
              </TableCell>
              <TableCell align="right" className="tnum">
                {r.directPct > 0 ? formatPct(r.directPct, { dp: 1 }) : '—'}
              </TableCell>
              <TableCell align="right" className="tnum">
                {formatPct(r.viaPct, { dp: 1 })}
              </TableCell>
              <TableCell align="right" className="tnum" sx={{ fontWeight: 700 }}>
                {formatPct(r.totalPct, { dp: 1 })}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {view.rows.length > rows.length && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', pt: 1, px: 1 }}>
          {t.others(view.rows.length - rows.length)}
        </Typography>
      )}
    </Box>
  )
}

type ReviewLevel = NonNullable<AllocationReviewView['review']['levels']>[number]

function AiView({ level, review, t, locale }: { level: ReviewLevel | null; review: AllocationReviewView | null; t: ResearchMessages; locale: 'th' | 'en' }) {
  if (!review || !level) {
    return (
      <Typography variant="body2" color="text.secondary">
        {t.aiVerdictNone}
      </Typography>
    )
  }
  const notOk = (level.concentrations ?? []).filter((c) => c.verdict !== 'OK')
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
        {level.verdict && <StatusChip status={level.verdict} locale={locale} />}
        <Typography variant="caption" color="text.secondary">
          {t.aiVerdictFrom(formatDate(review.received, locale))}
        </Typography>
      </Stack>
      <Typography sx={{ fontWeight: 600, lineHeight: 1.5 }}>{level.headline}</Typography>
      {notOk.length > 0 && (
        <Stack spacing={0.75}>
          {notOk.map((c, i) => (
            <Stack key={i} direction="row" spacing={1} sx={{ alignItems: 'baseline' }}>
              <PastelChip tone={c.verdict === 'TOO_HIGH' ? 'coral' : 'butter'}>
                {c.key}
                {c.weight_pct !== undefined && ` ${formatPct(c.weight_pct, { dp: 1 })}`}
              </PastelChip>
              {c.comment && <Typography variant="body2">{c.comment}</Typography>}
            </Stack>
          ))}
        </Stack>
      )}
      {(level.risks ?? []).length > 0 && (
        <Stack spacing={0.75}>
          {level.risks!.map((r, i) => (
            <Stack key={i} direction="row" spacing={1} sx={{ alignItems: 'baseline' }}>
              <PastelChip tone={r.level ? RISK_TONE[r.level] : 'grey'}>{r.type ? t.riskType[r.type] : t.riskType.OTHER}</PastelChip>
              <Typography variant="body2">{r.text}</Typography>
            </Stack>
          ))}
        </Stack>
      )}
      {(level.scenarios ?? []).length > 0 && (
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 0.75 }}>
            {t.scenarios}
          </Typography>
          <Grid container spacing={1}>
            {level.scenarios!.map((s, i) => (
              <Grid key={i} size={{ xs: 12, sm: 6 }}>
                <Box sx={{ p: 1.25, borderRadius: 2.5, bgcolor: 'action.hover', height: '100%' }}>
                  <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 1 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {s.name}
                    </Typography>
                    {s.impact_pct !== undefined && (
                      <Typography variant="body2" className="tnum" sx={{ fontWeight: 700, color: s.impact_pct < 0 ? 'var(--pt-loss)' : 'var(--pt-gain)' }}>
                        {formatPct(s.impact_pct, { dp: 1, sign: true })}
                      </Typography>
                    )}
                  </Stack>
                  {s.note && (
                    <Typography variant="caption" color="text.secondary">
                      {s.note}
                    </Typography>
                  )}
                </Box>
              </Grid>
            ))}
          </Grid>
        </Box>
      )}
    </Stack>
  )
}

function Rotation({ items, review, t }: { items: { r: RotationItem; i: number }[]; review: AllocationReviewView; t: ResearchMessages }) {
  const ta = useT(aiMessages)
  const end = (x: RotationItem['from'] | RotationItem['to'], kind: 'from' | 'to') => {
    if (!x) return '—'
    const anyX = x as { symbol?: string; label?: string; category?: string; portfolio_ref?: string }
    return anyX.symbol || anyX.label || (kind === 'to' ? anyX.category : anyX.portfolio_ref) || '—'
  }
  return (
    <Stack divider={<Box sx={{ borderTop: 1, borderColor: 'divider' }} />}>
      {items.map(({ r, i }) => {
        const st = review.rotationStatus[i]
        return (
          <Box key={i} sx={{ py: 1.5 }} data-testid="rotation-row">
            <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
              <Typography sx={{ fontWeight: 700 }}>{end(r.from, 'from')}</Typography>
              <ArrowForwardOutlinedIcon fontSize="small" color="action" />
              <Typography sx={{ fontWeight: 700 }}>{end(r.to, 'to')}</Typography>
              {r.to?.category && r.to?.symbol && (
                <Typography variant="caption" color="text.secondary">
                  ({r.to.category})
                </Typography>
              )}
              {r.amount_thb !== undefined && <Money value={r.amount_thb} dp={0} sx={{ fontWeight: 600 }} />}
              {r.pct !== undefined && <PastelChip tone="grey">{formatPct(r.pct, { dp: 0 })}</PastelChip>}
              <Box sx={{ ml: 'auto' }}>
                {r.priority === 'NOW' ? <PastelChip tone="coral">{t.rotationNow}</PastelChip> : <PastelChip tone="sky">{t.rotationPrepare}</PastelChip>}
              </Box>
            </Stack>
            <Box sx={{ mt: 0.75, mb: 0.5 }}>
              <ReadableText text={r.reason} />
            </Box>
            {r.trigger && (
              <Typography variant="caption" color="text.secondary" component="div">
                <Glyph icon="⏳" /> {t.rotationTrigger(r.trigger)}
              </Typography>
            )}
            {r.risks && (
              <Typography variant="caption" color="text.secondary" component="div">
                <Glyph icon="⚠️" /> {r.risks}
              </Typography>
            )}
            {st && (
              <Box sx={{ mt: 0.75 }}>
                {st.kind === 'ACTION' ? (
                  <Link href={routes.inbox()} style={{ textDecoration: 'none' }}>
                    <PastelChip tone={ACTION_STATUS_TONE[st.status as ActionStatus]}><Glyph icon="📥" /> {ta.status[st.status as ActionStatus]}</PastelChip>
                  </Link>
                ) : (
                  <Link href={`${routes.aiAssets()}#follow-ups`} style={{ textDecoration: 'none' }}>
                    <PastelChip tone="accent"><Glyph icon="🗓️" /> {t.followUpStatus[st.status as 'OPEN']}</PastelChip>
                  </Link>
                )}
              </Box>
            )}
          </Box>
        )
      })}
    </Stack>
  )
}

export function PortfolioLevelsView({
  overview,
  review,
  selected,
  refs,
  askAi,
}: {
  /** AI-18: the "ถาม AI เรื่องนี้" card of this level (a server component) */
  askAi?: ReactNode
  overview: ExposureOverview
  review: AllocationReviewView | null
  /** portfolio id, or null = all portfolios */
  selected: string | null
  /** portfolio id → snapshot ref ("us-stock-1") — how the AI names portfolios */
  refs: Record<string, string>
}) {
  const t = useT(researchMessages)
  const locale = useLocale()
  const router = useRouter()
  const pf = selected ? overview.portfolios.find((p) => p.id === selected) ?? null : null
  const level: ExposureLevel = pf ? pf.level : overview.total
  const isTotal = !pf
  const reviewLevel =
    review?.review.levels?.find((l) => (isTotal ? l.level === 'TOTAL' : l.level === 'PORTFOLIO' && (l.portfolio_ref === refs[pf!.id] || l.portfolio_ref === pf!.id))) ?? null
  const rotations = (review?.review.rotation_plan ?? [])
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => isTotal || r.from?.portfolio_ref === refs[pf!.id] || r.from?.portfolio_ref === pf!.id)

  const flaggedBy = (dim: ExposureDimension) => new Set(level.flags.filter((f) => f.dimension === dim).map((f) => f.key))

  const actions = (
    <>
      <LinkButton href={routes.aiAssets()} variant="outlined" startIcon={<AutoAwesomeOutlinedIcon />}>
        {t.assetsNav}
      </LinkButton>
      <LinkButton href={routes.settingsThresholds()} variant="text" startIcon={<TuneOutlinedIcon />}>
        {t.statFlagsHint}
      </LinkButton>
    </>
  )

  return (
    <>
      <PageHeader title={t.levelsTitle} subtitle={t.levelsSubtitle} actions={actions} />
      <Stack spacing={2}>
        <AiDisclaimer locale={locale} />
        {overview.portfolios.length === 0 ? (
          <SectionCard>
            <EmptyState icon="🧺" title={t.emptyLevels} />
          </SectionCard>
        ) : (
          <>
            <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }} data-testid="level-tabs">
              <Chip
                label={t.levelTotal}
                color={isTotal ? 'primary' : 'default'}
                variant={isTotal ? 'filled' : 'outlined'}
                onClick={() => router.push(routes.aiPortfolio())}
              />
              {overview.portfolios.map((p) => (
                <Chip
                  key={p.id}
                  label={
                  <>
                    {`${p.name} · ${formatPct(p.weightOfTotalPct, { dp: 0 })}`}
                    {p.level.flags.length ? <Glyph icon="⚠️" sx={{ ml: 0.5 }} /> : null}
                  </>
                }
                  color={selected === p.id ? 'primary' : 'default'}
                  variant={selected === p.id ? 'filled' : 'outlined'}
                  onClick={() => router.push(routes.aiPortfolio(p.id))}
                />
              ))}
            </Stack>

            <Grid container spacing={2}>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatCard
                  tone="accent"
                  icon={<SavingsOutlinedIcon />}
                  label={t.statValue}
                  value={<Money value={level.valueThb} dp={0} />}
                  footer={overview.priceAsOf ? <DataAsOf date={overview.priceAsOf} locale={locale} /> : null}
                />
              </Grid>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatCard tone="mint" icon={<GroupWorkOutlinedIcon />} label={t.statEffective} value={t.statEffectiveValue(level.effectiveHoldings.toFixed(1))} footer={t.statEffectiveHint} />
              </Grid>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatCard tone="sky" icon={<DonutSmallOutlinedIcon />} label={t.statTop5} value={formatPct(level.top5Pct, { dp: 1 })} footer={t.statTop5Hint} />
              </Grid>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatCard
                  tone={level.flags.length ? 'coral' : 'grey'}
                  icon={<ReportProblemOutlinedIcon />}
                  label={t.statFlags}
                  value={level.flags.length || t.statFlagsNone}
                  footer={level.flags.slice(0, 3).map((f) => f.key).join(', ') || null}
                />
              </Grid>
            </Grid>

            <SectionCard title={t.aiVerdict} tone={reviewLevel?.verdict ? (reviewLevel.verdict === 'GREEN' ? 'mint' : reviewLevel.verdict === 'YELLOW' ? 'butter' : 'coral') : undefined}>
              <AiView level={reviewLevel} review={review} t={t} locale={locale} />
            </SectionCard>

            <Grid container spacing={2}>
              {EXPOSURE_DIMENSIONS.filter((d) => d !== 'SINGLE_NAME').map((dim) => (
                <Grid key={dim} size={{ xs: 12, md: 6 }}>
                  <SectionCard title={t.dimension[dim]} sx={{ height: '100%' }}>
                    <Bars
                      slices={level.dimensions[dim]}
                      limit={limitOf(dim, overview, isTotal)}
                      flagged={flaggedBy(dim)}
                      t={t}
                      labelOf={dim === 'ASSET_CLASS' ? (k) => (locale === 'th' ? (ASSET_CLASS_TH[k] ?? k) : k) : undefined}
                    />
                  </SectionCard>
                </Grid>
              ))}
            </Grid>

            <Grid container spacing={2}>
              <Grid size={{ xs: 12, md: 6 }}>
                <SectionCard title={t.dimension.SINGLE_NAME} sx={{ height: '100%' }}>
                  {level.dimensions.SINGLE_NAME.length ? (
                    <Bars slices={level.dimensions.SINGLE_NAME} limit={limitOf('SINGLE_NAME', overview, isTotal)} flagged={flaggedBy('SINGLE_NAME')} t={t} />
                  ) : (
                    <Typography variant="body2" color="text.secondary">
                      —
                    </Typography>
                  )}
                </SectionCard>
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <SectionCard title={t.lookThroughTitle} subtitle={t.lookThroughHint} sx={{ height: '100%' }}>
                  <LookThrough level={level} t={t} />
                  {level.unknownComposition.length > 0 && (
                    <Paper variant="outlined" sx={{ mt: 1.5, p: 1.25, bgcolor: pastel.butter.bg, borderColor: 'transparent' }}>
                      <Typography variant="caption">{t.unknownComposition(level.unknownComposition.map((u) => `${u.symbol} (${formatPct(u.weightPct, { dp: 0 })})`).join(', '))}</Typography>
                    </Paper>
                  )}
                </SectionCard>
              </Grid>
            </Grid>
            {!isTotal && (
              <Typography variant="caption" color="text.secondary">
                {t.portfolioFlagsOnly}
              </Typography>
            )}

            <SectionCard title={t.rotationTitle} subtitle={t.rotationHint}>
              {review && rotations.length ? (
                <Rotation items={rotations} review={review} t={t} />
              ) : (
                <EmptyState compact icon="🧭" title={t.rotationEmpty} />
              )}
              {review && (
                <Box sx={{ mt: 1 }}>
                  <LinkButton href={routes.aiReport(review.reportId)} size="small">
                    {t.openReport}
                  </LinkButton>
                </Box>
              )}
            </SectionCard>
          </>
        )}
        {askAi}
      </Stack>
    </>
  )
}

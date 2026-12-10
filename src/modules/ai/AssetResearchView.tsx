'use client'
/**
 * AI-15 (proposed): /ai/assets — every holding / buy-plan instrument with today's advice, the
 * top-down summary of its latest FULL analysis, risk and date; plus the follow-up list.
 * Desktop: one table; phones: stacked cards.
 */
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined'
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined'
import ChangeCircleOutlinedIcon from '@mui/icons-material/ChangeCircleOutlined'
import EventRepeatOutlinedIcon from '@mui/icons-material/EventRepeatOutlined'
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined'
import TouchAppOutlinedIcon from '@mui/icons-material/TouchAppOutlined'
import ExpandLessOutlinedIcon from '@mui/icons-material/ExpandLessOutlined'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import Box from '@mui/material/Box'
import CardActionArea from '@mui/material/CardActionArea'
import Chip from '@mui/material/Chip'
import Grid from '@mui/material/Grid'
import IconButton from '@mui/material/IconButton'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Fragment, useMemo, useState } from 'react'
import { ACTIONABLE_ASSET_ACTIONS } from '@/domain/ai-research'
import { ASSET_ACTIONS, FUND_FLOWS, INDUSTRY_STAGES, PEER_POSITIONS, RISK_LEVELS, VALUATION_VS_PEERS } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { FollowUpView } from '@/server/ai/followups'
import type { AssetRow } from '@/server/ai/research'
import { AiDisclaimer, DataAsOf, EmptyState, LinkButton, NoMatch, PageHeader, PastelChip, SectionCard, SortCell, StatCard, TableToolbar, useTableView, type SortControl } from '@/ui'
import { AddFollowUpButton, FollowUpList } from './FollowUpList'
import { ActionChip, Dash, FlowChip, PositionChip, RiskChip, StageChip, ValuationChip } from './ResearchChips'
import { researchMessages, type ResearchMessages } from './research-messages'
import { Glyph } from '@/ui/Glyph'

type Filter = 'analysed' | 'all' | 'changed' | 'act' | 'watch'

const isAct = (r: AssetRow) => !!r.latest && ACTIONABLE_ASSET_ACTIONS.includes(r.latest.action)

function AssetName({ r, t }: { r: AssetRow; t: ResearchMessages }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
        <Typography sx={{ fontWeight: 700, fontSize: '0.92rem' }}>{r.symbol}</Typography>
        <PastelChip tone="grey" sx={{ fontSize: '0.68rem', px: 0.75 }}>
          {t.kind[r.kind]}
        </PastelChip>
        {r.source !== 'HOLDING' && (
          <PastelChip tone="pink" sx={{ fontSize: '0.68rem', px: 0.75 }}>
            {t.watchlistBadge}
          </PastelChip>
        )}
        {r.requested && (
          <PastelChip tone="butter" sx={{ fontSize: '0.68rem', px: 0.75 }}>
            <Glyph icon="⏳" /> {t.requestedBadge}
          </PastelChip>
        )}
      </Stack>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {r.name}
      </Typography>
    </Box>
  )
}

function Advice({ r, t }: { r: AssetRow; t: ResearchMessages }) {
  if (!r.latest) return <Typography variant="caption" color="text.secondary">{t.notYet}</Typography>
  return (
    <Stack spacing={0.5} sx={{ alignItems: 'flex-start' }}>
      <ActionChip action={r.latest.action} />
      {r.changed && r.latest.prevAction && (
        <PastelChip tone="coral" icon={<ChangeCircleOutlinedIcon />} sx={{ fontSize: '0.68rem' }}>
          {t.changedFrom(t.action[r.latest.prevAction])}
        </PastelChip>
      )}
    </Stack>
  )
}

function topDownOf(r: AssetRow) {
  const full = r.latest?.depth === 'FULL' ? r.latest : r.lastFull
  return { td: full?.topDown ?? null, fund: full?.fund ?? null, full }
}

type SortKey = 'asset' | 'weight' | 'action' | 'stage' | 'flow' | 'position' | 'valuation' | 'risk' | 'asOf'

/** Order of an enum-like chip: its place in the enum ("1", "2", … so the first click goes in enum order). */
const rank = <V extends string>(list: readonly V[], v: V | null | undefined) => (v ? String(list.indexOf(v) + 1) : null)
/** Stocks carry an enum, funds a free text in the same column: stocks first in enum order, then funds A→Z. */
const rankOrText = <V extends string>(list: readonly V[], v: V | null | undefined, text: string | null | undefined) => (text ? `9 ${text}` : rank(list, v))

/** The top-down chips (industry, money flows, place in group, price vs peers) with their labels — in a row expansion. */
function TopDownDetails({ r, t }: { r: AssetRow; t: ResearchMessages }) {
  const { td, fund } = topDownOf(r)
  if (!td && !fund) {
    return (
      <Typography variant="caption" color="text.secondary">
        {t.noTopDown}
      </Typography>
    )
  }
  const item = (label: string, node: React.ReactNode) => (
    <Box key={label} sx={{ minWidth: 150 }}>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.25 }}>
        {label}
      </Typography>
      {node}
    </Box>
  )
  return (
    <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2.5 }}>
      {fund
        ? [
            item(t.fundCategory, <Typography variant="body2">{fund.category ?? '—'}</Typography>),
            item(t.colFlow, <FlowChip value={fund.aum_trend} />),
            item(t.fundRank, <Typography variant="body2">{fund.peer_rank ?? '—'}</Typography>),
          ]
        : [
            item(t.colStage, <StageChip value={td?.stage} />),
            item(t.colFlow, <FlowChip value={td?.flow} />),
            item(t.colPosition, <PositionChip value={td?.position} />),
            item(t.colValuation, <ValuationChip value={td?.valuation_vs_peers} />),
          ]}
    </Stack>
  )
}

function DesktopTable({ rows, view, t, locale }: { rows: AssetRow[]; view: SortControl<SortKey>; t: ResearchMessages; locale: 'th' | 'en' }) {
  const router = useRouter()
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const toggle = (id: string) =>
    setOpen((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Table size="small" sx={{ '& td': { verticalAlign: 'top', py: 1.25 }, '& th': { whiteSpace: 'nowrap', color: 'text.secondary', fontWeight: 600 } }}>
        <TableHead>
          <TableRow>
            <SortCell view={view} col="asset">
              {t.colAsset}
            </SortCell>
            <SortCell view={view} col="weight" align="right">
              {t.colWeight}
            </SortCell>
            <SortCell view={view} col="action">
              {t.colAction}
            </SortCell>
            <TableCell sx={{ width: '45%' }}>{t.colToday}</TableCell>
            <SortCell view={view} col="risk">
              {t.colRisk}
            </SortCell>
            <SortCell view={view} col="asOf" align="right">
              {t.colAsOf}
            </SortCell>
            <TableCell sx={{ width: 48 }} />
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => {
            const expanded = open.has(r.instrumentId)
            return (
              <Fragment key={r.instrumentId}>
                <TableRow
                  hover
                  onClick={() => router.push(routes.instrument(r.instrumentId))}
                  sx={{ cursor: 'pointer', bgcolor: r.changed ? 'action.hover' : undefined, '& > td': expanded ? { borderBottom: 0 } : undefined }}
                  data-testid="asset-row"
                >
                  <TableCell>
                    <Link href={routes.instrument(r.instrumentId)} style={{ color: 'inherit', textDecoration: 'none' }} onClick={(e) => e.stopPropagation()}>
                      <AssetName r={r} t={t} />
                    </Link>
                  </TableCell>
                  <TableCell align="right" className="tnum">
                    {r.source === 'HOLDING' ? formatPct(r.weightOfTotalPct, { dp: 1 }) : <Dash />}
                  </TableCell>
                  <TableCell>
                    <Advice r={r} t={t} />
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2" sx={{ lineHeight: 1.45 }}>
                      {r.latest?.headline ?? <Dash />}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <RiskChip value={r.latest?.riskLevel} />
                  </TableCell>
                  <TableCell align="right" className="tnum" sx={{ whiteSpace: 'nowrap' }}>
                    <Typography variant="caption" color="text.secondary">
                      {r.latest ? formatDate(r.latest.asOf, locale, 'dayMonth') : '—'}
                    </Typography>
                  </TableCell>
                  <TableCell padding="none" sx={{ verticalAlign: 'middle !important' }}>
                    {r.latest && (
                      <IconButton
                        size="small"
                        aria-label={expanded ? t.detailsHide : t.details}
                        aria-expanded={expanded}
                        title={expanded ? t.detailsHide : t.details}
                        onClick={(e) => {
                          e.stopPropagation()
                          toggle(r.instrumentId)
                        }}
                      >
                        {expanded ? <ExpandLessOutlinedIcon fontSize="small" /> : <ExpandMoreOutlinedIcon fontSize="small" />}
                      </IconButton>
                    )}
                  </TableCell>
                </TableRow>
                {expanded && (
                  <TableRow>
                    <TableCell colSpan={7} sx={{ pt: 0, pb: 2, pl: 2 }}>
                      <TopDownDetails r={r} t={t} />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            )
          })}
        </TableBody>
      </Table>
    </Box>
  )
}

function MobileCards({ rows, t, locale }: { rows: AssetRow[]; t: ResearchMessages; locale: 'th' | 'en' }) {
  return (
    <Stack spacing={1.25} sx={{ p: 1.5 }}>
      {rows.map((r) => {
        const { td, fund, full } = topDownOf(r)
        return (
          <Paper key={r.instrumentId} variant="outlined" sx={{ overflow: 'hidden', borderColor: r.changed ? 'warning.light' : undefined }} data-testid="asset-card">
            <CardActionArea component={Link} href={routes.instrument(r.instrumentId)} sx={{ p: 1.75, display: 'block' }}>
              <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <AssetName r={r} t={t} />
                <Advice r={r} t={t} />
              </Stack>
              {r.latest && (
                <Typography variant="body2" sx={{ mt: 1, lineHeight: 1.5 }}>
                  {r.latest.headline}
                </Typography>
              )}
              {full && (
                <Stack direction="row" sx={{ mt: 1, flexWrap: 'wrap', gap: 0.5 }}>
                  {fund ? (
                    <>
                      {fund.category && <PastelChip tone="grey">{fund.category}</PastelChip>}
                      {fund.peer_rank && <PastelChip tone="sky">{fund.peer_rank}</PastelChip>}
                    </>
                  ) : (
                    <>
                      {td?.stage && <StageChip value={td.stage} />}
                      {td?.flow && <FlowChip value={td.flow} />}
                      {td?.position && <PositionChip value={td.position} />}
                      {td?.valuation_vs_peers && <ValuationChip value={td.valuation_vs_peers} />}
                    </>
                  )}
                  {r.latest?.riskLevel && <RiskChip value={r.latest.riskLevel} />}
                </Stack>
              )}
              <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1 }} className="tnum">
                {r.source === 'HOLDING' && `${t.colWeight} ${formatPct(r.weightOfTotalPct, { dp: 1 })} · `}
                {r.latest ? formatDate(r.latest.asOf, locale, 'dayMonth') : t.notYet}
                {full && full.asOf !== r.latest?.asOf && ` · ${t.fullAgo(formatDate(full.asOf, locale, 'dayMonth'))}`}
              </Typography>
            </CardActionArea>
          </Paper>
        )
      })}
    </Stack>
  )
}

export function AssetResearchView({ rows, asOf, followUps }: { rows: AssetRow[]; asOf: string | null; followUps: FollowUpView[] }) {
  const t = useT(researchMessages)
  const locale = useLocale()
  // rows without any result are noise by default — "ทั้งหมด" shows them
  const [filter, setFilter] = useState<Filter>('analysed')
  const analysed = rows.filter((r) => r.latest && r.latest.asOf === asOf).length
  const changed = rows.filter((r) => r.changed && r.latest?.asOf === asOf)
  const toAct = rows.filter(isAct)
  const shown = useMemo(() => {
    if (filter === 'changed') return changed
    if (filter === 'act') return toAct
    if (filter === 'watch') return rows.filter((r) => r.source !== 'HOLDING')
    if (filter === 'analysed') return rows.filter((r) => r.latest)
    return rows
  }, [filter, rows, changed, toAct])
  const view = useTableView<AssetRow, SortKey>(shown, {
    sort: {
      asset: (r) => r.symbol,
      weight: (r) => (r.source === 'HOLDING' ? r.weightOfTotalPct : null),
      action: (r) => rank(ASSET_ACTIONS, r.latest?.action),
      stage: (r) => rankOrText(INDUSTRY_STAGES, topDownOf(r).td?.stage, topDownOf(r).fund?.category),
      flow: (r) => rank(FUND_FLOWS, topDownOf(r).td?.flow ?? topDownOf(r).fund?.aum_trend),
      position: (r) => rankOrText(PEER_POSITIONS, topDownOf(r).td?.position, topDownOf(r).fund?.peer_rank),
      valuation: (r) => rank(VALUATION_VS_PEERS, topDownOf(r).td?.valuation_vs_peers),
      // a number, so the first click shows the riskiest first
      risk: (r) => (r.latest?.riskLevel ? RISK_LEVELS.indexOf(r.latest.riskLevel) : null),
      asOf: (r) => r.latest?.asOf,
    },
    search: (r) => [r.symbol, r.name],
    descFirst: ['asOf'],
  })
  const hasAny = rows.some((r) => r.latest)

  const actions = (
    <>
      <LinkButton href={routes.aiPortfolio()} variant="outlined" startIcon={<AccountTreeOutlinedIcon />}>
        {t.portfolioNav}
      </LinkButton>
      <LinkButton href={`${routes.aiPrompts()}#research-settings`} variant="text" startIcon={<AutoAwesomeOutlinedIcon />}>
        {t.settingsButton}
      </LinkButton>
    </>
  )

  return (
    <>
      <PageHeader title={t.assetsTitle} subtitle={t.assetsSubtitle} actions={actions} />
      <Stack spacing={2}>
        <AiDisclaimer locale={locale} />
        {rows.length === 0 || !hasAny ? (
          <SectionCard>
            <EmptyState
              icon="☀️"
              title={t.emptyTitle}
              description={rows.length === 0 ? t.emptyNoHoldings : t.emptyBody}
              action={
                <LinkButton href={`${routes.aiPrompts()}#research-settings`} variant="contained">
                  {t.emptyCta}
                </LinkButton>
              }
            />
          </SectionCard>
        ) : (
          <>
            <Grid container spacing={2}>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatCard tone="accent" icon={<FactCheckOutlinedIcon />} label={t.statAnalysed} value={t.statAnalysedOf(analysed, rows.length)} footer={asOf ? <DataAsOf date={asOf} locale={locale} /> : null} />
              </Grid>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatCard tone="coral" icon={<ChangeCircleOutlinedIcon />} label={t.statChanged} value={changed.length} footer={t.statChangedHint} />
              </Grid>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatCard tone="mint" icon={<TouchAppOutlinedIcon />} label={t.statToAct} value={toAct.length} footer={t.statToActHint} />
              </Grid>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatCard tone="butter" icon={<EventRepeatOutlinedIcon />} label={t.statFollowUps} value={followUps.length} />
              </Grid>
            </Grid>

            <SectionCard dense>
              <Stack direction="row" sx={{ px: 2, pt: 1.5, pb: 1, gap: 1, flexWrap: 'wrap' }}>
                {(
                  [
                    ['analysed', t.filterAnalysed, rows.filter((r) => r.latest).length],
                    ['all', t.filterAll, rows.length],
                    ['changed', t.filterChanged, changed.length],
                    ['act', t.filterAct, toAct.length],
                    ['watch', t.filterWatch, rows.filter((r) => r.source !== 'HOLDING').length],
                  ] as const
                ).map(([key, label, n]) => (
                  <Chip
                    key={key}
                    label={`${label} ${n}`}
                    color={filter === key ? 'primary' : 'default'}
                    variant={filter === key ? 'filled' : 'outlined'}
                    onClick={() => setFilter(key)}
                    size="small"
                  />
                ))}
              </Stack>
              <TableToolbar
                view={view}
                placeholder={t.searchAsset}
                sortOptions={[
                  { key: 'asset', label: t.colAsset },
                  { key: 'weight', label: t.colWeight },
                  { key: 'action', label: t.colAction },
                  { key: 'risk', label: t.colRisk },
                  { key: 'asOf', label: t.colAsOf },
                ]}
              />
              {shown.length === 0 ? (
                <EmptyState compact icon="🔍" title={t.noRows} />
              ) : view.rows.length === 0 ? (
                <NoMatch view={view} />
              ) : (
                <>
                  <Box sx={{ display: { xs: 'none', md: 'block' } }}>
                    <DesktopTable rows={view.rows} view={view} t={t} locale={locale} />
                  </Box>
                  <Box sx={{ display: { xs: 'block', md: 'none' } }}>
                    <MobileCards rows={view.rows} t={t} locale={locale} />
                  </Box>
                </>
              )}
            </SectionCard>
          </>
        )}

        <SectionCard id="follow-ups" title={t.followUpsTitle} subtitle={t.followUpsHint} action={<AddFollowUpButton instrumentId={null} variant="outlined" />}>
          <FollowUpList items={followUps} showSymbol emptyCompact />
        </SectionCard>
      </Stack>
    </>
  )
}

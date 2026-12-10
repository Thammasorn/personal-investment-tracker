'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import ExpandLessOutlinedIcon from '@mui/icons-material/ExpandLessOutlined'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import FormControlLabel from '@mui/material/FormControlLabel'
import Grid from '@mui/material/Grid'
import IconButton from '@mui/material/IconButton'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { AiViewChip, type AiViewData } from '@/modules/ai/ResearchChips'
import type { FundMonitor, MonitorFund, PerfView } from '@/server/tax'
import { addFundPeerAction, removeFundPeerAction, setPeerScopeAction } from '@/server/tax/actions'
import {
  DataAsOf,
  EmptyState,
  FormDialog,
  InstrumentPicker,
  Money,
  PastelChip,
  Pct,
  SectionCard,
  SortCell,
  useTableView,
  type InstrumentOption,
} from '@/ui'
import { taxMessages, type TaxMessages } from './messages'

const COLS = ['ret1m', 'ret3m', 'ret6m', 'ret1y'] as const
type Col = (typeof COLS)[number] | 'drawdown1y'

type RowData = {
  id: string
  symbol: string
  name: string
  amc: string | null
  perf: PerfView | null
  self: boolean
  sameAmc: boolean
  sameType: boolean
  source: 'SELF' | 'USER' | 'AUTO'
  /** a comparable fund that did better over the signal window (data, not a pick) */
  isBetter: boolean
}

function reasonTexts(fund: MonitorFund, t: TaxMessages): string[] {
  const symbolOf = (id: string) => fund.peers.find((p) => p.instrumentId === id)?.symbol ?? '?'
  return fund.signal.reasons.map((r) =>
    r.code === 'DRAWDOWN'
      ? t.reasonDrawdown(fund.symbol, formatPct(Math.abs(r.drawdownPct), { dp: 1 }), r.thresholdPct)
      : t.reasonUnderperform(
          fund.symbol,
          symbolOf(r.peerId),
          r.months,
          formatPct(r.fundReturnPct, { dp: 1, sign: true }),
          formatPct(r.peerReturnPct, { dp: 1, sign: true }),
        ),
  )
}

/** "K-X ลดลง …" → keeps Thai as is; lower-cases the first letter of an English reason */
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s)

function PerfCell({ value, leader }: { value: number | null | undefined; leader: boolean }) {
  return (
    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
      <Box
        component="span"
        sx={{
          display: 'inline-block',
          px: 0.75,
          py: 0.25,
          borderRadius: 2,
          ...(leader ? { bgcolor: 'var(--pt-mint-bg)', fontWeight: 700 } : {}),
        }}
      >
        <Pct value={value ?? null} dp={1} />
      </Box>
    </TableCell>
  )
}

function FundBlock({
  fund,
  thresholdsNote,
  aiView,
}: {
  fund: MonitorFund
  thresholdsNote: string
  aiView: AiViewData | undefined
}) {
  const t = useT(taxMessages)
  const router = useRouter()
  const [adding, setAdding] = useState(false)
  const [pick, setPick] = useState<InstrumentOption | null>(null)
  const [pending, start] = useTransition()
  const betterIds = new Set(fund.signal.betterPeers.map((b) => b.peerId))
  const better = fund.peers.filter((p) => betterIds.has(p.instrumentId))
  const triggered = fund.signal.triggered
  const [compareOpen, setCompareOpen] = useState(false)
  const locale = useLocale()
  // TAX-06: the rule only flags; when Claude's latest call is to keep the fund, say both in one sentence
  const aiKeeps =
    triggered &&
    aiView &&
    (aiView.action === 'HOLD' || aiView.action === 'ADD' || aiView.action === 'BUY')
      ? aiView.action
      : null
  const reasons = reasonTexts(fund, t)

  const self: RowData = {
    id: fund.instrumentId,
    symbol: fund.symbol,
    name: fund.name,
    amc: fund.amc,
    perf: fund.perf,
    self: true,
    sameAmc: true,
    sameType: true,
    source: 'SELF',
    isBetter: false,
  }
  const peerRows: RowData[] = fund.peers.map((p) => ({
    id: p.instrumentId,
    symbol: p.symbol,
    name: p.name,
    amc: p.amc,
    perf: p.perf,
    self: false,
    sameAmc: p.sameAmc,
    sameType: p.sameType,
    source: p.source,
    isBetter: triggered && betterIds.has(p.instrumentId),
  }))
  const rows: RowData[] = [self, ...peerRows]
  // your own fund stays on top as the reference line; only the peers below it are sorted
  const view = useTableView(peerRows, {
    sort: {
      fund: (r) => r.symbol,
      ret1m: (r) => r.perf?.ret1m,
      ret3m: (r) => r.perf?.ret3m,
      ret6m: (r) => r.perf?.ret6m,
      ret1y: (r) => r.perf?.ret1y,
      drawdown1y: (r) => r.perf?.drawdown1y,
    },
  })
  // who is ahead in each column (only among funds one could really hold: same type)
  const leader = (col: Col): string | null => {
    let best: { id: string; v: number } | null = null
    for (const r of rows) {
      const v = r.perf?.[col]
      if (v === null || v === undefined || !r.sameType) continue
      if (!best || v > best.v) best = { id: r.id, v }
    }
    return rows.filter((r) => r.perf && r.sameType).length > 1 ? (best?.id ?? null) : null
  }
  const leaders = Object.fromEntries(
    ([...COLS, 'drawdown1y'] as Col[]).map((c) => [c, leader(c)]),
  ) as Record<Col, string | null>

  const remove = (peerId: string) =>
    start(async () => {
      const res = await removeFundPeerAction({
        instrumentId: fund.instrumentId,
        peerInstrumentId: peerId,
      })
      if (!res.ok) return void toast.error(res.error)
      toast.success(t.peerRemoved)
      router.refresh()
    })
  const add = async () => {
    if (!pick) return
    const res = await addFundPeerAction({
      instrumentId: fund.instrumentId,
      peerInstrumentId: pick.id,
    })
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.peerAdded)
    setAdding(false)
    setPick(null)
    router.refresh()
  }

  return (
    <Box sx={{ px: 2.5, py: 2 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1}
        sx={{ justifyContent: 'space-between', alignItems: { sm: 'flex-start' } }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Stack
            direction="row"
            spacing={1}
            sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}
          >
            <Typography
              component={Link}
              href={routes.instrument(fund.instrumentId)}
              variant="subtitle1"
              sx={{ fontWeight: 700, color: 'inherit', textDecoration: 'none' }}
            >
              {fund.symbol}
            </Typography>
            <PastelChip tone="accent">{fund.fundType}</PastelChip>
            {fund.amc && <PastelChip tone="grey">{fund.amc}</PastelChip>}
            {triggered ? (
              aiKeeps ? (
                <PastelChip tone="butter">{t.signalRuleOnly}</PastelChip>
              ) : (
                <PastelChip tone={better.length ? 'coral' : 'butter'}>
                  {better.length ? t.signalReview : t.signalWatch}
                </PastelChip>
              )
            ) : (
              <PastelChip tone="mint">{t.signalOk}</PastelChip>
            )}
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            {fund.name}
            {fund.category ? ` · ${fund.category}` : ''}
          </Typography>
        </Box>
        <Stack direction="row" spacing={2.5} sx={{ flexShrink: 0 }}>
          <Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              {t.monitorValue}
            </Typography>
            <Money value={fund.valueThb} dp={0} sx={{ fontWeight: 600 }} />
          </Box>
          <Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              {t.monitorPnl}
            </Typography>
            <Pct value={fund.unrealizedPct} dp={1} sx={{ fontWeight: 600 }} />
          </Box>
          <Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              {t.monitorDrawdown}
            </Typography>
            <Pct value={fund.drawdownPct} dp={1} sx={{ fontWeight: 600 }} />
          </Box>
        </Stack>
      </Stack>

      {triggered && (
        <Box
          sx={{
            mt: 1.5,
            p: 1.75,
            borderRadius: 3,
            bgcolor: better.length && !aiKeeps ? 'var(--pt-coral-bg)' : 'var(--pt-butter-bg)',
          }}
        >
          <Typography
            variant="subtitle2"
            sx={{ color: better.length && !aiKeeps ? 'var(--pt-coral-fg)' : 'var(--pt-butter-fg)' }}
          >
            {better.length
              ? t.signalTitleBetter(
                  fund.symbol,
                  better
                    .slice(0, 3)
                    .map((p) => p.symbol)
                    .join(', '),
                )
              : t.signalTitleNoTarget(fund.symbol)}
          </Typography>
          <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5, fontSize: '0.875rem' }}>
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </Box>
          {aiView ? (
            <Box sx={{ mt: 1 }}>
              {aiKeeps && (
                <Typography variant="body2" sx={{ mb: 0.75 }}>
                  {t.signalAiDisagree(
                    lowerFirst(reasons[0] ?? ''),
                    t[`aiKeep${aiKeeps}`],
                    formatDate(aiView.asOf, locale, 'dayMonth'),
                  )}
                </Typography>
              )}
              <AiViewChip view={aiView} />
            </Box>
          ) : (
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', mt: 0.75 }}
            >
              {t.signalAiNote}
            </Typography>
          )}
          {better.length > 0 && !aiKeeps && (
            <Grid
              container
              spacing={0.5}
              sx={{ mt: 1, display: { xs: compareOpen ? 'flex' : 'none', md: 'flex' } }}
            >
              <Grid size={12}>
                <Typography variant="caption" sx={{ fontWeight: 700 }}>
                  {t.cautionsTitle}
                </Typography>
              </Grid>
              {[t.caution1, t.caution2, t.caution3, t.caution4].map((c) => (
                <Grid key={c} size={{ xs: 12, md: 6 }}>
                  <Typography variant="caption" component="div" sx={{ display: 'flex', gap: 0.75 }}>
                    <span>•</span>
                    <span>{c}</span>
                  </Typography>
                </Grid>
              ))}
            </Grid>
          )}
        </Box>
      )}

      {/* phones: one summary row per fund; the comparison opens on demand */}
      <Button
        size="small"
        onClick={() => setCompareOpen((o) => !o)}
        endIcon={compareOpen ? <ExpandLessOutlinedIcon /> : <ExpandMoreOutlinedIcon />}
        sx={{ display: { xs: 'inline-flex', md: 'none' }, mt: 1, px: 0, minWidth: 0 }}
      >
        {compareOpen ? t.monitorCompareHide : t.monitorCompare(fund.peers.length)}
      </Button>
      <Box sx={{ display: { xs: compareOpen ? 'block' : 'none', md: 'block' } }}>
        <Box sx={{ overflowX: 'auto', mt: 1.5, mx: -1 }}>
          <Table size="small" sx={{ minWidth: 560 }}>
            <TableHead>
              <TableRow>
                <SortCell view={view} col="fund">
                  {t.colFund}
                </SortCell>
                <SortCell view={view} col="ret1m" align="right">
                  {t.col1m}
                </SortCell>
                <SortCell view={view} col="ret3m" align="right">
                  {t.col3m}
                </SortCell>
                <SortCell view={view} col="ret6m" align="right">
                  {t.col6m}
                </SortCell>
                <SortCell view={view} col="ret1y" align="right">
                  {t.col1y}
                </SortCell>
                <SortCell view={view} col="drawdown1y" align="right">
                  {t.colDd}
                </SortCell>
                <TableCell padding="none" sx={{ width: 36 }} />
              </TableRow>
            </TableHead>
            <TableBody>
              {[self, ...view.rows].map((r) => (
                <TableRow
                  key={r.id}
                  sx={
                    r.self
                      ? { bgcolor: 'var(--pt-accent-bg)' }
                      : r.isBetter
                        ? { bgcolor: 'var(--pt-mint-bg)' }
                        : undefined
                  }
                >
                  <TableCell sx={{ minWidth: 200 }}>
                    <Stack
                      direction="row"
                      spacing={0.75}
                      sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.25 }}
                    >
                      <Typography variant="body2" sx={{ fontWeight: r.self ? 700 : 600 }}>
                        {r.symbol}
                      </Typography>
                      {r.self && <PastelChip tone="accent">{t.monitorYours}</PastelChip>}
                      {!r.self && !r.sameType && (
                        <PastelChip tone="coral">{t.peerOtherType}</PastelChip>
                      )}
                      {!r.self && r.sameType && r.sameAmc && (
                        <PastelChip tone="sky">{t.peerSameAmc}</PastelChip>
                      )}
                    </Stack>
                    {!r.self && (
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{ display: 'block' }}
                      >
                        {[r.amc, r.source === 'USER' ? t.peerUser : t.peerAuto]
                          .filter(Boolean)
                          .join(' · ')}
                      </Typography>
                    )}
                  </TableCell>
                  {r.perf ? (
                    <>
                      {COLS.map((c) => (
                        <PerfCell key={c} value={r.perf![c]} leader={leaders[c] === r.id} />
                      ))}
                      <PerfCell value={r.perf.drawdown1y} leader={leaders.drawdown1y === r.id} />
                    </>
                  ) : (
                    <TableCell colSpan={5} align="right">
                      <Typography variant="caption" color="text.secondary">
                        {t.noPerf}
                      </Typography>
                    </TableCell>
                  )}
                  <TableCell padding="none">
                    {r.source === 'USER' && (
                      <Tooltip title={t.peerRemove}>
                        <IconButton
                          size="small"
                          aria-label={`${t.peerRemove} ${r.symbol}`}
                          onClick={() => remove(r.id)}
                          disabled={pending}
                        >
                          <CloseOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
        <Stack
          direction="row"
          sx={{
            mt: 1,
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 1,
          }}
        >
          <Typography variant="caption" color="text.secondary">
            {fund.peers.length === 0
              ? t.noPeers
              : rows.some((r) => r.perf)
                ? t.leaderHint
                : thresholdsNote}
          </Typography>
          <Button size="small" startIcon={<AddOutlinedIcon />} onClick={() => setAdding(true)}>
            {t.peerAdd}
          </Button>
        </Stack>
      </Box>

      <FormDialog
        open={adding}
        onClose={() => setAdding(false)}
        title={t.peerAddTitle(fund.symbol)}
        onSubmit={add}
        disabled={!pick}
        submitLabel={t.peerAdd}
        cancelLabel={t.cancel}
      >
        <Typography variant="body2" color="text.secondary">
          {t.peerAddHelp(fund.fundType)}
        </Typography>
        <InstrumentPicker
          value={pick}
          onChange={setPick}
          market="TH_FUND"
          label={t.peerPick}
          autoFocus
        />
      </FormDialog>
    </Box>
  )
}

/** TAX-05 fund monitor + the TAX-06 rule-based switch signal, per held tax-saving fund. */
export function FundMonitorCard({
  monitor,
  aiViews = {},
}: {
  monitor: FundMonitor
  aiViews?: Record<string, AiViewData>
}) {
  const t = useT(taxMessages)
  const locale = useLocale()
  const router = useRouter()
  const [pending, start] = useTransition()
  const note = t.thresholdsNote(
    monitor.thresholds.drawdownPct,
    monitor.thresholds.underperformMonths,
  )
  const toggle = (sameAmcOnly: boolean) =>
    start(async () => {
      const res = await setPeerScopeAction({ sameAmcOnly })
      if (!res.ok) return void toast.error(res.error)
      router.refresh()
    })

  return (
    <SectionCard
      id="monitor"
      title={t.monitorTitle}
      subtitle={t.monitorSubtitle}
      dense
      action={<DataAsOf date={monitor.priceAsOf} locale={locale} />}
    >
      {monitor.funds.length === 0 ? (
        <EmptyState compact icon="🔭" title={t.monitorEmpty} />
      ) : (
        <>
          <Box sx={{ px: 2.5, pb: 0.5 }}>
            <Tooltip title={t.monitorSameAmcHelp}>
              <FormControlLabel
                control={
                  <Switch
                    size="small"
                    checked={monitor.sameAmcOnly}
                    disabled={pending}
                    onChange={(e) => toggle(e.target.checked)}
                  />
                }
                label={<Typography variant="body2">{t.monitorSameAmc}</Typography>}
              />
            </Tooltip>
          </Box>
          <Box sx={{ '& > * + *': { borderTop: '1px solid', borderColor: 'divider' } }}>
            {monitor.funds.map((f) => (
              <FundBlock
                key={f.instrumentId}
                fund={f}
                thresholdsNote={note}
                aiView={aiViews[f.instrumentId]}
              />
            ))}
          </Box>
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{
              display: 'block',
              px: 2.5,
              py: 1.5,
              borderTop: '1px solid',
              borderColor: 'divider',
            }}
          >
            {note}
          </Typography>
        </>
      )}
    </SectionCard>
  )
}

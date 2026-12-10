'use client'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import Box from '@mui/material/Box'
import Collapse from '@mui/material/Collapse'
import Grid from '@mui/material/Grid'
import IconButton from '@mui/material/IconButton'
import LinearProgress from '@mui/material/LinearProgress'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableContainer from '@mui/material/TableContainer'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useState, type MouseEvent, type ReactNode } from 'react'
import type { AssetAction } from '@/domain/enums'
import type { HealthGrade } from '@/domain/health'
import { useLocale, useT } from '@/i18n/client'
import { formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { ActionChip } from '@/modules/ai/ResearchChips'
import type { HealthReport, HealthRow } from '@/server/watch/health'
import { pastel, type PastelName } from '@/theme/tokens'
import { EmptyState, SectionCard, StatCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { LinkButton } from '@/ui/LinkButton'
import { Pct } from '@/ui/Money'
import { NoMatch, SortCell, TableToolbar, useTableView } from '@/ui/TableTools'
import { watchMessages, type WatchMessages } from './messages'
import { ROLE_TONE } from './ThesisSummary'

export const GRADE_TONE: Record<HealthGrade, PastelName> = { GOOD: 'mint', WATCH: 'butter', WEAK: 'coral' }

/** AI-15: Claude's latest advice per instrument id — the chip opens the research on the stock page. */
export type HealthAiActions = Record<string, AssetAction>

type RowProps = { row: HealthRow; t: WatchMessages; ai: AssetAction | undefined }

/** links and buttons inside a row must not also open / close it */
const stop = (e: MouseEvent) => e.stopPropagation()

function ScoreBadge({ score, grade, size = 44 }: { score: number; grade: HealthGrade; size?: number }) {
  const tone = GRADE_TONE[grade]
  return (
    <Box
      className="tnum"
      sx={{ width: size, height: size, flexShrink: 0, borderRadius: '50%', display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: size < 44 ? '0.85rem' : undefined, bgcolor: pastel[tone].bg, color: pastel[tone].fg, border: '2px solid', borderColor: pastel[tone].main }}
      aria-label={`${score} / 100`}
    >
      {score}
    </Box>
  )
}

function Deductions({ row, t }: { row: HealthRow; t: WatchMessages }) {
  const locale = useLocale()
  if (row.deductions.length === 0)
    return (
      <Typography variant="body2" color="text.secondary">
        {t.health.noDeductions}
      </Typography>
    )
  return (
    <Stack spacing={1}>
      {row.deductions.map((d) => (
        <Stack key={d.code} direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <Box className="tnum" sx={{ minWidth: 58, textAlign: 'right', fontWeight: 700, color: pastel.coral.fg, fontSize: '0.85rem', pt: 0.25 }}>
            {t.health.points(d.points, d.max)}
          </Box>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="caption" color="text.secondary" component="div">
              {t.health.factor[d.factor]}
            </Typography>
            <Typography variant="body2">{d.reason[locale]}</Typography>
          </Box>
        </Stack>
      ))}
    </Stack>
  )
}

/** Ticker (opens the stock page, like the holdings table of a portfolio) + role, with a caption below. */
function Name({ row, t, caption, children }: { row: HealthRow; t: WatchMessages; caption: string; children?: ReactNode }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      {/* gap + wrap: on a phone the chips drop to a second line instead of squeezing the ticker away */}
      <Stack direction="row" sx={{ alignItems: 'center', columnGap: 0.75, rowGap: 0.25, flexWrap: 'wrap' }}>
        <Typography
          component={Link}
          href={routes.instrument(row.instrumentId)}
          onClick={stop}
          sx={{ fontWeight: 700, color: 'text.primary', textDecoration: 'none', whiteSpace: 'nowrap', '&:hover': { textDecoration: 'underline' } }}
        >
          {row.symbol}
        </Typography>
        {row.thesis && <PastelChip tone={ROLE_TONE[row.thesis.role]}>{t.thesis.roleShort[row.thesis.role]}</PastelChip>}
        {children}
      </Stack>
      <Typography variant="caption" color="text.secondary" noWrap component="div">
        {caption}
      </Typography>
    </Box>
  )
}

function AiLink({ row, ai }: { row: HealthRow; ai: AssetAction | undefined }) {
  if (!ai) return null
  return (
    <Link href={`${routes.instrument(row.instrumentId)}#ai-analysis`} onClick={stop} style={{ textDecoration: 'none', display: 'inline-flex' }}>
      <ActionChip action={ai} />
    </Link>
  )
}

function ExpandButton({ row, t, open, onToggle }: { row: HealthRow; t: WatchMessages; open: boolean; onToggle: () => void }) {
  return (
    <IconButton
      size="small"
      aria-expanded={open}
      aria-label={t.health.expand(row.symbol)}
      onClick={(e) => {
        stop(e)
        onToggle()
      }}
    >
      <ExpandMoreOutlinedIcon sx={{ transition: 'transform .2s', transform: open ? 'rotate(180deg)' : 'none' }} />
    </IconButton>
  )
}

/** What a row opens to: every deduction explained, the numbers behind it, and the way to the stock page. */
function Detail({ row, t }: { row: HealthRow; t: WatchMessages }) {
  return (
    <Grid container spacing={2}>
      <Grid size={{ xs: 12, md: 8 }}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          {t.health.deductions}
        </Typography>
        <Deductions row={row} t={t} />
      </Grid>
      <Grid size={{ xs: 12, md: 4 }}>
        <Stack spacing={0.75}>
          <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
            <Typography variant="body2" color="text.secondary">
              {t.health.ret}
            </Typography>
            <Pct value={row.returnPct} dp={1} colored />
          </Stack>
          {row.benchmarkSymbol && (
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              <Typography variant="body2" color="text.secondary">
                {t.health.vsBench(row.benchmarkSymbol)}
              </Typography>
              <Pct value={row.benchmarkReturnPct} dp={1} colored />
            </Stack>
          )}
          <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
            <Typography variant="body2" color="text.secondary">
              {t.health.drawdown}
            </Typography>
            <Pct value={row.drawdownPct} dp={1} colored />
          </Stack>
          <Stack direction="row" sx={{ pt: 0.75, gap: 1, flexWrap: 'wrap' }}>
            <LinkButton size="small" variant="outlined" href={routes.instrument(row.instrumentId)} data-testid="health-open">
              {t.health.openInstrument}
            </LinkButton>
            <LinkButton size="small" href={routes.watchTab('thesis')}>
              {t.health.openThesis}
            </LinkButton>
          </Stack>
        </Stack>
      </Grid>
    </Grid>
  )
}

const COLUMNS = 9

function HealthTableRow({ row, t, ai }: RowProps) {
  const [open, setOpen] = useState(false)
  const toggle = () => setOpen((o) => !o)
  return (
    <>
      <TableRow hover onClick={toggle} sx={{ cursor: 'pointer', '& > td': { borderTop: '1px solid var(--pt-border)' } }} data-testid="health-row">
        <TableCell sx={{ pl: '20px !important' }}>
          <ScoreBadge score={row.score} grade={row.grade} size={38} />
        </TableCell>
        <TableCell sx={{ maxWidth: 240 }}>
          <Name row={row} t={t} caption={row.name} />
        </TableCell>
        <TableCell sx={{ maxWidth: 170 }}>
          <Typography variant="body2" noWrap>
            {row.portfolioName}
          </Typography>
        </TableCell>
        <TableCell>
          <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
            {row.deductions.map((d) => (
              <PastelChip key={d.code} tone="coral" sx={{ whiteSpace: 'nowrap' }}>
                {t.health.code[d.code] ?? t.health.factor[d.factor]} −{d.points}
              </PastelChip>
            ))}
          </Box>
        </TableCell>
        <TableCell align="right" className="tnum">
          {formatPct(row.weightPct, { dp: 1 })}
        </TableCell>
        <TableCell align="right">
          <Pct value={row.returnPct} dp={1} />
        </TableCell>
        <TableCell align="right">
          <Pct value={row.drawdownPct} dp={1} colored />
        </TableCell>
        <TableCell>
          <AiLink row={row} ai={ai} />
        </TableCell>
        <TableCell align="right" sx={{ pl: '0 !important', pr: '12px !important' }}>
          <ExpandButton row={row} t={t} open={open} onToggle={toggle} />
        </TableCell>
      </TableRow>
      <TableRow>
        <TableCell colSpan={COLUMNS} sx={{ p: '0 !important' }}>
          <Collapse in={open} unmountOnExit>
            <Box sx={{ pl: 9.5, pr: 2.5, pb: 2, pt: 0.5 }}>
              <Detail row={row} t={t} />
            </Box>
          </Collapse>
        </TableCell>
      </TableRow>
    </>
  )
}

function HealthCard({ row, t, ai }: RowProps) {
  const [open, setOpen] = useState(false)
  const toggle = () => setOpen((o) => !o)
  return (
    <Box data-testid="health-row">
      <Box onClick={toggle} sx={{ px: 2, py: 1.5, display: 'flex', gap: 1.5, alignItems: 'center', cursor: 'pointer' }}>
        <ScoreBadge score={row.score} grade={row.grade} />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Name row={row} t={t} caption={`${row.name} · ${row.portfolioName}`}>
            <AiLink row={row} ai={ai} />
          </Name>
          {row.deductions.length > 0 && (
            <Typography variant="caption" sx={{ display: 'block', color: pastel.coral.fg }} noWrap>
              {row.deductions.map((d) => t.health.code[d.code] ?? t.health.factor[d.factor]).join(' · ')}
            </Typography>
          )}
        </Box>
        <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
          <Typography variant="caption" color="text.secondary" component="div">
            {t.weight}
          </Typography>
          <Typography className="tnum" variant="body2" sx={{ fontWeight: 600 }}>
            {formatPct(row.weightPct, { dp: 1 })}
          </Typography>
        </Box>
        <Box sx={{ mr: -1, flexShrink: 0 }}>
          <ExpandButton row={row} t={t} open={open} onToggle={toggle} />
        </Box>
      </Box>
      <Collapse in={open} unmountOnExit>
        <Box sx={{ px: 2, pb: 2, pt: 0.5 }}>
          <Detail row={row} t={t} />
        </Box>
      </Collapse>
    </Box>
  )
}

/**
 * WATCH-02 / D-15: holding health score with every deduction explained — a table that can be
 * searched and sorted (worst → best until a column is chosen); the ticker opens the stock page.
 */
export function HealthTab({ report, aiActions = {} }: { report: HealthReport; aiActions?: HealthAiActions }) {
  const t = useT(watchMessages)
  const view = useTableView(report.rows, {
    sort: {
      score: (r) => r.score,
      symbol: (r) => r.symbol,
      portfolio: (r) => r.portfolioName,
      weight: (r) => r.weightPct,
      ret: (r) => r.returnPct,
      drawdown: (r) => r.drawdownPct,
      ai: (r) => aiActions[r.instrumentId],
    },
    search: (r) => [r.symbol, r.name, r.portfolioName, t.health.grade[r.grade], r.thesis && t.thesis.roleShort[r.thesis.role], ...r.deductions.map((d) => t.health.factor[d.factor])],
  })
  if (report.rows.length === 0) {
    return (
      <SectionCard>
        <EmptyState
          icon="🩺"
          title={t.health.emptyTitle}
          description={t.health.emptyBody}
          action={
            <LinkButton variant="contained" href={routes.portfolios()}>
              {t.health.emptyCta}
            </LinkButton>
          }
        />
      </SectionCard>
    )
  }
  const avg = report.averageScore ?? 0
  const avgGrade: HealthGrade = avg >= 80 ? 'GOOD' : avg >= 60 ? 'WATCH' : 'WEAK'
  const rowKey = (r: HealthRow) => `${r.portfolioId}:${r.instrumentId}`
  return (
    <Grid container spacing={2}>
      <Grid size={{ xs: 12, md: 6 }}>
        <StatCard
          label={t.health.avg}
          tone={GRADE_TONE[avgGrade]}
          icon="🩺"
          value={
            <span className="tnum">
              {Math.round(avg)}
              <Typography component="span" color="text.secondary" sx={{ fontSize: '0.9rem', ml: 0.5 }}>
                / 100
              </Typography>
            </span>
          }
          footer={
            <Box>
              <LinearProgress variant="determinate" value={avg} sx={{ height: 6, borderRadius: 3, my: 0.75, bgcolor: pastel[GRADE_TONE[avgGrade]].bg, '& .MuiLinearProgress-bar': { bgcolor: pastel[GRADE_TONE[avgGrade]].main } }} />
              {t.health.avgHelp}
            </Box>
          }
        />
      </Grid>
      <Grid size={{ xs: 12, md: 6 }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1.5, height: '100%' }}>
          {(['WEAK', 'WATCH', 'GOOD'] as const).map((g) => (
            <Box key={g} sx={{ p: 1.75, borderRadius: 3, bgcolor: pastel[GRADE_TONE[g]].bg, color: pastel[GRADE_TONE[g]].fg, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              <Typography variant="caption" sx={{ color: 'inherit' }}>
                {t.health.grade[g]}
              </Typography>
              <Typography className="tnum" sx={{ fontSize: '1.5rem', fontWeight: 700, color: 'inherit', lineHeight: 1.2 }}>
                {report.counts[g]}
              </Typography>
              <Typography variant="caption" sx={{ color: 'inherit', opacity: 0.8 }}>
                {g === 'GOOD' ? '≥ 80' : g === 'WATCH' ? '60–79' : '< 60'}
              </Typography>
            </Box>
          ))}
        </Box>
      </Grid>
      <Grid size={12}>
        <SectionCard title={t.health.listTitle} subtitle={t.health.listHelp} dense>
          <TableToolbar
            view={view}
            placeholder={t.health.search}
            sortOptions={[
              { key: 'score', label: t.health.score },
              { key: 'symbol', label: t.health.symbol },
              { key: 'portfolio', label: t.health.portfolio },
              { key: 'weight', label: t.weight },
              { key: 'ret', label: t.health.ret },
              { key: 'drawdown', label: t.health.drawdown },
            ]}
          />
          {view.rows.length === 0 && <NoMatch view={view} />}

          {/* desktop */}
          <TableContainer sx={{ display: { xs: 'none', md: view.rows.length ? 'block' : 'none' } }}>
            <Table size="small" sx={{ '& td, & th': { py: 1.1, px: 1.25, borderBottom: 0 } }} data-testid="health-table">
              <TableHead>
                <TableRow>
                  <SortCell view={view} col="score" sx={{ pl: '20px !important' }}>
                    {t.health.score}
                  </SortCell>
                  <SortCell view={view} col="symbol">
                    {t.health.symbol}
                  </SortCell>
                  <SortCell view={view} col="portfolio">
                    {t.health.portfolio}
                  </SortCell>
                  <TableCell>{t.health.deducted}</TableCell>
                  <SortCell view={view} col="weight" align="right">
                    {t.weight}
                  </SortCell>
                  <SortCell view={view} col="ret" align="right">
                    <Tooltip title={t.health.retHelp}>
                      <span>{t.health.ret}</span>
                    </Tooltip>
                  </SortCell>
                  <SortCell view={view} col="drawdown" align="right">
                    {t.health.drawdown}
                  </SortCell>
                  <SortCell view={view} col="ai">
                    {t.health.ai}
                  </SortCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {view.rows.map((r) => (
                  <HealthTableRow key={rowKey(r)} row={r} t={t} ai={aiActions[r.instrumentId]} />
                ))}
              </TableBody>
            </Table>
          </TableContainer>

          {/* phone: stacked cards */}
          <Stack sx={{ display: { xs: 'flex', md: 'none' } }} divider={<Box sx={{ borderTop: '1px solid var(--pt-border)' }} />}>
            {view.rows.map((r) => (
              <HealthCard key={rowKey(r)} row={r} t={t} ai={aiActions[r.instrumentId]} />
            ))}
          </Stack>
        </SectionCard>
      </Grid>
    </Grid>
  )
}

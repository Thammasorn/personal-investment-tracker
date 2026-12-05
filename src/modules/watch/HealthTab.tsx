'use client'
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded'
import Box from '@mui/material/Box'
import ButtonBase from '@mui/material/ButtonBase'
import Collapse from '@mui/material/Collapse'
import Grid from '@mui/material/Grid'
import LinearProgress from '@mui/material/LinearProgress'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useState } from 'react'
import type { HealthGrade } from '@/domain/health'
import { useLocale, useT } from '@/i18n/client'
import { formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { HealthReport, HealthRow } from '@/server/watch/health'
import { pastel, type PastelName } from '@/theme/tokens'
import { EmptyState, SectionCard, StatCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { LinkButton } from '@/ui/LinkButton'
import { Pct } from '@/ui/Money'
import { watchMessages, type WatchMessages } from './messages'
import { ROLE_TONE } from './ThesisSummary'

export const GRADE_TONE: Record<HealthGrade, PastelName> = { GOOD: 'mint', WATCH: 'butter', WEAK: 'coral' }

function ScoreBadge({ score, grade }: { score: number; grade: HealthGrade }) {
  const tone = GRADE_TONE[grade]
  return (
    <Box
      className="tnum"
      sx={{ width: 44, height: 44, flexShrink: 0, borderRadius: '50%', display: 'grid', placeItems: 'center', fontWeight: 700, bgcolor: pastel[tone].bg, color: pastel[tone].fg, border: '2px solid', borderColor: pastel[tone].main }}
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

function HealthRowItem({ row, t }: { row: HealthRow; t: WatchMessages }) {
  const [open, setOpen] = useState(false)
  return (
    <Box sx={{ borderTop: '1px solid', borderColor: 'divider' }} data-testid="health-row">
      <ButtonBase
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        sx={{ width: '100%', textAlign: 'left', px: 2.5, py: 1.5, display: 'flex', gap: 1.5, alignItems: 'center', '&:hover': { bgcolor: 'var(--pt-surface-2)' } }}
      >
        <ScoreBadge score={row.score} grade={row.grade} />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', minWidth: 0 }}>
            <Typography sx={{ fontWeight: 700 }} noWrap>
              {row.symbol}
            </Typography>
            {row.thesis && (
              <PastelChip tone={ROLE_TONE[row.thesis.role]} sx={{ display: { xs: 'none', sm: 'inline-flex' } }}>
                {t.thesis.roleShort[row.thesis.role]}
              </PastelChip>
            )}
          </Stack>
          <Typography variant="caption" color="text.secondary" noWrap component="div">
            {row.name} · {row.portfolioName}
          </Typography>
          {row.deductions.length > 0 && (
            <Typography variant="caption" sx={{ display: { xs: 'block', md: 'none' }, color: pastel.coral.fg }} noWrap>
              {row.deductions.map((d) => t.health.factor[d.factor]).join(' · ')}
            </Typography>
          )}
        </Box>
        <Box sx={{ display: { xs: 'none', md: 'flex' }, gap: 0.5, flexWrap: 'wrap', justifyContent: 'flex-end', maxWidth: 280 }}>
          {row.deductions.map((d) => (
            <PastelChip key={d.code} tone="coral">
              {t.health.factor[d.factor]} −{d.points}
            </PastelChip>
          ))}
        </Box>
        <Box sx={{ textAlign: 'right', minWidth: 64 }}>
          <Typography variant="caption" color="text.secondary" component="div">
            {t.weight}
          </Typography>
          <Typography className="tnum" variant="body2" sx={{ fontWeight: 600 }}>
            {formatPct(row.weightPct, { dp: 1 })}
          </Typography>
        </Box>
        <Box sx={{ textAlign: 'right', minWidth: 64, display: { xs: 'none', sm: 'block' } }}>
          <Typography variant="caption" color="text.secondary" component="div">
            {t.health.drawdown}
          </Typography>
          <Pct value={row.drawdownPct} dp={1} colored sx={{ fontSize: '0.875rem', fontWeight: 600 }} />
        </Box>
        <ExpandMoreRoundedIcon sx={{ color: 'text.secondary', transition: 'transform .2s', transform: open ? 'rotate(180deg)' : 'none' }} />
      </ButtonBase>
      <Collapse in={open} unmountOnExit>
        <Box sx={{ px: 2.5, pb: 2, pt: 0.5, ml: { sm: 7 } }}>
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
                <Box sx={{ pt: 0.5 }}>
                  <LinkButton size="small" href={routes.watchTab('thesis')}>
                    {t.health.openThesis}
                  </LinkButton>
                </Box>
              </Stack>
            </Grid>
          </Grid>
        </Box>
      </Collapse>
    </Box>
  )
}

/** WATCH-02 / D-15: holding health score, worst → best, with every deduction explained. */
export function HealthTab({ report }: { report: HealthReport }) {
  const t = useT(watchMessages)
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
          {report.rows.map((r) => (
            <HealthRowItem key={`${r.portfolioId}:${r.instrumentId}`} row={r} t={t} />
          ))}
        </SectionCard>
      </Grid>
    </Grid>
  )
}

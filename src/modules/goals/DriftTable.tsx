import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import { formatPct } from '@/lib/format'
import type { DriftItemView, DriftReportView } from '@/server/goals/drift'
import { pastel, type PastelName } from '@/theme/tokens'
import { PastelChip } from '@/ui/Chips'
import { Money } from '@/ui/Money'
import type { GoalsMessages } from './messages'

export const driftLabel = (t: GoalsMessages, i: Pick<DriftItemView, 'kind' | 'label' | 'key'>) =>
  i.kind === 'OTHER' ? t.drift.other : i.kind === 'ASSET_CLASS' ? (t.assetClass[i.key] ?? i.label) : i.label

const STATUS_TONE: Record<DriftItemView['status'], PastelName> = { OK: 'mint', OVER: 'peach', UNDER: 'sky' }

function StatusTag({ i, t }: { i: DriftItemView; t: GoalsMessages }) {
  return <PastelChip tone={STATUS_TONE[i.status]}>{i.status === 'OK' ? t.drift.ok : i.status === 'OVER' ? t.drift.over : t.drift.under}</PastelChip>
}

/** Actual weight bar with the target as a tick and the allowed band shaded. */
function WeightBar({ i, band, scale }: { i: DriftItemView; band: number; scale: number }) {
  const pos = (v: number) => `${Math.max(0, Math.min(100, (v / scale) * 100))}%`
  const tone: PastelName = i.status === 'OK' ? 'mint' : i.status === 'OVER' ? 'peach' : 'sky'
  return (
    <Box sx={{ position: 'relative', height: 8, borderRadius: 4, bgcolor: 'var(--pt-surface-2)', overflow: 'hidden' }} aria-hidden>
      {i.kind !== 'OTHER' || i.targetPct > 0 ? (
        <Box sx={{ position: 'absolute', top: 0, bottom: 0, left: pos(i.targetPct - band), width: `calc(${pos(i.targetPct + band)} - ${pos(i.targetPct - band)})`, bgcolor: pastel.grey.bg }} />
      ) : null}
      <Box sx={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: pos(i.actualPct), bgcolor: pastel[tone].main, borderRadius: 4 }} />
      <Box sx={{ position: 'absolute', top: -2, bottom: -2, left: pos(i.targetPct), width: 2, bgcolor: 'text.primary', opacity: 0.6 }} />
    </Box>
  )
}

const signedPts = (n: number) => formatPct(n, { dp: 1, sign: true })

/** GOAL-05 / BR-03: actual vs target per item. Table on desktop, cards on phones. */
export function DriftTable({ report: r, t }: { report: DriftReportView; t: GoalsMessages }) {
  const scale = Math.max(10, ...r.items.map((i) => Math.max(i.actualPct, i.targetPct + r.bandPct))) * 1.05
  const members = (i: DriftItemView) => (i.kind === 'INSTRUMENT' ? '' : [...i.members, ...(i.cashThb > 0 ? [t.drift.cash] : [])].join(', '))
  return (
    <>
      <Box sx={{ display: { xs: 'none', md: 'block' }, overflowX: 'auto' }}>
        <Table size="small" data-testid="drift-table">
          <TableHead>
            <TableRow>
              <TableCell sx={{ pl: 2.5 }}>{t.drift.item}</TableCell>
              <TableCell align="right">{t.drift.target}</TableCell>
              <TableCell align="right">{t.drift.actual}</TableCell>
              <TableCell sx={{ width: '22%' }} />
              <TableCell align="right">{t.drift.drift}</TableCell>
              <TableCell align="right">{t.drift.value}</TableCell>
              <TableCell align="right" sx={{ pr: 2.5 }}>
                {t.drift.status}
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {r.items.map((i) => (
              <TableRow key={i.key} sx={i.outOfBand ? { bgcolor: i.status === 'OVER' ? pastel.peach.bg : pastel.sky.bg } : undefined}>
                <TableCell sx={{ pl: 2.5, maxWidth: 240 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                    {driftLabel(t, i)}
                  </Typography>
                  {members(i) && (
                    <Typography variant="caption" color="text.secondary" noWrap component="div">
                      {members(i)}
                    </Typography>
                  )}
                </TableCell>
                <TableCell align="right" className="tnum">
                  {formatPct(i.targetPct, { dp: 1 })}
                </TableCell>
                <TableCell align="right" className="tnum" sx={{ fontWeight: 600 }}>
                  {formatPct(i.actualPct, { dp: 1 })}
                </TableCell>
                <TableCell>
                  <WeightBar i={i} band={r.bandPct} scale={scale} />
                </TableCell>
                <TableCell align="right" className="tnum" sx={{ fontWeight: i.outOfBand ? 700 : 400 }}>
                  {signedPts(i.driftPct)}
                </TableCell>
                <TableCell align="right">
                  <Money value={i.valueThb} dp={0} />
                </TableCell>
                <TableCell align="right" sx={{ pr: 2.5 }}>
                  <StatusTag i={i} t={t} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>

      <Stack spacing={1} sx={{ display: { xs: 'flex', md: 'none' }, px: 2, pb: 2 }}>
        {r.items.map((i) => (
          <Box
            key={i.key}
            sx={{ p: 1.5, borderRadius: 2, border: '1px solid', borderColor: i.outOfBand ? 'transparent' : 'divider', bgcolor: i.outOfBand ? (i.status === 'OVER' ? pastel.peach.bg : pastel.sky.bg) : undefined }}
            data-testid="drift-card"
          >
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                  {driftLabel(t, i)}
                </Typography>
                {members(i) && (
                  <Typography variant="caption" color="text.secondary" noWrap component="div">
                    {members(i)}
                  </Typography>
                )}
              </Box>
              <StatusTag i={i} t={t} />
            </Stack>
            <Box sx={{ my: 1 }}>
              <WeightBar i={i} band={r.bandPct} scale={scale} />
            </Box>
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary" className="tnum">
                {t.drift.actual} <b>{formatPct(i.actualPct, { dp: 1 })}</b> · {t.drift.target} {formatPct(i.targetPct, { dp: 1 })} · {signedPts(i.driftPct)}
              </Typography>
              <Money value={i.valueThb} dp={0} sx={{ fontSize: '0.75rem' }} />
            </Stack>
          </Box>
        ))}
      </Stack>
    </>
  )
}

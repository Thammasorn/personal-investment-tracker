'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import IconButton from '@mui/material/IconButton'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { ASSET_CLASSES, type AssetClass } from '@/domain/enums'
import { isVolatile } from '@/domain/sinking'
import { useLocale, useT } from '@/i18n/client'
import { resetLadderAction, saveLadderAction } from '@/server/buckets/actions'
import type { RungView } from '@/server/buckets/types'
import { pastel } from '@/theme/tokens'
import { FormDialog, NumberField } from '@/ui'
import { ASSET_CLASS_LABEL } from './labels'
import { bucketMessages } from './messages'

type Row = { minMonths: string; allowed: AssetClass[]; maxRiskyPct: string; safeYield: string; riskyYield: string }

const CLASS_ORDER: AssetClass[] = ['CASH', 'DEPOSIT', 'MONEY_MARKET', 'FUND_SHORT_BOND', 'FUND_FIXED_INCOME', 'FUND_MIXED', 'FUND_EQUITY', 'ETF', 'EQUITY']
const SELECTABLE = CLASS_ORDER.filter((c) => ASSET_CLASSES.includes(c))

/** SINK-03 editor. Rungs are contiguous by construction: each one ends where the next begins. */
export function LadderEditorDialog({ open, onClose, bucketId, ladder }: { open: boolean; onClose: () => void; bucketId: string; ladder: RungView[] }) {
  const t = useT(bucketMessages)
  const locale = useLocale()
  const router = useRouter()
  const [rows, setRows] = useState<Row[]>(
    ladder.map((r) => ({
      minMonths: String(r.minMonths),
      allowed: r.allowedAssetClasses,
      maxRiskyPct: String(r.maxRiskyPct),
      safeYield: String(r.expectedSafeYieldPct),
      riskyYield: String(r.expectedRiskyYieldPct),
    })),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const patch = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)))

  const submit = async () => {
    setBusy(true)
    setError(null)
    const res = await saveLadderAction({
      id: bucketId,
      rungs: rows.map((r, i) => {
        const cap = i === 0 ? 0 : Number(r.maxRiskyPct) || 0
        return {
          minMonths: i === 0 ? 0 : Number(r.minMonths) || 0,
          maxMonths: i < rows.length - 1 ? Number(rows[i + 1]!.minMonths) || 0 : null,
          allowedAssetClasses: i === 0 || cap === 0 ? r.allowed.filter((c) => !isVolatile(c)) : r.allowed,
          maxRiskyPct: cap,
          expectedSafeYieldPct: Number(r.safeYield) || 0,
          expectedRiskyYieldPct: cap > 0 ? Number(r.riskyYield) || 0 : 0,
        }
      }),
    })
    setBusy(false)
    if (!res.ok) {
      setError(res.error)
      return void toast.error(res.error)
    }
    toast.success(t.ladderSaved)
    onClose()
    router.refresh()
  }

  const reset = async () => {
    setBusy(true)
    const res = await resetLadderAction({ id: bucketId })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.ladderResetDone)
    onClose()
    router.refresh()
  }

  const addRung = () =>
    setRows((rs) => {
      const last = rs[rs.length - 1]!
      return [...rs, { ...last, minMonths: String((Number(last.minMonths) || 0) + 6) }]
    })

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={t.ladderEditTitle}
      onSubmit={submit}
      busy={busy}
      submitLabel={t.save}
      cancelLabel={t.cancel}
      maxWidth="md"
      extraActions={
        <Button color="inherit" onClick={reset} disabled={busy}>
          {t.ladderReset}
        </Button>
      }
    >
      <Typography variant="body2" color="text.secondary">
        {t.ladderEditIntro}
      </Typography>
      {rows.map((r, i) => {
        const locked = i === 0
        const cap = locked ? 0 : Number(r.maxRiskyPct) || 0
        const until = i < rows.length - 1 ? rows[i + 1]!.minMonths : null
        return (
          <Box key={i} sx={{ p: 2, borderRadius: 3, bgcolor: pastel.grey.bg }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 2.25 }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Typography variant="subtitle2">{t.ladderRung(i + 1)}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {until === null ? t.rungGt(Number(r.minMonths) || 0) : locked ? t.rungLt(Number(until) || 0) : t.rungBetween(Number(r.minMonths) || 0, Number(until) || 0)}
                </Typography>
              </Stack>
              {!locked && rows.length > 1 && (
                <IconButton size="small" aria-label={t.remove} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                  <DeleteOutlineOutlinedIcon fontSize="small" />
                </IconButton>
              )}
            </Stack>
            {locked && (
              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', mb: 2.25, color: pastel.sky.fg }}>
                <LockOutlinedIcon sx={{ fontSize: 16 }} />
                <Typography variant="caption">{t.ladderMinRungLocked}</Typography>
              </Stack>
            )}
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
              <NumberField
                label={t.ladderFrom}
                value={locked ? '0' : r.minMonths}
                onValueChange={(x) => patch(i, { minMonths: x.replace(/\D/g, '') })}
                disabled={locked}
                size="small"
                sx={{ flex: 1 }}
              />
              <NumberField label={t.ladderSafeYield} value={r.safeYield} onValueChange={(x) => patch(i, { safeYield: x })} unit="%" size="small" sx={{ flex: 1 }} />
              <NumberField
                label={t.ladderCap}
                value={locked ? '0' : r.maxRiskyPct}
                onValueChange={(x) => patch(i, { maxRiskyPct: x })}
                unit="%"
                disabled={locked}
                size="small"
                sx={{ flex: 1 }}
              />
              <NumberField
                label={t.ladderRiskyYield}
                value={cap > 0 ? r.riskyYield : '0'}
                onValueChange={(x) => patch(i, { riskyYield: x })}
                unit="%"
                disabled={cap <= 0}
                size="small"
                sx={{ flex: 1 }}
              />
            </Stack>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5, mb: 0.75 }}>
              {t.ladderClasses}
            </Typography>
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
              {SELECTABLE.map((c) => {
                const volatile = isVolatile(c)
                const disabled = volatile && cap <= 0
                const on = r.allowed.includes(c) && !disabled
                return (
                  <Chip
                    key={c}
                    size="small"
                    label={ASSET_CLASS_LABEL[locale][c]}
                    color={on ? (volatile ? 'warning' : 'primary') : 'default'}
                    variant={on ? 'filled' : 'outlined'}
                    disabled={disabled}
                    onClick={() => patch(i, { allowed: on ? r.allowed.filter((x) => x !== c) : [...r.allowed, c] })}
                  />
                )
              })}
            </Stack>
          </Box>
        )
      })}
      {rows.length < 6 && (
        <Button startIcon={<AddOutlinedIcon />} onClick={addRung} sx={{ alignSelf: 'flex-start' }}>
          {t.ladderAddRung}
        </Button>
      )}
      {error && (
        <Typography variant="body2" color="error">
          {error}
        </Typography>
      )}
    </FormDialog>
  )
}

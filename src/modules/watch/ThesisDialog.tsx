'use client'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { addDays, todayBkk } from '@/domain/dates'
import { THESIS_ROLES, type Currency, type ThesisRole } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { saveThesisAction } from '@/server/watch/actions'
import type { ThesisDetail } from '@/server/watch/thesis'
import { FormDialog } from '@/ui/FormDialog'
import { InstrumentPicker, type InstrumentOption } from '@/ui/InstrumentPicker'
import { NumberField } from '@/ui/NumberField'
import { watchMessages } from './messages'

export type ThesisTarget = { instrumentId: string; symbol: string; currency: Currency }

type Draft = { role: ThesisRole; reason: string; targetPrice: string; exitCondition: string; nextReviewDate: string }

const toDraft = (t: ThesisDetail | null): Draft => ({
  role: t?.role ?? 'CORE',
  reason: t?.reason ?? '',
  targetPrice: t?.targetPrice ? String(t.targetPrice) : '',
  exitCondition: t?.exitCondition ?? '',
  nextReviewDate: t?.nextReviewDate ?? addDays(todayBkk(), 90),
})

/**
 * WATCH-01: write / edit the short thesis (role, reason, target price, exit condition, next review).
 * Without `target` the user first picks the instrument.
 */
export function ThesisDialog({ open, onClose, target, thesis }: { open: boolean; onClose: () => void; target: ThesisTarget | null; thesis: ThesisDetail | null }) {
  const t = useT(watchMessages)
  const router = useRouter()
  const [picked, setPicked] = useState<InstrumentOption | null>(null)
  const [d, setD] = useState<Draft>(() => toDraft(thesis))
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((cur) => ({ ...cur, [k]: v }))
  const inst = target ?? (picked ? { instrumentId: picked.id, symbol: picked.symbol, currency: picked.currency } : null)

  const submit = async () => {
    if (!inst) return void toast.error(t.watchlist.pickFirst)
    setBusy(true)
    const res = await saveThesisAction({
      instrumentId: inst.instrumentId,
      role: d.role,
      reason: d.reason.trim() || null,
      targetPrice: d.targetPrice ? Number(d.targetPrice) : null,
      exitCondition: d.exitCondition.trim() || null,
      nextReviewDate: d.nextReviewDate || null,
    })
    setBusy(false)
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {})
      return void toast.error(res.error)
    }
    toast.success(t.saved)
    onClose()
    router.refresh()
  }

  const title = target ? (thesis ? t.thesis.editFor(target.symbol) : t.thesis.addFor(target.symbol)) : t.thesis.add
  return (
    <FormDialog open={open} onClose={onClose} title={title} onSubmit={submit} busy={busy} submitLabel={t.save} cancelLabel={t.cancel}>
      {!target && <InstrumentPicker value={picked} onChange={setPicked} label={t.thesis.instrument} autoFocus />}
      <TextField select label={t.thesis.role} value={d.role} onChange={(e) => set('role', e.target.value as ThesisRole)} fullWidth>
        {THESIS_ROLES.map((r) => (
          <MenuItem key={r} value={r}>
            {t.thesis.roles[r]}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        label={t.thesis.reason}
        placeholder={t.thesis.reasonPlaceholder}
        value={d.reason}
        onChange={(e) => set('reason', e.target.value)}
        error={!!errors.reason}
        helperText={errors.reason}
        multiline
        minRows={2}
        fullWidth
        autoFocus={!!target}
      />
      <TextField
        label={t.thesis.exitCondition}
        placeholder={t.thesis.exitPlaceholder}
        value={d.exitCondition}
        onChange={(e) => set('exitCondition', e.target.value)}
        multiline
        minRows={2}
        fullWidth
      />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
        <NumberField
          label={t.thesis.targetPrice}
          value={d.targetPrice}
          onValueChange={(v) => set('targetPrice', v)}
          unit={inst?.currency ?? ''}
          error={!!errors.targetPrice}
          helperText={errors.targetPrice}
          fullWidth
        />
        <TextField
          label={t.thesis.nextReview}
          type="date"
          value={d.nextReviewDate}
          onChange={(e) => set('nextReviewDate', e.target.value)}
          error={!!errors.nextReviewDate}
          helperText={errors.nextReviewDate}
          slotProps={{ inputLabel: { shrink: true } }}
          fullWidth
        />
      </Stack>
    </FormDialog>
  )
}

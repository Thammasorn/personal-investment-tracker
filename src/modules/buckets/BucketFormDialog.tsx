'use client'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Collapse from '@mui/material/Collapse'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { addYears, todayBkk, yearOf } from '@/domain/dates'
import { BUCKET_PURPOSES, type BucketPurpose, type BucketRecurrence } from '@/domain/enums'
import { contributionDates } from '@/domain/sinking'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { createBucketAction, updateBucketAction } from '@/server/buckets/actions'
import type { BucketSummary } from '@/server/buckets/types'
import { pastel } from '@/theme/tokens'
import { FormDialog, NumberField } from '@/ui'
import { baht0, defaultIcon } from './helpers'
import { bucketMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

const ICONS = ['🌿', '🛡️', '🪣', '🏥', '🚗', '🏠', '🎓', '✈️', '🎁', '💼', '🧾', '💍']

export type BucketFormValues = {
  id?: string
  name: string
  icon: string
  purpose: BucketPurpose
  targetAmount: string
  dueDate: string
  recurrence: BucketRecurrence
  monthlyContribution: string
  contributionDay: string
  accountName: string
  openingBalance: string
  startDate: string
  baselineRatePct: string
  linkedGoalId: string
  linkedTaxYear: string
}

export function bucketFormDefaults(today: string): BucketFormValues {
  return {
    name: '',
    icon: '',
    purpose: 'OTHER',
    targetAmount: '',
    dueDate: addYears(today, 1),
    recurrence: 'YEARLY',
    monthlyContribution: '',
    contributionDay: '25',
    accountName: '',
    openingBalance: '',
    startDate: today,
    baselineRatePct: '0.25',
    linkedGoalId: '',
    linkedTaxYear: '',
  }
}

export function bucketFormFrom(b: BucketSummary, extra: { startDate: string; baselineRatePct: number }): BucketFormValues {
  return {
    id: b.id,
    name: b.name,
    icon: b.icon ?? '',
    purpose: b.purpose,
    targetAmount: String(b.targetAmount),
    dueDate: b.dueDate,
    recurrence: b.recurrence,
    monthlyContribution: b.monthlyContribution ? String(b.monthlyContribution) : '',
    contributionDay: String(b.contributionDay),
    accountName: b.accountName ?? '',
    openingBalance: '',
    startDate: extra.startDate,
    baselineRatePct: String(extra.baselineRatePct),
    linkedGoalId: b.linkedGoalId ?? '',
    linkedTaxYear: b.linkedTaxYear ? String(b.linkedTaxYear) : '',
  }
}

/** SINK-01 create / edit dialog. Creating also creates the bucket's portfolio and default ladder. */
export function BucketFormDialog({
  open,
  onClose,
  initial,
  goalOptions = [],
}: {
  open: boolean
  onClose: () => void
  initial: BucketFormValues
  goalOptions?: { id: string; name: string; icon: string | null }[]
}) {
  const t = useT(bucketMessages)
  const router = useRouter()
  const editing = !!initial.id
  const [v, setV] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [more, setMore] = useState(editing)
  const set = <K extends keyof BucketFormValues>(k: K, value: BucketFormValues[K]) => setV((s) => ({ ...s, [k]: value }))
  const today = todayBkk()

  // live sanity check: do the transfers add up to the target? (SINK-02 in miniature)
  const preview = useMemo(() => {
    const monthly = Number(v.monthlyContribution) || 0
    const target = Number(v.targetAmount) || 0
    const day = Number(v.contributionDay) || 25
    if (!monthly || !target || !v.dueDate || editing) return null
    const start = v.startDate || today
    const n = contributionDates(start, v.dueDate, day).filter((d) => d >= today).length
    const total = n * monthly + (Number(v.openingBalance) || 0)
    return { n, total, gap: target - total }
  }, [v, editing, today])

  const submit = async () => {
    setBusy(true)
    setErrors({})
    const common = {
      name: v.name,
      icon: v.icon || null,
      purpose: v.purpose,
      targetAmount: Number(v.targetAmount),
      dueDate: v.dueDate,
      recurrence: v.recurrence,
      monthlyContribution: Number(v.monthlyContribution) || 0,
      contributionDay: Number(v.contributionDay) || 25,
      accountName: v.accountName || null,
      startDate: v.startDate || null,
      baselineRatePct: Number(v.baselineRatePct) || 0,
      linkedGoalId: v.linkedGoalId || null,
      linkedTaxYear: v.linkedTaxYear ? Number(v.linkedTaxYear) : null,
    }
    const res = editing
      ? await updateBucketAction({ id: initial.id!, ...common })
      : await createBucketAction({ ...common, openingBalance: Number(v.openingBalance) || undefined })
    setBusy(false)
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {})
      toast.error(res.error)
      return
    }
    toast.success(editing ? t.saved : t.created)
    onClose()
    if (editing) router.refresh()
    else router.push(routes.bucket(res.data.id))
  }

  const thisYear = yearOf(today)
  return (
    <FormDialog open={open} onClose={onClose} title={editing ? t.editTitle : t.createTitle} onSubmit={submit} busy={busy} submitLabel={t.save} cancelLabel={t.cancel}>
      <TextField
        label={t.fName}
        placeholder={t.fNamePlaceholder}
        value={v.name}
        onChange={(e) => set('name', e.target.value)}
        error={!!errors.name}
        helperText={errors.name}
        required
        autoFocus={!editing}
        fullWidth
      />
      <Box>
        <Typography variant="caption" color="text.secondary">
          {t.fIcon}
        </Typography>
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, mt: 0.5 }}>
          {ICONS.map((i) => {
            const selected = (v.icon || defaultIcon(v.purpose)) === i
            return (
              <Box
                key={i}
                component="button"
                type="button"
                aria-label={i}
                aria-pressed={selected}
                onClick={() => set('icon', i)}
                sx={{
                  width: 40,
                  height: 40,
                  fontSize: 20,
                  borderRadius: 3,
                  cursor: 'pointer',
                  border: '2px solid',
                  borderColor: selected ? pastel.accent.main : 'transparent',
                  bgcolor: selected ? pastel.accent.bg : pastel.grey.bg,
                  color: selected ? pastel.accent.fg : 'text.primary',
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <Glyph icon={i} />
              </Box>
            )
          })}
        </Stack>
      </Box>
      <TextField select label={t.fPurpose} value={v.purpose} onChange={(e) => set('purpose', e.target.value as BucketPurpose)} fullWidth>
        {BUCKET_PURPOSES.map((p) => (
          <MenuItem key={p} value={p}>
            {t[`purpose${p}`]}
          </MenuItem>
        ))}
      </TextField>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
        <NumberField
          label={t.fTarget}
          value={v.targetAmount}
          onValueChange={(x) => set('targetAmount', x)}
          unit="฿"
          error={!!errors.targetAmount}
          helperText={errors.targetAmount}
          required
          fullWidth
        />
        <TextField
          label={t.fDue}
          type="date"
          value={v.dueDate}
          onChange={(e) => set('dueDate', e.target.value)}
          error={!!errors.dueDate}
          helperText={errors.dueDate}
          slotProps={{ inputLabel: { shrink: true } }}
          required
          fullWidth
        />
      </Stack>
      <ToggleButtonGroup exclusive fullWidth size="small" color="primary" value={v.recurrence} onChange={(_, x: BucketRecurrence | null) => x && set('recurrence', x)}>
        <ToggleButton value="YEARLY">{t.yearly}</ToggleButton>
        <ToggleButton value="NONE">{t.oneOff}</ToggleButton>
      </ToggleButtonGroup>
      <Stack direction="row" spacing={2}>
        <NumberField
          label={t.fMonthly}
          value={v.monthlyContribution}
          onValueChange={(x) => set('monthlyContribution', x)}
          unit="฿"
          error={!!errors.monthlyContribution}
          helperText={errors.monthlyContribution}
          sx={{ flex: 2 }}
        />
        <NumberField
          label={t.fDay}
          value={v.contributionDay}
          onValueChange={(x) => set('contributionDay', x.replace(/\D/g, '').slice(0, 2))}
          error={!!errors.contributionDay}
          helperText={errors.contributionDay ?? t.fDayHelp}
          sx={{ flex: 1 }}
        />
      </Stack>
      <TextField label={t.fAccount} placeholder={t.fAccountPlaceholder} value={v.accountName} onChange={(e) => set('accountName', e.target.value)} fullWidth />
      {!editing && (
        <NumberField label={t.fOpening} value={v.openingBalance} onValueChange={(x) => set('openingBalance', x)} unit="฿" helperText={t.fOpeningHelp} fullWidth />
      )}
      {preview && (
        <Box sx={{ p: 1.5, borderRadius: 3, bgcolor: preview.gap > 0.5 ? pastel.butter.bg : pastel.mint.bg, color: preview.gap > 0.5 ? pastel.butter.fg : pastel.mint.fg }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {t.planPreview(preview.n, baht0(preview.total))}
          </Typography>
          <Typography variant="caption">{preview.gap > 0.5 ? t.planPreviewShort(baht0(preview.gap)) : t.planPreviewOk}</Typography>
        </Box>
      )}

      <Box>
        <Button size="small" color="inherit" onClick={() => setMore((m) => !m)} endIcon={<ExpandMoreOutlinedIcon sx={{ transform: more ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }} />}>
          {t.moreOptions}
        </Button>
        <Collapse in={more} unmountOnExit>
          <Stack spacing={3} sx={{ pt: 2.5 }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
              <TextField
                label={t.fStart}
                type="date"
                value={v.startDate}
                onChange={(e) => set('startDate', e.target.value)}
                error={!!errors.startDate}
                helperText={errors.startDate}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today } }}
                fullWidth
              />
              <NumberField
                label={t.fBaseline}
                value={v.baselineRatePct}
                onValueChange={(x) => set('baselineRatePct', x)}
                unit="%"
                error={!!errors.baselineRatePct}
                helperText={errors.baselineRatePct ?? t.fBaselineHelp}
                fullWidth
              />
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
              <TextField select label={t.fTaxYear} value={v.linkedTaxYear} onChange={(e) => set('linkedTaxYear', e.target.value)} fullWidth>
                <MenuItem value="">{t.none}</MenuItem>
                {[...new Set([thisYear - 1, thisYear, thisYear + 1, ...(v.linkedTaxYear ? [Number(v.linkedTaxYear)] : [])])].sort().map((y) => (
                  <MenuItem key={y} value={String(y)}>
                    {y}
                  </MenuItem>
                ))}
              </TextField>
              <TextField select label={t.fGoal} value={v.linkedGoalId} onChange={(e) => set('linkedGoalId', e.target.value)} fullWidth>
                <MenuItem value="">{t.none}</MenuItem>
                {goalOptions.map((g) => (
                  <MenuItem key={g.id} value={g.id}>
                    {g.icon ? `${g.icon} ` : ''}
                    {g.name}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
          </Stack>
        </Collapse>
      </Box>
    </FormDialog>
  )
}

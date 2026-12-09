'use client'
import Box from '@mui/material/Box'
import ButtonBase from '@mui/material/ButtonBase'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { addYears, todayBkk } from '@/domain/dates'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { createGoalAction, updateGoalAction } from '@/server/goals/actions'
import type { GoalSummary } from '@/server/goals/goals'
import { pastel } from '@/theme/tokens'
import { FormDialog } from '@/ui/FormDialog'
import { NumberField } from '@/ui/NumberField'
import { CATEGORY_ICON } from './GoalBits'
import { goalsMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

const CATEGORIES = ['RETIREMENT', 'HOME', 'EMERGENCY', 'EDUCATION', 'TRAVEL', 'OTHER']
const ICONS = ['🏝️', '🏠', '🛟', '🎓', '✈️', '🚗', '💍', '👶', '💼', '🎯']

type Draft = {
  name: string
  category: string
  icon: string
  targetAmount: string
  targetDate: string
  priority: number
  expectedReturnPct: string
  monthlyContribution: string
  note: string
}

const toDraft = (g?: GoalSummary): Draft => ({
  name: g?.name ?? '',
  category: g?.category ?? 'RETIREMENT',
  icon: g?.icon ?? '',
  targetAmount: g ? String(g.targetAmount) : '',
  targetDate: g?.targetDate ?? addYears(todayBkk(), 5),
  priority: g?.priority ?? 2,
  expectedReturnPct: g ? String(g.expectedReturnPct) : '5',
  monthlyContribution: g ? String(g.monthlyContribution) : '',
  note: g?.note ?? '',
})

/** GOAL-01: create / edit a goal. */
export function GoalFormDialog({ open, onClose, goal }: { open: boolean; onClose: () => void; goal?: GoalSummary }) {
  const t = useT(goalsMessages)
  const router = useRouter()
  const [d, setD] = useState<Draft>(() => toDraft(goal))
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((cur) => ({ ...cur, [k]: v }))

  const submit = async () => {
    setBusy(true)
    const input = {
      name: d.name,
      category: d.category,
      icon: d.icon || CATEGORY_ICON[d.category] || null,
      targetAmount: Number(d.targetAmount || 0),
      targetDate: d.targetDate,
      priority: d.priority,
      expectedReturnPct: Number(d.expectedReturnPct || 0),
      monthlyContribution: Number(d.monthlyContribution || 0),
      note: d.note || null,
    }
    const res = goal ? await updateGoalAction({ id: goal.id, ...input }) : await createGoalAction(input)
    setBusy(false)
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {})
      toast.error(res.error)
      return
    }
    toast.success(t.saved)
    setErrors({})
    onClose()
    if (!goal) {
      setD(toDraft())
      router.push(routes.goal(res.data.id))
    } else router.refresh()
  }

  return (
    <FormDialog open={open} onClose={onClose} title={goal ? t.editGoal : t.addGoal} onSubmit={submit} busy={busy}>
      <TextField
        label={t.form.name}
        placeholder={t.form.namePlaceholder}
        value={d.name}
        onChange={(e) => set('name', e.target.value)}
        error={!!errors.name}
        helperText={errors.name}
        autoFocus={!goal}
        required
        fullWidth
      />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
        <TextField select label={t.form.category} value={d.category} onChange={(e) => set('category', e.target.value)} fullWidth>
          {CATEGORIES.map((c) => (
            <MenuItem key={c} value={c}>
              {CATEGORY_ICON[c]} {t.category[c]}
            </MenuItem>
          ))}
        </TextField>
        <TextField select label={t.form.priority} value={d.priority} onChange={(e) => set('priority', Number(e.target.value))} fullWidth>
          {[1, 2, 3].map((p) => (
            <MenuItem key={p} value={p}>
              {t.priority[p]}
            </MenuItem>
          ))}
        </TextField>
      </Stack>
      <Box>
        <Typography variant="caption" color="text.secondary">
          {t.form.icon}
        </Typography>
        <Stack useFlexGap direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5, mt: 0.5 }}>
          {ICONS.map((i) => {
            const active = (d.icon || CATEGORY_ICON[d.category]) === i
            return (
              <ButtonBase
                key={i}
                onClick={() => set('icon', i)}
                aria-pressed={active}
                sx={{ width: 40, height: 40, borderRadius: 2, fontSize: 20, bgcolor: active ? pastel.accent.bg : 'transparent', border: '1px solid', borderColor: active ? pastel.accent.main : 'divider', color: active ? pastel.accent.fg : 'text.primary' }}
              >
                <Glyph icon={i} />
              </ButtonBase>
            )
          })}
        </Stack>
      </Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
        <NumberField
          label={t.form.targetAmount}
          value={d.targetAmount}
          onValueChange={(v) => set('targetAmount', v)}
          unit={t.form.baht}
          error={!!errors.targetAmount}
          helperText={errors.targetAmount}
          required
          fullWidth
        />
        <TextField
          label={t.form.targetDate}
          type="date"
          value={d.targetDate}
          onChange={(e) => set('targetDate', e.target.value)}
          error={!!errors.targetDate}
          helperText={errors.targetDate}
          slotProps={{ inputLabel: { shrink: true } }}
          required
          fullWidth
        />
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
        <NumberField label={t.form.monthly} value={d.monthlyContribution} onValueChange={(v) => set('monthlyContribution', v)} unit={t.form.baht} fullWidth />
        <NumberField
          label={t.form.expectedReturn}
          value={d.expectedReturnPct}
          onValueChange={(v) => set('expectedReturnPct', v)}
          unit="%"
          helperText={t.form.expectedReturnHelp}
          allowNegative
          fullWidth
        />
      </Stack>
      <TextField label={t.form.note} value={d.note} onChange={(e) => set('note', e.target.value)} multiline minRows={2} fullWidth />
    </FormDialog>
  )
}

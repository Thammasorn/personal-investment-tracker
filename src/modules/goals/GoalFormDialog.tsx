'use client'
import Box from '@mui/material/Box'
import Checkbox from '@mui/material/Checkbox'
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
import type { GoalSummary, LinkCandidate } from '@/server/goals/goals'
import { formatMoney, formatPct } from '@/lib/format'
import { PastelChip } from '@/ui/Chips'
import { DateField } from '@/ui/DateField'
import { FormDialog } from '@/ui/FormDialog'
import { NumberField } from '@/ui/NumberField'
import { CATEGORY_ICON } from './GoalBits'
import { IconPicker } from './IconPicker'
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
const keyOf = (c: Pick<LinkCandidate, 'kind' | 'id'>) => `${c.kind}:${c.id}`

/**
 * GOAL-01: create / edit a goal. When creating, the money for it (portfolios — the share no other
 * goal owns, GOAL-08 — and savings buckets) can be linked in the same step.
 */
export function GoalFormDialog({ open, onClose, goal, candidates = [] }: { open: boolean; onClose: () => void; goal?: GoalSummary; candidates?: LinkCandidate[] }) {
  const t = useT(goalsMessages)
  const router = useRouter()
  const [d, setD] = useState<Draft>(() => toDraft(goal))
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [links, setLinks] = useState<string[]>([])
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
    const res = goal
      ? await updateGoalAction({ id: goal.id, ...input })
      : await createGoalAction({
          ...input,
          links: links.map((k) => {
            const [kind, id] = k.split(':') as ['PORTFOLIO' | 'BUCKET', string]
            return { kind, id }
          }),
        })
    setBusy(false)
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {})
      toast.error(res.error)
      return
    }
    if (!goal && 'linkFailed' in res.data && Number(res.data.linkFailed) > 0) toast.warning(t.form.linkSomeFailed)
    else toast.success(t.saved)
    setErrors({})
    onClose()
    if (!goal) {
      setD(toDraft())
      setLinks([])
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
              <Glyph icon={CATEGORY_ICON[c]} sx={{ mr: 1 }} />
              {t.category[c]}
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
      <IconPicker label={t.form.icon} icons={ICONS} value={d.icon || CATEGORY_ICON[d.category] || ''} onChange={(i) => set('icon', i)} />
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
        <DateField
          label={t.form.targetDate}
          value={d.targetDate}
          onChange={(v) => set('targetDate', v)}
          error={!!errors.targetDate}
          helperText={errors.targetDate}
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
      {!goal && candidates.length > 0 && (
        <TextField
          select
          label={t.form.links}
          value={links}
          onChange={(e) => setLinks(typeof e.target.value === 'string' ? e.target.value.split(',') : (e.target.value as string[]))}
          helperText={t.form.linksHelp}
          fullWidth
          slotProps={{
            select: {
              multiple: true,
              renderValue: (sel) => (
                <Stack direction="row" useFlexGap spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
                  {(sel as string[]).map((k) => (
                    <PastelChip key={k} tone="grey">
                      {candidates.find((c) => keyOf(c) === k)?.name ?? ''}
                    </PastelChip>
                  ))}
                </Stack>
              ),
            },
          }}
        >
          {candidates.map((c) => {
            const k = keyOf(c)
            const full = c.kind === 'PORTFOLIO' && c.freePct <= 0
            return (
              <MenuItem key={k} value={k} disabled={full}>
                <Checkbox size="small" checked={links.includes(k)} sx={{ p: 0, mr: 1 }} />
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2">{c.name}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {c.kind === 'BUCKET' ? t.form.linkBucket : t.form.linkPortfolio}
                    {' · '}
                    {formatMoney(c.valueThb, { dp: 0 })}
                    {c.kind === 'PORTFOLIO' && c.freePct < 100 && ` · ${full ? t.form.linkFull : t.form.linkFree(formatPct(c.freePct, { dp: 0 }))}`}
                    {c.kind === 'BUCKET' && c.goalName && ` · ${t.form.linkMoves(c.goalName)}`}
                  </Typography>
                </Box>
              </MenuItem>
            )
          })}
        </TextField>
      )}
      <TextField label={t.form.note} value={d.note} onChange={(e) => set('note', e.target.value)} multiline minRows={2} fullWidth />
    </FormDialog>
  )
}

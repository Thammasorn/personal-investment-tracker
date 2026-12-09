'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import IconButton from '@mui/material/IconButton'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { addMonths, addYears, diffDays, diffMonths, type ISODate } from '@/domain/dates'
import { GOAL_EVENT_KINDS, eventTiming, type GoalEvent, type GoalEventKind } from '@/domain/goal-plan'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { deleteGoalEventAction, saveGoalEventAction } from '@/server/goals/actions'
import type { PastelName } from '@/theme/tokens'
import { EmptyState, PastelIcon, SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { useConfirm } from '@/ui/ConfirmDialog'
import { FormDialog } from '@/ui/FormDialog'
import { Glyph } from '@/ui/Glyph'
import { Money } from '@/ui/Money'
import { NumberField } from '@/ui/NumberField'
import { goalsMessages, type GoalsMessages } from './messages'

const KIND_META: Record<GoalEventKind, { icon: string; tone: PastelName }> = {
  DEBT_END: { icon: '🏠', tone: 'mint' },
  PURCHASE: { icon: '🚗', tone: 'peach' },
  WITHDRAW: { icon: '💸', tone: 'coral' },
  WINDFALL: { icon: '🎁', tone: 'butter' },
  ADJUST: { icon: '⚙️', tone: 'lavender' },
}

/** The form asks for plain positive numbers; the template of each kind decides what they mean. */
type Draft = {
  kind: GoalEventKind
  name: string
  date: ISODate
  /** one-off amount: down payment, withdrawal, windfall */
  lump: string
  /** monthly amount: freed-up money, instalment, change of contribution */
  monthly: string
  count: string
  less: boolean
}

const abs = (n: number) => (n === 0 ? '' : String(Math.abs(n)))

function toDraft(today: ISODate, e?: GoalEvent): Draft {
  if (!e) return { kind: 'DEBT_END', name: '', date: addYears(today, 1), lump: '', monthly: '', count: '', less: false }
  return { kind: e.kind, name: e.name, date: e.date, lump: abs(e.lumpSum), monthly: abs(e.monthly), count: e.monthlyCount ? String(e.monthlyCount) : '', less: e.monthly < 0 }
}

function toInput(d: Draft) {
  const lump = Number(d.lump || 0)
  const monthly = Number(d.monthly || 0)
  const count = d.count ? Number(d.count) : null
  const base = { name: d.name, kind: d.kind, date: d.date }
  switch (d.kind) {
    case 'DEBT_END':
      return { ...base, lumpSum: 0, monthly, monthlyFrom: null, monthlyCount: null }
    case 'PURCHASE':
      // the first instalment falls a month after the purchase
      return { ...base, lumpSum: -lump, monthly: -monthly, monthlyFrom: monthly > 0 ? addMonths(d.date, 1) : null, monthlyCount: monthly > 0 ? count : null }
    case 'WITHDRAW':
      return { ...base, lumpSum: -lump, monthly: 0, monthlyFrom: null, monthlyCount: null }
    case 'WINDFALL':
      return { ...base, lumpSum: lump, monthly: 0, monthlyFrom: null, monthlyCount: null }
    case 'ADJUST':
      return { ...base, lumpSum: 0, monthly: d.less ? -monthly : monthly, monthlyFrom: null, monthlyCount: count }
  }
}

function EventDialog({ goalId, event, today, open, onClose }: { goalId: string; event?: GoalEvent; today: ISODate; open: boolean; onClose: () => void }) {
  const t = useT(goalsMessages)
  const f = t.events.form
  const router = useRouter()
  const [d, setD] = useState<Draft>(() => toDraft(today, event))
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((cur) => ({ ...cur, [k]: v }))
  const lumpOnly = d.kind === 'WITHDRAW' || d.kind === 'WINDFALL'

  const submit = async () => {
    const input = toInput(d)
    const missing: Record<string, string> = {}
    if (input.lumpSum === 0 && input.monthly === 0) missing[lumpOnly || d.kind === 'PURCHASE' ? 'lump' : 'monthly'] = f.needAmount
    if (d.kind === 'PURCHASE' && input.monthly !== 0 && !input.monthlyCount) missing.count = f.needAmount
    if (Object.keys(missing).length) return void setErrors(missing)
    setBusy(true)
    const res = await saveGoalEventAction({ goalId, id: event?.id, ...input })
    setBusy(false)
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {})
      toast.error(res.error)
      return
    }
    toast.success(t.saved)
    setErrors({})
    onClose()
    router.refresh()
  }

  return (
    <FormDialog open={open} onClose={onClose} title={event ? t.events.edit : t.events.add} onSubmit={submit} busy={busy}>
      <Box>
        <Typography variant="caption" color="text.secondary">
          {f.kind}
        </Typography>
        <Stack useFlexGap direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75, mt: 0.5 }}>
          {GOAL_EVENT_KINDS.map((k) => (
            <Chip
              key={k}
              icon={<Glyph icon={KIND_META[k].icon} />}
              label={t.events.kind[k]}
              color={d.kind === k ? 'primary' : 'default'}
              variant={d.kind === k ? 'filled' : 'outlined'}
              onClick={() => set('kind', k)}
              aria-pressed={d.kind === k}
              sx={{ '& .MuiChip-icon': { ml: 1.25, fontSize: 18 } }}
              data-testid={`event-kind-${k}`}
            />
          ))}
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          {t.events.kindHelp[d.kind]}
        </Typography>
      </Box>
      <TextField
        label={f.name}
        placeholder={t.events.namePlaceholder[d.kind]}
        value={d.name}
        onChange={(e) => set('name', e.target.value)}
        error={!!errors.name}
        helperText={errors.name}
        slotProps={{ inputLabel: { shrink: true } }}
        required
        fullWidth
      />
      <TextField
        label={f.date[d.kind]}
        type="date"
        value={d.date}
        onChange={(e) => set('date', e.target.value)}
        error={!!errors.date}
        helperText={errors.date}
        slotProps={{ inputLabel: { shrink: true } }}
        required
        fullWidth
      />
      {(lumpOnly || d.kind === 'PURCHASE') && (
        <NumberField
          label={d.kind === 'PURCHASE' ? f.down : f.amount}
          value={d.lump}
          onValueChange={(v) => set('lump', v)}
          unit={t.form.baht}
          error={!!errors.lump || !!errors.amount}
          helperText={errors.lump ?? errors.amount}
          fullWidth
        />
      )}
      {d.kind === 'ADJUST' && (
        <ToggleButtonGroup exclusive fullWidth size="small" color="primary" value={d.less ? 'less' : 'more'} onChange={(_, x: 'more' | 'less' | null) => x && set('less', x === 'less')}>
          <ToggleButton value="more">{f.more}</ToggleButton>
          <ToggleButton value="less">{f.less}</ToggleButton>
        </ToggleButtonGroup>
      )}
      {!lumpOnly && (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
          <NumberField
            label={d.kind === 'DEBT_END' ? f.freed : d.kind === 'PURCHASE' ? f.instalment : f.change}
            value={d.monthly}
            onValueChange={(v) => set('monthly', v)}
            unit={t.form.baht}
            error={!!errors.monthly || (d.kind !== 'PURCHASE' && !!errors.amount)}
            helperText={errors.monthly ?? (d.kind !== 'PURCHASE' ? errors.amount : undefined)}
            fullWidth
          />
          {d.kind !== 'DEBT_END' && (
            <NumberField
              label={d.kind === 'PURCHASE' ? f.count : f.months}
              value={d.count}
              onValueChange={(v) => set('count', v.replace(/\..*$/, ''))}
              unit={d.kind === 'PURCHASE' ? f.unitTimes : f.unitMonths}
              error={!!errors.count || !!errors.monthlyCount}
              helperText={errors.count ?? errors.monthlyCount ?? (d.kind === 'PURCHASE' ? f.countHelp : f.monthsHelp)}
              fullWidth
            />
          )}
        </Stack>
      )}
    </FormDialog>
  )
}

/** "ดาวน์ 250,000 · ผ่อนเดือนละ 12,000 · 60 งวด (ถึง ธ.ค. 2033)" */
function describe(e: GoalEvent, end: ISODate | null, t: GoalsMessages, locale: 'th' | 'en'): ReactNode[] {
  const l = t.events.line
  const parts: ReactNode[] = []
  if (e.lumpSum !== 0)
    parts.push(
      <span key="lump">
        {e.lumpSum > 0 ? l.in : e.kind === 'PURCHASE' ? l.down : l.out} <Money value={Math.abs(e.lumpSum)} dp={0} />
      </span>,
    )
  if (e.monthly !== 0) {
    parts.push(
      <span key="monthly">
        {e.kind === 'PURCHASE' ? l.instalment : e.monthly > 0 ? l.more : l.less} <Money value={Math.abs(e.monthly)} dp={0} />
      </span>,
    )
    parts.push(<span key="run">{e.monthlyCount && end ? `${l.times(e.monthlyCount)} (${l.until(formatDate(end, locale, 'monthYear'))})` : l.forever}</span>)
  }
  return parts
}

/** GOAL-07: the dated events of the goal's plan — add, edit, delete. */
export function GoalEventsCard({ goalId, events, today, targetDate }: { goalId: string; events: GoalEvent[]; today: ISODate; targetDate: ISODate }) {
  const t = useT(goalsMessages)
  const locale = useLocale()
  const router = useRouter()
  const confirm = useConfirm()
  // `n` remounts the dialog with a fresh draft every time it opens
  const [dialog, setDialog] = useState<{ event?: GoalEvent; n: number; open: boolean }>({ n: 0, open: false })
  const [busy, setBusy] = useState<string | null>(null)
  const open = (event?: GoalEvent) => setDialog((cur) => ({ event, n: cur.n + 1, open: true }))

  const remove = async (e: GoalEvent) => {
    if (!(await confirm({ title: t.events.deleteConfirm(e.name), confirmLabel: t.events.delete, destructive: true }))) return
    setBusy(e.id)
    const res = await deleteGoalEventAction({ goalId, id: e.id })
    setBusy(null)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.deleted)
    router.refresh()
  }

  const rows = events.map((e) => ({ e, timing: eventTiming(e, today) })).sort((a, b) => (a.timing.start < b.timing.start ? -1 : a.timing.start > b.timing.start ? 1 : 0))
  const addButton = (variant: 'outlined' | 'contained') => (
    <Button size="small" variant={variant} startIcon={<AddOutlinedIcon />} onClick={() => open()} data-testid="add-goal-event">
      {t.events.add}
    </Button>
  )

  return (
    <SectionCard id="events" title={t.events.title} subtitle={t.events.subtitle} action={rows.length ? addButton('outlined') : undefined} sx={{ height: '100%' }}>
      {rows.length === 0 ? (
        <EmptyState compact icon="🗓️" title={t.events.emptyTitle} description={t.events.emptyBody} action={addButton('contained')} />
      ) : (
        <Stack spacing={1.5}>
          {rows.map(({ e, timing }) => {
            const after = timing.start > targetDate
            const faded = after || timing.status === 'PAST'
            const days = diffDays(today, timing.start)
            const status = after
              ? t.events.status.after
              : timing.status === 'PAST'
                ? t.events.status.past
                : timing.status === 'ACTIVE'
                  ? timing.left
                    ? t.events.status.left(timing.left)
                    : t.events.status.active
                  : days < 60
                    ? t.events.status.inDays(days)
                    : t.monthsLeft(diffMonths(today, timing.start))
            return (
              <Stack key={e.id} direction="row" spacing={1.5} sx={{ alignItems: 'flex-start', opacity: faded ? 0.6 : 1 }} data-testid="goal-event">
                <PastelIcon tone={faded ? 'grey' : KIND_META[e.kind].tone} size={36}>
                  {KIND_META[e.kind].icon}
                </PastelIcon>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Stack useFlexGap direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.25 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {e.name}
                    </Typography>
                    <PastelChip tone={faded ? 'grey' : timing.status === 'ACTIVE' ? 'mint' : 'sky'}>{status}</PastelChip>
                  </Stack>
                  <Typography variant="caption" color="text.secondary" component="div">
                    {formatDate(timing.start, locale)} · {t.events.kind[e.kind]}
                  </Typography>
                  <Stack useFlexGap direction="row" sx={{ flexWrap: 'wrap', columnGap: 1, typography: 'body2', mt: 0.25 }}>
                    {describe(e, timing.end, t, locale).map((part, i) => (
                      <Box component="span" key={i} sx={{ '&:not(:last-of-type)::after': { content: '"·"', ml: 1, color: 'text.secondary' } }}>
                        {part}
                      </Box>
                    ))}
                  </Stack>
                </Box>
                <Stack direction="row" sx={{ flexShrink: 0 }}>
                  <Tooltip title={t.events.edit}>
                    <IconButton size="small" aria-label={`${t.events.edit} ${e.name}`} onClick={() => open(e)}>
                      <EditOutlinedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title={t.events.delete}>
                    <IconButton size="small" aria-label={`${t.events.delete} ${e.name}`} disabled={busy === e.id} onClick={() => void remove(e)}>
                      <DeleteOutlineOutlinedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Stack>
              </Stack>
            )
          })}
        </Stack>
      )}
      <EventDialog key={dialog.n} goalId={goalId} event={dialog.event} today={today} open={dialog.open} onClose={() => setDialog((cur) => ({ ...cur, open: false }))} />
    </SectionCard>
  )
}

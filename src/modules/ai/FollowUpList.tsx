'use client'
/** AI-15: follow-ups Claude scheduled for itself (or the user added) — list, add, cancel. */
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import FormControlLabel from '@mui/material/FormControlLabel'
import IconButton from '@mui/material/IconButton'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { addDays, todayBkk } from '@/domain/dates'
import type { FollowUpStatus } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import { addFollowUpAction, cancelFollowUpAction } from '@/server/ai/actions'
import type { FollowUpView } from '@/server/ai/followups'
import { EmptyState, FormDialog, PastelChip, useConfirm } from '@/ui'
import type { PastelName } from '@/theme/tokens'
import { researchMessages } from './research-messages'

const STATUS_TONE: Record<FollowUpStatus, PastelName> = { OPEN: 'butter', DONE: 'mint', CANCELLED: 'grey', EXPIRED: 'grey' }

export function AddFollowUpButton({ instrumentId, variant = 'text' }: { instrumentId: string | null; variant?: 'text' | 'outlined' }) {
  const t = useT(researchMessages)
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [task, setTask] = useState('')
  const [date, setDate] = useState(addDays(todayBkk(), 7))
  const [deep, setDeep] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    setBusy(true)
    const res = await addFollowUpAction({ instrumentId, dueDate: date, task, checkDepth: deep ? 'FULL' : 'NEWS' })
    setBusy(false)
    if (!res.ok) {
      setError(res.error)
      return
    }
    toast.success(t.followUpAdded)
    setOpen(false)
    setTask('')
    setError(null)
    router.refresh()
  }

  return (
    <>
      <Button size="small" variant={variant} startIcon={<AddOutlinedIcon />} onClick={() => setOpen(true)}>
        {t.followUpAdd}
      </Button>
      <FormDialog open={open} onClose={() => setOpen(false)} title={t.followUpAddTitle} onSubmit={submit} busy={busy} disabled={task.trim().length < 3}>
        <TextField
          label={t.followUpTask}
          value={task}
          onChange={(e) => setTask(e.target.value)}
          helperText={error ?? t.followUpTaskHint}
          error={!!error}
          multiline
          minRows={2}
          fullWidth
          autoFocus
        />
        <TextField
          label={t.followUpDate}
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: todayBkk() } }}
          fullWidth
        />
        <Box>
          <FormControlLabel control={<Checkbox checked={deep} onChange={(e) => setDeep(e.target.checked)} />} label={t.followUpDeep} />
          <Typography variant="caption" color="text.secondary" component="div" sx={{ ml: 4 }}>
            {t.followUpDeepHint}
          </Typography>
        </Box>
      </FormDialog>
    </>
  )
}

export function FollowUpList({ items, showSymbol, emptyCompact = true }: { items: FollowUpView[]; showSymbol?: boolean; emptyCompact?: boolean }) {
  const t = useT(researchMessages)
  const locale = useLocale()
  const router = useRouter()
  const confirm = useConfirm()
  const today = todayBkk()

  const cancel = async (f: FollowUpView) => {
    if (!(await confirm({ title: t.followUpCancelTitle, message: t.followUpCancelBody, confirmLabel: t.followUpCancel, destructive: true }))) return
    const res = await cancelFollowUpAction({ id: f.id, instrumentId: f.instrumentId })
    if (!res.ok) toast.error(res.error)
    else {
      toast.success(t.followUpCancelled)
      router.refresh()
    }
  }

  if (items.length === 0) return <EmptyState compact={emptyCompact} icon="🗓️" title={t.followUpsEmpty} />

  return (
    <Stack divider={<Box sx={{ borderTop: 1, borderColor: 'divider' }} />}>
      {items.map((f) => {
        const due = f.status === 'OPEN' && f.dueDate <= today
        return (
          <Stack key={f.id} direction="row" spacing={1.5} sx={{ py: 1.25, alignItems: 'flex-start' }} data-testid="follow-up-row">
            <Box
              className="tnum"
              sx={{ width: 64, flexShrink: 0, fontSize: '0.78rem', fontWeight: 600, color: due ? 'warning.main' : 'text.secondary', pt: 0.25 }}
            >
              {formatDate(f.dueDate, locale, 'dayMonth')}
            </Box>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 0.75, rowGap: 0.5, alignItems: 'center', mb: 0.25 }}>
                {showSymbol &&
                  (f.instrumentId && f.symbol ? (
                    <Link href={routes.instrument(f.instrumentId)} style={{ color: 'inherit', fontWeight: 700, fontSize: '0.85rem' }}>
                      {f.symbol}
                    </Link>
                  ) : (
                    <PastelChip tone="accent">{t.followUpGeneral}</PastelChip>
                  ))}
                {due ? <PastelChip tone="coral">{t.followUpDue}</PastelChip> : <PastelChip tone={STATUS_TONE[f.status]}>{t.followUpStatus[f.status]}</PastelChip>}
                {f.checkDepth === 'FULL' && <PastelChip tone="lilac">{t.depth.FULL}</PastelChip>}
                <Typography variant="caption" color="text.secondary">
                  {f.createdBy === 'USER' ? t.followUpByUser : t.followUpByAi}
                </Typography>
              </Stack>
              <Typography variant="body2" sx={{ fontWeight: 500 }}>
                {f.task}
              </Typography>
              {f.reason && (
                <Typography variant="caption" color="text.secondary" component="div">
                  {f.reason}
                </Typography>
              )}
              {f.result && (
                <Typography variant="caption" component="div" sx={{ mt: 0.25 }}>
                  <b>{t.followUpResult}:</b> {f.result}
                </Typography>
              )}
            </Box>
            {f.status === 'OPEN' && (
              <Tooltip title={t.followUpCancel}>
                <IconButton size="small" aria-label={t.followUpCancel} onClick={() => void cancel(f)}>
                  <CloseOutlinedIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
          </Stack>
        )
      })}
    </Stack>
  )
}

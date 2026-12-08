'use client'
import TextField from '@mui/material/TextField'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { followInstrumentAction } from '@/server/watch/actions'
import { FormDialog } from '@/ui/FormDialog'
import { InstrumentPicker, type InstrumentOption } from '@/ui/InstrumentPicker'
import { watchMessages } from './messages'

/** "ติดตามหุ้น": pick an instrument (or edit the note of a followed one) + a one-line reason. */
export function FollowDialog({
  target,
  note: initialNote = null,
  editing = false,
  onClose,
}: {
  /** fixed instrument (edit note / follow from the instrument page); null = pick one */
  target: { instrumentId: string; symbol: string } | null
  note?: string | null
  /** editing the note of a followed instrument (vs following a new one) */
  editing?: boolean
  onClose: () => void
}) {
  const t = useT(watchMessages)
  const router = useRouter()
  const [picked, setPicked] = useState<InstrumentOption | null>(null)
  const [note, setNote] = useState(initialNote ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    const inst = target ?? (picked ? { instrumentId: picked.id, symbol: picked.symbol } : null)
    if (!inst) return void setError(t.follow.pickFirst)
    setBusy(true)
    const res = await followInstrumentAction({ instrumentId: inst.instrumentId, note: note.trim() || null })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(editing ? t.saved : t.follow.followed(inst.symbol))
    onClose()
    router.refresh()
  }

  return (
    <FormDialog
      open
      onClose={onClose}
      title={editing && target ? t.follow.editTitle(target.symbol) : t.follow.addTitle}
      onSubmit={submit}
      busy={busy}
      submitLabel={editing ? t.save : t.follow.follow}
      cancelLabel={t.cancel}
    >
      {!target && (
        <InstrumentPicker
          value={picked}
          onChange={(v) => {
            setPicked(v)
            setError(null)
          }}
          label={t.follow.pick}
          error={!!error}
          helperText={error ?? undefined}
          autoFocus
        />
      )}
      <TextField
        label={t.follow.note}
        placeholder={t.follow.notePlaceholder}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        fullWidth
        multiline
        minRows={2}
        slotProps={{ htmlInput: { maxLength: 300 } }}
        autoFocus={!!target}
      />
    </FormDialog>
  )
}

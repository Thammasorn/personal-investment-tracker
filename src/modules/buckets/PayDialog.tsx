'use client'
import Box from '@mui/material/Box'
import Checkbox from '@mui/material/Checkbox'
import FormControlLabel from '@mui/material/FormControlLabel'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { todayBkk } from '@/domain/dates'
import { rollCycle } from '@/domain/sinking'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import { payBucketAction } from '@/server/buckets/actions'
import type { BucketSummary } from '@/server/buckets/types'
import { pastel } from '@/theme/tokens'
import { FormDialog, NumberField } from '@/ui'
import { baht0 } from './helpers'
import { bucketMessages } from './messages'

/** "จ่ายแล้ว": WITHDRAW from the bucket and, for YEARLY buckets, roll the cycle to next year. */
export function PayDialog({ open, onClose, bucket }: { open: boolean; onClose: () => void; bucket: BucketSummary }) {
  const t = useT(bucketMessages)
  const locale = useLocale()
  const router = useRouter()
  const today = todayBkk()
  const [amount, setAmount] = useState(String(Math.min(bucket.targetAmount, Math.floor(bucket.idleCash * 100) / 100) || ''))
  const [date, setDate] = useState(today)
  const [note, setNote] = useState('')
  const [close, setClose] = useState(true)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const next = rollCycle({ dueDate: bucket.dueDate, recurrence: bucket.recurrence, paidDate: date || today, policies: [], linkedTaxYear: null })

  const submit = async () => {
    setBusy(true)
    setErrors({})
    const res = await payBucketAction({ id: bucket.id, amount: Number(amount), date, note: note || null, closeCycle: close })
    setBusy(false)
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {})
      return void toast.error(res.error)
    }
    toast.success(res.data.next ? t.payDoneRolled(formatDate(res.data.next.dueDate, locale)) : res.data.archived ? t.payDoneArchived : t.payDone)
    onClose()
    if (res.data.archived) router.push(routes.buckets())
    else router.refresh()
  }

  return (
    <FormDialog open={open} onClose={onClose} title={t.payTitle} onSubmit={submit} busy={busy} submitLabel={t.paySubmit} cancelLabel={t.cancel} maxWidth="xs">
      <Typography variant="body2" color="text.secondary">
        {t.payIntro}
      </Typography>
      <Box sx={{ p: 1.5, borderRadius: 3, bgcolor: pastel.grey.bg }} data-private>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {t.payCash(baht0(bucket.idleCash))}
        </Typography>
        {bucket.earning >= 1 && (
          <Typography variant="caption" color="text.secondary">
            {t.payNeedSell(baht0(bucket.earning))}
          </Typography>
        )}
      </Box>
      <NumberField label={t.payAmount} value={amount} onValueChange={setAmount} unit="฿" error={!!errors.amount} helperText={errors.amount} autoFocus required fullWidth />
      <TextField
        label={t.payDate}
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        error={!!errors.date}
        helperText={errors.date}
        slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today } }}
        required
        fullWidth
      />
      <TextField label={t.payNote} value={note} onChange={(e) => setNote(e.target.value)} fullWidth />
      <FormControlLabel
        control={<Checkbox checked={close} onChange={(e) => setClose(e.target.checked)} />}
        label={<Typography variant="body2">{next ? t.payCloseYearly(formatDate(next.dueDate, locale)) : t.payCloseOnce}</Typography>}
      />
      {!close && (
        <Typography variant="caption" color="text.secondary">
          {t.payKeepOpen}
        </Typography>
      )}
    </FormDialog>
  )
}

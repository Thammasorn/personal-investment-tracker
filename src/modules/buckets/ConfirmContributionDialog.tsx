'use client'
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { todayBkk } from '@/domain/dates'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { confirmContributionAction } from '@/server/buckets/actions'
import type { BucketSummary, PlanView } from '@/server/buckets/types'
import { pastel } from '@/theme/tokens'
import { FormDialog, Money, NumberField } from '@/ui'
import { bucketMessages } from './messages'
import { PlanBody } from './PlanCard'

/**
 * Flow B: "เงินเข้าแล้วหรือยัง?" → confirm → DEPOSIT → the placement suggestion for that amount.
 * The user then acts at the bank / broker and records the purchase with the normal form.
 */
export function ConfirmContributionDialog({ open, onClose, bucket }: { open: boolean; onClose: () => void; bucket: BucketSummary }) {
  const t = useT(bucketMessages)
  const router = useRouter()
  const today = todayBkk()
  const [amount, setAmount] = useState(bucket.monthlyContribution ? String(bucket.monthlyContribution) : '')
  const [date, setDate] = useState(bucket.nextContributionDate && bucket.nextContributionDate <= today ? bucket.nextContributionDate : today)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [done, setDone] = useState<{ plan: PlanView; balance: number } | null>(null)

  const submit = async () => {
    setBusy(true)
    setErrors({})
    const res = await confirmContributionAction({ id: bucket.id, amount: Number(amount), date })
    setBusy(false)
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {})
      return void toast.error(res.error)
    }
    setDone({ plan: res.data.plan, balance: res.data.summary.balance })
    router.refresh()
  }

  if (done) {
    return (
      <FormDialog open={open} onClose={onClose} title={t.confirmDoneTitle} hideActions maxWidth="sm">
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', p: 1.5, borderRadius: 3, bgcolor: pastel.mint.bg }}>
          <CheckCircleOutlinedIcon sx={{ color: pastel.mint.main, fontSize: 32 }} />
          <Box>
            <Typography variant="body2" color="text.secondary">
              {t.confirmDoneBalance}
            </Typography>
            <Money value={done.balance} dp={0} component="div" sx={{ fontWeight: 700, fontSize: '1.25rem' }} />
          </Box>
        </Stack>
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1 }} component="div">
            {t.planTitle} · <Money value={done.plan.amount} dp={0} />
          </Typography>
          <PlanBody plan={done.plan} />
        </Box>
        <Typography variant="body2" color="text.secondary">
          {t.confirmNext}
        </Typography>
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', pb: 1 }}>
          <Button color="inherit" onClick={onClose}>
            {t.confirmLater}
          </Button>
          {bucket.portfolioId && done.plan.mode !== 'HOLD_CASH' && (
            <Button variant="contained" component={Link} href={routes.transactions({ portfolioId: bucket.portfolioId })}>
              {t.confirmRecordBuy}
            </Button>
          )}
        </Stack>
      </FormDialog>
    )
  }

  return (
    <FormDialog open={open} onClose={onClose} title={t.confirmTitle} onSubmit={submit} busy={busy} submitLabel={t.confirmSubmit} cancelLabel={t.cancel} maxWidth="xs">
      <Typography variant="body2" color="text.secondary">
        {t.confirmIntro(bucket.name)}
      </Typography>
      <NumberField label={t.confirmAmount} value={amount} onValueChange={setAmount} unit="฿" error={!!errors.amount} helperText={errors.amount} autoFocus required fullWidth />
      <TextField
        label={t.confirmDate}
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        error={!!errors.date}
        helperText={errors.date}
        slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today } }}
        required
        fullWidth
      />
    </FormDialog>
  )
}

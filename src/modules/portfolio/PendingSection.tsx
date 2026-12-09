'use client'
import CheckOutlinedIcon from '@mui/icons-material/CheckOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { diffDays, todayBkk, type ISODate } from '@/domain/dates'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney, formatQty } from '@/lib/format'
import { cancelTransactionAction, confirmTransactionAction } from '@/server/portfolio/actions'
import type { TxView } from '@/server/portfolio/transactions'
import { FormDialog, NumberField, PastelChip, SectionCard, useConfirm } from '@/ui'
import { portfolioMessages } from './messages'
import { TX_TONE, trimNum, unitOf } from './meta'
import { Glyph } from '@/ui/Glyph'

type Group = { key: string; legs: TxView[] }

function groupDrafts(rows: TxView[]): Group[] {
  const map = new Map<string, TxView[]>()
  for (const r of rows) {
    const key = r.linkGroupId ?? r.id
    map.set(key, [...(map.get(key) ?? []), r])
  }
  return [...map].map(([key, legs]) => ({
    key,
    // show the outgoing leg of a switch first
    legs: [...legs].sort((a, b) => (a.type === 'SWITCH_OUT' ? -1 : b.type === 'SWITCH_OUT' ? 1 : 0)),
  }))
}

/** BR-08: confirm a draft with what really happened at the broker (date / quantity / price / fee). */
function ConfirmDraftDialog({
  draft,
  isPair,
  today,
  onClose,
  onConfirmed,
}: {
  draft: TxView | null
  isPair: boolean
  today: ISODate
  onClose: () => void
  onConfirmed?: () => void
}) {
  const t = useT(portfolioMessages)
  const [date, setDate] = useState(today)
  const [quantity, setQuantity] = useState('')
  const [price, setPrice] = useState('')
  const [amount, setAmount] = useState('')
  const [fee, setFee] = useState('')
  const [tax, setTax] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!draft) return
    setErrors({})
    setDate(draft.tradeDate > today ? today : draft.tradeDate)
    setQuantity(trimNum(draft.quantity))
    setPrice(trimNum(draft.price))
    setAmount(trimNum(draft.amount))
    setFee(Number(draft.fee) ? trimNum(draft.fee) : '')
    setTax(Number(draft.tax) ? trimNum(draft.tax) : '')
  }, [draft, today])

  if (!draft) return null
  const unit = unitOf(draft.currency)
  const hasQty = draft.quantity !== null
  const hasAmount = draft.amount !== null

  const submit = async () => {
    setBusy(true)
    const res = await confirmTransactionAction({
      id: draft.id,
      tradeDate: date,
      quantity: hasQty ? quantity : undefined,
      price: draft.price !== null ? price : undefined,
      amount: hasAmount ? amount : undefined,
      fee: fee || '0',
      tax: tax || '0',
    })
    setBusy(false)
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {})
      toast.error(res.error)
      return
    }
    toast.success(t.confirmed)
    onClose()
    onConfirmed?.()
  }

  return (
    <FormDialog open onClose={onClose} title={t.confirmTitle} onSubmit={submit} submitLabel={t.pendingConfirm} cancelLabel={t.cancel} busy={busy} maxWidth="xs">
      <Typography variant="body2" color="text.secondary">
        {t.confirmIntro}
      </Typography>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <PastelChip tone={TX_TONE[draft.type]}>{t.txTypeShort[draft.type]}</PastelChip>
        <Typography sx={{ fontWeight: 600 }}>{draft.symbol ?? t.cash}</Typography>
        <Typography variant="caption" color="text.secondary" noWrap>
          {draft.portfolioName}
        </Typography>
      </Stack>
      {isPair && (
        <Typography variant="caption" color="text.secondary">
          {t.confirmSwitchNote}
        </Typography>
      )}
      <TextField
        type="date"
        label={t.actualDate}
        value={date}
        onChange={(e) => setDate(e.target.value)}
        error={!!errors.tradeDate}
        helperText={errors.tradeDate}
        slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today } }}
      />
      {(hasQty || draft.price !== null) && (
        <Stack direction="row" spacing={2}>
          {hasQty && <NumberField label={t.actualQty} value={quantity} onValueChange={setQuantity} error={!!errors.quantity} helperText={errors.quantity} />}
          {draft.price !== null && (
            <NumberField label={t.actualPrice} value={price} onValueChange={setPrice} unit={unit} error={!!errors.price} helperText={errors.price} />
          )}
        </Stack>
      )}
      {hasAmount && <NumberField label={t.actualAmount} value={amount} onValueChange={setAmount} unit={unit} error={!!errors.amount} helperText={errors.amount} />}
      <Stack direction="row" spacing={2}>
        <NumberField label={t.txFee} value={fee} onValueChange={setFee} unit={unit} />
        <NumberField label={t.txTax} value={tax} onValueChange={setTax} unit={unit} />
      </Stack>
    </FormDialog>
  )
}

/**
 * The drafts themselves: one row per draft (a fund switch shows both legs) with "ทำแล้ว ยืนยัน" /
 * "ไม่ทำแล้ว". Also used inside the inbox detail, where the drafts of one action item are confirmed
 * without leaving the item. `onChanged` runs after a draft was confirmed or cancelled.
 */
export function PendingDrafts({
  drafts,
  today,
  onEdit,
  onChanged,
  compact,
}: {
  drafts: TxView[]
  today: ISODate
  onEdit?: (row: TxView) => void
  onChanged?: () => void
  /** narrow container (inbox drawer): buttons under the text, no note */
  compact?: boolean
}) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  const confirm = useConfirm()
  const [confirming, setConfirming] = useState<{ draft: TxView; isPair: boolean } | null>(null)
  const groups = groupDrafts(drafts)

  const cancel = async (g: Group) => {
    if (!(await confirm({ title: t.cancelDraftTitle, message: t.cancelDraftBody, confirmLabel: t.pendingCancel, cancelLabel: t.back, destructive: true }))) return
    const res = await cancelTransactionAction({ id: g.legs[0]!.id })
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.cancelledDraft)
    onChanged?.()
  }

  return (
    <>
      <Stack spacing={1.25}>
        {groups.map((g) => {
          const waiting = diffDays(todayBkk(new Date(g.legs[0]!.createdAt)), today)
          return (
            <Box key={g.key} sx={{ p: 1.5, borderRadius: 3, bgcolor: 'background.paper', border: '1px solid var(--pt-border)' }} data-testid="pending-draft">
              <Stack direction={compact ? 'column' : { xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: compact ? undefined : { sm: 'center' }, justifyContent: 'space-between' }}>
                <Stack spacing={0.75} sx={{ minWidth: 0 }}>
                  {g.legs.map((r) => (
                    <Stack key={r.id} direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
                      <PastelChip tone={TX_TONE[r.type]}>{t.txTypeShort[r.type]}</PastelChip>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {r.symbol ?? t.cash}
                      </Typography>
                      <Typography variant="body2" className="tnum" color="text.secondary">
                        {r.quantity !== null && r.price !== null
                          ? `${formatQty(r.quantity)} × ${formatMoney(r.price, { currency: r.currency, dp: Number(r.price) < 10 ? 4 : 2 })}`
                          : r.amount !== null
                            ? formatMoney(r.amount, { currency: r.currency })
                            : ''}
                      </Typography>
                    </Stack>
                  ))}
                  <Typography variant="caption" color="text.secondary">
                    {g.legs[0]!.portfolioName} · {formatDate(g.legs[0]!.tradeDate, locale)} · {t.txSource[g.legs[0]!.source]} · {t.pendingWaiting(waiting)}
                    {g.legs[0]!.note && !compact ? ` · ${g.legs[0]!.note}` : ''}
                  </Typography>
                </Stack>
                <Stack direction="row" spacing={1} sx={{ flexShrink: 0, flexWrap: 'wrap', rowGap: 1 }}>
                  <Button
                    variant="contained"
                    size="small"
                    startIcon={<CheckOutlinedIcon />}
                    onClick={() => setConfirming({ draft: g.legs[g.legs.length - 1]!, isPair: g.legs.length > 1 })}
                    data-testid="pending-confirm"
                  >
                    {t.pendingConfirm}
                  </Button>
                  {onEdit && g.legs.length === 1 && (
                    <Button size="small" color="inherit" onClick={() => onEdit(g.legs[0]!)}>
                      {t.edit}
                    </Button>
                  )}
                  <Button size="small" color="inherit" onClick={() => cancel(g)} data-testid="pending-cancel">
                    {t.pendingCancel}
                  </Button>
                </Stack>
              </Stack>
            </Box>
          )
        })}
      </Stack>
      <ConfirmDraftDialog
        draft={confirming?.draft ?? null}
        isPair={confirming?.isPair ?? false}
        today={today}
        onClose={() => setConfirming(null)}
        onConfirmed={onChanged}
      />
    </>
  )
}

/** "รอยืนยัน" — drafts created by accepting a recommendation; nothing counts until the user confirms (BR-08). */
export function PendingSection({ drafts, today, onEdit }: { drafts: TxView[]; today: ISODate; onEdit?: (row: TxView) => void }) {
  const t = useT(portfolioMessages)
  if (drafts.length === 0) return null
  return (
    <SectionCard
      id="pending"
      tone="butter"
      title={
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <span><Glyph icon="⏳" /> {t.pendingTitle}</span>
          <PastelChip tone="peach">{groupDrafts(drafts).length}</PastelChip>
        </Stack>
      }
      subtitle={t.pendingSubtitle}
      sx={{ mb: 2 }}
    >
      <PendingDrafts drafts={drafts} today={today} onEdit={onEdit} />
    </SectionCard>
  )
}

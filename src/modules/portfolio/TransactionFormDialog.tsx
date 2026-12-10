'use client'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import Alert from '@mui/material/Alert'
import AlertTitle from '@mui/material/AlertTitle'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Collapse from '@mui/material/Collapse'
import ListSubheader from '@mui/material/ListSubheader'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { ISODate } from '@/domain/dates'
import type { Currency, TransactionType } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney, formatNumber, formatQty } from '@/lib/format'
import { getPrefillAction, saveSwitchAction, saveTransactionAction } from '@/server/portfolio/actions'
import type { QuickHolding, TxView } from '@/server/portfolio/transactions'
import type { SellWarning } from '@/server/tax'
import { DateField, FormDialog, InstrumentPicker, NumberField, PastelChip, type InstrumentOption } from '@/ui'
import { portfolioMessages } from './messages'
import { trimNum, unitOf } from './meta'
import { Glyph, iconize } from '@/ui/Glyph'

type FormType = TransactionType | 'SWITCH'

export type TxFormPortfolio = { id: string; name: string; currency: Currency }

export type TxFormDefaults = {
  portfolioId?: string
  type?: FormType
  instrument?: InstrumentOption | null
  /** values already typed elsewhere (quick add → "กรอกแบบละเอียด") */
  date?: ISODate
  quantity?: string
  price?: string
  amount?: string
  fee?: string
}

const TRADE: FormType[] = ['BUY', 'SELL', 'SWITCH_IN', 'SWITCH_OUT']
const SELLS: FormType[] = ['SELL', 'SWITCH_OUT']
const INCOME: FormType[] = ['DIVIDEND', 'INTEREST']
const CASH: FormType[] = ['DEPOSIT', 'WITHDRAW', 'FEE', 'TAX_WITHHOLDING']
const JOURNAL: FormType[] = ['BUY', 'SELL', 'SWITCH', 'SWITCH_IN', 'SWITCH_OUT']
const MOODS = ['CALM', 'CONFIDENT', 'ANXIOUS', 'FOMO', 'UNSURE'] as const

const n = (v: string) => {
  const x = Number(v)
  return v.trim() !== '' && Number.isFinite(x) ? x : null
}

const toOption = (h: QuickHolding): InstrumentOption => ({
  id: h.instrumentId,
  symbol: h.symbol,
  name: h.name,
  market: h.market,
  currency: h.currency,
  assetClass: h.assetClass,
})

/**
 * One form for all 13 transaction types (PORT-03). It shows only the fields the chosen type
 * needs, prefills the close and USD/THB of the trade date, pairs SWITCH_OUT + SWITCH_IN for a
 * fund switch, and shows tax warnings before a sale is saved (TAX-08).
 */
export function TransactionFormDialog({
  open,
  onClose,
  portfolios,
  holdings,
  today,
  defaults,
  edit,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  portfolios: TxFormPortfolio[]
  holdings: QuickHolding[]
  today: ISODate
  defaults?: TxFormDefaults
  edit?: TxView | null
  onSaved?: () => void
}) {
  const t = useT(portfolioMessages)
  const locale = useLocale()

  const [portfolioId, setPortfolioId] = useState('')
  const [type, setType] = useState<FormType>('BUY')
  const [date, setDate] = useState<ISODate>(today)
  const [instrument, setInstrument] = useState<InstrumentOption | null>(null)
  const [quantity, setQuantity] = useState('')
  const [price, setPrice] = useState('')
  const [amount, setAmount] = useState('')
  const [fee, setFee] = useState('')
  const [tax, setTax] = useState('')
  const [fxRate, setFxRate] = useState('')
  const [splitRatio, setSplitRatio] = useState('')
  const [note, setNote] = useState('')
  const [toInstrument, setToInstrument] = useState<InstrumentOption | null>(null)
  const [toQuantity, setToQuantity] = useState('')
  const [toPrice, setToPrice] = useState('')
  const [journalOpen, setJournalOpen] = useState(false)
  const [journalNote, setJournalNote] = useState('')
  const [mood, setMood] = useState<string | null>(null)

  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [warnings, setWarnings] = useState<SellWarning[] | null>(null)
  const [hint, setHint] = useState<{ priceDate: ISODate | null; fxDate: ISODate | null; held: number | null; toPriceDate?: ISODate | null }>({
    priceDate: null,
    fxDate: null,
    held: null,
  })
  // once the user types a price / rate we stop overwriting it with prefills
  const touched = useRef({ price: false, fx: false, toPrice: false })
  // which prices on screen are prefilled closes (drives the "close on …" helper text)
  const [auto, setAuto] = useState({ price: false, toPrice: false })

  useEffect(() => {
    if (!open) return
    setErrors({})
    setWarnings(null)
    setHint({ priceDate: null, fxDate: null, held: null })
    setAuto({ price: false, toPrice: false })
    setJournalOpen(false)
    setJournalNote('')
    setMood(null)
    setToInstrument(null)
    setToQuantity('')
    setToPrice('')
    if (edit) {
      touched.current = { price: true, fx: true, toPrice: true }
      setPortfolioId(edit.portfolioId)
      setType(edit.type)
      setDate(edit.tradeDate)
      setInstrument(
        edit.instrumentId && edit.symbol
          ? {
              id: edit.instrumentId,
              symbol: edit.symbol,
              name: edit.instrumentName ?? edit.symbol,
              market: edit.market ?? 'SET',
              currency: edit.currency,
              assetClass: edit.assetClass ?? 'EQUITY',
            }
          : null,
      )
      setQuantity(trimNum(edit.quantity))
      setPrice(trimNum(edit.price))
      setAmount(trimNum(edit.amount))
      setFee(Number(edit.fee) ? trimNum(edit.fee) : '')
      setTax(Number(edit.tax) ? trimNum(edit.tax) : '')
      setFxRate(edit.currency === 'USD' ? trimNum(edit.fxRate) : '')
      setSplitRatio(edit.splitRatio ? String(edit.splitRatio) : '')
      setNote(edit.note ?? '')
    } else {
      touched.current = { price: !!defaults?.price, fx: false, toPrice: false }
      setPortfolioId(defaults?.portfolioId ?? portfolios[0]?.id ?? '')
      setType(defaults?.type ?? 'BUY')
      setDate(defaults?.date ?? today)
      setInstrument(defaults?.instrument ?? null)
      setQuantity(defaults?.quantity ?? '')
      setPrice(defaults?.price ?? '')
      setAmount(defaults?.amount ?? '')
      setFee(defaults?.fee ?? '')
      setTax('')
      setFxRate('')
      setSplitRatio('')
      setNote('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the dialog opens
  }, [open])

  const portfolio = portfolios.find((p) => p.id === portfolioId)
  const currency: Currency = portfolio?.currency ?? 'THB'
  const unit = unitOf(currency)
  const pfHoldings = useMemo(() => holdings.filter((h) => h.portfolioId === portfolioId), [holdings, portfolioId])
  const isTrade = TRADE.includes(type)
  const isSell = SELLS.includes(type)
  const isSwitch = type === 'SWITCH'
  const isIncome = INCOME.includes(type)
  const isCash = CASH.includes(type)
  const needsInstrument = isTrade || type === 'DIVIDEND' || type === 'SPLIT'
  const optionalInstrument = type === 'INTEREST' || type === 'FEE' || type === 'TAX_WITHHOLDING' || type === 'ADJUSTMENT'
  const showInstrument = needsInstrument || optionalInstrument
  const usesPrice = isTrade || isSwitch || (type === 'ADJUSTMENT' && !!instrument)

  // prefill price / FX / held units (PORT-03)
  useEffect(() => {
    if (!open || !portfolioId) return
    const wantsFx = currency === 'USD' && type !== 'FX_CONVERT'
    if (!instrument && !wantsFx) return
    let cancelled = false
    const timer = setTimeout(async () => {
      const res = await getPrefillAction({ instrumentId: instrument?.id ?? null, portfolioId, date })
      if (cancelled || !res.ok) return
      const p = res.data
      setHint((h) => ({ ...h, priceDate: p.priceDate, fxDate: p.usdThbDate, held: p.held }))
      if (usesPrice && p.price !== null && !touched.current.price) {
        setPrice(String(p.price))
        setAuto((a) => ({ ...a, price: true }))
      }
      if (wantsFx && !touched.current.fx) setFxRate(String(p.usdThb))
    }, 150)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, instrument?.id, portfolioId, date, type])

  // NAV of the destination fund for a switch
  useEffect(() => {
    if (!open || !isSwitch || !toInstrument) return
    let cancelled = false
    void getPrefillAction({ instrumentId: toInstrument.id, date }).then((res) => {
      if (cancelled || !res.ok) return
      setHint((h) => ({ ...h, toPriceDate: res.data.priceDate }))
      if (res.data.price !== null && !touched.current.toPrice) {
        setToPrice(String(res.data.price))
        setAuto((a) => ({ ...a, toPrice: true }))
      }
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isSwitch, toInstrument?.id, date])

  const changeType = (next: FormType) => {
    setType(next)
    setErrors({})
    setWarnings(null)
    if (!edit) {
      touched.current.price = false
      // a sale / switch can only start from something that is held
      if ((SELLS.includes(next) || next === 'SWITCH') && instrument && !pfHoldings.some((h) => h.instrumentId === instrument.id)) {
        setInstrument(null)
        setPrice('')
      }
    }
  }
  const changePortfolio = (id: string) => {
    setPortfolioId(id)
    if (!edit) {
      setInstrument(null)
      setPrice('')
      touched.current = { price: false, fx: false, toPrice: false }
    }
  }
  const pickInstrument = (opt: InstrumentOption | null) => {
    setInstrument(opt)
    setErrors((e) => ({ ...e, instrumentId: '' }))
    if (!edit) {
      touched.current.price = false
      setPrice('')
    }
  }

  const q = n(quantity)
  const p = n(price)
  const costs = (n(fee) ?? 0) + (n(tax) ?? 0)
  const tradeTotal = q !== null && p !== null ? (isSell ? q * p - costs : q * p + costs) : null
  const switchOut = q !== null && p !== null ? q * p - (n(fee) ?? 0) : null
  const incomeNet = n(amount) !== null ? n(amount)! - (n(tax) ?? 0) : null
  const impliedFx = type === 'FX_CONVERT' && n(amount) && n(quantity) ? n(amount)! / n(quantity)! : null

  const calcSwitchUnits = () => {
    const tp = n(toPrice)
    if (switchOut !== null && tp && tp > 0) setToQuantity((switchOut / tp).toFixed(4))
  }

  const submit = async (acknowledge = false) => {
    if (!portfolio) return
    if ((needsInstrument || isSwitch) && !instrument) {
      setErrors({ instrumentId: t.pickInstrument })
      return
    }
    if (isSwitch && !toInstrument) {
      setErrors({ toInstrumentId: t.pickInstrument })
      return
    }
    setBusy(true)
    const journal = !edit && JOURNAL.includes(type) && journalNote.trim() ? { journalNote: journalNote.trim(), mood } : {}
    const res = isSwitch
      ? await saveSwitchAction({
          portfolioId,
          tradeDate: date,
          fromInstrumentId: instrument!.id,
          fromQuantity: quantity,
          fromPrice: price,
          toInstrumentId: toInstrument!.id,
          toQuantity,
          toPrice,
          fee: fee || null,
          note: note || null,
          acknowledgeWarnings: acknowledge,
          ...journal,
        })
      : await saveTransactionAction({
          id: edit?.id,
          portfolioId,
          type: type as TransactionType,
          tradeDate: date,
          instrumentId: showInstrument ? (instrument?.id ?? null) : null,
          quantity: isTrade || type === 'FX_CONVERT' || (type === 'ADJUSTMENT' && instrument) ? quantity : null,
          price: usesPrice ? price : null,
          amount: isIncome || isCash || type === 'FX_CONVERT' || (type === 'ADJUSTMENT' && !instrument) ? amount : null,
          fee: isTrade ? fee || null : null,
          tax: isTrade || isIncome ? tax || null : null,
          fxRate: currency === 'USD' && type !== 'FX_CONVERT' ? fxRate || null : null,
          status: edit?.status,
          note: note || null,
          meta: type === 'SPLIT' ? { splitRatio: n(splitRatio) ?? 0 } : undefined,
          acknowledgeWarnings: acknowledge,
          ...journal,
        })
    setBusy(false)
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {})
      toast.error(res.error)
      return
    }
    if (!res.data.saved) {
      setWarnings(res.data.warnings)
      return
    }
    toast.success(t.saved)
    onSaved?.()
    onClose()
  }

  const dateField = (
    <DateField
      label={t.txDate}
      required
      value={date}
      onChange={(v) => setDate(v)}
      error={!!errors.tradeDate}
      helperText={errors.tradeDate}
      max={edit?.status === 'PENDING_CONFIRM' ? undefined : today}
    />
  )

  const fxField = currency === 'USD' && type !== 'FX_CONVERT' && (isTrade || isIncome || isCash || type === 'ADJUSTMENT') && (
    <NumberField
      label={t.txFx}
      value={fxRate}
      onValueChange={(v) => {
        touched.current.fx = true
        setFxRate(v)
      }}
      helperText={hint.fxDate ? t.txFxHelp(formatDate(hint.fxDate, locale)) : undefined}
      unit="฿"
    />
  )

  const typeItem = (value: FormType) => (
    <MenuItem key={value} value={value}>
      {t.txType[value]}
    </MenuItem>
  )

  const body = warnings ? (
    <SellWarningsPanel warnings={warnings} busy={busy} onBack={() => setWarnings(null)} onProceed={() => submit(true)} />
  ) : (
    <>
      {edit?.status === 'PENDING_CONFIRM' && <Alert severity="info">{t.txDraftBadge}</Alert>}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
        <TextField select required label={t.txPortfolio} value={portfolioId} onChange={(e) => changePortfolio(e.target.value)} disabled={!!edit}>
          {portfolios.map((pf) => (
            <MenuItem key={pf.id} value={pf.id}>
              {pf.name}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          label={t.txTypeLabel}
          required
          value={type}
          onChange={(e) => changeType(e.target.value as FormType)}
          disabled={!!edit && (edit.type === 'SWITCH_IN' || edit.type === 'SWITCH_OUT') && !!edit.linkGroupId}
          slotProps={{ htmlInput: { 'data-testid': 'tx-type' } }}
        >
          <ListSubheader>{t.txGroupCommon}</ListSubheader>
          {typeItem('BUY')}
          {typeItem('SELL')}
          {typeItem('DIVIDEND')}
          {!edit && typeItem('SWITCH')}
          <ListSubheader>{t.txGroupCash}</ListSubheader>
          {typeItem('DEPOSIT')}
          {typeItem('WITHDRAW')}
          {typeItem('INTEREST')}
          {typeItem('FEE')}
          {typeItem('TAX_WITHHOLDING')}
          {typeItem('FX_CONVERT')}
          <ListSubheader>{t.txGroupOther}</ListSubheader>
          {typeItem('SWITCH_OUT')}
          {typeItem('SWITCH_IN')}
          {typeItem('SPLIT')}
          {typeItem('ADJUSTMENT')}
        </TextField>
      </Stack>
      {dateField}

      {/* ── instrument ── */}
      {showInstrument && !isSwitch && (
        <Box>
          {(isSell || pfHoldings.length > 0) && !edit && (
            <Box sx={{ mb: 2.5 }}>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>
                {t.txPickHolding}
              </Typography>
              {pfHoldings.length > 0 ? (
                <HoldingChips holdings={pfHoldings} selected={instrument} onPick={pickInstrument} />
              ) : (
                <Typography variant="body2" color="text.secondary">
                  {t.noHoldingsYet}
                </Typography>
              )}
            </Box>
          )}
          {(!isSell || !!edit) && (
            <InstrumentPicker
              value={instrument}
              onChange={pickInstrument}
              label={optionalInstrument ? t.txOptionalInstrument : pfHoldings.length > 0 && !edit ? t.txSearchOther : t.txInstrument}
              error={!!errors.instrumentId}
              helperText={errors.instrumentId || (type === 'ADJUSTMENT' ? t.txAdjHelp : undefined)}
            />
          )}
          {isSell && !edit && errors.instrumentId && (
            <Typography variant="caption" color="error">
              {errors.instrumentId}
            </Typography>
          )}
        </Box>
      )}

      {/* ── BUY / SELL / single switch legs ── */}
      {isTrade && (
        <>
          <Stack direction="row" spacing={2}>
            <NumberField
              label={t.txQty}
              required
              value={quantity}
              onValueChange={setQuantity}
              error={!!errors.quantity}
              helperText={
                errors.quantity ||
                (hint.held !== null && instrument ? (
                  <Box component="span" sx={{ display: 'inline-flex', gap: 1, alignItems: 'center' }}>
                    {t.txHeld(formatQty(hint.held))}
                    {isSell && hint.held > 0 && !edit && (
                      <Box
                        component="button"
                        type="button"
                        onClick={() => setQuantity(String(hint.held))}
                        sx={{ border: 0, background: 'none', color: 'primary.main', cursor: 'pointer', p: 0, font: 'inherit', fontWeight: 600 }}
                      >
                        {t.txSellAll}
                      </Box>
                    )}
                  </Box>
                ) : undefined)
              }
              slotProps={{ htmlInput: { 'data-testid': 'tx-quantity' } }}
            />
            <NumberField
              label={t.txPrice}
              required
              value={price}
              onValueChange={(v) => {
                touched.current.price = true
                setAuto((a) => ({ ...a, price: false }))
                setPrice(v)
              }}
              unit={unit}
              error={!!errors.price}
              helperText={errors.price || (hint.priceDate && auto.price ? t.txPriceFrom(formatDate(hint.priceDate, locale)) : undefined)}
              slotProps={{ htmlInput: { 'data-testid': 'tx-price' } }}
            />
          </Stack>
          <Stack direction="row" spacing={2}>
            <NumberField label={t.txFee} value={fee} onValueChange={setFee} unit={unit} error={!!errors.fee} helperText={errors.fee} />
            <NumberField label={t.txTax} value={tax} onValueChange={setTax} unit={unit} error={!!errors.tax} helperText={errors.tax} />
          </Stack>
          {fxField}
          {tradeTotal !== null && (
            <Stack direction="row" sx={{ justifyContent: 'space-between', px: 1.5, py: 1.25, borderRadius: 3, bgcolor: 'var(--pt-surface-2)' }}>
              <Typography variant="body2" color="text.secondary">
                {isSell ? t.txTotalSell : t.txTotalBuy}
              </Typography>
              <Typography className="tnum" sx={{ fontWeight: 700 }}>
                {formatMoney(tradeTotal, { currency })}
                {currency === 'USD' && n(fxRate) ? (
                  <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                    ≈ {formatMoney(tradeTotal * n(fxRate)!, { dp: 0 })}
                  </Typography>
                ) : null}
              </Typography>
            </Stack>
          )}
        </>
      )}

      {/* ── fund switch (pair) ── */}
      {isSwitch && (
        <>
          <Typography variant="caption" color="text.secondary">
            {t.txSwitchHelp}
          </Typography>
          <Box sx={{ p: 2, borderRadius: 3, border: '1px solid var(--pt-border)' }}>
            <Typography variant="subtitle2" sx={{ mb: 1.75 }}>
              {t.txSwitchFrom}
            </Typography>
            {pfHoldings.length > 0 ? (
              <HoldingChips holdings={pfHoldings} selected={instrument} onPick={pickInstrument} />
            ) : (
              <Typography variant="body2" color="text.secondary">
                {t.txSwitchNoHolding}
              </Typography>
            )}
            {errors.instrumentId && (
              <Typography variant="caption" color="error" sx={{ display: 'block', mt: 0.5 }}>
                {errors.instrumentId}
              </Typography>
            )}
            <Stack direction="row" spacing={2} sx={{ mt: 2.5 }}>
              <NumberField
                label={t.txSwitchUnitsOut}
                required
                value={quantity}
                onValueChange={setQuantity}
                error={!!errors.quantity || !!errors.fromQuantity}
                helperText={errors.quantity || (hint.held !== null && instrument ? t.txHeld(formatQty(hint.held)) : undefined)}
              />
              <NumberField
                label={t.txSwitchNavOut}
                required
                value={price}
                onValueChange={(v) => {
                  touched.current.price = true
                  setAuto((a) => ({ ...a, price: false }))
                  setPrice(v)
                }}
                unit={unit}
                helperText={hint.priceDate && auto.price ? t.txPriceFrom(formatDate(hint.priceDate, locale)) : undefined}
              />
            </Stack>
          </Box>
          <Box sx={{ p: 2, borderRadius: 3, border: '1px solid var(--pt-border)' }}>
            <Typography variant="subtitle2" sx={{ mb: 1.75 }}>
              {t.txSwitchTo}
            </Typography>
            <InstrumentPicker
              value={toInstrument}
              onChange={(o) => {
                setToInstrument(o)
                touched.current.toPrice = false
                setToPrice('')
              }}
              market="TH_FUND"
              error={!!errors.toInstrumentId}
              helperText={errors.toInstrumentId}
            />
            <Stack direction="row" spacing={2} sx={{ mt: 2.5 }}>
              <NumberField label={t.txSwitchUnitsIn} value={toQuantity} onValueChange={setToQuantity} error={!!errors.toQuantity} />
              <NumberField
                label={t.txSwitchNavIn}
                value={toPrice}
                onValueChange={(v) => {
                  touched.current.toPrice = true
                  setAuto((a) => ({ ...a, toPrice: false }))
                  setToPrice(v)
                }}
                unit={unit}
                helperText={hint.toPriceDate && auto.toPrice ? t.txPriceFrom(formatDate(hint.toPriceDate, locale)) : undefined}
              />
            </Stack>
            <Button size="small" onClick={calcSwitchUnits} disabled={switchOut === null || !n(toPrice)} sx={{ mt: 1 }}>
              {t.txSwitchCalc}
              {switchOut !== null ? ` (${formatMoney(switchOut, { currency })})` : ''}
            </Button>
          </Box>
          <NumberField label={t.txFee} value={fee} onValueChange={setFee} unit={unit} />
        </>
      )}

      {/* ── dividend / interest ── */}
      {isIncome && (
        <>
          <Stack direction="row" spacing={2}>
            <NumberField
              label={t.txAmountGross}
              required
              value={amount}
              onValueChange={setAmount}
              unit={unit}
              error={!!errors.amount}
              helperText={errors.amount}
              slotProps={{ htmlInput: { 'data-testid': 'tx-amount' } }}
            />
            <NumberField label={t.txTaxWithheld} value={tax} onValueChange={setTax} unit={unit} error={!!errors.tax} helperText={errors.tax} />
          </Stack>
          {fxField}
          {incomeNet !== null && (
            <Stack direction="row" sx={{ justifyContent: 'space-between', px: 1.5, py: 1.25, borderRadius: 3, bgcolor: 'var(--pt-surface-2)' }}>
              <Typography variant="body2" color="text.secondary">
                {t.txNet}
              </Typography>
              <Typography className="tnum" sx={{ fontWeight: 700 }}>
                {formatMoney(incomeNet, { currency })}
              </Typography>
            </Stack>
          )}
        </>
      )}

      {/* ── deposit / withdraw / fee / tax ── */}
      {isCash && (
        <>
          <NumberField
            label={t.txAmount}
            required
            value={amount}
            onValueChange={setAmount}
            unit={unit}
            error={!!errors.amount}
            helperText={errors.amount}
            slotProps={{ htmlInput: { 'data-testid': 'tx-amount' } }}
          />
          {fxField}
        </>
      )}

      {type === 'FX_CONVERT' && (
        <>
          {currency !== 'USD' && <Alert severity="info">{t.txFxOnlyUsd}</Alert>}
          <Stack direction="row" spacing={2}>
            <NumberField label={t.txFxThb} value={amount} onValueChange={setAmount} unit="฿" error={!!errors.amount} helperText={errors.amount} />
            <NumberField label={t.txFxUsd} value={quantity} onValueChange={setQuantity} unit="$" error={!!errors.quantity} helperText={errors.quantity} />
          </Stack>
          {impliedFx !== null && (
            <Typography variant="caption" color="text.secondary">
              {t.txFxImplied(formatNumber(impliedFx, 4))}
            </Typography>
          )}
        </>
      )}

      {type === 'SPLIT' && (
        <NumberField
          label={t.txSplitRatio}
          value={splitRatio}
          onValueChange={setSplitRatio}
          error={!!errors['meta.splitRatio']}
          helperText={errors['meta.splitRatio'] || t.txSplitHelp}
        />
      )}

      {type === 'ADJUSTMENT' &&
        (instrument ? (
          <>
            <Stack direction="row" spacing={2}>
              <NumberField label={t.txAdjQty} value={quantity} onValueChange={setQuantity} allowNegative error={!!errors.quantity} helperText={errors.quantity} />
              <NumberField
                label={t.txPrice}
                value={price}
                onValueChange={(v) => {
                  touched.current.price = true
                  setAuto((a) => ({ ...a, price: false }))
                  setPrice(v)
                }}
                unit={unit}
                error={!!errors.price}
                helperText={errors.price}
              />
            </Stack>
            {fxField}
          </>
        ) : (
          <NumberField label={t.txAdjAmount} value={amount} onValueChange={setAmount} allowNegative unit={unit} error={!!errors.amount} helperText={errors.amount} />
        ))}

      <TextField label={`${t.txNote} (${t.optional})`} value={note} onChange={(e) => setNote(e.target.value)} multiline maxRows={3} slotProps={{ htmlInput: { maxLength: 2000 } }} />

      {/* ── REV-04 decision journal ── */}
      {!edit && JOURNAL.includes(type) && (
        <Box sx={{ borderRadius: 3, border: '1px solid var(--pt-border)' }}>
          <Box
            component="button"
            type="button"
            onClick={() => setJournalOpen((v) => !v)}
            aria-expanded={journalOpen}
            sx={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              px: 1.5,
              py: 1.1,
              border: 0,
              background: 'none',
              color: 'text.primary',
              cursor: 'pointer',
              font: 'inherit',
              fontWeight: 500,
              fontSize: '0.875rem',
            }}
          >
            <span><Glyph icon="📝" /> {t.txJournalToggle}</span>
            <ExpandMoreOutlinedIcon sx={{ transform: journalOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s', color: 'text.secondary' }} />
          </Box>
          <Collapse in={journalOpen}>
            <Stack spacing={2.5} sx={{ px: 1.5, pt: 1.25, pb: 1.75 }}>
              <TextField
                label={t.txJournalNote}
                placeholder={t.txJournalPh}
                value={journalNote}
                onChange={(e) => setJournalNote(e.target.value)}
                multiline
                minRows={2}
                maxRows={5}
                slotProps={{ htmlInput: { maxLength: 2000 } }}
              />
              <Box>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>
                  {t.txMood}
                </Typography>
                <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
                  {MOODS.map((m) => (
                    <Box
                      key={m}
                      component="button"
                      type="button"
                      onClick={() => setMood(mood === m ? null : m)}
                      aria-pressed={mood === m}
                      sx={{
                        border: '1px solid',
                        borderColor: mood === m ? 'primary.main' : 'var(--pt-border)',
                        bgcolor: mood === m ? 'action.selected' : 'transparent',
                        color: 'text.primary',
                        borderRadius: 999,
                        px: 1.25,
                        py: 0.5,
                        fontSize: '0.8rem',
                        fontFamily: 'inherit',
                        cursor: 'pointer',
                      }}
                    >
                      {iconize(t.mood[m])}
                    </Box>
                  ))}
                </Stack>
              </Box>
            </Stack>
          </Collapse>
        </Box>
      )}
    </>
  )

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={edit ? t.txFormEdit : t.txFormCreate}
      onSubmit={warnings ? undefined : () => submit(false)}
      submitLabel={t.save}
      cancelLabel={t.cancel}
      busy={busy}
      disabled={!portfolio}
      hideActions={!!warnings}
    >
      {portfolios.length === 0 ? <Alert severity="info">{t.needPortfolio}</Alert> : body}
    </FormDialog>
  )
}

/** Tap-to-pick chips of what a portfolio holds (also used by the quick-add dialog). */
export function HoldingChips({
  holdings,
  selected,
  onPick,
}: {
  holdings: QuickHolding[]
  selected: InstrumentOption | null
  onPick: (o: InstrumentOption) => void
}) {
  return (
    <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
      {holdings.map((h) => {
        const active = selected?.id === h.instrumentId
        return (
          <Box
            key={h.instrumentId}
            component="button"
            type="button"
            onClick={() => onPick(toOption(h))}
            data-testid={`holding-chip-${h.symbol}`}
            sx={{
              border: '1px solid',
              borderColor: active ? 'primary.main' : 'var(--pt-border)',
              bgcolor: active ? 'action.selected' : 'transparent',
              color: 'text.primary',
              borderRadius: 999,
              px: 1.5,
              py: 0.6,
              fontSize: '0.82rem',
              fontWeight: 600,
              fontFamily: 'inherit',
              cursor: 'pointer',
            }}
          >
            {h.symbol}
          </Box>
        )
      })}
    </Stack>
  )
}

/** TAX-08: the warnings returned for a sale, with "go back" / "save anyway". */
export function SellWarningsPanel({
  warnings,
  busy,
  onBack,
  onProceed,
}: {
  warnings: SellWarning[]
  busy: boolean
  onBack: () => void
  onProceed: () => void
}) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  return (
    <>
      <Alert severity="warning" variant="outlined" sx={{ alignItems: 'flex-start' }}>
        <AlertTitle sx={{ fontWeight: 600 }}>{t.warnTitle}</AlertTitle>
        <Typography variant="body2">{t.warnIntro}</Typography>
      </Alert>
      <Stack spacing={1}>
        {warnings.map((w, i) => (
          <Box key={i} sx={{ p: 1.5, borderRadius: 3, bgcolor: w.severity === 'BLOCK' ? 'var(--pt-coral-bg)' : 'var(--pt-butter-bg)' }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
              {w.severity === 'BLOCK' && <PastelChip tone="coral">{t.warnBlock}</PastelChip>}
              <Typography variant="body2" sx={{ fontWeight: 500 }}>
                {w.message}
              </Typography>
            </Stack>
            {(w.unitsAffected || w.eligibleFrom) && (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                {[w.unitsAffected ? t.warnUnits(formatQty(w.unitsAffected)) : null, w.eligibleFrom ? t.warnEligible(formatDate(w.eligibleFrom, locale)) : null]
                  .filter(Boolean)
                  .join(' · ')}
              </Typography>
            )}
          </Box>
        ))}
      </Stack>
      <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', pt: 1 }}>
        <Button color="inherit" onClick={onBack} disabled={busy}>
          {t.warnBack}
        </Button>
        <Button variant="contained" color="warning" loading={busy} onClick={onProceed} data-testid="tx-ack-warnings">
          {t.warnProceed}
        </Button>
      </Stack>
    </>
  )
}

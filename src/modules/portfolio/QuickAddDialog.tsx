'use client'
/**
 * PORT-07 — quick add. Tap a holding (most recently traded first) → type the quantity (price is
 * prefilled with the latest close) → save. Three taps on a phone; "more details" opens the full form.
 */
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import CircularProgress from '@mui/material/CircularProgress'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { addDays, type ISODate } from '@/domain/dates'
import { useT } from '@/i18n/client'
import { formatQty } from '@/lib/format'
import { routes } from '@/lib/routes'
import { getPrefillAction, getQuickAddDataAction, saveTransactionAction } from '@/server/portfolio/actions'
import type { QuickAddData, QuickHolding } from '@/server/portfolio/transactions'
import type { SellWarning } from '@/server/tax'
import { FormDialog, InstrumentPicker, NumberField, type InstrumentOption } from '@/ui'
import { portfolioMessages } from './messages'
import { trimNum, unitOf } from './meta'
import { SellWarningsPanel, TransactionFormDialog } from './TransactionFormDialog'

type Side = 'BUY' | 'SELL' | 'DIVIDEND'
type Pick = { portfolioId: string; instrument: InstrumentOption; holding: QuickHolding | null }

const SHOW = 8

const optionOf = (h: QuickHolding): InstrumentOption => ({
  id: h.instrumentId,
  symbol: h.symbol,
  name: h.name,
  market: h.market,
  currency: h.currency,
  assetClass: h.assetClass,
})

export function QuickAddDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT(portfolioMessages)
  const router = useRouter()
  const [data, setData] = useState<QuickAddData | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [searchPf, setSearchPf] = useState('')
  const [pick, setPick] = useState<Pick | null>(null)
  const [side, setSide] = useState<Side>('BUY')
  const [qty, setQty] = useState('')
  const [price, setPrice] = useState('')
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [warnings, setWarnings] = useState<SellWarning[] | null>(null)
  const [yesterday, setYesterday] = useState(false)
  const [full, setFull] = useState(false)

  // fresh data each time the dialog opens (holdings move after every save)
  useEffect(() => {
    if (!open) return
    setPick(null)
    setShowAll(false)
    setWarnings(null)
    setErrors({})
    let cancelled = false
    void getQuickAddDataAction().then((res) => {
      if (cancelled) return
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setData(res.data)
      setSearchPf((pf) => (res.data.portfolios.some((p) => p.id === pf) ? pf : (res.data.portfolios[0]?.id ?? '')))
    })
    return () => {
      cancelled = true
    }
  }, [open])

  const choose = (next: Pick) => {
    setPick(next)
    setYesterday(false)
    setSide('BUY')
    setQty('')
    setAmount('')
    setErrors({})
    setWarnings(null)
    setPrice(next.holding && next.holding.price > 0 ? trimNum(next.holding.price) : '')
    if (!next.holding && data) {
      // a new instrument: ask for its latest close
      void getPrefillAction({ instrumentId: next.instrument.id, portfolioId: next.portfolioId, date: data.today }).then((res) => {
        if (res.ok && res.data.price !== null) setPrice((p) => p || String(res.data.price))
      })
    }
  }

  const portfolio = data?.portfolios.find((p) => p.id === pick?.portfolioId)
  const unit = unitOf(portfolio?.currency ?? 'THB')
  const q = Number(qty)
  const pr = Number(price)
  const total = side !== 'DIVIDEND' && qty && price && q > 0 && pr > 0 ? q * pr : null

  const save = async (acknowledge = false) => {
    if (!pick || !data) return
    setBusy(true)
    const res = await saveTransactionAction({
      portfolioId: pick.portfolioId,
      instrumentId: pick.instrument.id,
      type: side,
      // most trades are recorded the same day or the morning after; anything older goes through the full form
      tradeDate: yesterday ? addDays(data.today as ISODate, -1) : (data.today as ISODate),
      quantity: side === 'DIVIDEND' ? null : qty,
      price: side === 'DIVIDEND' ? null : price,
      amount: side === 'DIVIDEND' ? amount : null,
      acknowledgeWarnings: acknowledge,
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
    toast.success(t.quickSaved(`${t.txType[side]} ${pick.instrument.symbol}`))
    router.refresh()
    onClose()
  }

  const holdings = data?.holdings ?? []
  const visible = showAll ? holdings : holdings.slice(0, SHOW)
  const valid = side === 'DIVIDEND' ? Number(amount) > 0 : q > 0 && pr > 0

  const pickStep = !data ? (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', py: 4, justifyContent: 'center' }}>
      <CircularProgress size={20} />
      <Typography variant="body2" color="text.secondary">
        {t.quickLoading}
      </Typography>
    </Stack>
  ) : data.portfolios.length === 0 ? (
    <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
      <Typography variant="body2" color="text.secondary">
        {t.needPortfolio}
      </Typography>
      <Button component={Link} href={routes.portfolios({ new: true })} variant="contained" onClick={onClose} data-testid="quick-create-portfolio">
        {t.newPortfolio}
      </Button>
    </Stack>
  ) : (
    <>
      <Box>
        <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>
          {holdings.length > 0 ? t.quickStep1 : t.quickNoHoldings}
        </Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: '1fr 1fr 1fr' }, gap: 1 }}>
          {visible.map((h) => (
            <Box
              key={`${h.portfolioId}:${h.instrumentId}`}
              component="button"
              type="button"
              data-testid={`quick-holding-${h.symbol}`}
              onClick={() => choose({ portfolioId: h.portfolioId, instrument: optionOf(h), holding: h })}
              sx={{
                textAlign: 'left',
                border: '1px solid var(--pt-border)',
                borderRadius: 3,
                bgcolor: 'background.paper',
                color: 'text.primary',
                px: 1.5,
                py: 1.1,
                fontFamily: 'inherit',
                cursor: 'pointer',
                minHeight: 56,
                '&:hover': { borderColor: 'primary.main', bgcolor: 'action.hover' },
              }}
            >
              <Typography sx={{ fontWeight: 700, fontSize: '0.95rem', lineHeight: 1.3 }} noWrap>
                {h.symbol}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }} noWrap>
                {h.portfolioName}
              </Typography>
            </Box>
          ))}
        </Box>
        {!showAll && holdings.length > SHOW && (
          <Button size="small" onClick={() => setShowAll(true)} sx={{ mt: 0.5 }}>
            {t.quickShowAll(holdings.length)}
          </Button>
        )}
      </Box>
      <Box>
        <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1.75 }}>
          {t.quickSearch}
        </Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
          <Box sx={{ flex: 1 }}>
            <InstrumentPicker
              value={null}
              onChange={(opt) => {
                if (opt && searchPf) {
                  const held = holdings.find((h) => h.portfolioId === searchPf && h.instrumentId === opt.id) ?? null
                  choose({ portfolioId: searchPf, instrument: opt, holding: held })
                }
              }}
            />
          </Box>
          <TextField select size="small" label={t.quickIn} value={searchPf} onChange={(e) => setSearchPf(e.target.value)} sx={{ minWidth: 180 }}>
            {data.portfolios.map((p) => (
              <MenuItem key={p.id} value={p.id}>
                {p.name}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
      </Box>
    </>
  )

  const entryStep = pick && (
    <>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontWeight: 700, fontSize: '1.1rem' }} noWrap>
            {pick.instrument.symbol}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }} noWrap>
            {portfolio?.name}
            {pick.holding ? ` · ${t.txHeld(formatQty(pick.holding.quantity))}` : ''}
          </Typography>
        </Box>
        <Button size="small" onClick={() => setPick(null)}>
          {t.quickChange}
        </Button>
      </Stack>
      <ToggleButtonGroup
        exclusive
        fullWidth
        size="small"
        value={side}
        onChange={(_e, v: Side | null) => v && setSide(v)}
        color="primary"
      >
        <ToggleButton value="BUY">{t.quickBuy}</ToggleButton>
        <ToggleButton value="SELL" disabled={!pick.holding} data-testid="quick-sell">
          {t.quickSell}
        </ToggleButton>
        <ToggleButton value="DIVIDEND" disabled={!pick.holding}>
          {t.quickDividend}
        </ToggleButton>
      </ToggleButtonGroup>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: -1.5 }}>
        <Typography variant="caption" color="text.secondary">
          {t.quickWhen}
        </Typography>
        <ToggleButtonGroup exclusive size="small" value={yesterday ? 'yesterday' : 'today'} onChange={(_e, v: 'today' | 'yesterday' | null) => v && setYesterday(v === 'yesterday')} data-testid="quick-when">
          <ToggleButton value="today" sx={{ py: 0.25 }}>
            {t.quickToday}
          </ToggleButton>
          <ToggleButton value="yesterday" sx={{ py: 0.25 }}>
            {t.quickYesterday}
          </ToggleButton>
        </ToggleButtonGroup>
      </Stack>
      {side === 'DIVIDEND' ? (
        <NumberField
          label={t.txAmountGross}
          value={amount}
          onValueChange={setAmount}
          unit={unit}
          autoFocus
          error={!!errors.amount}
          helperText={errors.amount}
          slotProps={{ htmlInput: { 'data-testid': 'quick-amount' } }}
        />
      ) : (
        <Stack direction="row" spacing={2}>
          <NumberField
            label={t.txQty}
            value={qty}
            onValueChange={setQty}
            autoFocus
            error={!!errors.quantity}
            helperText={errors.quantity}
            sx={{ flex: 1 }}
            slotProps={{ htmlInput: { 'data-testid': 'quick-qty' } }}
          />
          <NumberField
            label={t.txPrice}
            value={price}
            onValueChange={setPrice}
            unit={unit}
            error={!!errors.price}
            helperText={errors.price}
            sx={{ flex: 1 }}
          />
        </Stack>
      )}
      {side === 'SELL' && pick.holding && (
        <Button size="small" sx={{ alignSelf: 'flex-start' }} onClick={() => setQty(trimNum(pick.holding!.quantity))}>
          {t.txSellAll}
        </Button>
      )}
      {total !== null && (
        <Typography variant="body2" color="text.secondary" className="tnum" data-private>
          {side === 'SELL' ? t.txTotalSell : t.txTotalBuy} {unit}
          {total.toLocaleString('en-US', { maximumFractionDigits: 2 })}
        </Typography>
      )}
      <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'center', pt: 0.5 }}>
        <Button color="inherit" size="small" onClick={() => setFull(true)}>
          {t.quickMore}
        </Button>
        <Button variant="contained" size="large" loading={busy} disabled={!valid} onClick={() => save(false)} data-testid="quick-save">
          {t.save}
        </Button>
      </Stack>
    </>
  )

  return (
    <>
      <FormDialog open={open && !full} onClose={onClose} title={t.quickTitle}
        hideActions
        onSubmit={pick && !warnings && valid && !busy ? () => save(false) : undefined}
      >
        {warnings ? (
          <SellWarningsPanel warnings={warnings} busy={busy} onBack={() => setWarnings(null)} onProceed={() => save(true)} />
        ) : pick ? (
          entryStep
        ) : (
          pickStep
        )}
      </FormDialog>
      {data && (
        <TransactionFormDialog
          open={full}
          onClose={() => {
            setFull(false)
            onClose()
          }}
          portfolios={data.portfolios}
          holdings={data.holdings}
          today={data.today}
          defaults={pick ? { portfolioId: pick.portfolioId, type: side, instrument: pick.instrument } : undefined}
          onSaved={() => router.refresh()}
        />
      )}
    </>
  )
}

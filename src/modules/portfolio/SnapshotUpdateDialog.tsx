'use client'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { ISODate } from '@/domain/dates'
import { useT } from '@/i18n/client'
import { formatMoney, formatQty } from '@/lib/format'
import type { PortfolioView } from '@/server/core/valuation'
import { snapshotUpdateAction } from '@/server/portfolio/actions'
import { FormDialog, InstrumentPicker, NumberField, type InstrumentOption } from '@/ui'
import { portfolioMessages } from './messages'
import { unitOf } from './meta'
import { Glyph } from '@/ui/Glyph'

type Mode = 'units' | 'value'

/**
 * PORT-08: type what you hold now (units or value) per holding; the server books the
 * difference as ADJUSTMENT transactions with source SNAPSHOT.
 */
export function SnapshotUpdateDialog({ open, onClose, portfolio, today }: { open: boolean; onClose: () => void; portfolio: PortfolioView; today: ISODate }) {
  const t = useT(portfolioMessages)
  const [mode, setMode] = useState<Mode>('units')
  const [date, setDate] = useState(today)
  const [values, setValues] = useState<Record<string, string>>({})
  const [cash, setCash] = useState('')
  const [extra, setExtra] = useState<InstrumentOption | null>(null)
  const [extraQty, setExtraQty] = useState('')
  const [extraPrice, setExtraPrice] = useState('')
  const [busy, setBusy] = useState(false)
  const unit = unitOf(portfolio.currency)

  useEffect(() => {
    if (!open) return
    setMode('units')
    setDate(today)
    setValues({})
    setCash('')
    setExtra(null)
    setExtraQty('')
    setExtraPrice('')
  }, [open, today])

  const submit = async () => {
    const items = portfolio.holdings
      .filter((h) => (values[h.instrumentId] ?? '').trim() !== '')
      .map((h) => (mode === 'units' ? { instrumentId: h.instrumentId, quantity: values[h.instrumentId] } : { instrumentId: h.instrumentId, value: values[h.instrumentId] }))
    if (extra && extraQty.trim() !== '') items.push({ instrumentId: extra.id, quantity: extraQty, ...(extraPrice ? { price: extraPrice } : {}) } as (typeof items)[number])
    if (items.length === 0 && cash.trim() === '') return void toast.info(t.snapNothing)
    setBusy(true)
    const res = await snapshotUpdateAction({ portfolioId: portfolio.id, date, items, cash: cash.trim() === '' ? null : cash })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    if (res.data.adjustments === 0 && res.data.pricesUpdated === 0) toast.info(t.snapNothing)
    else toast.success(t.snapDone(res.data.adjustments, res.data.pricesUpdated))
    onClose()
  }

  return (
    <FormDialog open={open} onClose={onClose} title={t.snapTitle} onSubmit={submit} submitLabel={t.snapSubmit} cancelLabel={t.cancel} busy={busy}>
      <Typography variant="body2" color="text.secondary">
        {t.snapIntro}
      </Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }} sx={{ alignItems: { sm: 'center' } }}>
        <TextField
          type="date"
          label={t.snapDate}
          value={date}
          onChange={(e) => setDate(e.target.value)}
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today } }}
          sx={{ maxWidth: { sm: 190 } }}
        />
        <ToggleButtonGroup
          exclusive
          size="small"
          value={mode}
          onChange={(_e, v: Mode | null) => {
            if (!v) return
            setMode(v)
            setValues({})
          }}
          fullWidth
        >
          <ToggleButton value="units">{t.snapModeUnits}</ToggleButton>
          <ToggleButton value="value">{t.snapModeValue}</ToggleButton>
        </ToggleButtonGroup>
      </Stack>

      <Stack spacing={1.25}>
        {portfolio.holdings.map((h) => {
          const raw = values[h.instrumentId] ?? ''
          const typed = raw.trim() !== '' && Number.isFinite(Number(raw)) ? Number(raw) : null
          const delta = typed === null ? null : mode === 'units' ? typed - h.quantity : h.price > 0 ? typed / h.price - h.quantity : null
          return (
            <Stack key={h.instrumentId} direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                  {h.symbol}
                </Typography>
                <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }} className="tnum">
                  {t.snapNow} {mode === 'units' ? formatQty(h.quantity) : formatMoney(h.valueNative, { currency: h.currency })}
                  {delta !== null && Math.abs(delta) > 1e-8 ? ` · ${t.snapDelta} ${delta > 0 ? '+' : '−'}${formatQty(Math.abs(delta))}` : ''}
                </Typography>
              </Box>
              <NumberField
                value={raw}
                onValueChange={(v) => setValues((s) => ({ ...s, [h.instrumentId]: v }))}
                placeholder={mode === 'units' ? formatQty(h.quantity) : String(h.valueNative)}
                unit={mode === 'value' ? unit : undefined}
                sx={{ width: { xs: 150, sm: 190 }, flexShrink: 0 }}
                slotProps={{ htmlInput: { 'aria-label': `${mode === 'units' ? t.snapNewUnits : t.snapNewValue} ${h.symbol}`, 'data-testid': `snap-${h.symbol}` } }}
              />
            </Stack>
          )
        })}
        {portfolio.trackCash && (
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Glyph icon="💵" /> {t.snapCash}
              </Typography>
              <Typography variant="caption" color="text.secondary" className="tnum">
                {t.snapNow} {formatMoney(portfolio.cash, { currency: portfolio.currency })}
              </Typography>
            </Box>
            <NumberField value={cash} onValueChange={setCash} placeholder={String(portfolio.cash)} unit={unit} sx={{ width: { xs: 150, sm: 190 }, flexShrink: 0 }} />
          </Stack>
        )}
      </Stack>

      {mode === 'units' && (
        <Box sx={{ p: 1.5, borderRadius: 3, border: '1px dashed var(--pt-border)' }}>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
            {t.snapAddHolding}
          </Typography>
          <InstrumentPicker value={extra} onChange={setExtra} />
          {extra && (
            <Stack direction="row" spacing={2} sx={{ mt: 1.5 }}>
              <NumberField label={t.snapNewUnits} value={extraQty} onValueChange={setExtraQty} />
              <NumberField label={`${t.snapAddPrice} (${t.optional})`} value={extraPrice} onValueChange={setExtraPrice} unit={unit} />
            </Stack>
          )}
        </Box>
      )}
    </FormDialog>
  )
}

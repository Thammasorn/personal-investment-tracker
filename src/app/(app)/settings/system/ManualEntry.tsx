'use client'
import Autocomplete from '@mui/material/Autocomplete'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Divider from '@mui/material/Divider'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import type { Currency, Market } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatNumber } from '@/lib/format'
import { saveManualFxAction, saveManualPriceAction } from '@/server/market/actions'
import { NumberField, PastelChip } from '@/ui'
import { systemMessages } from './messages'

export type ManualInstrumentOption = {
  id: string
  symbol: string
  name: string
  market: Market
  currency: Currency
  lastClose: number | null
  lastDate: string | null
  stale: boolean
}

const MARKET_TONE: Record<Market, 'sky' | 'mint' | 'peach' | 'lilac' | 'grey'> = {
  US: 'sky',
  SET: 'mint',
  MAI: 'mint',
  TH_FUND: 'peach',
  CASH: 'grey',
  INDEX: 'lilac',
}

/** Manual close for one instrument + date, and manual USD/THB (MKT-07 fallback). */
export function ManualEntry({
  options,
  today,
  fx,
}: {
  options: ManualInstrumentOption[]
  today: string
  fx: { rate: number | null; date: string | null }
}) {
  const t = useT(systemMessages)
  const locale = useLocale()
  const router = useRouter()

  const [instrument, setInstrument] = useState<ManualInstrumentOption | null>(null)
  const [priceDate, setPriceDate] = useState(today)
  const [price, setPrice] = useState('')
  const [priceErrors, setPriceErrors] = useState<Record<string, string>>({})
  const [savingPrice, setSavingPrice] = useState(false)

  const [fxDate, setFxDate] = useState(today)
  const [rate, setRate] = useState('')
  const [fxErrors, setFxErrors] = useState<Record<string, string>>({})
  const [savingFx, setSavingFx] = useState(false)

  async function savePrice() {
    const errors: Record<string, string> = {}
    if (!instrument) errors.instrumentId = t.errRequired
    if (!priceDate) errors.date = t.errRequired
    if (!price) errors.price = t.errRequired
    setPriceErrors(errors)
    if (Object.keys(errors).length > 0 || !instrument) return
    setSavingPrice(true)
    try {
      const res = await saveManualPriceAction({
        instrumentId: instrument.id,
        date: priceDate,
        price,
      })
      if (!res.ok) {
        setPriceErrors(res.fieldErrors ?? {})
        toast.error(res.error)
        return
      }
      toast.success(t.manualSaved(res.data.symbol))
      setPrice('')
      setInstrument(null)
      router.refresh()
    } finally {
      setSavingPrice(false)
    }
  }

  async function saveFx() {
    const errors: Record<string, string> = {}
    if (!fxDate) errors.date = t.errRequired
    if (!rate) errors.rate = t.errRequired
    setFxErrors(errors)
    if (Object.keys(errors).length > 0) return
    setSavingFx(true)
    try {
      const res = await saveManualFxAction({ date: fxDate, rate })
      if (!res.ok) {
        setFxErrors(res.fieldErrors ?? {})
        toast.error(res.error)
        return
      }
      toast.success(t.fxSaved)
      setRate('')
      router.refresh()
    } finally {
      setSavingFx(false)
    }
  }

  const dateFieldProps = { htmlInput: { max: today }, inputLabel: { shrink: true } }

  return (
    <Stack spacing={2.5} divider={<Divider flexItem />}>
      <Box
        component="form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void savePrice()
        }}
        data-testid="manual-price-form"
      >
        <Stack spacing={3}>
          <Autocomplete<ManualInstrumentOption>
            size="small"
            options={options}
            value={instrument}
            onChange={(_e, v) => {
              setInstrument(v)
              setPriceErrors({})
            }}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            getOptionLabel={(o) => `${o.symbol} — ${o.name}`}
            noOptionsText={t.manualNoOptions}
            renderOption={(props, o) => {
              const { key, ...rest } = props
              return (
                <Box component="li" key={key} {...rest} sx={{ gap: 1.25 }}>
                  <PastelChip tone={MARKET_TONE[o.market]}>{t.market[o.market]}</PastelChip>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {o.symbol}
                    </Typography>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      noWrap
                      sx={{ display: 'block', maxWidth: 280 }}
                    >
                      {o.name}
                    </Typography>
                  </Box>
                </Box>
              )
            }}
            renderInput={(params) => (
              <TextField
                {...params}
                label={t.manualInstrument}
                placeholder={t.manualInstrumentPlaceholder}
                error={!!priceErrors.instrumentId}
                helperText={
                  priceErrors.instrumentId ??
                  (instrument
                    ? instrument.lastClose !== null && instrument.lastDate
                      ? t.manualLast(
                          formatNumber(instrument.lastClose, 4),
                          formatDate(instrument.lastDate, locale),
                        )
                      : t.noPriceYet
                    : undefined)
                }
              />
            )}
          />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
            <TextField
              size="small"
              type="date"
              label={t.manualDate}
              value={priceDate}
              onChange={(e) => setPriceDate(e.target.value)}
              error={!!priceErrors.date}
              helperText={priceErrors.date}
              slotProps={dateFieldProps}
              sx={{ flex: 1 }}
            />
            <NumberField
              size="small"
              label={t.manualPrice}
              value={price}
              onValueChange={setPrice}
              unit={instrument ? (instrument.currency === 'USD' ? '$' : '฿') : undefined}
              error={!!priceErrors.price}
              helperText={priceErrors.price}
              sx={{ flex: 1 }}
            />
          </Stack>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.5}
            sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}
          >
            <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>
              {t.manualNote}
            </Typography>
            <Button type="submit" variant="outlined" loading={savingPrice} sx={{ flexShrink: 0 }}>
              {t.manualSave}
            </Button>
          </Stack>
        </Stack>
      </Box>

      <Box
        component="form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void saveFx()
        }}
        data-testid="manual-fx-form"
      >
        <Typography variant="subtitle2">{t.fxTitle}</Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
          {t.fxSubtitle}
        </Typography>
        <Stack spacing={3}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
            <TextField
              size="small"
              type="date"
              label={t.fxDate}
              value={fxDate}
              onChange={(e) => setFxDate(e.target.value)}
              error={!!fxErrors.date}
              helperText={fxErrors.date}
              slotProps={dateFieldProps}
              sx={{ flex: 1 }}
            />
            <NumberField
              size="small"
              label={t.fxRate}
              value={rate}
              onValueChange={setRate}
              unit="฿"
              error={!!fxErrors.rate}
              helperText={fxErrors.rate}
              sx={{ flex: 1 }}
            />
          </Stack>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.5}
            sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}
          >
            <Typography variant="caption" color="text.secondary" className="tnum" sx={{ flex: 1 }}>
              {fx.rate !== null && fx.date
                ? t.fxLast(formatNumber(fx.rate, 4), formatDate(fx.date, locale))
                : ''}
            </Typography>
            <Button type="submit" variant="outlined" loading={savingFx} sx={{ flexShrink: 0 }}>
              {t.fxSave}
            </Button>
          </Stack>
        </Stack>
      </Box>
    </Stack>
  )
}

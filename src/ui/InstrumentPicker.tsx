'use client'
import Autocomplete from '@mui/material/Autocomplete'
import Box from '@mui/material/Box'
import CircularProgress from '@mui/material/CircularProgress'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { AssetClass, Currency, Market } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { PastelChip } from './Chips'
import { uiMessages } from './messages'

export type InstrumentOption = {
  id: string
  symbol: string
  name: string
  market: Market
  currency: Currency
  assetClass: AssetClass
}

type Candidate = Omit<InstrumentOption, 'id'> & { id?: string; source: string; [k: string]: unknown }

const MARKET_TONE: Record<Market, 'sky' | 'mint' | 'peach' | 'lilac' | 'grey'> = {
  US: 'sky',
  SET: 'mint',
  MAI: 'mint',
  TH_FUND: 'peach',
  CASH: 'grey',
  INDEX: 'lilac',
}
const MARKET_LABEL: Record<Market, string> = {
  US: 'US',
  SET: 'SET',
  MAI: 'mai',
  TH_FUND: 'กองทุน',
  CASH: 'เงินสด',
  INDEX: 'ดัชนี',
}

/**
 * Type-ahead instrument search (local table + live providers). Picking a result that is not
 * in our table yet creates it on the server first, so `onChange` always receives a real id.
 */
export function InstrumentPicker({
  value,
  onChange,
  market,
  label,
  placeholder,
  error,
  helperText,
  disabled,
  autoFocus,
  size = 'small',
}: {
  value: InstrumentOption | null
  onChange: (value: InstrumentOption | null) => void
  /** restrict the search to one market */
  market?: Market
  label?: string
  placeholder?: string
  error?: boolean
  helperText?: string
  disabled?: boolean
  autoFocus?: boolean
  size?: 'small' | 'medium'
}) {
  const t = useT(uiMessages)
  const [input, setInput] = useState('')
  const [options, setOptions] = useState<Candidate[]>([])
  const [loading, setLoading] = useState(false)
  const [resolving, setResolving] = useState(false)
  const seq = useRef(0)

  useEffect(() => {
    const q = input.trim()
    if (q.length < 1) {
      setOptions([])
      return
    }
    const mine = ++seq.current
    setLoading(true)
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q })
        if (market) params.set('market', market)
        const res = await fetch(`/api/instruments/search?${params}`)
        const data = (await res.json()) as { results: Candidate[] }
        if (mine === seq.current) setOptions(data.results ?? [])
      } catch {
        if (mine === seq.current) setOptions([])
      } finally {
        if (mine === seq.current) setLoading(false)
      }
    }, 250)
    return () => clearTimeout(t)
  }, [input, market])

  return (
    <Autocomplete<Candidate | InstrumentOption, false, false, false>
      size={size}
      disabled={disabled || resolving}
      value={value}
      options={options}
      loading={loading}
      filterOptions={(x) => x}
      isOptionEqualToValue={(a, b) => a.symbol === b.symbol && a.market === b.market}
      getOptionLabel={(o) => `${o.symbol} — ${o.name}`}
      noOptionsText={input.trim() ? t.picker.notFound : t.picker.typeToSearch}
      loadingText={t.picker.searching}
      onInputChange={(_e, v, reason) => {
        if (reason === 'input') setInput(v)
      }}
      onChange={async (_e, picked) => {
        if (!picked) return onChange(null)
        if (picked.id) return onChange(picked as InstrumentOption)
        setResolving(true)
        try {
          const res = await fetch('/api/instruments', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(picked),
          })
          if (!res.ok) throw new Error(await res.text())
          const data = (await res.json()) as { instrument: InstrumentOption }
          onChange(data.instrument)
        } catch (err) {
          console.error(err)
          toast.error(t.picker.createFailed)
          onChange(null)
        } finally {
          setResolving(false)
        }
      }}
      renderOption={(props, o) => {
        const { key, ...rest } = props
        return (
          <Box component="li" key={`${o.market}:${o.symbol}:${String(key)}`} {...rest} sx={{ gap: 1.25 }}>
            <PastelChip tone={MARKET_TONE[o.market]}>{MARKET_LABEL[o.market]}</PastelChip>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {o.symbol}
              </Typography>
              <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', maxWidth: 360 }}>
                {o.name}
              </Typography>
            </Box>
          </Box>
        )
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label ?? t.picker.label}
          placeholder={placeholder ?? t.picker.placeholder}
          error={error}
          helperText={helperText}
          autoFocus={autoFocus}
          slotProps={{
            ...params.slotProps,
            input: {
              ...params.slotProps.input,
              endAdornment: (
                <>
                  {(loading || resolving) && <CircularProgress size={16} />}
                  {params.slotProps.input.endAdornment}
                </>
              ),
            },
          }}
        />
      )}
    />
  )
}

'use client'
import InputAdornment from '@mui/material/InputAdornment'
import TextField, { type TextFieldProps } from '@mui/material/TextField'

export type NumberFieldProps = Omit<TextFieldProps, 'value' | 'onChange' | 'type'> & {
  /** string so the user can type "1." or "" without the field fighting back */
  value: string
  onValueChange: (value: string) => void
  /** adornment text, e.g. '฿', '$', '%', 'หน่วย' */
  unit?: string
  unitPosition?: 'start' | 'end'
  allowNegative?: boolean
}

/** Decimal text input (no browser spinners, comma-tolerant). Parse with `Number(v)` or pass the string to Decimal. */
export function NumberField({ value, onValueChange, unit, unitPosition = 'end', allowNegative, slotProps, ...rest }: NumberFieldProps) {
  const pattern = allowNegative ? /^-?\d*\.?\d*$/ : /^\d*\.?\d*$/
  return (
    <TextField
      {...rest}
      value={value}
      onChange={(e) => {
        const v = e.target.value.replace(/,/g, '').trim()
        if (v === '' || pattern.test(v)) onValueChange(v)
      }}
      slotProps={{
        ...slotProps,
        htmlInput: { inputMode: 'decimal', autoComplete: 'off', ...(slotProps as { htmlInput?: object } | undefined)?.htmlInput },
        input: {
          ...(unit
            ? unitPosition === 'start'
              ? { startAdornment: <InputAdornment position="start">{unit}</InputAdornment> }
              : { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> }
            : {}),
          ...(slotProps as { input?: object } | undefined)?.input,
        },
      }}
    />
  )
}

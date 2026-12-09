'use client'
import { DatePicker } from '@mui/x-date-pickers/DatePicker'
import type { SxProps, Theme } from '@mui/material/styles'
import dayjs, { type Dayjs } from 'dayjs'

export type DateFieldProps = {
  label?: string
  /** 'YYYY-MM-DD' or '' (no date) */
  value: string
  /** 'YYYY-MM-DD', or '' when the field is cleared; a half-typed date is not reported (the field shows it as an error) */
  onChange: (value: string) => void
  /** earliest / latest allowed day, 'YYYY-MM-DD' */
  min?: string
  max?: string
  error?: boolean
  helperText?: string
  required?: boolean
  disabled?: boolean
  autoFocus?: boolean
  fullWidth?: boolean
  size?: 'small' | 'medium'
  sx?: SxProps<Theme>
}

const ISO = 'YYYY-MM-DD'
const toDay = (v: string | undefined): Dayjs | undefined => (v ? dayjs(v) : undefined)

/**
 * Date input of the app: "09 ธ.ค. 2026" (always ค.ศ.), typed section by section or picked from a calendar
 * (popover on desktop, sheet on touch screens). Values in and out are Bangkok business dates 'YYYY-MM-DD'.
 */
export function DateField({ label, value, onChange, min, max, error, helperText, required, disabled, autoFocus, fullWidth = true, size = 'small', sx }: DateFieldProps) {
  return (
    <DatePicker
      label={label}
      value={value ? dayjs(value) : null}
      onChange={(d) => {
        if (d === null) onChange('')
        else if (d.isValid()) onChange(d.format(ISO))
      }}
      minDate={toDay(min)}
      maxDate={toDay(max)}
      format="DD MMM YYYY"
      disabled={disabled}
      autoFocus={autoFocus}
      showDaysOutsideCurrentMonth
      // 'dd' → อา จ อ พ พฤ ศ ส (the default first letter makes อ/อ and พ/พ)
      dayOfWeekFormatter={(d) => d.format('dd')}
      sx={sx}
      slotProps={{
        textField: { size, fullWidth, required, error, helperText },
        toolbar: { hidden: true },
        // desktop closes on the day click; the touch sheet needs ตกลง (a tap outside cancels)
        actionBar: ({ pickerVariant }) => ({
          actions: [...(required ? [] : (['clear'] as const)), 'today', ...(pickerVariant === 'mobile' ? (['accept'] as const) : [])],
        }),
      }}
    />
  )
}

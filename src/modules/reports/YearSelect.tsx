'use client'
import MenuItem from '@mui/material/MenuItem'
import TextField from '@mui/material/TextField'
import { useRouter } from 'next/navigation'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { reportsMessages } from './messages'

/** Year picker of the dividend / tax reports (navigates to `?year=`). */
export function YearSelect({ year, years, target }: { year: number; years: number[]; target: 'tax' | 'dividends' }) {
  const t = useT(reportsMessages)
  const router = useRouter()
  return (
    <TextField
      select
      size="small"
      label={t.year}
      value={year}
      className="no-print"
      onChange={(e) => {
        const y = Number(e.target.value)
        router.push(target === 'tax' ? routes.reportTax(y) : routes.reportDividends(y))
      }}
      sx={{ minWidth: 150 }}
      slotProps={{ htmlInput: { 'data-testid': `${target}-year` } }}
    >
      {years.map((y) => (
        <MenuItem key={y} value={y}>
          {t.yearOption(y)}
        </MenuItem>
      ))}
    </TextField>
  )
}

'use client'
import MenuItem from '@mui/material/MenuItem'
import TextField from '@mui/material/TextField'
import { useRouter } from 'next/navigation'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { taxMessages } from './messages'

/** Tax-year picker for the planner and the config page. Years without rules are marked. */
export function YearSwitcher({
  year,
  years,
  currentYear,
  target = 'planner',
}: {
  year: number
  years: { taxYear: number; verified: boolean }[]
  currentYear: number
  target?: 'planner' | 'config'
}) {
  const t = useT(taxMessages)
  const router = useRouter()
  const known = new Map(years.map((y) => [y.taxYear, y]))
  const all = [...new Set([...known.keys(), currentYear, year])].sort((a, b) => b - a)
  return (
    <TextField
      select
      size="small"
      label={t.yearLabel}
      value={year}
      onChange={(e) => {
        const y = Number(e.target.value)
        router.push(target === 'config' ? routes.taxConfig(y) : routes.tax(y))
      }}
      sx={{ minWidth: 170 }}
    >
      {all.map((y) => {
        const cfg = known.get(y)
        return (
          <MenuItem key={y} value={y}>
            {t.yearOption(y)}
            {!cfg ? ` · ${t.yearNoConfig}` : !cfg.verified ? ` · ${t.yearUnverified}` : ''}
          </MenuItem>
        )
      })}
    </TextField>
  )
}

'use client'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import { useT } from '@/i18n/client'
import type { PeriodKey } from '@/server/reports/performance'
import { reportsMessages } from './messages'

const KEYS: PeriodKey[] = ['YTD', '1Y', 'ALL']

export function PeriodToggle({ value, onChange }: { value: PeriodKey; onChange: (v: PeriodKey) => void }) {
  const t = useT(reportsMessages)
  return (
    <ToggleButtonGroup
      size="small"
      exclusive
      value={value}
      onChange={(_, v: PeriodKey | null) => v && onChange(v)}
      aria-label="period"
      sx={{ '& .MuiToggleButton-root': { px: 1.5, textTransform: 'none' } }}
    >
      {KEYS.map((k) => (
        <ToggleButton key={k} value={k} data-testid={`period-${k}`}>
          {t.periods[k]}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}

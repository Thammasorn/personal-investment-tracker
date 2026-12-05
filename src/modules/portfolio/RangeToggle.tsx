'use client'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import { useT } from '@/i18n/client'
import { portfolioMessages } from './messages'
import { RANGES, type RangeKey } from './meta'

export function RangeToggle({ value, onChange }: { value: RangeKey; onChange: (v: RangeKey) => void }) {
  const t = useT(portfolioMessages)
  return (
    <ToggleButtonGroup
      size="small"
      exclusive
      value={value}
      onChange={(_e, v: RangeKey | null) => v && onChange(v)}
      sx={{ '& .MuiToggleButton-root': { px: 1.1, py: 0.25, fontSize: '0.75rem', lineHeight: 1.6 } }}
    >
      {RANGES.map((r) => (
        <ToggleButton key={r} value={r}>
          {t.ranges[r]}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}

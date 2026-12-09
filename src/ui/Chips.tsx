import Box from '@mui/material/Box'
import type { SxProps, Theme } from '@mui/material/styles'
import type { ReactNode } from 'react'
import type { PortfolioStatus, Severity } from '@/domain/enums'
import { SEVERITY_TONE, STATUS_TONE, pastel, type PastelName } from '@/theme/tokens'
import { iconize } from './Glyph'

/** Soft tinted pill — the app's standard tag / badge. */
export function PastelChip({
  tone = 'accent',
  children,
  icon,
  sx,
  size = 'small',
}: {
  tone?: PastelName
  children: ReactNode
  icon?: ReactNode
  sx?: SxProps<Theme>
  size?: 'small' | 'medium'
}) {
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.5,
        px: size === 'small' ? 1 : 1.5,
        py: size === 'small' ? 0.25 : 0.5,
        borderRadius: 999,
        fontSize: size === 'small' ? '0.75rem' : '0.82rem',
        fontWeight: 600,
        lineHeight: 1.5,
        bgcolor: pastel[tone].bg,
        color: pastel[tone].fg,
        whiteSpace: 'nowrap',
        '& svg': { fontSize: '1.15em', verticalAlign: 'middle', flexShrink: 0 },
        ...sx,
      }}
    >
      {icon}
      {iconize(children)}
    </Box>
  )
}

const STATUS_LABEL: Record<PortfolioStatus, { th: string; en: string }> = {
  GREEN: { th: 'ตามแผน', en: 'On track' },
  YELLOW: { th: 'ควรดู', en: 'Review' },
  RED: { th: 'ต้องตัดสินใจ', en: 'Decide' },
}

/** BR-05 traffic light. */
export function StatusChip({ status, locale = 'th', label }: { status: PortfolioStatus; locale?: 'th' | 'en'; label?: ReactNode }) {
  const tone = STATUS_TONE[status]
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        px: 1,
        py: 0.25,
        borderRadius: 999,
        fontSize: '0.75rem',
        fontWeight: 600,
        bgcolor: tone.bg,
        color: tone.fg,
        whiteSpace: 'nowrap',
      }}
    >
      <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: tone.main }} />
      {label ?? STATUS_LABEL[status][locale]}
    </Box>
  )
}

export function StatusDot({ status, size = 10 }: { status: PortfolioStatus; size?: number }) {
  return (
    <Box
      component="span"
      sx={{ display: 'inline-block', width: size, height: size, borderRadius: '50%', bgcolor: STATUS_TONE[status].main, flexShrink: 0 }}
    />
  )
}

const SEVERITY_LABEL: Record<Severity, { th: string; en: string }> = {
  INFO: { th: 'แจ้งให้ทราบ', en: 'Info' },
  NORMAL: { th: 'ควรพิจารณา', en: 'Consider' },
  CRITICAL: { th: 'เร่งด่วน', en: 'Urgent' },
}

export function SeverityChip({ severity, locale = 'th' }: { severity: Severity; locale?: 'th' | 'en' }) {
  const tone = SEVERITY_TONE[severity]
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        px: 1,
        py: 0.25,
        borderRadius: 999,
        fontSize: '0.72rem',
        fontWeight: 600,
        bgcolor: tone.bg,
        color: tone.fg,
        whiteSpace: 'nowrap',
      }}
    >
      {SEVERITY_LABEL[severity][locale]}
    </Box>
  )
}

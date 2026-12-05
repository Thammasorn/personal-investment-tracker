import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { SxProps, Theme } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { pastel, type PastelName } from '@/theme/tokens'

/** Page title row: title + optional subtitle on the left, actions on the right. */
export function PageHeader({
  title,
  subtitle,
  actions,
  icon,
}: {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  icon?: ReactNode
}) {
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1.5}
      sx={{ mb: 3, alignItems: { xs: 'flex-start', sm: 'center' }, justifyContent: 'space-between' }}
    >
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', minWidth: 0 }}>
        {icon}
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h3" component="h1" sx={{ fontSize: { xs: '1.25rem', sm: '1.375rem' } }}>
            {title}
          </Typography>
          {subtitle && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
              {subtitle}
            </Typography>
          )}
        </Box>
      </Stack>
      {actions && (
        <Stack direction="row" spacing={1} className="no-print" sx={{ flexWrap: 'wrap', rowGap: 1 }}>
          {actions}
        </Stack>
      )}
    </Stack>
  )
}

/** The standard content container: white rounded card with an optional header. */
export function SectionCard({
  title,
  subtitle,
  action,
  children,
  sx,
  dense,
  tone,
  id,
}: {
  title?: ReactNode
  subtitle?: ReactNode
  action?: ReactNode
  children?: ReactNode
  sx?: SxProps<Theme>
  /** no body padding (tables / lists that go edge to edge) */
  dense?: boolean
  /** tinted pastel background instead of white */
  tone?: PastelName
  id?: string
}) {
  return (
    <Paper
      id={id}
      variant="outlined"
      sx={{
        overflow: 'hidden',
        ...(tone ? { bgcolor: pastel[tone].bg, borderColor: 'transparent' } : {}),
        ...sx,
      }}
    >
      {(title || action) && (
        <Stack
          direction="row"
          spacing={1}
          sx={{ px: 2.5, pt: 2, pb: dense ? 1.5 : 0.5, alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h6" component="h2">
              {title}
            </Typography>
            {subtitle && (
              <Typography variant="caption" color="text.secondary">
                {subtitle}
              </Typography>
            )}
          </Box>
          {action && <Box sx={{ flexShrink: 0 }}>{action}</Box>}
        </Stack>
      )}
      <Box sx={dense ? undefined : { p: 2.5, pt: title || action ? 1.5 : 2.5 }}>{children}</Box>
    </Paper>
  )
}

/** Small KPI tile: label, big value, optional footer (delta / helper). */
export function StatCard({
  label,
  value,
  footer,
  icon,
  tone = 'lavender',
  sx,
}: {
  label: ReactNode
  value: ReactNode
  footer?: ReactNode
  icon?: ReactNode
  tone?: PastelName
  sx?: SxProps<Theme>
}) {
  return (
    <Paper variant="outlined" sx={{ p: 2.25, height: '100%', ...sx }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
        {icon && <PastelIcon tone={tone}>{icon}</PastelIcon>}
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            {label}
          </Typography>
          <Typography component="div" sx={{ fontSize: '1.35rem', fontWeight: 700, lineHeight: 1.3 }} className="tnum">
            {value}
          </Typography>
          {footer && (
            <Box sx={{ mt: 0.5, fontSize: '0.8rem', color: 'text.secondary' }}>{footer}</Box>
          )}
        </Box>
      </Stack>
    </Paper>
  )
}

/** Rounded pastel tile for an icon or an emoji. */
export function PastelIcon({
  tone = 'lavender',
  size = 40,
  children,
  sx,
}: {
  tone?: PastelName
  size?: number
  children: ReactNode
  sx?: SxProps<Theme>
}) {
  return (
    <Box
      sx={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: `${Math.round(size * 0.32)}px`,
        display: 'grid',
        placeItems: 'center',
        bgcolor: pastel[tone].bg,
        color: pastel[tone].fg,
        fontSize: size * 0.5,
        lineHeight: 1,
        '& svg': { fontSize: size * 0.55 },
        ...sx,
      }}
    >
      {children}
    </Box>
  )
}

export function EmptyState({
  icon = '🌱',
  title,
  description,
  action,
  compact,
}: {
  icon?: ReactNode
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  compact?: boolean
}) {
  return (
    <Stack spacing={1} sx={{ alignItems: 'center', textAlign: 'center', py: compact ? 3 : 6, px: 2 }}>
      <Box sx={{ fontSize: compact ? 32 : 44, lineHeight: 1 }}>{icon}</Box>
      <Typography variant="h6">{title}</Typography>
      {description && (
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 420 }}>
          {description}
        </Typography>
      )}
      {action && <Box sx={{ pt: 1 }}>{action}</Box>}
    </Stack>
  )
}

/** Label / value row for detail panels. */
export function KeyValue({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between', py: 0.75, alignItems: 'baseline' }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2" component="div" sx={{ fontWeight: 500, textAlign: 'right' }}>
        {value}
      </Typography>
    </Stack>
  )
}

import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { SxProps, Theme } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { pastel, type PastelName } from '@/theme/tokens'
import { Glyph, iconize } from './Glyph'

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
      sx={{ mb: { xs: 2.5, md: 3.5 }, alignItems: { xs: 'flex-start', sm: 'center' }, justifyContent: 'space-between' }}
    >
      {/* the icon sits level with the title, also when the subtitle wraps on a phone */}
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start', minWidth: 0 }}>
        {icon && (
          // one title line tall (font size × line-height 1.25), so the icon centres on the first line
          <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0, minHeight: { xs: '1.875rem', md: '2.34rem' } }}>{icon}</Box>
        )}
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h3" component="h1" sx={{ fontSize: { xs: '1.5rem', md: '1.875rem' }, lineHeight: 1.25 }}>
            {iconize(title)}
          </Typography>
          {subtitle && (
            <Typography variant="body1" color="text.secondary" sx={{ mt: 0.5 }}>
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

/** The standard content container: borderless rounded card with an optional header. */
export function SectionCard({
  title,
  subtitle,
  action,
  children,
  sx,
  dense,
  tone,
  inverted,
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
  /** the one dark "feature" card of a light page — its content reads the dark tokens; no effect in dark mode */
  inverted?: boolean
  id?: string
}) {
  return (
    <Paper
      id={id}
      variant="outlined"
      className={inverted ? 'dark' : undefined}
      sx={{
        overflow: 'hidden',
        ...(tone ? { bgcolor: pastel[tone].bg, borderColor: 'transparent' } : {}),
        ...(inverted ? { bgcolor: 'var(--pt-surface)', color: 'var(--pt-text)' } : {}),
        ...sx,
      }}
    >
      {(title || action) && (
        <Stack
          direction="row"
          spacing={1}
          sx={{ px: 2.5, pt: 2.25, pb: dense ? 1.5 : 0.5, alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h6" component="h2" sx={{ fontSize: '1.0625rem' }}>
              {iconize(title)}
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

/** Small KPI tile: label (+ round icon), big value, optional footer (delta / helper). */
export function StatCard({
  label,
  value,
  footer,
  icon,
  tone = 'accent',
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
    <Paper variant="outlined" sx={{ p: { xs: 2, md: 2.25 }, height: '100%', ...sx }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', minHeight: 36 }}>
        <Typography variant="body2" color="text.secondary" sx={{ minWidth: 0 }}>
          {label}
        </Typography>
        {icon && (
          <PastelIcon tone={tone} size={36}>
            {icon}
          </PastelIcon>
        )}
      </Stack>
      <Typography component="div" sx={{ mt: 1, fontSize: { xs: '1.3rem', md: '1.45rem' }, fontWeight: 600, lineHeight: 1.25 }} className="tnum">
        {value}
      </Typography>
      {footer && <Box sx={{ mt: 0.75, fontSize: '0.8rem', color: 'text.secondary' }}>{footer}</Box>}
    </Paper>
  )
}

/** Round tinted tile for an icon — a Material icon element, or an icon key (see `Glyph`). */
export function PastelIcon({
  tone = 'accent',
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
        borderRadius: '50%',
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
      {typeof children === 'string' ? <Glyph icon={children} /> : children}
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
      <Box
        sx={{
          width: compact ? 56 : 80,
          height: compact ? 56 : 80,
          mb: 0.5,
          borderRadius: '50%',
          display: 'grid',
          placeItems: 'center',
          bgcolor: 'var(--pt-grey-bg)',
          color: 'text.secondary',
          fontSize: compact ? 26 : 36,
          lineHeight: 1,
          '& svg': { fontSize: compact ? 28 : 38 },
        }}
      >
        {typeof icon === 'string' ? <Glyph icon={icon} /> : icon}
      </Box>
      <Typography variant="h6">{iconize(title)}</Typography>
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

'use client'
import ChevronLeftOutlinedIcon from '@mui/icons-material/ChevronLeftOutlined'
import NorthEastOutlinedIcon from '@mui/icons-material/NorthEastOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import List from '@mui/material/List'
import ListItemButton from '@mui/material/ListItemButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import Paper from '@mui/material/Paper'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { SOLID, pastel } from '@/theme/tokens'
import { settingsMessages } from './messages'
import { SETTINGS_GROUPS, SETTINGS_SECTIONS } from './sections'

/**
 * Frame shared by every /settings page: a sticky sub-navigation on desktop, and on phones a
 * "‹ ตั้งค่า" link back to the hub (where the same sections are shown as cards).
 */
export function SettingsFrame({ children }: { children: ReactNode }) {
  const t = useT(settingsMessages)
  const pathname = usePathname()
  const isHub = pathname === routes.settings()

  return (
    <Box sx={{ display: { xs: 'block', md: 'grid' }, gridTemplateColumns: '232px minmax(0, 1fr)', gap: 3, alignItems: 'start' }}>
      <Paper
        component="nav"
        variant="outlined"
        aria-label={t.title}
        className="no-print"
        sx={{ display: { xs: 'none', md: 'block' }, position: 'sticky', top: 72, p: 1, maxHeight: 'calc(100dvh - 96px)', overflowY: 'auto' }}
      >
        {SETTINGS_GROUPS.map((group) => (
          <Box key={group} sx={{ '&:not(:first-of-type)': { mt: 1 } }}>
            <Typography variant="overline" color="text.secondary" sx={{ px: 1.5, display: 'block' }}>
              {t.groups[group]}
            </Typography>
            <List disablePadding>
              {SETTINGS_SECTIONS.filter((s) => s.group === group).map((s) => {
                const active = !s.external && (pathname === s.href || pathname.startsWith(`${s.href}/`))
                return (
                  <ListItemButton
                    key={s.key}
                    component={Link}
                    href={s.href}
                    selected={active}
                    aria-current={active ? 'page' : undefined}
                    sx={{
                      py: 0.5,
                      px: 1,
                      mb: 0.25,
                      borderRadius: '12px',
                      '&.Mui-selected': { bgcolor: SOLID.bg, '&:hover': { bgcolor: SOLID.bg } },
                    }}
                  >
                    <ListItemIcon
                      sx={{
                        minWidth: 0,
                        mr: 1.25,
                        width: 28,
                        height: 28,
                        borderRadius: '9px',
                        display: 'grid',
                        placeItems: 'center',
                        bgcolor: active ? 'var(--pt-solid-2)' : pastel[s.tone].bg,
                        color: active ? 'var(--pt-solid-2-fg)' : pastel[s.tone].fg,
                        '& svg': { fontSize: 17 },
                      }}
                    >
                      {s.icon}
                    </ListItemIcon>
                    <ListItemText
                      primary={t.sections[s.key].title}
                      slotProps={{
                        primary: { sx: { fontSize: '0.875rem', fontWeight: active ? 600 : 500, color: active ? SOLID.fg : 'text.primary' } },
                      }}
                    />
                    {s.external && <NorthEastOutlinedIcon aria-label={t.hub.opensElsewhere} sx={{ fontSize: 14, color: 'text.disabled' }} />}
                  </ListItemButton>
                )
              })}
            </List>
          </Box>
        ))}
      </Paper>

      <Box sx={{ minWidth: 0, maxWidth: 920 }}>
        {!isHub && (
          <Button
            component={Link}
            href={routes.settings()}
            size="small"
            color="inherit"
            startIcon={<ChevronLeftOutlinedIcon />}
            className="no-print"
            sx={{ display: { xs: 'inline-flex', md: 'none' }, ml: -1.25, mb: 0.5, color: 'text.secondary' }}
          >
            {t.backToSettings}
          </Button>
        )}
        {children}
      </Box>
    </Box>
  )
}

'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined'
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined'
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined'
import MenuOutlinedIcon from '@mui/icons-material/MenuOutlined'
import TranslateOutlinedIcon from '@mui/icons-material/TranslateOutlined'
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined'
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined'
import Avatar from '@mui/material/Avatar'
import Badge from '@mui/material/Badge'
import BottomNavigation from '@mui/material/BottomNavigation'
import BottomNavigationAction from '@mui/material/BottomNavigationAction'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Divider from '@mui/material/Divider'
import Drawer from '@mui/material/Drawer'
import Fab from '@mui/material/Fab'
import IconButton from '@mui/material/IconButton'
import List from '@mui/material/List'
import ListItemButton from '@mui/material/ListItemButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { useColorScheme } from '@mui/material/styles'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useState, useTransition, type ReactNode } from 'react'
import { useLocale, useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { NotificationBell } from '@/modules/alerts/NotificationBell'
import { QuickAddDialog } from '@/modules/portfolio/QuickAddDialog'
import { ACCENT, SOLID } from '@/theme/tokens'
import { usePrivacy } from '@/ui/PrivacyProvider'
import { setLocaleAction, setThemeAction, signOutAction } from './actions'
import { FabProvider, fabHiddenOn } from './fab'
import { shellMessages } from './messages'
import { BOTTOM_NAV_KEYS, NAV_GROUPS, isActive, navItem, type NavKey } from './nav'

const SIDEBAR_W = 264
/** round surface-coloured buttons of the top bar (the bell comes from the alerts module) */
const ROUND_BTN = { width: 42, height: 42, bgcolor: 'var(--pt-surface)', color: 'text.primary', '&:hover': { bgcolor: 'var(--pt-surface)', filter: 'brightness(0.97)' } } as const

function Logo({ compact }: { compact?: boolean }) {
  const t = useT(shellMessages)
  return (
    <Stack direction="row" spacing={1.25} component={Link} href={routes.home()} sx={{ alignItems: 'center', textDecoration: 'none', color: 'inherit' }}>
      <Box
        sx={{
          width: 38,
          height: 38,
          borderRadius: '12px',
          display: 'grid',
          placeItems: 'center',
          fontWeight: 700,
          fontSize: 19,
          color: ACCENT.fg,
          bgcolor: ACCENT.bg,
        }}
      >
        P
      </Box>
      {!compact && (
        <Box>
          <Typography sx={{ fontWeight: 600, lineHeight: 1.15, fontSize: '1.125rem' }}>{t.appName}</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.2 }}>
            {t.tagline}
          </Typography>
        </Box>
      )}
    </Stack>
  )
}

function NavList({ openActions, onNavigate, exclude = [] }: { openActions: number; onNavigate?: () => void; /** items shown elsewhere (the phone's bottom bar) */ exclude?: NavKey[] }) {
  const t = useT(shellMessages)
  const pathname = usePathname()
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => !exclude.includes(i.key)) })).filter((g) => g.items.length > 0)
  return (
    <Box component="nav" sx={{ px: 2, pb: 2, overflowY: 'auto', flex: 1 }}>
      {groups.map((g) => (
        <Box key={g.key} sx={{ mt: 2 }}>
          <Typography variant="overline" color="text.secondary" sx={{ px: 1.5 }}>
            {t.groups[g.key]}
          </Typography>
          <List disablePadding sx={{ mt: 0.5 }}>
            {g.items.map((item) => {
              const active = isActive(item, pathname)
              return (
                <ListItemButton
                  key={item.key}
                  component={Link}
                  href={item.href}
                  onClick={onNavigate}
                  selected={active}
                  sx={{
                    p: 0.5,
                    pr: 1.5,
                    mb: 0.5,
                    borderRadius: 999,
                    '&.Mui-selected': { bgcolor: SOLID.bg, '&:hover': { bgcolor: SOLID.bg } },
                  }}
                >
                  <ListItemIcon
                    sx={{
                      minWidth: 0,
                      mr: 1.5,
                      width: 36,
                      height: 36,
                      borderRadius: '50%',
                      display: 'grid',
                      placeItems: 'center',
                      bgcolor: active ? 'var(--pt-solid-2)' : 'var(--pt-surface)',
                      color: active ? 'var(--pt-solid-2-fg)' : 'text.primary',
                      '& svg': { fontSize: 19 },
                    }}
                  >
                    {item.icon}
                  </ListItemIcon>
                  <ListItemText
                    primary={t.nav[item.key]}
                    slotProps={{
                      primary: { sx: { fontSize: '0.92rem', fontWeight: active ? 600 : 500, color: active ? SOLID.fg : 'text.primary' } },
                    }}
                  />
                  {item.key === 'inbox' && openActions > 0 && (
                    <Box
                      sx={{
                        minWidth: 24,
                        height: 24,
                        px: 0.75,
                        borderRadius: 999,
                        display: 'grid',
                        placeItems: 'center',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        // the one red attention counter of the app (the bell's unread count stays neutral)
                        bgcolor: 'error.main',
                        color: 'error.contrastText',
                      }}
                    >
                      {openActions}
                    </Box>
                  )}
                </ListItemButton>
              )
            })}
          </List>
        </Box>
      ))}
    </Box>
  )
}

/** Bottom-bar icon; the current section sits in a lime capsule. */
function BottomIcon({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <Box
      component="span"
      sx={{
        display: 'grid',
        placeItems: 'center',
        width: 52,
        height: 30,
        mb: 0.25,
        borderRadius: 999,
        bgcolor: active ? ACCENT.bg : 'transparent',
        color: active ? ACCENT.fg : 'inherit',
        '& svg': { fontSize: 22 },
      }}
    >
      {children}
    </Box>
  )
}

/** Mobile quick-add FAB (above the bottom bar); hidden where the page's own bottom controls live. */
function QuickAddFab({ label, hiddenByPage, onClick }: { label: string; hiddenByPage: boolean; onClick: () => void }) {
  const pathname = usePathname()
  const search = useSearchParams()
  if (hiddenByPage || fabHiddenOn(pathname, search)) return null
  return <FabButton label={label} onClick={onClick} />
}

function FabButton({ label, onClick }: { label: string; onClick: () => void }) {
  // while the FAB is on screen, phone layouts keep their trailing controls clear of it
  // (`--pt-fab-gutter`, read by e.g. the TableToolbar of @/ui)
  useEffect(() => {
    document.documentElement.style.setProperty('--pt-fab-gutter', '64px')
    return () => {
      document.documentElement.style.removeProperty('--pt-fab-gutter')
    }
  }, [])
  return (
    <Fab
      color="primary"
      aria-label={label}
      className="no-print"
      onClick={onClick}
      data-testid="quick-add-fab"
      sx={{ display: { xs: 'flex', md: 'none' }, position: 'fixed', right: 16, bottom: 'calc(92px + env(safe-area-inset-bottom))', zIndex: 1200 }}
    >
      <AddOutlinedIcon />
    </Fab>
  )
}

function TopActions({ user }: { user: { name: string; email: string } }) {
  const t = useT(shellMessages)
  const locale = useLocale()
  const router = useRouter()
  const { hidden, toggle } = usePrivacy()
  const { mode, systemMode, setMode } = useColorScheme()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [, startTransition] = useTransition()
  const dark = (mode === 'system' ? systemMode : mode) === 'dark'

  return (
    <Stack
      direction="row"
      spacing={1}
      sx={{
        alignItems: 'center',
        '& > .MuiIconButton-root': ROUND_BTN,
        // a small count on the icon's corner, so the bell stays visible
        '& .MuiBadge-badge': { height: 16, minWidth: 16, px: 0.5, fontSize: '0.62rem', lineHeight: '16px' },
      }}
    >
      <Tooltip title={hidden ? t.privacyOff : t.privacyOn}>
        <IconButton onClick={toggle} aria-label={hidden ? t.privacyOff : t.privacyOn} data-testid="privacy-toggle">
          {hidden ? <VisibilityOffOutlinedIcon /> : <VisibilityOutlinedIcon />}
        </IconButton>
      </Tooltip>
      <Tooltip title={dark ? t.themeLight : t.themeDark}>
        <IconButton
          aria-label={dark ? t.themeLight : t.themeDark}
          onClick={() => {
            const next = dark ? 'light' : 'dark'
            setMode(next)
            startTransition(() => void setThemeAction(next))
          }}
        >
          {dark ? <LightModeOutlinedIcon /> : <DarkModeOutlinedIcon />}
        </IconButton>
      </Tooltip>
      {/* the bell's unread count is neutral (alerts module) — the inbox badge is the only red one */}
      <NotificationBell />
      <IconButton onClick={(e) => setAnchor(e.currentTarget)} aria-label={user.name} sx={{ p: 0 }}>
        <Avatar sx={{ width: 42, height: 42, fontSize: 16, fontWeight: 600, bgcolor: ACCENT.bg, color: ACCENT.fg }}>
          {user.name.trim().charAt(0).toUpperCase() || 'U'}
        </Avatar>
      </IconButton>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)} slotProps={{ paper: { sx: { minWidth: 220, mt: 1 } } }}>
        <Box sx={{ px: 2, py: 1 }}>
          <Typography sx={{ fontWeight: 600 }}>{user.name}</Typography>
          <Typography variant="caption" color="text.secondary">
            {user.email}
          </Typography>
        </Box>
        <Divider />
        <MenuItem
          onClick={() => {
            setAnchor(null)
            startTransition(async () => {
              await setLocaleAction(locale === 'th' ? 'en' : 'th')
              router.refresh()
            })
          }}
        >
          <ListItemIcon>
            <TranslateOutlinedIcon fontSize="small" />
          </ListItemIcon>
          {t.language}
        </MenuItem>
        <MenuItem component={Link} href={routes.settings()} onClick={() => setAnchor(null)}>
          <ListItemIcon>
            <MenuOutlinedIcon fontSize="small" />
          </ListItemIcon>
          {t.nav.settings}
        </MenuItem>
        <MenuItem onClick={() => startTransition(() => void signOutAction())}>
          <ListItemIcon>
            <LogoutOutlinedIcon fontSize="small" />
          </ListItemIcon>
          {t.signOut}
        </MenuItem>
      </Menu>
    </Stack>
  )
}

export function AppShell({
  user,
  openActions,
  children,
}: {
  user: { name: string; email: string }
  openActions: number
  children: ReactNode
}) {
  const t = useT(shellMessages)
  const pathname = usePathname()
  const router = useRouter()
  const [drawer, setDrawer] = useState(false)
  const [quickAdd, setQuickAdd] = useState(false)
  const [fabHiddenByPage, setFabHiddenByPage] = useState(false)

  const bottomValue = BOTTOM_NAV_KEYS.find((k) => isActive(navItem(k), pathname)) ?? 'more'
  // the first-run tour is chrome-free on phones: no bottom bar (and no FAB, see ./fab)
  const chromeless = pathname === '/onboarding' || pathname.startsWith('/onboarding/')

  return (
    <FabProvider onHiddenChange={setFabHiddenByPage}>
    <Box sx={{ display: 'flex', minHeight: '100dvh', bgcolor: 'background.default' }}>
      {/* desktop sidebar */}
      <Box
        component="aside"
        className="no-print"
        sx={{
          display: { xs: 'none', md: 'flex' },
          flexDirection: 'column',
          width: SIDEBAR_W,
          flexShrink: 0,
          position: 'sticky',
          top: 0,
          height: '100dvh',
        }}
      >
        <Box sx={{ px: 3, pt: 3, pb: 2 }}>
          <Logo />
        </Box>
        <Box sx={{ px: 2, pb: 0.5 }}>
          <Button
            fullWidth
            size="large"
            variant="contained"
            startIcon={<AddOutlinedIcon />}
            onClick={() => setQuickAdd(true)}
            data-testid="quick-add"
            sx={{ bgcolor: ACCENT.bg, color: ACCENT.fg, '&:hover': { bgcolor: ACCENT.bg, filter: 'brightness(0.95)' } }}
          >
            {t.quickAdd}
          </Button>
        </Box>
        <NavList openActions={openActions} />
      </Box>

      {/* main column */}
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <Box
          component="header"
          className="no-print"
          sx={{
            position: 'sticky',
            top: 0,
            zIndex: 1100,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1,
            px: { xs: 2, md: 4 },
            pl: { md: 1 },
            py: { xs: 1, md: 2 },
            minHeight: 60,
            backdropFilter: 'saturate(1.2) blur(10px)',
            bgcolor: 'color-mix(in srgb, var(--pt-bg) 82%, transparent)',
          }}
        >
          <Box sx={{ display: { xs: 'block', md: 'none' } }}>
            <Logo compact />
          </Box>
          <Box sx={{ display: { xs: 'none', md: 'block' } }} />
          <TopActions user={user} />
        </Box>

        <Box component="main" sx={{ flex: 1, px: { xs: 2, md: 4 }, pl: { md: 1 }, pt: { xs: 1, md: 0.5 }, pb: { xs: chromeless ? 'calc(24px + env(safe-area-inset-bottom))' : 'calc(168px + env(safe-area-inset-bottom))', md: 6 }, width: '100%', maxWidth: 1400, mx: 'auto' }}>
          {children}
        </Box>
      </Box>

      {/* mobile: quick-add FAB + bottom navigation + "more" drawer */}
      <Suspense fallback={null}>
        <QuickAddFab label={t.quickAdd} hiddenByPage={fabHiddenByPage} onClick={() => setQuickAdd(true)} />
      </Suspense>
      <Paper
        className="no-print"
        elevation={0}
        sx={{
          display: { xs: chromeless ? 'none' : 'block', md: 'none' },
          position: 'fixed',
          left: 12,
          right: 12,
          bottom: 'calc(12px + env(safe-area-inset-bottom))',
          zIndex: 1150,
          border: '1px solid var(--pt-border)',
          borderRadius: 999,
          boxShadow: 'var(--pt-shadow)',
          overflow: 'hidden',
        }}
      >
        <BottomNavigation
          showLabels
          value={bottomValue}
          onChange={(_e, v: NavKey | 'more') => {
            if (v === 'more') setDrawer(true)
            else router.push(navItem(v).href)
          }}
          sx={{ height: 64, px: 0.5, bgcolor: 'transparent', '& .MuiBottomNavigationAction-root': { minWidth: 0, px: 0, color: 'text.secondary', '&.Mui-selected': { color: 'text.primary' } } }}
        >
          {BOTTOM_NAV_KEYS.map((key) => (
            <BottomNavigationAction
              key={key}
              value={key}
              label={t.navShort[key as keyof typeof t.navShort]}
              data-testid={`bottom-nav-${key}`}
              icon={
                <BottomIcon active={bottomValue === key}>
                  {key === 'inbox' ? (
                    <Badge badgeContent={openActions} color="error" max={99}>
                      <Box component="span" sx={{ display: 'grid' }}>
                        {navItem(key).icon}
                      </Box>
                    </Badge>
                  ) : (
                    navItem(key).icon
                  )}
                </BottomIcon>
              }
            />
          ))}
          <BottomNavigationAction
            value="more"
            label={t.navShort.more}
            icon={
              <BottomIcon active={bottomValue === 'more'}>
                <MenuOutlinedIcon />
              </BottomIcon>
            }
            data-testid="bottom-nav-more"
          />
        </BottomNavigation>
      </Paper>
      <Drawer
        anchor="bottom"
        open={drawer}
        onClose={() => setDrawer(false)}
        slotProps={{ paper: { sx: { borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: '82dvh', pb: 'env(safe-area-inset-bottom)', bgcolor: 'background.default' } } }}
      >
        <Box sx={{ width: 40, height: 4, borderRadius: 2, bgcolor: 'var(--pt-border)', mx: 'auto', mt: 1.25 }} />
        <NavList openActions={openActions} onNavigate={() => setDrawer(false)} exclude={BOTTOM_NAV_KEYS} />
      </Drawer>

      <QuickAddDialog open={quickAdd} onClose={() => setQuickAdd(false)} />
    </Box>
    </FabProvider>
  )
}

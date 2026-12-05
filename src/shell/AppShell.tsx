'use client'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import DarkModeRoundedIcon from '@mui/icons-material/DarkModeRounded'
import EditNoteRoundedIcon from '@mui/icons-material/EditNoteRounded'
import HomeRoundedIcon from '@mui/icons-material/HomeRounded'
import LightModeRoundedIcon from '@mui/icons-material/LightModeRounded'
import LogoutRoundedIcon from '@mui/icons-material/LogoutRounded'
import MenuRoundedIcon from '@mui/icons-material/MenuRounded'
import PieChartRoundedIcon from '@mui/icons-material/PieChartRounded'
import TranslateRoundedIcon from '@mui/icons-material/TranslateRounded'
import VisibilityOffRoundedIcon from '@mui/icons-material/VisibilityOffRounded'
import VisibilityRoundedIcon from '@mui/icons-material/VisibilityRounded'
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
import { usePathname, useRouter } from 'next/navigation'
import { useState, useTransition, type ReactNode } from 'react'
import { useLocale, useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { NotificationBell } from '@/modules/alerts/NotificationBell'
import { QuickAddDialog } from '@/modules/portfolio/QuickAddDialog'
import { pastel } from '@/theme/tokens'
import { usePrivacy } from '@/ui/PrivacyProvider'
import { setLocaleAction, setThemeAction, signOutAction } from './actions'
import { shellMessages } from './messages'
import { NAV_GROUPS, isActive } from './nav'

const SIDEBAR_W = 252

function Logo({ compact }: { compact?: boolean }) {
  const t = useT(shellMessages)
  return (
    <Stack direction="row" spacing={1.25} component={Link} href={routes.home()} sx={{ alignItems: 'center', textDecoration: 'none', color: 'inherit' }}>
      <Box
        sx={{
          width: 36,
          height: 36,
          borderRadius: '12px',
          display: 'grid',
          placeItems: 'center',
          fontWeight: 700,
          fontSize: 18,
          color: '#fff',
          background: 'linear-gradient(135deg, #8E9BF0 0%, #C3A6F0 55%, #F2A0BF 100%)',
        }}
      >
        P
      </Box>
      {!compact && (
        <Box>
          <Typography sx={{ fontWeight: 700, lineHeight: 1.1, fontSize: '1.05rem' }}>{t.appName}</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.2 }}>
            {t.tagline}
          </Typography>
        </Box>
      )}
    </Stack>
  )
}

function NavList({ openActions, onNavigate }: { openActions: number; onNavigate?: () => void }) {
  const t = useT(shellMessages)
  const pathname = usePathname()
  return (
    <Box component="nav" sx={{ px: 1.5, pb: 2, overflowY: 'auto', flex: 1 }}>
      {NAV_GROUPS.map((g) => (
        <Box key={g.key} sx={{ mt: 1.5 }}>
          <Typography variant="overline" color="text.secondary" sx={{ px: 1.5 }}>
            {t.groups[g.key]}
          </Typography>
          <List disablePadding sx={{ mt: 0.25 }}>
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
                    py: 0.75,
                    mb: 0.25,
                    '&.Mui-selected': { bgcolor: pastel[item.tone].bg, '&:hover': { bgcolor: pastel[item.tone].bg } },
                  }}
                >
                  <ListItemIcon
                    sx={{
                      minWidth: 0,
                      mr: 1.5,
                      width: 30,
                      height: 30,
                      borderRadius: '10px',
                      display: 'grid',
                      placeItems: 'center',
                      bgcolor: active ? 'var(--pt-surface)' : pastel[item.tone].bg,
                      color: pastel[item.tone].fg,
                      '& svg': { fontSize: 18 },
                    }}
                  >
                    {item.icon}
                  </ListItemIcon>
                  <ListItemText
                    primary={t.nav[item.key]}
                    slotProps={{
                      primary: { sx: { fontSize: '0.9rem', fontWeight: active ? 600 : 500, color: active ? pastel[item.tone].fg : 'text.primary' } },
                    }}
                  />
                  {item.key === 'inbox' && openActions > 0 && (
                    <Box
                      sx={{
                        minWidth: 22,
                        height: 22,
                        px: 0.75,
                        borderRadius: 999,
                        display: 'grid',
                        placeItems: 'center',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        bgcolor: 'var(--pt-coral)',
                        color: '#fff',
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
    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
      <Tooltip title={hidden ? t.privacyOff : t.privacyOn}>
        <IconButton onClick={toggle} aria-label={hidden ? t.privacyOff : t.privacyOn} data-testid="privacy-toggle">
          {hidden ? <VisibilityOffRoundedIcon /> : <VisibilityRoundedIcon />}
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
          {dark ? <LightModeRoundedIcon /> : <DarkModeRoundedIcon />}
        </IconButton>
      </Tooltip>
      <NotificationBell />
      <IconButton onClick={(e) => setAnchor(e.currentTarget)} aria-label={user.name} sx={{ ml: 0.5, p: 0.25 }}>
        <Avatar sx={{ width: 34, height: 34, fontSize: 15, fontWeight: 600, bgcolor: pastel.lavender.bg, color: pastel.lavender.fg }}>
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
            <TranslateRoundedIcon fontSize="small" />
          </ListItemIcon>
          {t.language}
        </MenuItem>
        <MenuItem component={Link} href={routes.settings()} onClick={() => setAnchor(null)}>
          <ListItemIcon>
            <MenuRoundedIcon fontSize="small" />
          </ListItemIcon>
          {t.nav.settings}
        </MenuItem>
        <MenuItem onClick={() => startTransition(() => void signOutAction())}>
          <ListItemIcon>
            <LogoutRoundedIcon fontSize="small" />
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

  const bottomValue = pathname === '/' ? 'home' : pathname.startsWith('/portfolios') ? 'portfolios' : pathname.startsWith('/notes') ? 'notes' : pathname.startsWith('/inbox') ? 'inbox' : 'more'

  return (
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
          borderRight: '1px solid var(--pt-border)',
          bgcolor: 'background.paper',
        }}
      >
        <Box sx={{ px: 2.5, pt: 2.5, pb: 1.5 }}>
          <Logo />
        </Box>
        <Box sx={{ px: 2, pb: 0.5 }}>
          <Button fullWidth variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setQuickAdd(true)} data-testid="quick-add">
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
            py: 1,
            minHeight: 56,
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

        <Box component="main" sx={{ flex: 1, px: { xs: 2, md: 4 }, pt: { xs: 1, md: 1.5 }, pb: { xs: 12, md: 6 }, width: '100%', maxWidth: 1360, mx: 'auto' }}>
          {children}
        </Box>
      </Box>

      {/* mobile: quick-add FAB + bottom navigation + "more" drawer */}
      <Fab
        color="primary"
        aria-label={t.quickAdd}
        className="no-print"
        onClick={() => setQuickAdd(true)}
        sx={{ display: { xs: 'flex', md: 'none' }, position: 'fixed', right: 16, bottom: 'calc(72px + env(safe-area-inset-bottom))', zIndex: 1200 }}
      >
        <AddRoundedIcon />
      </Fab>
      <Paper
        className="no-print"
        elevation={0}
        sx={{
          display: { xs: 'block', md: 'none' },
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 1150,
          borderTop: '1px solid var(--pt-border)',
          borderRadius: 0,
          pb: 'env(safe-area-inset-bottom)',
        }}
      >
        <BottomNavigation
          showLabels
          value={bottomValue}
          onChange={(_e, v: string) => {
            if (v === 'more') setDrawer(true)
            else router.push(v === 'home' ? routes.home() : v === 'portfolios' ? routes.portfolios() : v === 'notes' ? routes.notes() : routes.inbox())
          }}
          sx={{ height: 60, bgcolor: 'transparent' }}
        >
          <BottomNavigationAction value="home" label={t.navShort.home} icon={<HomeRoundedIcon />} />
          <BottomNavigationAction
            value="inbox"
            label={t.navShort.inbox}
            icon={
              <Badge badgeContent={openActions} color="error" max={99}>
                <Box component="span" sx={{ display: 'grid' }}>
                  {NAV_GROUPS[0]!.items[1]!.icon}
                </Box>
              </Badge>
            }
          />
          <BottomNavigationAction value="portfolios" label={t.navShort.portfolios} icon={<PieChartRoundedIcon />} />
          <BottomNavigationAction value="notes" label={t.navShort.notes} icon={<EditNoteRoundedIcon />} />
          <BottomNavigationAction value="more" label={t.navShort.more} icon={<MenuRoundedIcon />} />
        </BottomNavigation>
      </Paper>
      <Drawer
        anchor="bottom"
        open={drawer}
        onClose={() => setDrawer(false)}
        slotProps={{ paper: { sx: { borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '82dvh', pb: 'env(safe-area-inset-bottom)' } } }}
      >
        <Box sx={{ width: 40, height: 4, borderRadius: 2, bgcolor: 'var(--pt-border)', mx: 'auto', mt: 1.25 }} />
        <NavList openActions={openActions} onNavigate={() => setDrawer(false)} />
      </Drawer>

      <QuickAddDialog open={quickAdd} onClose={() => setQuickAdd(false)} />
    </Box>
  )
}

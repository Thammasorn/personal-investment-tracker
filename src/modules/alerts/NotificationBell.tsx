'use client'
import DoneAllOutlinedIcon from '@mui/icons-material/DoneAllOutlined'
import NotificationsNoneOutlinedIcon from '@mui/icons-material/NotificationsNoneOutlined'
import Badge from '@mui/material/Badge'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import Popover from '@mui/material/Popover'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { getBellAction, markReadAction } from '@/server/alerts/actions'
import type { NotificationView } from '@/server/alerts/service'
import { alertsMessages } from './messages'
import { NotificationRow } from './NotificationRow'
import { Glyph } from '@/ui/Glyph'

const REFRESH_MS = 90_000

/**
 * Bell in the top bar (ALERT-02 in-app channel): unread badge, the latest notifications in
 * a popover, and a link to the full notification centre.
 */
export function NotificationBell() {
  const t = useT(alertsMessages)
  const router = useRouter()
  const pathname = usePathname()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [unread, setUnread] = useState(0)
  const [items, setItems] = useState<NotificationView[]>([])

  const load = useCallback(async () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    try {
      const res = await getBellAction()
      if (res.ok) {
        setUnread(res.data.unread)
        setItems(res.data.items)
      }
    } catch {
      // offline / signed out — keep what we have
    }
  }, [])

  // refresh on navigation, when the tab becomes visible again, and every 90 s
  useEffect(() => {
    void load()
  }, [load, pathname])
  useEffect(() => {
    const timer = setInterval(() => void load(), REFRESH_MS)
    const onVisible = () => void load()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  const openItem = (n: NotificationView) => {
    setAnchor(null)
    if (!n.read) {
      setItems((list) => list.map((x) => (x.id === n.id ? { ...x, read: true } : x)))
      setUnread((u) => Math.max(0, u - 1))
      void markReadAction({ ids: [n.id] })
    }
    router.push(n.href?.startsWith('/') ? n.href : routes.notifications())
  }

  const markAll = async () => {
    setItems((list) => list.map((x) => ({ ...x, read: true })))
    setUnread(0)
    await markReadAction({})
    router.refresh()
  }

  return (
    <>
      <Tooltip title={unread > 0 ? t.bell.unread(unread) : t.bell.label}>
        <IconButton aria-label={unread > 0 ? `${t.bell.label} — ${t.bell.unread(unread)}` : t.bell.label} onClick={(e) => setAnchor(e.currentTarget)} data-testid="notification-bell">
          {/* neutral count — the red attention badge belongs to the inbox ("สิ่งที่ต้องทำ") only */}
          <Badge
            badgeContent={unread}
            max={99}
            overlap="circular"
            sx={{ '& .MuiBadge-badge': { bgcolor: 'var(--pt-grey-bg)', color: 'text.primary', fontWeight: 700, border: '2px solid', borderColor: 'background.paper' } }}
          >
            <NotificationsNoneOutlinedIcon />
          </Badge>
        </IconButton>
      </Tooltip>
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { width: 380, maxWidth: 'calc(100vw - 24px)', mt: 1, overflow: 'hidden' }, 'data-testid': 'notification-popover' } as object }}
      >
        <Stack direction="row" sx={{ px: 2, py: 1.25, alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--pt-border)' }}>
          <Typography sx={{ fontWeight: 600 }}>{t.bell.label}</Typography>
          {unread > 0 && (
            <Button size="small" variant="contained" startIcon={<DoneAllOutlinedIcon />} onClick={markAll} data-testid="bell-mark-all">
              {t.bell.markAll}
            </Button>
          )}
        </Stack>
        <Box sx={{ maxHeight: 'min(60dvh, 440px)', overflowY: 'auto' }}>
          {items.length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ py: 5, textAlign: 'center' }}>
              <Glyph icon="🔔" /> {t.bell.empty}
            </Typography>
          ) : (
            <Stack divider={<Box sx={{ borderTop: '1px solid var(--pt-border)' }} />}>
              {items.map((n) => (
                <NotificationRow key={n.id} n={n} onOpen={openItem} dense />
              ))}
            </Stack>
          )}
        </Box>
        <Box sx={{ p: 1, borderTop: '1px solid var(--pt-border)' }}>
          <Button fullWidth component={Link} href={routes.notifications()} onClick={() => setAnchor(null)} data-testid="bell-see-all">
            {t.bell.seeAll}
          </Button>
        </Box>
      </Popover>
    </>
  )
}

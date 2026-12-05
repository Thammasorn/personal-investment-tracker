'use client'
import DoneAllRoundedIcon from '@mui/icons-material/DoneAllRounded'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import Typography from '@mui/material/Typography'
import { useRouter, useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { todayBkk, addDays } from '@/domain/dates'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { markReadAction } from '@/server/alerts/actions'
import type { AlertRuleView, DeliverySettings, NotificationView } from '@/server/alerts/service'
import { EmptyState, PageHeader } from '@/ui/Cards'
import { ChannelsTab } from './ChannelsTab'
import { alertsMessages } from './messages'
import { NotificationRow } from './NotificationRow'
import { RulesTab } from './RulesTab'

type TabKey = 'notifications' | 'rules' | 'channels'
const TABS: TabKey[] = ['notifications', 'rules', 'channels']
const TAB_URL: Record<TabKey, string> = { notifications: routes.notifications(), rules: routes.alertRules(), channels: routes.alertChannels() }

/** Notification history with unread state (ALERT-02 in-app channel, ALERT-06 deep links). */
function NotificationsTab({ notifications }: { notifications: NotificationView[] }) {
  const t = useT(alertsMessages)
  const router = useRouter()
  // optimistic read state on top of the server list
  const [readIds, setReadIds] = useState<Set<string>>(new Set())
  const [allRead, setAllRead] = useState(false)
  const items = notifications.map((n) => (allRead || readIds.has(n.id) ? { ...n, read: true } : n))
  const unread = items.filter((n) => !n.read).length

  const open = (n: NotificationView) => {
    if (!n.read) {
      setReadIds((s) => new Set(s).add(n.id))
      void markReadAction({ ids: [n.id] })
    }
    if (n.href?.startsWith('/')) router.push(n.href)
  }
  const markAll = async () => {
    setAllRead(true)
    await markReadAction({})
    router.refresh()
  }

  if (items.length === 0) {
    return (
      <Paper variant="outlined" sx={{ maxWidth: 820 }}>
        <EmptyState icon="🔔" title={t.list.empty} description={t.list.emptyHint} />
      </Paper>
    )
  }

  const today = todayBkk()
  const yesterday = addDays(today, -1)
  const dayOf = (iso: string) => todayBkk(new Date(iso))
  const sections = [
    { key: 'today', label: t.list.today, items: items.filter((n) => dayOf(n.createdAt) === today) },
    { key: 'yesterday', label: t.list.yesterday, items: items.filter((n) => dayOf(n.createdAt) === yesterday) },
    { key: 'earlier', label: t.list.earlier, items: items.filter((n) => dayOf(n.createdAt) < yesterday) },
  ].filter((s) => s.items.length > 0)

  return (
    <Stack spacing={2} sx={{ maxWidth: 820 }}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', px: 0.5 }}>
        <Typography variant="body2" color="text.secondary" data-testid="unread-count">
          {unread > 0 ? t.list.unreadCount(unread) : `✓ ${t.list.allRead}`}
        </Typography>
        <Button size="small" startIcon={<DoneAllRoundedIcon />} onClick={markAll} disabled={unread === 0} data-testid="mark-all-read">
          {t.list.markAll}
        </Button>
      </Stack>
      {sections.map((s) => (
        <Box key={s.key} component="section" suppressHydrationWarning>
          <Typography variant="overline" color="text.secondary" sx={{ px: 0.5 }}>
            {s.label}
          </Typography>
          <Paper variant="outlined" sx={{ overflow: 'hidden', mt: 0.5 }}>
            <Stack divider={<Box sx={{ borderTop: '1px solid var(--pt-border)' }} />}>
              {s.items.map((n) => (
                <NotificationRow key={n.id} n={n} onOpen={open} />
              ))}
            </Stack>
          </Paper>
        </Box>
      ))}
    </Stack>
  )
}

export function AlertsView({
  notifications,
  rules,
  portfolios,
  settings,
}: {
  notifications: NotificationView[]
  rules: AlertRuleView[]
  portfolios: { id: string; name: string }[]
  settings: DeliverySettings
}) {
  const t = useT(alertsMessages)
  const params = useSearchParams()
  const raw = params.get('tab')
  const tab: TabKey = TABS.includes(raw as TabKey) ? (raw as TabKey) : 'notifications'
  const unread = notifications.filter((n) => !n.read).length

  return (
    <Box data-testid="alerts">
      <PageHeader title={t.title} subtitle={t.subtitle} />
      <Tabs
        value={tab}
        onChange={(_e, v: TabKey) => window.history.replaceState(null, '', TAB_URL[v])}
        sx={{ mb: 2.5, borderBottom: '1px solid var(--pt-border)', '& .MuiTab-root': { minWidth: 0, px: { xs: 1.5, sm: 2 } } }}
      >
        {TABS.map((k) => (
          <Tab
            key={k}
            value={k}
            data-testid={`alerts-tab-${k}`}
            label={
              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                <span>{t.tabs[k]}</span>
                {k === 'notifications' && unread > 0 && (
                  <Box component="span" className="tnum" sx={{ minWidth: 20, px: 0.75, borderRadius: 999, fontSize: '0.7rem', fontWeight: 700, lineHeight: '20px', bgcolor: 'var(--pt-coral-bg)', color: 'var(--pt-coral-fg)' }}>
                    {unread}
                  </Box>
                )}
              </Stack>
            }
          />
        ))}
      </Tabs>
      {tab === 'notifications' && <NotificationsTab notifications={notifications} />}
      {tab === 'rules' && <RulesTab rules={rules} portfolios={portfolios} />}
      {tab === 'channels' && <ChannelsTab settings={settings} />}
    </Box>
  )
}

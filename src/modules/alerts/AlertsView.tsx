'use client'
import DoneAllOutlinedIcon from '@mui/icons-material/DoneAllOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import Typography from '@mui/material/Typography'
import { useRouter, useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { todayBkk, addDays } from '@/domain/dates'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { listNotificationsAction, markReadAction } from '@/server/alerts/actions'
import { NOTIFICATION_FILTERS, type NotificationFilter } from '@/server/alerts/prefs'
import type { AlertRuleView, DeliverySettings, NotificationPage } from '@/server/alerts/service'
import { EmptyState, PageHeader, SectionCard } from '@/ui/Cards'
import { LinkButton } from '@/ui/LinkButton'
import { toast } from 'sonner'
import { collapseRepeats, type CollapsedNotification } from './collapse'
import { ChannelsTab } from './ChannelsTab'
import { alertsMessages } from './messages'
import { NotificationRow } from './NotificationRow'
import { RulesTab } from './RulesTab'

type TabKey = 'notifications' | 'rules' | 'channels'
const TABS: TabKey[] = ['notifications', 'rules', 'channels']
const TAB_URL: Record<TabKey, string> = { notifications: routes.notifications(), rules: routes.alertRules(), channels: routes.alertChannels() }

const FILTERS = NOTIFICATION_FILTERS

/**
 * Notification history with unread state (ALERT-02 in-app channel, ALERT-06 deep links):
 * category chips, repeats of the same alert collapsed into one row, and "โหลดเพิ่ม" paging.
 */
function NotificationsTab({ initial, unreadTotal }: { initial: NotificationPage; unreadTotal: number }) {
  const t = useT(alertsMessages)
  const router = useRouter()
  const [filter, setFilter] = useState<NotificationFilter>('ALL')
  const [page, setPage] = useState<NotificationPage>(initial)
  const [loading, setLoading] = useState(false)
  // optimistic read state on top of the server list
  const [readIds, setReadIds] = useState<Set<string>>(new Set())
  const [allRead, setAllRead] = useState(false)
  const items = page.items.map((n) => (allRead || readIds.has(n.id) ? { ...n, read: true } : n))
  const rows = collapseRepeats(items)
  const unread = allRead ? 0 : Math.max(0, unreadTotal - readIds.size)

  const load = async (next: NotificationFilter, more: boolean) => {
    setLoading(true)
    const last = page.items.at(-1)
    const res = await listNotificationsAction({ filter: next, before: more ? last?.id : undefined })
    setLoading(false)
    if (!res.ok) return void toast.error(res.error)
    setPage(more ? { items: [...page.items, ...res.data.items], hasMore: res.data.hasMore } : res.data)
  }
  const pickFilter = (f: NotificationFilter) => {
    if (f === filter) return
    setFilter(f)
    void load(f, false)
  }

  const open = (row: CollapsedNotification) => {
    const unreadIds = allRead ? [] : row.ids.filter((id) => !readIds.has(id) && page.items.some((x) => x.id === id && !x.read))
    if (unreadIds.length) {
      setReadIds((s) => new Set([...s, ...unreadIds]))
      void markReadAction({ ids: unreadIds })
    }
    if (row.n.href?.startsWith('/')) router.push(row.n.href)
  }
  const markAll = async () => {
    setAllRead(true)
    await markReadAction({})
    router.refresh()
  }

  const today = todayBkk()
  const yesterday = addDays(today, -1)
  const dayOf = (iso: string) => todayBkk(new Date(iso))
  const sections = [
    { key: 'today', label: t.list.today, rows: rows.filter((r) => dayOf(r.n.createdAt) === today) },
    { key: 'yesterday', label: t.list.yesterday, rows: rows.filter((r) => dayOf(r.n.createdAt) === yesterday) },
    { key: 'earlier', label: t.list.earlier, rows: rows.filter((r) => dayOf(r.n.createdAt) < yesterday) },
  ].filter((s) => s.rows.length > 0)

  const markAllButton = (
    <Button size="small" startIcon={<DoneAllOutlinedIcon />} onClick={markAll} disabled={unread === 0} data-testid="mark-all-read">
      {t.list.markAll}
    </Button>
  )
  const unreadText = (
    <Typography variant="body2" color="text.secondary" data-testid="unread-count">
      {unread > 0 ? t.list.unreadCount(unread) : `✓ ${t.list.allRead}`}
    </Typography>
  )

  return (
    <Grid container spacing={2.5}>
      <Grid size={{ xs: 12, md: 8 }}>
        <Stack spacing={2}>
          <Stack direction="row" spacing={1} sx={{ overflowX: 'auto', pb: 0.5, mx: { xs: -2, sm: 0 }, px: { xs: 2, sm: 0 }, scrollbarWidth: 'none' }} role="tablist" aria-label={t.list.filterLabel}>
            {FILTERS.map((f) => (
              <Chip
                key={f}
                label={t.list.filter[f]}
                clickable
                onClick={() => pickFilter(f)}
                variant={f === filter ? 'filled' : 'outlined'}
                role="tab"
                aria-selected={f === filter}
                data-testid={`notif-filter-${f}`}
                sx={f === filter ? { bgcolor: 'var(--pt-solid)', color: 'var(--pt-solid-fg)', '&:hover': { bgcolor: 'var(--pt-solid)' } } : undefined}
              />
            ))}
          </Stack>
          <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', px: 0.5, display: { md: 'none' } }}>
            {unreadText}
            {markAllButton}
          </Stack>
          {rows.length === 0 ? (
            <SectionCard>
              <EmptyState icon="🔔" title={filter === 'ALL' ? t.list.empty : t.list.emptyFilter} description={filter === 'ALL' ? t.list.emptyHint : undefined} />
            </SectionCard>
          ) : (
            sections.map((s) => (
              <Box key={s.key} component="section" suppressHydrationWarning>
                <Typography variant="overline" color="text.secondary" sx={{ px: 0.5 }}>
                  {s.label}
                </Typography>
                <SectionCard dense sx={{ mt: 0.5 }}>
                  <Stack divider={<Box sx={{ borderTop: '1px solid var(--pt-border)' }} />}>
                    {s.rows.map((r) => (
                      <NotificationRow key={r.n.id} n={r.n} repeats={r.repeats} onOpen={() => open(r)} />
                    ))}
                  </Stack>
                </SectionCard>
              </Box>
            ))
          )}
          {page.hasMore && (
            <Box sx={{ textAlign: 'center' }}>
              <Button variant="outlined" onClick={() => load(filter, true)} loading={loading} data-testid="notif-load-more">
                {t.list.loadMore}
              </Button>
            </Box>
          )}
        </Stack>
      </Grid>
      <Grid size={{ md: 4 }} sx={{ display: { xs: 'none', md: 'block' } }}>
        <SectionCard title={t.list.sideTitle} sx={{ position: 'sticky', top: 88 }}>
          <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
            {unreadText}
            {markAllButton}
            <Typography variant="body2" color="text.secondary">
              {t.list.sideHint}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
              <LinkButton href={routes.alertRules()} size="small" variant="outlined">
                {t.tabs.rules}
              </LinkButton>
              <LinkButton href={routes.alertChannels()} size="small" variant="outlined">
                {t.tabs.channels}
              </LinkButton>
            </Stack>
          </Stack>
        </SectionCard>
      </Grid>
    </Grid>
  )
}

export function AlertsView({
  notifications,
  unread,
  rules,
  portfolios,
  settings,
}: {
  notifications: NotificationPage
  unread: number
  rules: AlertRuleView[]
  portfolios: { id: string; name: string }[]
  settings: DeliverySettings
}) {
  const t = useT(alertsMessages)
  const params = useSearchParams()
  const raw = params.get('tab')
  const tab: TabKey = TABS.includes(raw as TabKey) ? (raw as TabKey) : 'notifications'

  return (
    <Box data-testid="alerts">
      <PageHeader title={t.title} subtitle={t.subtitle} />
      <Tabs
        value={tab}
        onChange={(_e, v: TabKey) => window.history.replaceState(null, '', TAB_URL[v])}
        sx={{ mb: 2.5 }}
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
                  <Box component="span" className="tnum" sx={{ minWidth: 20, px: 0.75, borderRadius: 999, fontSize: '0.7rem', fontWeight: 700, lineHeight: '20px', bgcolor: 'var(--pt-grey-bg)', color: 'text.secondary' }}>
                    {unread}
                  </Box>
                )}
              </Stack>
            }
          />
        ))}
      </Tabs>
      {tab === 'notifications' && <NotificationsTab initial={notifications} unreadTotal={unread} />}
      {tab === 'rules' && <RulesTab rules={rules} portfolios={portfolios} />}
      {tab === 'channels' && <ChannelsTab settings={settings} />}
    </Box>
  )
}

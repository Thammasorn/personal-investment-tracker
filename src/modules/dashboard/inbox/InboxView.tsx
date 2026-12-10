'use client'
import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import Drawer from '@mui/material/Drawer'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useMemo, useState } from 'react'
import { todayBkk } from '@/domain/dates'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { ActionView, InboxData } from '@/server/dashboard/inbox'
import { SEVERITY_TONE, pastel } from '@/theme/tokens'
import { EmptyState, PageHeader, PastelIcon } from '@/ui/Cards'
import { PastelChip, SeverityChip } from '@/ui/Chips'
import { kindLabel, kindMeta } from '../kinds'
import { useMaskAmounts } from '../privacy'
import { dashboardMessages } from '../messages'
import { ActionDetail, StatusPill } from './ActionDetail'
import { Glyph } from '@/ui/Glyph'
import { aiViewOf } from './ai-view'
import { inboxMessages } from './messages'
import { GROUP_VISIBLE, bodyPreview, prioritise, type PriorityGroup } from './priority'

export type InboxTab = 'todo' | 'snoozed' | 'decided'
const TABS: InboxTab[] = ['todo', 'snoozed', 'decided']
const GROUP_DOT: Record<PriorityGroup, string> = {
  urgent: SEVERITY_TONE.CRITICAL.main,
  soon: pastel.peach.main,
  consider: SEVERITY_TONE.NORMAL.main,
  info: SEVERITY_TONE.INFO.main,
}

const clamp = (lines: number) => ({ display: '-webkit-box', WebkitLineClamp: lines, WebkitBoxOrient: 'vertical' as const, overflow: 'hidden' })

function InboxCard({ item, onOpen }: { item: ActionView; onOpen: (id: string) => void }) {
  const t = useT(dashboardMessages)
  const locale = useLocale()
  const meta = kindMeta(item.kind)
  const mask = useMaskAmounts()
  const ti = useT(inboxMessages)
  const decided = item.status === 'DONE' || item.status === 'REJECTED' || item.status === 'EXPIRED'
  const preview = bodyPreview(item.body)
  const aiView = aiViewOf(item)
  return (
    <Paper variant="outlined" sx={{ overflow: 'hidden', opacity: decided ? 0.92 : 1 }}>
      <ButtonBase
        onClick={() => onOpen(item.id)}
        data-testid="inbox-card"
        data-action-id={item.id}
        sx={{ display: 'flex', width: '100%', textAlign: 'left', alignItems: 'flex-start', gap: 1.5, p: 2, '&:hover': { bgcolor: 'action.hover' } }}
      >
        <PastelIcon tone={meta.tone} size={40}>
          {meta.icon}
        </PastelIcon>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography sx={{ fontWeight: 600, fontSize: '0.95rem', lineHeight: 1.4, ...clamp(2) }}>{mask(item.title)}</Typography>
          {preview && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25, ...clamp(2) }}>
              {mask(preview)}
            </Typography>
          )}
          {aiView && (
            <Typography variant="caption" sx={{ mt: 0.5, color: pastel.lilac.fg, ...clamp(1) }} data-testid="inbox-ai-view">
              <Glyph icon="✨" /> {ti.aiAgrees}: {mask(aiView.summary ?? aiView.title)}
            </Typography>
          )}
          <Stack direction="row" sx={{ mt: 1, alignItems: 'center', flexWrap: 'wrap', columnGap: 1, rowGap: 0.5 }}>
            {item.status === 'OPEN' ? <SeverityChip severity={item.severity} locale={locale} /> : <StatusPill status={item.status} />}
            {item.source === 'AI' && <PastelChip tone="lilac"><Glyph icon="✨" /> {t.inbox.fromAi}</PastelChip>}
            {item.source === 'RULE' && <PastelChip tone="grey"><Glyph icon="⚙️" /> {t.inbox.fromRule}</PastelChip>}
            <Typography variant="caption" color="text.secondary">
              {kindLabel(t, item.kind)}
              {item.status === 'SNOOZED' && item.snoozedUntil
                ? ` · ${t.inbox.snoozedUntil(formatDate(item.snoozedUntil, locale, 'dayMonth'))}`
                : item.dueDate && !decided
                  ? ` · ${t.inbox.due(formatDate(item.dueDate, locale, 'dayMonth'))}`
                  : decided && item.decidedAt
                    ? ` · ${formatDate(item.decidedAt.slice(0, 10), locale, 'dayMonth')}`
                    : ''}
            </Typography>
          </Stack>
          {item.decisionNote && item.status !== 'OPEN' && (
            <Typography variant="caption" color="text.secondary" sx={{ mt: 0.75, fontStyle: 'italic', ...clamp(1) }}>
              “{item.decisionNote}”
            </Typography>
          )}
        </Box>
        <ChevronRightOutlinedIcon sx={{ color: 'text.disabled', alignSelf: 'center' }} />
      </ButtonBase>
    </Paper>
  )
}

/** One priority group: the first `visible` cards, the rest behind "ดูอีก N รายการ". */
function FoldedGroup({ group, items, onOpen }: { group: PriorityGroup; items: ActionView[]; onOpen: (id: string) => void }) {
  const ti = useT(inboxMessages)
  const [all, setAll] = useState(false)
  const limit = GROUP_VISIBLE[group]
  // never fold a single leftover card
  const shown = all || items.length <= limit + 1 ? items : items.slice(0, limit)
  const hidden = items.length - shown.length
  return (
    <Group title={ti.group[group]} hint={ti.groupHint[group] || undefined} dot={GROUP_DOT[group]} count={items.length} testId={`inbox-group-${group}`}>
      {shown.map((a) => (
        <InboxCard key={a.id} item={a} onOpen={onOpen} />
      ))}
      {hidden > 0 && (
        <Button onClick={() => setAll(true)} color="inherit" sx={{ alignSelf: 'flex-start', color: 'text.secondary' }} data-testid={`inbox-more-${group}`}>
          {ti.showMore(hidden)}
        </Button>
      )}
      {all && items.length > limit + 1 && (
        <Button onClick={() => setAll(false)} color="inherit" sx={{ alignSelf: 'flex-start', color: 'text.secondary' }}>
          {ti.showLess}
        </Button>
      )}
    </Group>
  )
}

function Group({ title, hint, dot, count, children, testId }: { title: string; hint?: string; dot?: string; count: number; children: React.ReactNode; testId?: string }) {
  return (
    <Box component="section" data-testid={testId}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1, px: 0.5 }}>
        {dot && <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: dot }} />}
        <Typography variant="subtitle2" component="h2" sx={{ fontWeight: 600 }}>
          {title}
        </Typography>
        <Typography variant="caption" color="text.secondary" className="tnum">
          {count}
        </Typography>
      </Stack>
      {hint && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1, px: 0.5, mt: -0.5 }}>
          {hint}
        </Typography>
      )}
      <Stack spacing={1.25}>{children}</Stack>
    </Box>
  )
}

/**
 * The Action Inbox (DASH-03). Tab and open item live in the URL (`?tab=` / `?action=<id>`,
 * ALERT-06 deep link) so notifications, the dashboard and the back button all work.
 */
export function InboxView({ data, linked, missing }: { data: InboxData; linked: ActionView | null; missing: boolean }) {
  const t = useT(dashboardMessages)
  const router = useRouter()
  const params = useSearchParams()

  const all = useMemo(() => [...data.open, ...data.accepted, ...data.snoozed, ...data.decided], [data])
  const actionId = params.get('action')
  // the server's answer to a decision is newer than the list until the refresh lands
  const [fresh, setFresh] = useState<ActionView | null>(null)
  const selected = actionId
    ? fresh?.id === actionId
      ? fresh
      : (all.find((a) => a.id === actionId) ?? (linked?.id === actionId ? linked : null))
    : null
  // keep the last item mounted while the drawer slides out
  const [shown, setShown] = useState<ActionView | null>(selected)
  if (selected && selected !== shown) setShown(selected)

  const tabParam = params.get('tab')
  // a deep link opens on the tab the item currently lives in
  const tabOfSelected: InboxTab | null = selected
    ? selected.status === 'SNOOZED'
      ? 'snoozed'
      : selected.status === 'OPEN' || selected.status === 'ACCEPTED'
        ? 'todo'
        : 'decided'
    : null
  const tab: InboxTab = TABS.includes(tabParam as InboxTab) ? (tabParam as InboxTab) : (tabOfSelected ?? 'todo')

  // URL-only navigation: no server round trip to open / close a card or switch tab
  const go = (nextTab: InboxTab, id?: string, mode: 'push' | 'replace' = 'push') => {
    const url = routes.inboxTab(nextTab, id)
    if (mode === 'push') window.history.pushState(null, '', url)
    else window.history.replaceState(null, '', url)
  }
  const open = (id: string) => go(tab, id)
  const close = () => go(tab, undefined, 'replace')

  const groups = useMemo(() => prioritise(data.open, todayBkk()), [data.open])
  // the badge counts what still needs a decision — same number as the nav badge and the dashboard
  // (INFO items are listed under "แจ้งให้ทราบ" but are not counted as to-dos)
  const counts: Record<InboxTab, number> = {
    todo: data.open.filter((a) => a.severity !== 'INFO').length,
    snoozed: data.snoozed.length,
    decided: data.decided.length,
  }

  return (
    <Box data-testid="inbox">
      <PageHeader title={t.inbox.title} subtitle={t.inbox.subtitle} />

      {missing && !selected && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {t.inbox.notFound}
        </Alert>
      )}

      <Tabs value={tab} onChange={(_e, v: InboxTab) => go(v, undefined, 'replace')} sx={{ mb: 2.5 }}>
        {TABS.map((k) => (
          <Tab
            key={k}
            value={k}
            data-testid={`inbox-tab-${k}`}
            label={
              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                <span>{t.inbox.tabs[k]}</span>
                {counts[k] > 0 && (
                  <Box
                    component="span"
                    className="tnum"
                    sx={{ minWidth: 20, px: 0.75, borderRadius: 999, fontSize: '0.7rem', fontWeight: 700, lineHeight: '20px', bgcolor: k === 'todo' ? 'var(--pt-coral-bg)' : 'var(--pt-grey-bg)', color: k === 'todo' ? 'var(--pt-coral-fg)' : 'var(--pt-grey-fg)' }}
                  >
                    {counts[k]}
                  </Box>
                )}
              </Stack>
            }
          />
        ))}
      </Tabs>

      <Box sx={{ maxWidth: 760 }}>
        {tab === 'todo' &&
          (data.open.length + data.accepted.length === 0 ? (
            <Paper variant="outlined">
              <EmptyState
                icon="🌤️"
                title={t.inbox.emptyTodo}
                description={t.inbox.emptyTodoHint}
                action={
                  <Button component={Link} href={routes.home()} variant="outlined">
                    {t.inbox.backHome}
                  </Button>
                }
              />
            </Paper>
          ) : (
            <Stack spacing={3}>
              {data.open.length === 0 && (
                <Paper variant="outlined" sx={{ bgcolor: 'var(--pt-mint-bg)', borderColor: 'transparent', p: 2, textAlign: 'center' }}>
                  <Typography sx={{ fontWeight: 600, color: 'var(--pt-mint-fg)' }}>{t.inbox.emptyTodo}</Typography>
                </Paper>
              )}
              {groups.map((g) => (
                <FoldedGroup key={g.group} group={g.group} items={g.items} onOpen={open} />
              ))}
              {data.accepted.length > 0 && (
                <Group title={t.inbox.acceptedGroup} hint={t.inbox.acceptedHint} dot="var(--pt-sky)" count={data.accepted.length}>
                  {data.accepted.map((a) => (
                    <InboxCard key={a.id} item={a} onOpen={open} />
                  ))}
                </Group>
              )}
            </Stack>
          ))}

        {tab === 'snoozed' &&
          (data.snoozed.length === 0 ? (
            <Paper variant="outlined">
              <EmptyState icon="😴" title={t.inbox.emptySnoozed} description={t.inbox.emptySnoozedHint} />
            </Paper>
          ) : (
            <Stack spacing={1.25}>
              {data.snoozed.map((a) => (
                <InboxCard key={a.id} item={a} onOpen={open} />
              ))}
            </Stack>
          ))}

        {tab === 'decided' &&
          (data.decided.length === 0 ? (
            <Paper variant="outlined">
              <EmptyState icon="📒" title={t.inbox.emptyDecided} description={t.inbox.emptyDecidedHint} />
            </Paper>
          ) : (
            <Stack spacing={1.25}>
              {data.decided.map((a) => (
                <InboxCard key={a.id} item={a} onOpen={open} />
              ))}
            </Stack>
          ))}
      </Box>

      {/* detail: side drawer on desktop, full-screen sheet on phones */}
      <Drawer
        anchor="right"
        open={!!selected}
        onClose={close}
        slotProps={{ paper: { sx: { width: { xs: '100vw', sm: 460 }, maxWidth: '100vw', height: '100dvh' } } }}
      >
        {shown && (
          <ActionDetail
            key={shown.id}
            item={shown}
            onClose={close}
            onDecided={(res, _decision, keepOpen) => {
              setFresh(res.item)
              if (!keepOpen) close()
              router.refresh()
            }}
            onItemChanged={(item) => {
              setFresh(item)
              router.refresh()
            }}
          />
        )}
      </Drawer>
    </Box>
  )
}

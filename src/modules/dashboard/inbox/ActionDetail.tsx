'use client'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined'
import SnoozeOutlinedIcon from '@mui/icons-material/SnoozeOutlined'
import Alert from '@mui/material/Alert'
import AlertTitle from '@mui/material/AlertTitle'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import Collapse from '@mui/material/Collapse'
import IconButton from '@mui/material/IconButton'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
import { addDays, addMonths, todayBkk } from '@/domain/dates'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatDateTime } from '@/lib/format'
import { routes } from '@/lib/routes'
import { PendingDrafts } from '@/modules/portfolio/PendingSection'
import { decideAction, getInboxItemAction } from '@/server/dashboard/actions'
import type { ActionView, DecideResult } from '@/server/dashboard/inbox'
import { pastel } from '@/theme/tokens'
import { PastelIcon } from '@/ui/Cards'
import { PastelChip, SeverityChip } from '@/ui/Chips'
import { AskAiLazy } from '@/modules/ai/AskAiPanel'
import { askMessages } from '@/modules/ai/ask-messages'
import { AiDisclaimer } from '@/ui/Notices'
import { ReadableText } from '@/ui/ReadableText'
import { isTaskKind, kindLabel, kindMeta } from '../kinds'
import { useMaskAmounts } from '../privacy'
import { dashboardMessages } from '../messages'
import { PayloadView } from './PayloadView'
import { aiViewOf } from './ai-view'
import { inboxMessages } from './messages'
import { Glyph, iconize } from '@/ui/Glyph'

type Decision = 'ACCEPT' | 'REJECT' | 'SNOOZE' | 'DONE' | 'REOPEN'
type Preset = 'TOMORROW' | 'WEEK' | 'MONTH'
const PRESETS: Preset[] = ['TOMORROW', 'WEEK', 'MONTH']
const MOODS = ['CALM', 'CONFIDENT', 'ANXIOUS', 'FOMO', 'UNSURE'] as const

const STATUS_TONE = { OPEN: 'butter', ACCEPTED: 'sky', REJECTED: 'grey', SNOOZED: 'lilac', DONE: 'mint', EXPIRED: 'grey' } as const

export function StatusPill({ status }: { status: ActionView['status'] }) {
  const t = useT(dashboardMessages)
  return <PastelChip tone={STATUS_TONE[status]}>{t.inbox.status[status]}</PastelChip>
}

/**
 * Detail of one action item with the decision bar (รับ / ปฏิเสธ / เลื่อน, AI-05). The parent
 * puts it in a drawer (desktop) / full-screen sheet (phone).
 */
export function ActionDetail({
  item,
  onClose,
  onDecided,
  onItemChanged,
}: {
  item: ActionView
  onClose: () => void
  /** called after a successful decision; `keepOpen` when the detail still has something to say */
  onDecided: (result: DecideResult, decision: Decision, keepOpen: boolean) => void
  /** a draft of this item was confirmed or cancelled, so the item itself may have moved on (BR-08) */
  onItemChanged: (item: ActionView) => void
}) {
  const t = useT(dashboardMessages)
  const ti = useT(inboxMessages)
  const ta = useT(askMessages)
  const locale = useLocale()
  const meta = kindMeta(item.kind)
  const mask = useMaskAmounts()
  const [note, setNote] = useState('')
  const [mood, setMood] = useState<(typeof MOODS)[number] | null>(null)
  const [showNote, setShowNote] = useState(false)
  const [busy, setBusy] = useState<Decision | null>(null)
  const [snoozeAnchor, setSnoozeAnchor] = useState<HTMLElement | null>(null)

  const undecided = item.status === 'OPEN' || item.status === 'SNOOZED'
  const isInfo = item.severity === 'INFO'
  const isAi = item.source === 'AI'
  const hasDrafts = item.drafts.length > 0
  const aiView = aiViewOf(item)
  const href = item.ref.href?.startsWith('/') ? item.ref.href : null
  // a job to do on another page: lead with the way there instead of รับ / ปฏิเสธ
  const isTask = undecided && !isInfo && isTaskKind(item.kind)

  async function decide(decision: Decision, preset?: Preset) {
    if (busy) return
    setBusy(decision)
    setSnoozeAnchor(null)
    const res = await decideAction({
      id: item.id,
      decision,
      note: note.trim() || undefined,
      mood: note.trim() && mood ? mood : undefined,
      snoozePreset: preset,
    })
    setBusy(null)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    // stay on the item while it still has something to say: the drafts, or why there are none
    const keepOpen = decision === 'ACCEPT' && (res.data.drafted || isAi)
    if (decision === 'SNOOZE') toast.success(t.inbox.toast.SNOOZE(formatDate(res.data.item.snoozedUntil, locale, 'dayMonth')))
    else if (res.data.drafted) toast.success(t.inbox.aiDraft.title)
    else if (decision === 'ACCEPT' && isAi) toast.success(t.inbox.noDraft.title)
    else if (res.data.cancelledDrafts > 0) toast.success(t.inbox.draftsCancelled(res.data.cancelledDrafts))
    else toast.success(t.inbox.toast[decision])
    setNote('')
    setMood(null)
    setShowNote(false)
    onDecided(res.data, decision, keepOpen)
  }

  async function refreshItem() {
    const res = await getInboxItemAction({ id: item.id })
    if (res.ok && res.data) onItemChanged(res.data)
  }

  const presetDate = (p: Preset) => {
    const today = todayBkk()
    return formatDate(p === 'TOMORROW' ? addDays(today, 1) : p === 'WEEK' ? addDays(today, 7) : addMonths(today, 1), locale, 'dayMonth')
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }} data-testid="action-detail">
      {/* header */}
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 2, pt: 'calc(12px + env(safe-area-inset-top))', pb: 1.5, borderBottom: '1px solid var(--pt-border)' }}>
        <PastelIcon tone={meta.tone} size={36}>
          {meta.icon}
        </PastelIcon>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
            {kindLabel(t, item.kind)}
          </Typography>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
            <SeverityChip severity={item.severity} locale={locale} />
            {isAi && <PastelChip tone="lilac"><Glyph icon="✨" /> {t.inbox.fromAi}</PastelChip>}
            {item.source === 'RULE' && <PastelChip tone="grey"><Glyph icon="⚙️" /> {t.inbox.fromRule}</PastelChip>}
            {item.status !== 'OPEN' && <StatusPill status={item.status} />}
          </Stack>
        </Box>
        <IconButton onClick={onClose} aria-label={t.inbox.detail.close} data-testid="action-detail-close">
          <CloseOutlinedIcon />
        </IconButton>
      </Stack>

      {/* body */}
      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 2.5, py: 2.5 }}>
        <Stack spacing={2.5}>
          <Box>
            <Typography variant="h4" component="h2" sx={{ fontSize: '1.15rem', lineHeight: 1.4 }}>
              {mask(item.title)}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
              {t.inbox.createdOn(formatDate(item.createdAt.slice(0, 10), locale, 'dayMonth'))}
              {item.dueDate ? ` · ${t.inbox.due(formatDate(item.dueDate, locale))}` : ''}
              {item.status === 'SNOOZED' && item.snoozedUntil ? ` · ${t.inbox.snoozedUntil(formatDate(item.snoozedUntil, locale, 'dayMonth'))}` : ''}
            </Typography>
          </Box>

          {item.status === 'ACCEPTED' && hasDrafts && (
            <Box data-testid="ai-draft-notice">
              <Alert severity="success" icon={false} sx={{ bgcolor: pastel.mint.bg, color: pastel.mint.fg, mb: 1.25 }}>
                <AlertTitle sx={{ fontWeight: 600 }}>{t.inbox.aiDraft.title}</AlertTitle>
                <Typography variant="body2">{t.inbox.aiDraft.body}</Typography>
              </Alert>
              <PendingDrafts drafts={item.drafts} today={todayBkk()} onChanged={refreshItem} compact />
              <Button component={Link} href={routes.transactions({ status: 'PENDING_CONFIRM' })} size="small" color="inherit" sx={{ mt: 0.75, color: 'text.secondary' }}>
                {t.inbox.aiDraft.cta}
              </Button>
            </Box>
          )}
          {item.status === 'ACCEPTED' && isAi && !hasDrafts && (
            <Alert severity="info" icon={false} sx={{ bgcolor: 'var(--pt-surface-2)', color: 'text.primary' }} data-testid="no-draft-notice">
              <AlertTitle sx={{ fontWeight: 600 }}>{t.inbox.noDraft.title}</AlertTitle>
              <Typography variant="body2">{t.inbox.noDraft.body}</Typography>
            </Alert>
          )}

          {item.body && (
            <Box>
              <Typography variant="overline" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
                {t.inbox.detail.why}
              </Typography>
              <ReadableText text={mask(item.body)} variant="body1" />
            </Box>
          )}

          {aiView && (
            <Box sx={{ p: 1.75, borderRadius: '14px', bgcolor: pastel.lilac.bg, color: pastel.lilac.fg }} data-testid="action-ai-view">
              <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                <Glyph icon="✨" /> {ti.aiViewTitle}
              </Typography>
              <Typography variant="body2" sx={{ mt: 0.5, fontWeight: 500 }}>
                {mask(aiView.title)}
              </Typography>
              {aiView.summary && (
                <Typography variant="body2" sx={{ mt: 0.25 }}>
                  {mask(aiView.summary)}
                </Typography>
              )}
              <Typography variant="caption" sx={{ display: 'block', mt: 0.75, opacity: 0.85 }}>
                {ti.aiViewHint}
              </Typography>
              {aiView.href && (
                <Button component={Link} href={aiView.href} size="small" color="inherit" sx={{ mt: 0.5, ml: -0.75 }}>
                  {ti.aiViewOpen}
                </Button>
              )}
            </Box>
          )}

          <PayloadView payload={item.payload} />

          {(isAi || aiView) && <AiDisclaimer locale={locale} dense />}

          {/* AI-18: ask the AI about its own recommendation before deciding */}
          {isAi && <AskAiLazy key={item.id} scope={{ type: 'ACTION', id: item.id }} label={ta.inboxToggle} disclaimer={false} />}

          {href && !isTask && (
            <Button
              component={Link}
              href={href}
              variant="outlined"
              endIcon={<OpenInNewOutlinedIcon />}
              sx={{ alignSelf: 'flex-start' }}
              data-testid="action-link"
            >
              {t.inbox.detail.openLink}
            </Button>
          )}

          {!undecided && (item.decisionNote || item.decidedAt) && (
            <Box sx={{ p: 1.75, borderRadius: '14px', bgcolor: 'var(--pt-surface-2)', border: '1px solid var(--pt-border)' }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <StatusPill status={item.status} />
                {item.decidedAt && (
                  <Typography variant="caption" color="text.secondary">
                    {t.inbox.decidedOn(formatDateTime(item.decidedAt, locale))}
                  </Typography>
                )}
              </Stack>
              {item.decisionNote && (
                <Typography variant="body2" sx={{ mt: 1, whiteSpace: 'pre-line' }}>
                  <Box component="span" sx={{ color: 'text.secondary' }}>
                    {t.inbox.detail.yourNote}:{' '}
                  </Box>
                  {item.decisionNote}
                </Typography>
              )}
            </Box>
          )}
        </Stack>
      </Box>

      {/* decision bar — within thumb reach */}
      {item.status !== 'EXPIRED' && (
        <Box
          sx={{ px: 2, pt: 1.5, pb: 'calc(14px + env(safe-area-inset-bottom))', borderTop: '1px solid var(--pt-border)', bgcolor: 'background.paper' }}
          data-testid="decision-bar"
        >
          {undecided && (
            <>
              <Collapse in={showNote} unmountOnExit>
                <Stack spacing={1} sx={{ mb: 1.5 }}>
                  <TextField
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={t.inbox.decide.notePlaceholder}
                    multiline
                    minRows={2}
                    maxRows={4}
                    slotProps={{ htmlInput: { maxLength: 1000, 'data-testid': 'decision-note' } }}
                  />
                  <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 0.75 }}>
                    <Typography variant="caption" color="text.secondary">
                      {t.inbox.decide.mood}
                    </Typography>
                    {MOODS.map((m) => (
                      <ButtonBase
                        key={m}
                        onClick={() => setMood(mood === m ? null : m)}
                        aria-pressed={mood === m}
                        sx={{
                          px: 1,
                          py: 0.35,
                          borderRadius: 999,
                          fontSize: '0.75rem',
                          fontWeight: 500,
                          border: '1px solid',
                          borderColor: mood === m ? pastel.accent.main : 'var(--pt-border)',
                          bgcolor: mood === m ? pastel.accent.bg : 'transparent',
                          color: mood === m ? pastel.accent.fg : 'text.secondary',
                        }}
                      >
                        {iconize(t.inbox.mood[m])}
                      </ButtonBase>
                    ))}
                  </Stack>
                </Stack>
              </Collapse>
              {!showNote && (
                <Button size="small" color="inherit" onClick={() => setShowNote(true)} sx={{ mb: 1, color: 'text.secondary', ml: -1 }} data-testid="add-note">
                  <Glyph icon="✍️" /> {t.inbox.decide.addNote}
                </Button>
              )}
            </>
          )}

          <Stack direction="row" spacing={1}>
            {undecided && isInfo && (
              <Button fullWidth variant="contained" size="large" loading={busy === 'DONE'} disabled={!!busy && busy !== 'DONE'} onClick={() => decide('DONE')} data-testid="decide-done">
                {t.inbox.decide.acknowledge}
              </Button>
            )}
            {isTask && (
              <>
                {href && (
                  <Button component={Link} href={href} fullWidth variant="contained" size="large" data-testid="decide-go">
                    {t.inbox.decide.go}
                  </Button>
                )}
                <Button fullWidth variant={href ? 'outlined' : 'contained'} size="large" color={href ? 'inherit' : 'primary'} loading={busy === 'DONE'} disabled={!!busy && busy !== 'DONE'} onClick={() => decide('DONE')} data-testid="decide-done">
                  {t.inbox.decide.done}
                </Button>
              </>
            )}
            {undecided && !isInfo && !isTask && (
              <>
                <Button fullWidth variant="contained" size="large" loading={busy === 'ACCEPT'} disabled={!!busy && busy !== 'ACCEPT'} onClick={() => decide('ACCEPT')} data-testid="decide-accept">
                  {t.inbox.decide.accept}
                </Button>
                <Button fullWidth variant="outlined" size="large" color="inherit" loading={busy === 'REJECT'} disabled={!!busy && busy !== 'REJECT'} onClick={() => decide('REJECT')} data-testid="decide-reject">
                  {t.inbox.decide.reject}
                </Button>
              </>
            )}
            {undecided && (
              <Button
                variant="text"
                size="large"
                color="inherit"
                startIcon={<SnoozeOutlinedIcon />}
                endIcon={<ExpandMoreOutlinedIcon />}
                loading={busy === 'SNOOZE'}
                disabled={!!busy && busy !== 'SNOOZE'}
                onClick={(e) => setSnoozeAnchor(e.currentTarget)}
                sx={{ flexShrink: 0 }}
                data-testid="decide-snooze"
              >
                {t.inbox.decide.snooze}
              </Button>
            )}
            {/* with drafts waiting, confirming them is what finishes the item */}
            {item.status === 'ACCEPTED' && !hasDrafts && (
              <Button fullWidth variant="contained" size="large" loading={busy === 'DONE'} disabled={!!busy && busy !== 'DONE'} onClick={() => decide('DONE')} data-testid="decide-done">
                {t.inbox.decide.done}
              </Button>
            )}
            {(item.status === 'ACCEPTED' || item.status === 'REJECTED' || item.status === 'DONE') && (
              <Button
                fullWidth={item.status !== 'ACCEPTED'}
                variant={item.status === 'ACCEPTED' ? 'text' : 'outlined'}
                size="large"
                color="inherit"
                loading={busy === 'REOPEN'}
                disabled={!!busy && busy !== 'REOPEN'}
                onClick={() => decide('REOPEN')}
                sx={{ flexShrink: 0 }}
                data-testid="decide-reopen"
              >
                {t.inbox.decide.reopen}
              </Button>
            )}
          </Stack>
          {item.status === 'SNOOZED' && (
            <Button fullWidth size="small" color="inherit" sx={{ mt: 1, color: 'text.secondary' }} loading={busy === 'REOPEN'} onClick={() => decide('REOPEN')} data-testid="decide-unsnooze">
              {t.inbox.decide.unsnooze}
            </Button>
          )}

          <Menu anchorEl={snoozeAnchor} open={!!snoozeAnchor} onClose={() => setSnoozeAnchor(null)} anchorOrigin={{ vertical: 'top', horizontal: 'right' }} transformOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
            {PRESETS.map((p) => (
              <MenuItem key={p} onClick={() => decide('SNOOZE', p)} data-testid={`snooze-${p}`} sx={{ minWidth: 200, justifyContent: 'space-between', gap: 3 }}>
                {t.inbox.decide.snoozePreset[p]}
                <Typography variant="caption" color="text.secondary">
                  {presetDate(p)}
                </Typography>
              </MenuItem>
            ))}
          </Menu>
        </Box>
      )}
    </Box>
  )
}

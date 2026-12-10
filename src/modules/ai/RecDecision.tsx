'use client'
/**
 * AI-05 inline: รับ / ปฏิเสธ / เลื่อน right on a recommendation of /ai/[id] — the same decision as
 * the inbox card (shared `decideAction`). Accepting drafts PENDING_CONFIRM transactions (BR-08);
 * the user confirms them in "สิ่งที่ต้องทำ" after acting at the broker.
 */
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import SnoozeOutlinedIcon from '@mui/icons-material/SnoozeOutlined'
import Button from '@mui/material/Button'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { addDays, addMonths, todayBkk } from '@/domain/dates'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import { dashboardMessages } from '@/modules/dashboard/messages'
import { decideAction } from '@/server/dashboard/actions'
import type { RecommendationView } from '@/server/ai/reports'
import { LinkButton } from '@/ui'
import { aiMessages } from './messages'

type Decision = 'ACCEPT' | 'REJECT' | 'SNOOZE'
type Preset = 'TOMORROW' | 'WEEK' | 'MONTH'
const PRESETS: Preset[] = ['TOMORROW', 'WEEK', 'MONTH']

export function RecDecision({ r }: { r: RecommendationView }) {
  const t = useT(aiMessages)
  const td = useT(dashboardMessages).inbox
  const locale = useLocale()
  const router = useRouter()
  const [busy, setBusy] = useState<Decision | null>(null)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const a = r.action

  if (!a) {
    return (
      <Typography variant="caption" color="text.secondary">
        {t.infoOnly}
      </Typography>
    )
  }

  const viewInInbox = (
    <LinkButton href={routes.inbox(a.id)} size="small" variant="text">
      {t.openAction}
    </LinkButton>
  )

  // a rule card covers the same subject: decide there (its own flow — e.g. "ไปจัดการ" / "ทำแล้ว")
  if (a.source !== 'AI') {
    return (
      <Stack spacing={0.5} sx={{ alignItems: 'flex-start' }}>
        <Typography variant="caption" color="text.secondary">
          {t.mergedWithRule}
        </Typography>
        <LinkButton href={routes.inbox(a.id)} size="small" variant={a.status === 'OPEN' ? 'contained' : 'outlined'}>
          {t.openAction}
        </LinkButton>
      </Stack>
    )
  }

  if (a.status === 'ACCEPTED') {
    return (
      <Stack spacing={0.5} sx={{ alignItems: 'flex-start' }}>
        <Typography variant="caption" color="text.secondary">
          {t.acceptedDrafts}
        </Typography>
        {viewInInbox}
      </Stack>
    )
  }
  if (a.status !== 'OPEN' && a.status !== 'SNOOZED') return viewInInbox

  async function decide(decision: Decision, preset?: Preset) {
    if (busy || !a) return
    setBusy(decision)
    setAnchor(null)
    const res = await decideAction({ id: a.id, decision, snoozePreset: preset })
    setBusy(null)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    if (decision === 'SNOOZE') toast.success(td.toast.SNOOZE(formatDate(res.data.item.snoozedUntil, locale, 'dayMonth')))
    else if (res.data.drafted) toast.success(td.aiDraft.title)
    else if (decision === 'ACCEPT') toast.success(td.noDraft.title)
    else toast.success(td.toast[decision])
    router.refresh()
  }

  const presetDate = (p: Preset) => {
    const today = todayBkk()
    return formatDate(p === 'TOMORROW' ? addDays(today, 1) : p === 'WEEK' ? addDays(today, 7) : addMonths(today, 1), locale, 'dayMonth')
  }

  return (
    <Stack spacing={0.75} sx={{ alignItems: { xs: 'stretch', sm: 'flex-end' }, width: { xs: '100%', sm: 'auto' } }} data-testid="rec-decision">
      {a.newerReportId && (
        <Typography variant="caption" color="text.secondary">
          {t.newerAdvice}{' '}
          <LinkButton href={routes.aiReport(a.newerReportId)} size="small" sx={{ minWidth: 0, p: 0, verticalAlign: 'baseline' }}>
            {t.openNewer}
          </LinkButton>
        </Typography>
      )}
      <Stack direction="row" spacing={1}>
        <Button variant="contained" size="small" loading={busy === 'ACCEPT'} disabled={!!busy && busy !== 'ACCEPT'} onClick={() => decide('ACCEPT')} sx={{ flex: { xs: 1, sm: 'none' } }} data-testid="rec-accept">
          {td.decide.accept}
        </Button>
        <Button variant="outlined" color="inherit" size="small" loading={busy === 'REJECT'} disabled={!!busy && busy !== 'REJECT'} onClick={() => decide('REJECT')} sx={{ flex: { xs: 1, sm: 'none' } }} data-testid="rec-reject">
          {td.decide.reject}
        </Button>
        <Button
          variant="text"
          color="inherit"
          size="small"
          startIcon={<SnoozeOutlinedIcon />}
          endIcon={<ExpandMoreOutlinedIcon />}
          loading={busy === 'SNOOZE'}
          disabled={!!busy && busy !== 'SNOOZE'}
          onClick={(e) => setAnchor(e.currentTarget)}
          sx={{ flexShrink: 0 }}
          data-testid="rec-snooze"
        >
          {td.decide.snooze}
        </Button>
      </Stack>
      <LinkButton href={routes.inbox(a.id)} size="small" color="inherit" sx={{ alignSelf: { xs: 'flex-start', sm: 'flex-end' }, color: 'text.secondary' }}>
        {t.openAction}
      </LinkButton>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {PRESETS.map((p) => (
          <MenuItem key={p} onClick={() => decide('SNOOZE', p)} sx={{ minWidth: 200, justifyContent: 'space-between', gap: 3 }}>
            {td.decide.snoozePreset[p]}
            <Typography variant="caption" color="text.secondary">
              {presetDate(p)}
            </Typography>
          </MenuItem>
        ))}
      </Menu>
    </Stack>
  )
}

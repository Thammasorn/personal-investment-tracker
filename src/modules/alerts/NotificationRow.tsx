'use client'
import Box from '@mui/material/Box'
import ButtonBase from '@mui/material/ButtonBase'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { Locale } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { kindLabel, kindMeta } from '@/modules/dashboard/kinds'
import { dashboardMessages } from '@/modules/dashboard/messages'
import { useMaskAmounts } from '@/modules/dashboard/privacy'
import type { NotificationView } from '@/server/alerts/service'
import { PastelIcon } from '@/ui/Cards'
import { alertsMessages, type AlertsMessages } from './messages'

export function timeAgo(iso: string, t: AlertsMessages, locale: Locale, now: number = Date.now()): string {
  const mins = Math.floor((now - new Date(iso).getTime()) / 60_000)
  if (mins < 1) return t.list.justNow
  if (mins < 60) return t.list.minutesAgo(mins)
  if (mins < 60 * 24) return t.list.hoursAgo(Math.floor(mins / 60))
  return formatDate(iso, locale, 'dayMonth')
}

/**
 * One notification: kind icon, title, text, age. Unread = a small ink dot + bold title on the
 * normal background (no fill — a page of unread rows must not turn into a wall of colour).
 * `repeats` > 1 when the same alert came several times and the list collapsed them.
 * Tapping opens its deep link (ALERT-06).
 */
export function NotificationRow({ n, onOpen, dense, repeats = 1 }: { n: NotificationView; onOpen: (n: NotificationView) => void; dense?: boolean; repeats?: number }) {
  const t = useT(alertsMessages)
  const td = useT(dashboardMessages)
  const mask = useMaskAmounts()
  const locale = useLocale()
  const meta = kindMeta(n.kind)
  return (
    <ButtonBase
      onClick={() => onOpen(n)}
      data-testid="notification-row"
      data-unread={n.read ? undefined : 'true'}
      sx={{
        display: 'flex',
        width: '100%',
        textAlign: 'left',
        alignItems: 'flex-start',
        gap: 1.5,
        px: dense ? 2 : 2.5,
        py: dense ? 1.25 : 1.5,
        bgcolor: 'transparent',
        '&:hover': { bgcolor: 'action.hover' },
      }}
    >
      <PastelIcon tone={meta.tone} size={dense ? 34 : 38}>
        {meta.icon}
      </PastelIcon>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', justifyContent: 'space-between' }}>
          <Typography sx={{ fontWeight: n.read ? 500 : 700, color: n.read ? 'text.secondary' : 'text.primary', fontSize: '0.9rem', lineHeight: 1.4, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
            {mask(n.title)}
          </Typography>
          {!n.read && <Box aria-label={t.list.unreadDot} sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'var(--pt-solid)', flexShrink: 0, alignSelf: 'center' }} />}
        </Stack>
        {n.body && (
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ mt: 0.25, whiteSpace: 'pre-line', display: '-webkit-box', WebkitLineClamp: dense ? 2 : 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
          >
            {mask(n.body)}
          </Typography>
        )}
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }} suppressHydrationWarning>
          <span suppressHydrationWarning>{kindLabel(td, n.kind)} · {timeAgo(n.createdAt, t, locale)}</span>
          {repeats > 1 ? ` · ${t.list.repeats(repeats)}` : ''}
          {n.pushed ? ` · ${t.list.pushed}` : ''}
        </Typography>
      </Box>
    </ButtonBase>
  )
}

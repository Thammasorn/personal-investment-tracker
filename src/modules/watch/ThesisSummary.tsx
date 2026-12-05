'use client'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { ThesisRole } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney, formatPct } from '@/lib/format'
import type { ThesisView } from '@/server/watch/thesis'
import { pastel, type PastelName } from '@/theme/tokens'
import { PastelChip } from '@/ui/Chips'
import { watchMessages, type WatchMessages } from './messages'

export const ROLE_TONE: Record<ThesisRole, PastelName> = { CORE: 'sky', GROWTH: 'lavender', DIVIDEND: 'mint', SPECULATIVE: 'peach' }

/** Status chip of a thesis: overdue / due / stale / missing (nothing when all is fine). */
export function ThesisStatusChip({ view, t }: { view: ThesisView; t: WatchMessages }) {
  if (!view.thesis) return <PastelChip tone="grey">{t.thesis.missing}</PastelChip>
  if (view.reviewOverdueDays > 0) return <PastelChip tone="coral">{t.thesis.overdue(view.reviewOverdueDays)}</PastelChip>
  if (view.reviewDue) return <PastelChip tone="butter">{t.thesis.due}</PastelChip>
  if (view.stale) return <PastelChip tone="butter">{t.thesis.stale}</PastelChip>
  return null
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" component="div">
        {label}
      </Typography>
      <Typography variant="body2" component="div" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
        {children}
      </Typography>
    </Box>
  )
}

/** WATCH-01 short thesis: reason, exit condition, target price (+ room to it), review dates. */
export function ThesisSummary({ view }: { view: ThesisView }) {
  const t = useT(watchMessages)
  const locale = useLocale()
  const th = view.thesis
  if (!th) return null
  return (
    <Stack spacing={1.25}>
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
        <Field label={t.thesis.reason}>{th.reason || '–'}</Field>
        <Field label={t.thesis.exitCondition}>{th.exitCondition || '–'}</Field>
      </Box>
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(3, 1fr)' } }}>
        <Field label={t.thesis.targetPrice}>
          {th.targetPrice ? (
            <>
              <span className="tnum">{formatMoney(th.targetPrice, { currency: view.currency })}</span>
              {view.upsidePct !== null && (
                <Typography component="span" variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  {t.thesis.upside(formatPct(view.upsidePct, { dp: 1, sign: true }))}
                </Typography>
              )}
            </>
          ) : (
            '–'
          )}
        </Field>
        <Field label={t.thesis.nextReview}>
          <Box component="span" className="tnum" sx={{ color: view.reviewDue ? pastel.coral.fg : undefined, fontWeight: view.reviewDue ? 600 : undefined }}>
            {th.nextReviewDate ? formatDate(th.nextReviewDate, locale) : '–'}
          </Box>
        </Field>
        <Field label={t.thesis.lastReview}>
          <span className="tnum">{th.lastReviewedDate ? formatDate(th.lastReviewedDate, locale) : t.thesis.never}</span>
        </Field>
      </Box>
    </Stack>
  )
}

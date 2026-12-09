'use client'
import CheckOutlinedIcon from '@mui/icons-material/CheckOutlined'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import QuestionMarkOutlinedIcon from '@mui/icons-material/QuestionMarkOutlined'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { Locale } from '@/domain/enums'
import type { CheckState, Lens, LensCheck, LensFit } from '@/domain/lenses'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatNumber, formatPct } from '@/lib/format'
import { GAIN, LOSS, pastel, type PastelName } from '@/theme/tokens'
import { PastelChip } from '@/ui/Chips'
import { ideasMessages, type IdeasMessages } from './messages'

export const LENS_TONE: Record<Lens, PastelName> = {
  MOMENTUM: 'sky',
  GROWTH: 'lavender',
  GARP: 'pink',
  VALUE: 'mint',
  QUALITY: 'butter',
  FSCORE: 'coral',
  DIVIDEND: 'peach',
  LOW_VOL: 'grey',
  CANSLIM: 'lilac',
}
export const FIT_TONE: Record<LensFit, PastelName> = { STRONG: 'mint', PARTIAL: 'butter', WEAK: 'grey', NO_DATA: 'grey' }

const MARK: Record<CheckState, { Icon: typeof CheckOutlinedIcon; color: string }> = {
  PASS: { Icon: CheckOutlinedIcon, color: GAIN },
  FAIL: { Icon: CloseOutlinedIcon, color: LOSS },
  UNKNOWN: { Icon: QuestionMarkOutlinedIcon, color: pastel.grey.fg },
}

/** The measured value of a check, with its unit — null for yes / no facts (the mark says it all). */
export function checkValue(c: LensCheck, t: IdeasMessages): string | null {
  if (c.value === null || c.unit === 'flag') return null
  switch (c.unit) {
    case 'pct':
      return formatPct(c.value, { dp: 1, sign: c.threshold !== null && c.threshold <= 0 })
    case 'x':
      return `${formatNumber(c.value, 2)} ${t.lens.unit.x}`
    case 'years':
      return `${c.value} ${t.lens.unit.years}`
    case 'pctile':
      return t.lens.rank(c.value)
    default:
      return formatNumber(c.value, 1)
  }
}

/** One dot per check: how much of the lens passed, failed or is unknown — at a glance. */
export function CheckDots({ checks }: { checks: LensCheck[] }) {
  return (
    <Stack direction="row" spacing={0.5} aria-hidden sx={{ alignItems: 'center' }}>
      {checks.map((c) => (
        <Box
          key={c.code}
          sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: c.state === 'UNKNOWN' ? 'transparent' : MARK[c.state].color, border: c.state === 'UNKNOWN' ? `1.5px solid ${pastel.grey.main}` : 'none' }}
        />
      ))}
    </Stack>
  )
}

function CheckRow({ c, t, locale }: { c: LensCheck; t: IdeasMessages; locale: Locale }) {
  const value = checkValue(c, t)
  const mark = MARK[c.state]
  return (
    <Stack direction="row" spacing={1.25} data-testid={`check-${c.code}`} data-state={c.state} sx={{ alignItems: 'flex-start', py: 0.75 }}>
      <Box sx={{ width: 22, height: 22, flexShrink: 0, borderRadius: '50%', display: 'grid', placeItems: 'center', color: mark.color, bgcolor: 'var(--pt-grey-bg)', mt: '1px' }}>
        <mark.Icon sx={{ fontSize: 14 }} titleAccess={t.lens.state[c.state]} />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ lineHeight: 1.5 }}>
          {c.label[locale]}
          {c.proxy && (
            <PastelChip tone="grey" sx={{ ml: 0.75, fontSize: '0.65rem', py: 0, verticalAlign: 'middle' }}>
              {t.lens.proxy}
            </PastelChip>
          )}
        </Typography>
        {(c.detail || c.asOf) && (
          <Typography variant="caption" color="text.secondary" component="div" sx={{ lineHeight: 1.5 }}>
            {[c.detail?.[locale], c.state !== 'UNKNOWN' && c.asOf ? t.lens.asOf(formatDate(c.asOf, locale)) : null].filter(Boolean).join(' · ')}
          </Typography>
        )}
      </Box>
      {value && (
        <Typography className="tnum" variant="body2" sx={{ fontWeight: 700, flexShrink: 0, color: c.state === 'FAIL' ? LOSS : 'text.primary' }}>
          {value}
        </Typography>
      )}
    </Stack>
  )
}

/** The checklist of one lens (or of the market regime): mark · plain sentence · measured value. */
export function LensChecklist({ checks }: { checks: LensCheck[] }) {
  const t = useT(ideasMessages)
  const locale = useLocale()
  return (
    <Box sx={{ '& > * + *': { borderTop: '1px solid var(--pt-border)' } }}>
      {checks.map((c) => (
        <CheckRow key={c.code} c={c} t={t} locale={locale} />
      ))}
    </Box>
  )
}

'use client'
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined'
import ErrorOutlinedIcon from '@mui/icons-material/ErrorOutlined'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import RadioButtonUncheckedOutlinedIcon from '@mui/icons-material/RadioButtonUncheckedOutlined'
import Box from '@mui/material/Box'
import Checkbox from '@mui/material/Checkbox'
import FormControlLabel from '@mui/material/FormControlLabel'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type ReactNode } from 'react'
import { toast } from 'sonner'
import type { ChecklistStatus, TaxSeason } from '@/domain/tax'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import type { ChecklistItemView } from '@/server/tax'
import { saveTaxChecklistAction } from '@/server/tax/actions'
import { Money, PastelChip, SectionCard } from '@/ui'
import { taxMessages } from './messages'

const STATUS_TONE = { DONE: 'mint', TODO: 'lavender', URGENT: 'coral', MISSED: 'grey', INFO: 'sky' } as const

function StatusIcon({ status }: { status: ChecklistStatus }) {
  if (status === 'DONE') return <CheckCircleOutlinedIcon sx={{ color: 'var(--pt-mint-fg)' }} />
  if (status === 'URGENT') return <ErrorOutlinedIcon sx={{ color: 'var(--pt-coral-fg)' }} />
  if (status === 'INFO') return <InfoOutlinedIcon sx={{ color: 'var(--pt-sky-fg)' }} />
  return <RadioButtonUncheckedOutlinedIcon sx={{ color: 'text.disabled' }} />
}

function Row({ status, title, right, children }: { status: ChecklistStatus; title: ReactNode; right?: ReactNode; children?: ReactNode }) {
  return (
    <Stack direction="row" spacing={1.25} sx={{ py: 1.25, alignItems: 'flex-start' }}>
      <Box sx={{ pt: '1px' }}>
        <StatusIcon status={status} />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', rowGap: 0.25 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {title}
          </Typography>
          {right}
        </Stack>
        {children}
      </Box>
    </Stack>
  )
}

/** TAX-07: what is still missing, the user's own AMC cut-off date, and the certificate tick. */
export function ChecklistCard({
  taxYear,
  season,
  items,
  hasPurchases,
}: {
  taxYear: number
  season: TaxSeason
  items: ChecklistItemView[]
  hasPurchases: boolean
}) {
  const t = useT(taxMessages)
  const locale = useLocale()
  const router = useRouter()
  const [pending, start] = useTransition()
  const cutoff = items.find((i) => i.kind === 'CUTOFF')
  const [date, setDate] = useState(cutoff?.kind === 'CUTOFF' ? (cutoff.date ?? '') : '')
  const emphasised = season === 'YEAR_END'

  const save = (input: { cutoffDate?: string | null; certificatesCollected?: boolean }) =>
    start(async () => {
      const res = await saveTaxChecklistAction({ taxYear, ...input })
      if (!res.ok) return void toast.error(res.error)
      toast.success(t.saved)
      router.refresh()
    })

  const subtitle =
    season === 'YEAR_END' ? t.checklistSeason : season === 'FILING' ? t.checklistFiling : season === 'CLOSED' ? t.checklistClosed : t.checklistEarly

  return (
    <SectionCard
      id="checklist"
      title={t.checklistTitle}
      subtitle={subtitle}
      sx={{ height: '100%', ...(emphasised ? { borderColor: 'var(--pt-butter)', borderWidth: 2 } : {}) }}
    >
      <Box sx={{ '& > * + *': { borderTop: '1px solid', borderColor: 'divider' } }}>
        {items.map((i) => {
          if (i.kind === 'MISSING') {
            const title =
              i.status === 'DONE'
                ? t.ckMissingDone(i.label)
                : i.status === 'MISSED'
                  ? t.ckMissingMissed(i.label)
                  : i.goalSource === 'PLAN'
                    ? t.ckMissingPlan(i.label)
                    : t.ckMissingFull(i.label)
            return (
              <Row
                key={i.key}
                status={i.status}
                title={title}
                right={i.missing > 0 ? <Money value={i.missing} dp={0} sx={{ fontWeight: 700 }} /> : undefined}
              >
                <Typography variant="caption" color="text.secondary" component="div">
                  {t.ckBoughtOfGoal} <Money value={i.bought} dp={0} /> {t.ckOfGoal} <Money value={i.goal} dp={0} />
                  {i.missing > 0 && i.status !== 'MISSED' && i.saving > 0 && (
                    <>
                      {' · '}
                      <Box component="span" sx={{ color: 'var(--pt-gain)' }}>
                        {t.ckSavingIfDone} <Money value={i.saving} dp={0} />
                      </Box>
                    </>
                  )}
                </Typography>
              </Row>
            )
          }
          if (i.kind === 'CUTOFF') {
            const chip =
              i.date === null ? (
                <PastelChip tone="butter">{t.ckCutoffNotSet}</PastelChip>
              ) : i.daysLeft !== null && i.daysLeft < 0 ? (
                <PastelChip tone="grey">{t.ckCutoffPassed}</PastelChip>
              ) : (
                <PastelChip tone={STATUS_TONE[i.status]}>
                  {formatDate(i.date, locale)} · {t.ckCutoffDays(i.daysLeft ?? 0)}
                </PastelChip>
              )
            return (
              <Row key={i.key} status={i.status} title={t.ckCutoff} right={chip}>
                <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 1.75 }}>
                  {t.ckCutoffHelp}
                </Typography>
                <TextField
                  type="date"
                  size="small"
                  label={t.ckCutoffSet}
                  value={date}
                  disabled={pending}
                  onChange={(e) => {
                    setDate(e.target.value)
                    if (e.target.value === '' || /^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) save({ cutoffDate: e.target.value || null })
                  }}
                  slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: `${taxYear}-01-01`, max: `${taxYear}-12-31` } }}
                  sx={{ maxWidth: 220 }}
                />
              </Row>
            )
          }
          return (
            <Row
              key={i.key}
              status={i.status}
              title={
                <FormControlLabel
                  sx={{ m: 0, '& .MuiFormControlLabel-label': { fontWeight: 600, fontSize: '0.875rem' } }}
                  control={
                    <Checkbox
                      size="small"
                      checked={i.status === 'DONE'}
                      disabled={pending}
                      onChange={(e) => save({ certificatesCollected: e.target.checked })}
                      sx={{ p: 0, mr: 1 }}
                    />
                  }
                  label={t.ckCert}
                />
              }
              right={i.status === 'URGENT' ? <PastelChip tone="coral">{t.statusURGENT}</PastelChip> : undefined}
            >
              <Typography variant="caption" color="text.secondary" component="div">
                {hasPurchases ? t.ckCertHelp : t.ckCertNothing}
              </Typography>
            </Row>
          )
        })}
      </Box>
    </SectionCard>
  )
}

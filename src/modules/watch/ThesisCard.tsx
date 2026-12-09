import Divider from '@mui/material/Divider'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { getT } from '@/i18n/server'
import { getThesisView } from '@/server/watch'
import { requireUser } from '@/server/session'
import { SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { watchMessages } from './messages'
import { ThesisButtons } from './ThesisButtons'
import { ThesisNote } from './ThesisNote'
import { ROLE_TONE, ThesisSummary } from './ThesisSummary'
import { Term } from '@/ui/Term'

/**
 * Slot (WATCH-01 / NOTE-07) shown on the instrument page: the short thesis (role, reason, target
 * price, exit condition, next review) with edit · "ทบทวนแล้ว" buttons — or a call-to-action when
 * there is none yet — and under it the thesis note, written in place like a note page (tables,
 * pasted charts).
 */
export default async function ThesisCard({ instrumentId }: { instrumentId: string }) {
  const user = await requireUser()
  const [view, t] = await Promise.all([getThesisView(user.id, instrumentId), getT(watchMessages)])
  if (!view) return null
  return (
    <SectionCard
      sx={{ overflow: 'visible' }} // the note's menus ("/", block handles) may reach past the card
      title={<Term k="thesis">{t.thesis.cardTitle}</Term>}
      action={
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
          {view.thesis && <PastelChip tone={ROLE_TONE[view.thesis.role]}>{t.thesis.roleShort[view.thesis.role]}</PastelChip>}
          {/* rendered here (not via the client ThesisStatusChip): `t` holds functions and cannot cross to the client */}
          {!view.thesis ? (
            <PastelChip tone="grey">{t.thesis.missing}</PastelChip>
          ) : view.reviewOverdueDays > 0 ? (
            <PastelChip tone="coral">{t.thesis.overdue(view.reviewOverdueDays)}</PastelChip>
          ) : view.reviewDue ? (
            <PastelChip tone="butter">{t.thesis.due}</PastelChip>
          ) : view.stale ? (
            <PastelChip tone="butter">{t.thesis.stale}</PastelChip>
          ) : null}
        </Stack>
      }
    >
      <Stack spacing={2} data-testid="thesis-card" sx={{ '--thesis-pad': '20px' }}>
        {view.thesis ? (
          <ThesisSummary view={view} />
        ) : (
          <Typography variant="body2" color="text.secondary">
            {view.note ? t.thesis.note.shortMissing : t.thesis.cardEmpty}
          </Typography>
        )}
        <ThesisButtons view={view} showDelete={false} noteButton={false} />
        <Divider />
        <ThesisNote instrumentId={view.instrumentId} note={view.note} />
      </Stack>
    </SectionCard>
  )
}

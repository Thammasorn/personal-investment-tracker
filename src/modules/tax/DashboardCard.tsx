import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { diffDays, todayBkk } from '@/domain/dates'
import { getT } from '@/i18n/server'
import { routes } from '@/lib/routes'
import { getTaxSummary } from '@/server/tax'
import { LinkButton, Money, PastelChip, SectionCard } from '@/ui'
import { taxMessages } from './messages'

/**
 * Dashboard slot of the tax module (server component): how much can still be bought this tax
 * year and what it would save, plus saved-so-far and the cut-off countdown. Renders nothing
 * until the year has rules (BR-07) and an estimated income (ACC-04).
 */
export default async function DashboardCard({ userId }: { userId: string }) {
  const today = todayBkk()
  const year = Number(today.slice(0, 4))
  const [t, s] = await Promise.all([getT(taxMessages), getTaxSummary(userId, year)])
  if (!s.hasConfig || !s.hasProfile) return null
  const cutoffDays = s.cutoffDate ? diffDays(today, s.cutoffDate) : null

  return (
    <SectionCard
      title={t.dashTitle}
      action={
        <LinkButton href={routes.tax(year)} size="small" sx={{ whiteSpace: 'nowrap' }}>
          {t.dashOpen}
        </LinkButton>
      }
      sx={{ height: '100%' }}
    >
      {s.totalRoom > 0 ? (
        <>
          <Typography variant="caption" color="text.secondary">
            {t.dashRoom}
          </Typography>
          <Typography component="div" sx={{ fontSize: '1.5rem', fontWeight: 700, lineHeight: 1.3 }} className="tnum">
            <Money value={s.totalRoom} dp={0} />
          </Typography>
          <Typography variant="body2" sx={{ color: 'success.main' }}>
            {t.dashSaving} <Money value={s.totalSaving} dp={0} />
          </Typography>
        </>
      ) : (
        <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
          {t.dashFull} 🎉
        </Typography>
      )}
      <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
        <Typography variant="caption" color="text.secondary">
          {t.dashSaved} <Money value={s.savedSoFar} dp={0} />
        </Typography>
        {cutoffDays !== null && cutoffDays >= 0 && s.totalRoom > 0 && (
          <PastelChip tone={cutoffDays <= 14 ? 'coral' : 'sky'}>{t.dashCutoff(cutoffDays)}</PastelChip>
        )}
        {!s.verified && <PastelChip tone="butter">{t.dashUnverified}</PastelChip>}
      </Stack>
    </SectionCard>
  )
}

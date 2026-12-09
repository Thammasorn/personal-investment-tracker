'use client'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import type { HealthGrade } from '@/domain/health'
import { useLocale, useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import type { WatchList } from '@/server/portfolio/insights'
import { pastel, type PastelName } from '@/theme/tokens'
import { EmptyState, LinkButton, PastelChip, SectionCard } from '@/ui'
import { portfolioMessages } from './messages'

/** the same tones as the health tab of the stock watch */
const GRADE_TONE: Record<Exclude<HealthGrade, 'GOOD'>, PastelName> = { WATCH: 'butter', WEAK: 'coral' }

/**
 * WATCH-02 on the overview: holdings whose health score slipped below "good", lowest first, each
 * with the main reason. Facts only — what to do about them is for the stock page and the AI reports.
 */
export function WatchCard({ watch }: { watch: WatchList }) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  const { rows, counts } = watch

  return (
    <SectionCard
      title={t.watchTitle}
      subtitle={rows.length ? t.watchCounts(counts.WATCH, counts.WEAK) : undefined}
      sx={{ height: '100%' }}
      action={
        rows.length ? (
          <LinkButton href={routes.watchTab('health')} size="small" color="inherit">
            {t.watchAll}
          </LinkButton>
        ) : undefined
      }
    >
      {rows.length === 0 ? (
        <EmptyState compact icon="✅" title={t.watchEmpty} description={t.watchEmptyHelp} />
      ) : (
        <>
          <Stack>
            {rows.map((r, i) => {
              const tone = GRADE_TONE[r.grade]
              return (
                <Stack
                  key={`${r.portfolioId}:${r.instrumentId}`}
                  component={Link}
                  href={routes.instrument(r.instrumentId)}
                  direction="row"
                  spacing={1.5}
                  sx={{
                    py: 1,
                    alignItems: 'flex-start',
                    color: 'inherit',
                    textDecoration: 'none',
                    borderTop: i ? '1px solid var(--pt-border)' : 'none',
                    '&:hover .watch-symbol': { textDecoration: 'underline' },
                  }}
                >
                  <Box
                    className="tnum"
                    aria-label={t.watchScore(r.score)}
                    title={t.watchScore(r.score)}
                    sx={{
                      width: 36,
                      height: 36,
                      flexShrink: 0,
                      borderRadius: '50%',
                      display: 'grid',
                      placeItems: 'center',
                      fontWeight: 700,
                      fontSize: '0.8rem',
                      bgcolor: pastel[tone].bg,
                      color: pastel[tone].fg,
                    }}
                  >
                    {r.score}
                  </Box>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', minWidth: 0 }}>
                      <Typography variant="body2" className="watch-symbol" noWrap sx={{ fontWeight: 600 }}>
                        {r.symbol}
                      </Typography>
                      <PastelChip tone={tone}>{t.watchGrade[r.grade]}</PastelChip>
                      <Typography variant="caption" color="text.secondary" noWrap sx={{ minWidth: 0 }}>
                        {r.portfolioName}
                      </Typography>
                    </Stack>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                      {r.reason ? r.reason[locale] : t.watchNoReason}
                      {r.moreReasons > 0 ? ` ${t.watchMore(r.moreReasons)}` : ''}
                    </Typography>
                  </Box>
                </Stack>
              )
            })}
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            {t.watchHelp}
          </Typography>
        </>
      )}
    </SectionCard>
  )
}

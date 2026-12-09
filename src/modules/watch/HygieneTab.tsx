'use client'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { HygieneFlagType } from '@/domain/health'
import { useLocale, useT } from '@/i18n/client'
import { formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { AiViewChip, type AiViewData } from '@/modules/ai/ResearchChips'
import type { HealthReport, PortfolioHygiene } from '@/server/watch/health'
import { pastel, type PastelName } from '@/theme/tokens'
import { EmptyState, PastelIcon, SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { LinkButton } from '@/ui/LinkButton'
import { watchMessages, type WatchMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

const FLAG_ICON: Record<HygieneFlagType, string> = { TOO_SMALL: '🔍', OVERLAP: '👯', THESIS_STALE: '⏰', TOO_MANY: '📦' }
const FLAG_TONE: Record<HygieneFlagType, PastelName> = { TOO_SMALL: 'sky', OVERLAP: 'lilac', THESIS_STALE: 'butter', TOO_MANY: 'peach' }
const TYPE_ORDER: HygieneFlagType[] = ['TOO_MANY', 'TOO_SMALL', 'OVERLAP', 'THESIS_STALE']

function PortfolioCard({ p, t, aiViews }: { p: PortfolioHygiene; t: WatchMessages; aiViews: Record<string, AiViewData> }) {
  const locale = useLocale()
  const clean = p.flags.length === 0
  return (
    <SectionCard
      title={p.portfolioName}
      subtitle={t.hygiene.holdings(p.holdingCount, p.maxHoldings)}
      action={
        clean ? (
          <PastelChip tone="mint">✓ {t.hygiene.clean}</PastelChip>
        ) : (
          <PastelChip tone="peach">
            {t.hygiene.flagsTotal} {p.flags.length}
          </PastelChip>
        )
      }
    >
      {clean ? (
        <Typography variant="body2" color="text.secondary">
          {t.hygiene.clean}
        </Typography>
      ) : (
        <Box sx={{ display: 'grid', gap: 1.5, alignItems: 'start', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }} data-testid="hygiene-flags">
          {TYPE_ORDER.filter((type) => p.flags.some((f) => f.type === type)).map((type) => {
            const flags = p.flags.filter((f) => f.type === type)
            const tone = FLAG_TONE[type]
            return (
              <Box key={type} sx={{ p: 1.75, borderRadius: 3, border: '1px solid', borderColor: 'divider' }}>
                <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', mb: 1 }}>
                  <PastelIcon tone={tone} size={32}>
                    {FLAG_ICON[type]}
                  </PastelIcon>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700, flex: 1 }}>
                    {t.hygiene.type[type]}
                  </Typography>
                  <PastelChip tone={tone}>{flags.reduce((a, f) => a + f.symbols.length, 0)}</PastelChip>
                </Stack>
                <Stack spacing={1.25}>
                  {flags.map((f, i) => (
                    <Box key={i} sx={{ pt: i ? 1.25 : 0, borderTop: i ? '1px dashed' : 'none', borderColor: 'divider' }}>
                      <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5, alignItems: 'center', mb: 0.5 }}>
                        {f.symbols.map((s) => (
                          <Box key={s} component="span" sx={{ px: 1, py: 0.25, borderRadius: 1.5, fontSize: '0.8rem', fontWeight: 600, bgcolor: pastel[tone].bg, color: pastel[tone].fg }}>
                            {s}
                          </Box>
                        ))}
                      </Stack>
                      <Typography variant="body2">{f.reason[locale]}</Typography>
                      {f.advice[locale] !== flags[i + 1]?.advice[locale] && (
                        <Typography variant="caption" color="text.secondary" component="div">
                          {f.advice[locale]}
                        </Typography>
                      )}
                      {type !== 'THESIS_STALE' && <AiViews ids={f.instrumentIds} symbols={f.symbols} aiViews={aiViews} />}
                    </Box>
                  ))}
                </Stack>
                {type === 'THESIS_STALE' && (
                  <LinkButton size="small" href={routes.watchTab('thesis')} sx={{ mt: 1, ml: -1 }}>
                    {t.hygiene.reviewTheses}
                  </LinkButton>
                )}
                {type === 'TOO_MANY' && (
                  <LinkButton size="small" href={routes.strategy(p.portfolioId)} sx={{ mt: 1, ml: -1 }}>
                    {t.hygiene.openStrategy}
                  </LinkButton>
                )}
              </Box>
            )
          })}
        </Box>
      )}
    </SectionCard>
  )
}

/** Claude's latest call on the flagged holdings, or a note that it has not weighed in yet. */
function AiViews({ ids, symbols, aiViews }: { ids: string[]; symbols: string[]; aiViews: Record<string, AiViewData> }) {
  const t = useT(watchMessages)
  const seen = ids.map((id, i) => ({ id, symbol: symbols[i], view: aiViews[id] })).filter((x) => x.view)
  if (seen.length === 0)
    return (
      <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.75 }}>
        <Glyph icon="✨" /> {t.hygiene.aiPending}
      </Typography>
    )
  return (
    <Stack direction="row" spacing={0.5} sx={{ mt: 0.75, flexWrap: 'wrap', rowGap: 0.5 }} data-testid="hygiene-ai-views">
      {seen.map((x) => (
        <AiViewChip key={x.id} view={x.view} symbol={x.symbol} />
      ))}
    </Stack>
  )
}

/**
 * WATCH-03 / Flow D: monthly hygiene check per stock portfolio. The rule only flags (too small,
 * overlap, stale thesis, over the limit); what to keep / merge / cut is Claude's call, shown
 * next to each flag, and the user decides.
 */
export function HygieneTab({ report, aiViews }: { report: HealthReport; aiViews: Record<string, AiViewData> }) {
  const t = useT(watchMessages)
  if (report.hygiene.length === 0) {
    return (
      <SectionCard>
        <EmptyState
          icon="🧹"
          title={t.hygiene.emptyTitle}
          description={t.hygiene.emptyBody}
          action={
            <LinkButton variant="contained" href={routes.portfolios()}>
              {t.health.emptyCta}
            </LinkButton>
          }
        />
      </SectionCard>
    )
  }
  const sorted = [...report.hygiene].sort((a, b) => b.flags.length - a.flags.length)
  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        {t.hygiene.intro(formatPct(report.minWeightPct, { dp: 0 }), report.thesisStaleDays)}
      </Typography>
      {report.flagCount === 0 && (
        <SectionCard tone="mint">
          <EmptyState compact icon="✨" title={t.hygiene.allCleanTitle} description={t.hygiene.allCleanBody} />
        </SectionCard>
      )}
      <Grid container spacing={2}>
        {sorted.map((p) => (
          <Grid key={p.portfolioId} size={{ xs: 12, lg: p.flags.length ? 12 : 6 }}>
            <PortfolioCard p={p} t={t} aiViews={aiViews} />
          </Grid>
        ))}
      </Grid>
    </Stack>
  )
}

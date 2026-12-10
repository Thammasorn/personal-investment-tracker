'use client'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Typography from '@mui/material/Typography'
import type { ReactNode } from 'react'
import type { MacroIndicator } from '@/domain/macro'
import { useLocale, useT } from '@/i18n/client'
import type { AiViewData } from '@/modules/ai/ResearchChips'
import type { IdeasBoard } from '@/server/ideas/lenses'
import type { IdeaView } from '@/server/ideas/store'
import { PageHeader } from '@/ui/Cards'
import { DataAsOf } from '@/ui/Notices'
import { IdeasPanel } from './IdeaCards'
import { LensBoard } from './LensBoard'
import { MacroCard } from './MacroCard'
import { ideasMessages } from './messages'
import { RegimeCard } from './RegimeCard'

/** /ideas — market regime, Claude's ideas, the US economy (MKT-08) and the lens board (IDEA-01…08). */
export function IdeasView({
  board,
  ideas,
  aiViews,
  macro,
  askAi,
}: {
  board: IdeasBoard
  ideas: IdeaView[]
  aiViews: Record<string, AiViewData>
  /** MKT-08 (proposed): US economic backdrop from FRED */
  macro?: { indicators: MacroIndicator[]; asOf: string | null }
  /** AI-18: the "ถาม AI เรื่องนี้" card (a server component) */
  askAi?: ReactNode
}) {
  const t = useT(ideasMessages)
  const locale = useLocale()
  return (
    <Box data-testid="ideas">
      <PageHeader title={t.title} subtitle={t.subtitle} actions={<DataAsOf date={board.priceAsOf} locale={locale} />} />
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, lg: 5 }}>
          <RegimeCard regimes={board.regimes} />
        </Grid>
        <Grid size={{ xs: 12, lg: 7 }}>
          <IdeasPanel ideas={ideas} />
        </Grid>
        {macro && (
          <Grid size={{ xs: 12 }}>
            <MacroCard indicators={macro.indicators} asOf={macro.asOf} />
          </Grid>
        )}
        <Grid size={{ xs: 12 }}>
          <LensBoard rows={board.rows} styles={board.settings.styles} aiViews={aiViews} />
        </Grid>
        {askAi && <Grid size={{ xs: 12 }}>{askAi}</Grid>}
      </Grid>
      <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 2, mb: 0 }}>
        {t.factsNote}
      </Typography>
    </Box>
  )
}

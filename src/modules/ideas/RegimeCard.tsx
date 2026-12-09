'use client'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Collapse from '@mui/material/Collapse'
import Grid from '@mui/material/Grid'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useState } from 'react'
import type { MarketRegime, RegimeState } from '@/domain/lenses'
import type { PortfolioStatus } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { SectionCard } from '@/ui/Cards'
import { PastelChip, StatusChip } from '@/ui/Chips'
import { DataAsOf } from '@/ui/Notices'
import { CheckDots, LensChecklist } from './LensChecklist'
import { ideasMessages } from './messages'

const LIGHT: Record<Exclude<RegimeState, 'NO_DATA'>, PortfolioStatus> = { UPTREND: 'GREEN', CAUTION: 'YELLOW', DOWNTREND: 'RED' }

/** IDEA-04: the state of each market as facts — a pace-setter for instalments, never a switch. */
export function RegimeCard({ regimes }: { regimes: MarketRegime[] }) {
  const t = useT(ideasMessages)
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  return (
    <SectionCard
      title={t.regime.title}
      subtitle={t.regime.subtitle}
      action={
        <Button size="small" onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid="regime-toggle">
          {open ? t.lens.hideChecks : t.regime.details}
        </Button>
      }
    >
      <Grid container spacing={1.5}>
        {regimes.map((r) => (
          <Grid key={r.market} size={{ xs: 12, sm: 6 }}>
            <Paper variant="outlined" sx={{ p: 2, height: '100%' }} data-testid={`regime-${r.market}`} data-state={r.state}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 700 }}>{t.regime.market[r.market]}</Typography>
                  <Typography variant="caption" color="text.secondary" className="tnum">
                    {r.indexSymbol}
                  </Typography>
                </Box>
                {r.state === 'NO_DATA' ? (
                  <PastelChip tone="grey">{t.regime.state.NO_DATA}</PastelChip>
                ) : (
                  <StatusChip status={LIGHT[r.state]} label={t.regime.state[r.state]} />
                )}
              </Stack>
              {r.state === 'NO_DATA' ? (
                <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1.5 }}>
                  {t.regime.noData}
                </Typography>
              ) : (
                <Stack direction="row" spacing={1} sx={{ mt: 1.5, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 0.5 }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <CheckDots checks={r.checks} />
                    <Typography variant="caption" color="text.secondary" className="tnum">
                      {t.regime.passed(r.passed, r.known)}
                    </Typography>
                  </Stack>
                  <DataAsOf date={r.asOf} locale={locale} />
                </Stack>
              )}
              <Collapse in={open} unmountOnExit>
                <Box sx={{ mt: 1 }}>
                  <LensChecklist checks={r.checks} />
                </Box>
              </Collapse>
            </Paper>
          </Grid>
        ))}
      </Grid>
      <Collapse in={open} unmountOnExit>
        <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1.5, mb: 0, lineHeight: 1.6 }}>
          {t.regime.why}
        </Typography>
      </Collapse>
    </SectionCard>
  )
}

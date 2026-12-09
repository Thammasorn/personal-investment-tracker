'use client'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useState } from 'react'
import type { PortfolioType } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatPct } from '@/lib/format'
import type { PolicyView } from '@/server/goals/policy'
import { EmptyState, PastelIcon } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { goalsMessages } from './messages'
import { PolicyFormDialog, type PolicyHolding } from './PolicyFormDialog'
import { IPS_TEMPLATES } from './templates'

type Common = { portfolioId: string; policy: PolicyView | null; holdings: PolicyHolding[]; defaultBandPct?: number }

/** Header button that opens the IPS form. */
export function PolicyEditButton({ portfolioId, policy, holdings, defaultBandPct }: Common) {
  const t = useT(goalsMessages)
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="contained" startIcon={<EditOutlinedIcon />} onClick={() => setOpen(true)} data-testid="edit-policy">
        {policy ? t.strategy.edit : t.strategy.create}
      </Button>
      {open && <PolicyFormDialog open onClose={() => setOpen(false)} portfolioId={portfolioId} policy={policy} holdings={holdings} defaultBandPct={defaultBandPct} />}
    </>
  )
}

/** GOAL-04: empty state of the strategy page — pick a ready-made template (best fit first) or start blank. */
export function PolicyTemplatePicker({ portfolioId, holdings, portfolioType, defaultBandPct }: Omit<Common, 'policy'> & { portfolioType: PortfolioType }) {
  const t = useT(goalsMessages)
  const locale = useLocale()
  const [picked, setPicked] = useState<string | null | undefined>(undefined)
  const templates = [...IPS_TEMPLATES].sort((a, b) => Number(b.fits.includes(portfolioType)) - Number(a.fits.includes(portfolioType)))
  return (
    <>
      <EmptyState icon="🧭" title={t.strategy.emptyTitle} description={t.strategy.emptyBody} compact />
      <Grid container spacing={2} sx={{ mt: 1 }}>
        {templates.map((tpl) => (
          <Grid key={tpl.key} size={{ xs: 12, sm: 6 }}>
            <Paper variant="outlined" sx={{ p: 2, height: '100%', display: 'flex', flexDirection: 'column', gap: 1 }} data-testid="template-card">
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                <PastelIcon tone="accent">{tpl.icon}</PastelIcon>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="h6" component="h3">
                    {tpl.name[locale]}
                  </Typography>
                </Box>
                {tpl.fits.includes(portfolioType) && <PastelChip tone="mint">★</PastelChip>}
              </Stack>
              <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
                {tpl.summary[locale]}
              </Typography>
              <Stack useFlexGap direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
                {tpl.targetAllocation.map((a) => (
                  <PastelChip key={a.key} tone="lilac">
                    {t.assetClass[a.key]} {formatPct(a.targetPct, { dp: 0 })}
                  </PastelChip>
                ))}
                <PastelChip tone="grey">±{formatPct(tpl.rebalanceBandPct, { dp: 0 })}</PastelChip>
              </Stack>
              <Box>
                <Button size="small" variant="outlined" onClick={() => setPicked(tpl.key)}>
                  {t.strategy.useTemplate}
                </Button>
              </Box>
            </Paper>
          </Grid>
        ))}
      </Grid>
      <Box sx={{ mt: 2, textAlign: 'center' }}>
        <Button onClick={() => setPicked(null)}>{t.strategy.startBlank}</Button>
      </Box>
      {picked !== undefined && (
        <PolicyFormDialog open onClose={() => setPicked(undefined)} portfolioId={portfolioId} policy={null} holdings={holdings} initialTemplateKey={picked} defaultBandPct={defaultBandPct} />
      )}
    </>
  )
}

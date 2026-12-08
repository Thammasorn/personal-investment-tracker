'use client'
/**
 * AI-07 / AI-15 (proposed): the editable analysis frameworks (stock / ETF / fund / portfolio) and
 * the daily research cadence. Claude reads the frameworks from /api/ai/research-queue and the
 * snapshot at run time, so an edit applies from the next run without re-copying the prompt.
 */
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import FormControlLabel from '@mui/material/FormControlLabel'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { DEFAULT_FRAMEWORKS, FRAMEWORK_MAX_CHARS, type ResearchSettings } from '@/domain/ai-research'
import { RESEARCH_FRAMEWORK_KEYS, type ResearchFrameworkKey } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { saveResearchSettingsAction } from '@/server/ai/actions'
import { NumberField, PastelChip, SectionCard } from '@/ui'
import { researchMessages } from './research-messages'

export function ResearchSettingsCard({ initial }: { initial: ResearchSettings }) {
  const t = useT(researchMessages)
  const router = useRouter()
  const [tab, setTab] = useState<ResearchFrameworkKey>('STOCK')
  const [texts, setTexts] = useState<Record<ResearchFrameworkKey, string>>(
    () => Object.fromEntries(RESEARCH_FRAMEWORK_KEYS.map((k) => [k, initial.frameworks[k] ?? DEFAULT_FRAMEWORKS[k]])) as Record<ResearchFrameworkKey, string>,
  )
  const [enabled, setEnabled] = useState(initial.enabled)
  const [watchlist, setWatchlist] = useState(initial.includeWatchlist)
  const [refresh, setRefresh] = useState(String(initial.fullRefreshDays))
  const [maxFull, setMaxFull] = useState(String(initial.maxFullPerRun))
  const [busy, setBusy] = useState(false)

  const isCustom = (k: ResearchFrameworkKey) => texts[k].trim() !== DEFAULT_FRAMEWORKS[k].trim()

  const save = async () => {
    setBusy(true)
    const res = await saveResearchSettingsAction({
      enabled,
      includeWatchlist: watchlist,
      fullRefreshDays: Math.round(Number(refresh)) || initial.fullRefreshDays,
      maxFullPerRun: Math.max(0, Math.round(Number(maxFull))),
      // the default text is sent as '' so it keeps following future default improvements
      frameworks: Object.fromEntries(RESEARCH_FRAMEWORK_KEYS.map((k) => [k, isCustom(k) ? texts[k] : ''])),
    })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.settingsSaved)
    router.refresh()
  }

  return (
    <SectionCard id="research-settings" title={t.settingsTitle} subtitle={t.settingsSubtitle}>
      <Stack spacing={2.5}>
        <Grid container spacing={2} sx={{ alignItems: 'flex-start' }}>
          <Grid size={{ xs: 12, md: 4 }}>
            <Stack>
              <FormControlLabel control={<Switch checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />} label={t.settingsEnabled} />
              <FormControlLabel control={<Switch checked={watchlist} onChange={(e) => setWatchlist(e.target.checked)} />} label={t.settingsWatchlist} />
            </Stack>
          </Grid>
          <Grid size={{ xs: 6, md: 4 }}>
            <NumberField label={t.settingsRefresh} value={refresh} onValueChange={setRefresh} unit={t.settingsRefreshUnit} fullWidth size="small" />
          </Grid>
          <Grid size={{ xs: 6, md: 4 }}>
            <NumberField label={t.settingsMaxFull} value={maxFull} onValueChange={setMaxFull} unit={t.settingsMaxFullUnit} helperText={t.settingsMaxFullHint} fullWidth size="small" />
          </Grid>
        </Grid>

        <Box>
          <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" allowScrollButtonsMobile sx={{ mb: 1.5, borderBottom: 1, borderColor: 'divider' }}>
            {RESEARCH_FRAMEWORK_KEYS.map((k) => (
              <Tab key={k} value={k} label={isCustom(k) ? `${t.framework[k]} •` : t.framework[k]} />
            ))}
          </Tabs>
          <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mb: 1, flexWrap: 'wrap' }}>
            {isCustom(tab) ? <PastelChip tone="lilac">{t.settingsCustom}</PastelChip> : <PastelChip tone="grey">{t.settingsDefault}</PastelChip>}
            <Typography variant="caption" color="text.secondary" sx={{ flex: 1, minWidth: 200 }}>
              {tab === 'PORTFOLIO' ? t.settingsPortfolioHint : t.settingsFrameworkHint}
            </Typography>
            <Button size="small" startIcon={<RestartAltRoundedIcon />} disabled={!isCustom(tab)} onClick={() => setTexts((s) => ({ ...s, [tab]: DEFAULT_FRAMEWORKS[tab] }))}>
              {t.settingsReset}
            </Button>
          </Stack>
          <TextField
            value={texts[tab]}
            onChange={(e) => setTexts((s) => ({ ...s, [tab]: e.target.value.slice(0, FRAMEWORK_MAX_CHARS) }))}
            multiline
            rows={12}
            fullWidth
            slotProps={{ htmlInput: { 'aria-label': t.framework[tab], style: { fontSize: '0.88rem', lineHeight: 1.65 } } }}
            helperText={t.settingsChars(texts[tab].length, FRAMEWORK_MAX_CHARS)}
          />
        </Box>
        <Box>
          <Button variant="contained" onClick={() => void save()} loading={busy}>
            {t.settingsSave}
          </Button>
        </Box>
      </Stack>
    </SectionCard>
  )
}

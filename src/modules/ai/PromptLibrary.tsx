'use client'
import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded'
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded'
import KeyRoundedIcon from '@mui/icons-material/KeyRounded'
import ScheduleRoundedIcon from '@mui/icons-material/ScheduleRounded'
import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useState } from 'react'
import { toast } from 'sonner'
import { AI_STALE_GRACE_DAYS, type AiScheduleMap } from '@/domain/ai-report'
import { AI_REPORT_TYPES, type AiReportType } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import { saveAiScheduleAction } from '@/server/ai/actions'
import { AiDisclaimer, LinkButton, NumberField, PageHeader, PastelChip, PastelIcon, SectionCard } from '@/ui'
import { TYPE_ICON, TYPE_TONE, typeLabel } from './labels'
import { aiMessages } from './messages'
import type { ResearchSettings } from '@/domain/ai-research'
import { RECOMMENDED_SCHEDULE, buildPrompt, cronExample, curlReport, curlSnapshot } from './prompts'
import { ResearchSettingsCard } from './ResearchSettingsCard'

function CopyButton({ text, size = 'small' }: { text: string; size?: 'small' | 'medium' }) {
  const t = useT(aiMessages)
  const [done, setDone] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setDone(true)
      toast.success(t.copied)
      setTimeout(() => setDone(false), 1800)
    } catch {
      toast.error('Clipboard unavailable')
    }
  }
  return (
    <Button size={size} variant="outlined" onClick={copy} startIcon={done ? <CheckRoundedIcon /> : <ContentCopyRoundedIcon />}>
      {done ? t.copied : t.copy}
    </Button>
  )
}

function CodeBlock({ text, maxHeight = 320 }: { text: string; maxHeight?: number }) {
  return (
    <Box
      component="pre"
      sx={{ m: 0, p: 1.5, borderRadius: 2, bgcolor: 'action.hover', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '0.78rem', lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight, overflow: 'auto' }}
    >
      {text}
    </Box>
  )
}

function ScheduleRow({ type, initial, last }: { type: AiReportType; initial: AiScheduleMap[AiReportType]; last: string | undefined }) {
  const t = useT(aiMessages)
  const locale = useLocale()
  const [entry, setEntry] = useState(initial)
  const [days, setDays] = useState(String(initial.everyDays))
  const [busy, setBusy] = useState(false)
  const save = async (next: typeof entry) => {
    setEntry(next)
    if (!(next.everyDays >= 1)) return
    setBusy(true)
    const res = await saveAiScheduleAction({ type, entry: next })
    setBusy(false)
    if (!res.ok) toast.error(res.error)
    else toast.success(t.saved)
  }
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ py: 1.25, alignItems: { sm: 'center' } }}>
      <Stack direction="row" spacing={1.25} sx={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
        <PastelIcon tone={TYPE_TONE[type]} size={34}>
          {TYPE_ICON[type]}
        </PastelIcon>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {typeLabel(type, locale)}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {last ? t.lastReceived(formatDate(last, locale)) : t.neverReceived}
          </Typography>
        </Box>
      </Stack>
      {type === 'AD_HOC' ? (
        <Typography variant="caption" color="text.secondary">
          {t.adHocNote}
        </Typography>
      ) : (
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <NumberField
            size="small"
            label={t.everyDays}
            value={days}
            onValueChange={setDays}
            onBlur={() => {
              const n = Math.round(Number(days))
              if (n >= 1 && n !== entry.everyDays) void save({ ...entry, everyDays: n })
              else setDays(String(entry.everyDays))
            }}
            disabled={!entry.enabled || busy}
            sx={{ width: 110 }}
          />
          <Stack direction="row" sx={{ alignItems: 'center' }}>
            <Switch checked={entry.enabled} onChange={(e) => void save({ ...entry, enabled: e.target.checked })} disabled={busy} slotProps={{ input: { 'aria-label': `${t.expectEnabled} ${typeLabel(type, locale)}` } }} />
            <Typography variant="caption" sx={{ display: { xs: 'inline', md: 'none', lg: 'inline' } }}>
              {t.expectEnabled}
            </Typography>
          </Stack>
        </Stack>
      )}
    </Stack>
  )
}

export function PromptLibrary({
  defaultAppUrl,
  schedule,
  last,
  research,
}: {
  defaultAppUrl: string
  schedule: AiScheduleMap
  last: Partial<Record<AiReportType, string>>
  research: ResearchSettings
}) {
  const t = useT(aiMessages)
  const locale = useLocale()
  const [appUrl, setAppUrl] = useState(defaultAppUrl)
  const [token, setToken] = useState('')
  const vars = { appUrl, token }

  return (
    <>
      <PageHeader
        title={t.promptsTitle}
        subtitle={t.promptsSubtitle}
        actions={
          <LinkButton href={routes.settingsTokens()} variant="outlined" startIcon={<KeyRoundedIcon />}>
            {t.tokensButton}
          </LinkButton>
        }
      />
      <Stack spacing={2}>
        <AiDisclaimer locale={locale} />
        <SectionCard title={t.setupTitle}>
          <Grid container spacing={2.5}>
            <Grid size={{ xs: 12, md: 4 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                1 · {t.step1}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 1.25 }}>
                {t.step1Body}
              </Typography>
              <LinkButton href={routes.settingsTokens()} variant="contained" size="small" startIcon={<KeyRoundedIcon />}>
                {t.step1Cta}
              </LinkButton>
            </Grid>
            <Grid size={{ xs: 12, md: 8 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                2 · {t.step2}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 1.5 }}>
                {t.step2Body}
              </Typography>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
                <TextField size="small" fullWidth label={t.appUrl} value={appUrl} onChange={(e) => setAppUrl(e.target.value)} helperText={t.appUrlHint} />
                <TextField
                  size="small"
                  fullWidth
                  label={t.tokenField}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  helperText={t.tokenHint}
                  autoComplete="off"
                  slotProps={{ htmlInput: { spellCheck: false } }}
                />
              </Stack>
            </Grid>
          </Grid>
        </SectionCard>

        <SectionCard title={`3 · ${t.step3}`}>
          <Grid container spacing={2.5}>
            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                ☁️ {t.optionCloud}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, lineHeight: 1.7 }}>
                {t.optionCloudBody}
              </Typography>
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                🖥️ {t.optionLocal}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 1, lineHeight: 1.7 }}>
                {t.optionLocalBody}
              </Typography>
              <CodeBlock text={cronExample(appUrl)} maxHeight={200} />
              <Box sx={{ mt: 1 }}>
                <CopyButton text={cronExample(appUrl)} />
              </Box>
            </Grid>
          </Grid>
        </SectionCard>

        <ResearchSettingsCard initial={research} />

        <Box>
          <Typography variant="h6" component="h2" sx={{ mb: 1, px: 0.5 }}>
            {t.promptFor}
          </Typography>
          {AI_REPORT_TYPES.map((type, i) => {
            const prompt = buildPrompt(type, vars)
            const rec = RECOMMENDED_SCHEDULE[type]
            return (
              <Accordion key={type} defaultExpanded={i === 0} disableGutters variant="outlined" sx={{ '&:not(:last-of-type)': { borderBottom: 0 } }}>
                <AccordionSummary expandIcon={<ExpandMoreRoundedIcon />}>
                  <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', minWidth: 0, flexWrap: 'wrap', rowGap: 0.5 }}>
                    <PastelIcon tone={TYPE_TONE[type]} size={32}>
                      {TYPE_ICON[type]}
                    </PastelIcon>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                      {typeLabel(type, locale)}
                    </Typography>
                    <PastelChip tone="grey" icon={<ScheduleRoundedIcon />}>
                      {t.recommended}: {rec[locale]}
                    </PastelChip>
                  </Stack>
                </AccordionSummary>
                <AccordionDetails>
                  <CodeBlock text={prompt} maxHeight={360} />
                  <Stack direction="row" spacing={1} sx={{ mt: 1.25, alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
                    <CopyButton text={prompt} size="medium" />
                    {rec.cron && (
                      <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
                        cron: {rec.cron}
                      </Typography>
                    )}
                  </Stack>
                </AccordionDetails>
              </Accordion>
            )
          })}
        </Box>

        <Grid container spacing={2}>
          <Grid size={{ xs: 12, md: 6 }}>
            <SectionCard title={t.expectTitle} subtitle={t.expectHint(AI_STALE_GRACE_DAYS)} sx={{ height: '100%' }}>
              {AI_REPORT_TYPES.map((type) => (
                <ScheduleRow key={type} type={type} initial={schedule[type]} last={last[type]} />
              ))}
            </SectionCard>
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <SectionCard title={t.testTitle} subtitle={t.testBody} sx={{ height: '100%' }}>
              <Stack spacing={1.25}>
                <CodeBlock text={curlSnapshot(vars)} />
                <Box>
                  <CopyButton text={curlSnapshot(vars)} />
                </Box>
                <CodeBlock text={curlReport(vars)} />
                <Box>
                  <CopyButton text={curlReport(vars)} />
                </Box>
              </Stack>
            </SectionCard>
          </Grid>
        </Grid>
      </Stack>
    </>
  )
}

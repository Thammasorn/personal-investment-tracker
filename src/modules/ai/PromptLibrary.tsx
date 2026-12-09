'use client'
import CheckOutlinedIcon from '@mui/icons-material/CheckOutlined'
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined'
import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import Typography from '@mui/material/Typography'
import { useState } from 'react'
import { toast } from 'sonner'
import { AI_STALE_GRACE_DAYS, type AiScheduleMap } from '@/domain/ai-report'
import { AI_REPORT_TYPES, type AiReportType } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { saveAiScheduleAction } from '@/server/ai/actions'
import type { AiStatus } from '@/server/ai/status'
import { AiDisclaimer, NumberField, PageHeader, PastelChip, PastelIcon, SectionCard } from '@/ui'
import { ConnectGuide, type ConnectMode } from './ConnectGuide'
import { aiHubMessages } from './hub-messages'
import { TYPE_ICON, TYPE_TONE, typeLabel } from './labels'
import { aiMessages } from './messages'
import type { ResearchSettings } from '@/domain/ai-research'
import { RECOMMENDED_SCHEDULE, buildPrompt, curlReport, curlSnapshot } from './prompts'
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
    <Button size={size} variant="outlined" onClick={copy} startIcon={done ? <CheckOutlinedIcon /> : <ContentCopyOutlinedIcon />}>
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
      {RECOMMENDED_SCHEDULE[type].cron === null ? (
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
  status,
}: {
  defaultAppUrl: string
  schedule: AiScheduleMap
  last: Partial<Record<AiReportType, string>>
  research: ResearchSettings
  status: AiStatus
}) {
  const t = useT(aiMessages)
  const th = useT(aiHubMessages)
  const locale = useLocale()
  const [appUrl, setAppUrl] = useState(defaultAppUrl)
  const [token, setToken] = useState('')
  // someone whose runner already reports in is here to look after that setup
  const [mode, setMode] = useState<ConnectMode>(status.runnerSeen ? 'cron' : 'mcp')
  const vars = { appUrl, token }

  return (
    <>
      <PageHeader title={t.promptsTitle} subtitle={t.promptsSubtitle} />
      <Stack spacing={2}>
        <ConnectGuide status={status} appUrl={appUrl} onAppUrl={setAppUrl} token={token} onToken={setToken} mode={mode} onMode={setMode} />

        <SectionCard title={t.expectTitle} subtitle={t.expectHint(AI_STALE_GRACE_DAYS)}>
          <Grid container columnSpacing={4}>
            {AI_REPORT_TYPES.map((type) => (
              <Grid key={type} size={{ xs: 12, lg: 6 }}>
                <ScheduleRow type={type} initial={schedule[type]} last={last[type]} />
              </Grid>
            ))}
          </Grid>
        </SectionCard>

        <ResearchSettingsCard initial={research} />

        <Accordion disableGutters variant="outlined" defaultExpanded={mode === 'cloud'} key={mode === 'cloud' ? 'open' : 'closed'} sx={{ borderRadius: 4, '&::before': { display: 'none' } }} data-testid="prompts-advanced">
          <AccordionSummary expandIcon={<ExpandMoreOutlinedIcon />}>
            <Box>
              <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700 }}>
                {th.guide.advanced}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {th.guide.advancedHint}
              </Typography>
            </Box>
          </AccordionSummary>
          <AccordionDetails>
            <Stack spacing={2}>
              <Box>
                {AI_REPORT_TYPES.map((type) => {
                  const prompt = buildPrompt(type, vars)
                  const rec = RECOMMENDED_SCHEDULE[type]
                  return (
                    <Accordion key={type} disableGutters variant="outlined" sx={{ '&:not(:last-of-type)': { borderBottom: 0 } }}>
                      <AccordionSummary expandIcon={<ExpandMoreOutlinedIcon />}>
                        <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', minWidth: 0, flexWrap: 'wrap', rowGap: 0.5 }}>
                          <PastelIcon tone={TYPE_TONE[type]} size={32}>
                            {TYPE_ICON[type]}
                          </PastelIcon>
                          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                            {typeLabel(type, locale)}
                          </Typography>
                          <PastelChip tone="grey" icon={<ScheduleOutlinedIcon />}>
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
              <Box>
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                  {t.testTitle}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1.25 }}>
                  {t.testBody}
                </Typography>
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
              </Box>
            </Stack>
          </AccordionDetails>
        </Accordion>

        <AiDisclaimer locale={locale} />
      </Stack>
    </>
  )
}

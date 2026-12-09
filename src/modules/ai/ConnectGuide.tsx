'use client'
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined'
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined'
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined'
import RadioButtonUncheckedOutlinedIcon from '@mui/icons-material/RadioButtonUncheckedOutlined'
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { API_SCOPES } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDateTime } from '@/lib/format'
import { routes } from '@/lib/routes'
import { createTokenAction } from '@/server/ai/actions'
import type { AiStatus } from '@/server/ai/status'
import { pastel } from '@/theme/tokens'
import { LinkButton, PastelChip, PastelIcon, SectionCard } from '@/ui'
import { aiHubMessages } from './hub-messages'
import { cronExample, mcpCommand } from './prompts'
import { Glyph } from '@/ui/Glyph'

export type ConnectMode = 'mcp' | 'cron' | 'cloud'
const MODES: { key: ConnectMode; icon: string; tokenName: string }[] = [
  { key: 'mcp', icon: '💬', tokenName: 'Claude Code' },
  { key: 'cron', icon: '🖥️', tokenName: 'Claude (this machine)' },
  { key: 'cloud', icon: '☁️', tokenName: 'Claude (cloud)' },
]

function Copyable({ text, testId, maxHeight }: { text: string; testId?: string; maxHeight?: number }) {
  const t = useT(aiHubMessages)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(t.guide.copied)
    } catch {
      toast.error('Clipboard unavailable')
    }
  }
  return (
    <Stack spacing={1}>
      <Box
        component="pre"
        data-testid={testId}
        sx={{ m: 0, p: 1.5, borderRadius: 2, bgcolor: 'action.hover', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '0.78rem', lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight, overflow: 'auto' }}
      >
        {text}
      </Box>
      <Button variant="outlined" size="small" onClick={copy} startIcon={<ContentCopyOutlinedIcon />} sx={{ alignSelf: 'flex-start' }}>
        {t.guide.copy}
      </Button>
    </Stack>
  )
}

function Step({ n, title, hint, done, children }: { n: number; title: string; hint?: string; done?: boolean; children?: ReactNode }) {
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
      <PastelIcon tone={done ? 'mint' : 'lavender'} size={28}>
        {done ? <CheckCircleOutlinedIcon sx={{ fontSize: 18 }} /> : <span className="tnum">{n}</span>}
      </PastelIcon>
      <Box sx={{ minWidth: 0, flex: 1, pt: 0.25 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
          {title}
        </Typography>
        {hint && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25, lineHeight: 1.6 }}>
            {hint}
          </Typography>
        )}
        {children && <Box sx={{ mt: 1.25 }}>{children}</Box>}
      </Box>
    </Stack>
  )
}

/**
 * The one place to connect Claude (replaces the old "3 steps" + separate token page hop): pick how
 * Claude should run, create the token right here so every command already carries it, and see
 * from live data whether it worked (token → first call → first report).
 */
export function ConnectGuide({
  status,
  appUrl,
  onAppUrl,
  token,
  onToken,
  mode,
  onMode,
}: {
  status: AiStatus
  appUrl: string
  onAppUrl: (v: string) => void
  /** the token created in this visit (shown once) */
  token: string
  onToken: (v: string) => void
  mode: ConnectMode
  onMode: (m: ConnectMode) => void
}) {
  const t = useT(aiHubMessages)
  const locale = useLocale()
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  const createToken = async () => {
    setBusy(true)
    const res = await createTokenAction({ name: MODES.find((m) => m.key === mode)!.tokenName, scopes: [...API_SCOPES], expiresInDays: 365 })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    onToken(res.data.token)
    router.refresh()
  }

  const progress = [
    { label: t.guide.progress.token, done: status.hasToken },
    { label: t.guide.progress.call, done: !!status.lastCallAt },
    { label: t.guide.progress.report, done: !!status.lastReportAt },
  ]

  return (
    <SectionCard title={t.guide.title} subtitle={t.guide.subtitle} id="connect">
      <Stack spacing={3}>
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }} data-testid="connect-progress">
          {progress.map((p) => (
            <PastelChip key={p.label} tone={p.done ? 'mint' : 'grey'} icon={p.done ? <CheckCircleOutlinedIcon /> : <RadioButtonUncheckedOutlinedIcon />}>
              {p.label}
            </PastelChip>
          ))}
        </Stack>

        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            {t.guide.choose}
          </Typography>
          <Grid container spacing={1.5}>
            {MODES.map((m) => {
              const on = m.key === mode
              return (
                <Grid key={m.key} size={{ xs: 12, md: 4 }}>
                  <ButtonBase
                    onClick={() => onMode(m.key)}
                    aria-pressed={on}
                    data-testid={`connect-mode-${m.key}`}
                    sx={{
                      display: 'block',
                      width: '100%',
                      height: '100%',
                      textAlign: 'left',
                      p: 1.75,
                      borderRadius: 3,
                      border: '2px solid',
                      borderColor: on ? pastel.accent.main : 'var(--pt-border)',
                      bgcolor: on ? pastel.accent.bg : 'transparent',
                    }}
                  >
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
                      <Glyph icon={m.icon} />
                      <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                        {t.guide.mode[m.key].title}
                      </Typography>
                      {m.key === 'mcp' && <PastelChip tone="mint">{t.guide.recommended}</PastelChip>}
                    </Stack>
                    <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.6 }}>
                      {t.guide.mode[m.key].body}
                    </Typography>
                  </ButtonBase>
                </Grid>
              )
            })}
          </Grid>
        </Box>

        <Stack spacing={2.5}>
          <Step n={1} title={t.guide.tokenStep} hint={t.guide.tokenWhat} done={!!token || status.hasToken}>
            {token ? (
              <Stack spacing={1}>
                <Alert severity="warning">{t.guide.tokenShown}</Alert>
                <Copyable text={token} testId="guide-token" />
              </Stack>
            ) : (
              <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}>
                <Button variant={status.hasToken ? 'outlined' : 'contained'} startIcon={<KeyOutlinedIcon />} onClick={createToken} loading={busy} data-testid="guide-create-token">
                  {status.hasToken ? t.guide.tokenCreateAnother : t.guide.tokenCreate}
                </Button>
                <LinkButton href={routes.settingsTokens()} variant="text" size="small">
                  {t.guide.manageTokens}
                </LinkButton>
                {status.hasToken && (
                  <Typography variant="caption" color="text.secondary" sx={{ flexBasis: '100%' }}>
                    {t.guide.tokenHave}
                  </Typography>
                )}
              </Stack>
            )}
          </Step>

          <Step
            n={2}
            title={mode === 'mcp' ? t.guide.mcpStep : mode === 'cron' ? t.guide.cronStep : t.guide.cloudStep}
            hint={mode === 'mcp' ? t.guide.mcpWhat : mode === 'cron' ? t.guide.cronWhat : t.guide.cloudWhat}
          >
            <Stack spacing={1.5}>
              <TextField size="small" fullWidth label={t.guide.appUrl} value={appUrl} onChange={(e) => onAppUrl(e.target.value)} helperText={t.guide.appUrlHelp[mode]} slotProps={{ htmlInput: { spellCheck: false } }} />
              {!token && mode !== 'cloud' && (
                <Typography variant="caption" color="text.secondary">
                  {t.guide.tokenNeeded}
                </Typography>
              )}
              {mode === 'mcp' && <Copyable text={mcpCommand(appUrl, token || 'ptk_…')} testId="guide-mcp-command" />}
              {mode === 'cron' && <Copyable text={cronExample(appUrl, token)} testId="guide-cron" maxHeight={240} />}
            </Stack>
          </Step>

          <Step n={3} title={t.guide.checkStep} done={!!status.lastCallAt}>
            <Stack spacing={1} sx={{ alignItems: 'flex-start' }}>
              <Typography variant="body2" color={status.lastCallAt ? 'text.primary' : 'text.secondary'}>
                {status.lastCallAt ? t.guide.checkCalled(formatDateTime(status.lastCallAt, locale)) : t.guide.checkWaiting}
              </Typography>
              {status.lastReportAt && <Typography variant="body2">{t.guide.checkReport(formatDateTime(status.lastReportAt, locale))}</Typography>}
              {status.runnerSeen && <Typography variant="body2">{t.guide.checkRunner}</Typography>}
              {mode === 'mcp' && (
                <Typography variant="body2" color="text.secondary">
                  {t.guide.mcpTry}: {t.guide.mcpExample}
                </Typography>
              )}
              <Button size="small" variant="outlined" startIcon={<RefreshOutlinedIcon />} onClick={() => router.refresh()} data-testid="guide-check">
                {t.guide.checkAgain}
              </Button>
            </Stack>
          </Step>
        </Stack>
      </Stack>
    </SectionCard>
  )
}

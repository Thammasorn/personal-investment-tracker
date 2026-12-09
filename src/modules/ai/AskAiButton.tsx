'use client'
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined'
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { useLocale, useT } from '@/i18n/client'
import { formatDateTime } from '@/lib/format'
import { routes } from '@/lib/routes'
import { requestResearchAction } from '@/server/ai/actions'
import type { AskState } from '@/server/ai/research'
import { FormDialog, LinkButton, PastelChip } from '@/ui'
import { aiHubMessages } from './hub-messages'
import { Glyph } from '@/ui/Glyph'

/**
 * AI-17 (proposed): "ขอให้ AI วิเคราะห์" — queues a request that the runner picks up, and shows where
 * it stands (in the queue → being analysed). Without an instrument it is a free question.
 * The app runs no AI itself, so the dialog says honestly how fast an answer can come.
 */
export function AskAiButton({
  instrumentId,
  symbol,
  ask,
  variant = 'contained',
}: {
  instrumentId: string | null
  symbol?: string
  ask: Pick<AskState, 'state' | 'requestedAt' | 'connection'>
  variant?: 'contained' | 'outlined' | 'text'
}) {
  const t = useT(aiHubMessages)
  const locale = useLocale()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const general = instrumentId === null

  if (ask.state === 'RUNNING') return <PastelChip tone="sky"><Glyph icon="✨" /> {t.ask.running}</PastelChip>
  if (ask.state === 'QUEUED') return <PastelChip tone="butter"><Glyph icon="⏳" /> {t.ask.queued(formatDateTime(ask.requestedAt, locale))}</PastelChip>

  const connected = ask.connection !== 'NONE'
  const send = async () => {
    setBusy(true)
    const res = await requestResearchAction({ instrumentId, question: question.trim() || null })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.ask.sent)
    setOpen(false)
    setQuestion('')
    router.refresh()
  }
  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(t.ask.askPrompt(symbol ?? ''))
      toast.success(t.ask.copied)
    } catch {
      toast.error('Clipboard unavailable')
    }
  }

  return (
    <>
      <Button size="small" variant={variant} startIcon={<AutoAwesomeOutlinedIcon />} onClick={() => setOpen(true)} data-testid="ask-ai">
        {general ? t.ask.general : t.ask.button}
      </Button>
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title={general ? t.ask.titleGeneral : t.ask.title(symbol ?? '')}
        onSubmit={connected ? send : undefined}
        submitLabel={t.ask.send}
        busy={busy}
        disabled={general && !question.trim()}
        maxWidth="xs"
      >
        {!connected ? (
          <Alert severity="info" icon={false} action={<LinkButton href={routes.aiPrompts()} size="small" variant="contained">{t.ask.connectCta}</LinkButton>}>
            {t.ask.introNone}
          </Alert>
        ) : (
          <>
            <Typography variant="body2" color="text.secondary">
              {ask.connection === 'RUNNER' ? (general ? t.ask.introRunnerGeneral : t.ask.introRunner) : t.ask.introToken}
            </Typography>
            <TextField
              label={general ? t.ask.questionRequired : t.ask.question}
              value={question}
              onChange={(e) => setQuestion(e.target.value.slice(0, 500))}
              placeholder={general ? t.ask.questionHintGeneral : t.ask.questionHint}
              multiline
              minRows={2}
              fullWidth
              autoFocus={general}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { 'data-testid': 'ask-ai-question' } }}
            />
            {!general && ask.connection === 'TOKEN' && (
              <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: 'var(--pt-surface-2)' }}>
                <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 0.75 }}>
                  {t.ask.orAsk}
                </Typography>
                <Typography variant="body2" sx={{ mb: 1 }}>
                  {t.ask.askPrompt(symbol ?? '')}
                </Typography>
                <Button size="small" variant="outlined" startIcon={<ContentCopyOutlinedIcon />} onClick={copyPrompt}>
                  {t.ask.copy}
                </Button>
              </Box>
            )}
          </>
        )}
      </FormDialog>
    </>
  )
}

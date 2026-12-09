'use client'
/** AI-18 (proposed): "คำถามของฉัน" — ask something general, and every thread left for the AI anywhere in the app. */
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import { useRouter } from 'next/navigation'
import { useLocale, useT } from '@/i18n/client'
import type { AskConnection, QuestionThread } from '@/server/ai/questions'
import { AiDisclaimer, EmptyState, PageHeader, SectionCard } from '@/ui'
import { AskComposer, ThreadView, useSeenAnswers, useWaitingPoll } from './AskAiPanel'
import { askMessages } from './ask-messages'

export function QuestionsView({ threads, connection, runningSince }: { threads: QuestionThread[]; connection: AskConnection; runningSince: string | null }) {
  const t = useT(askMessages)
  const locale = useLocale()
  const router = useRouter()
  const refresh = () => router.refresh()
  const { ref, fresh } = useSeenAnswers(threads)
  const waiting = threads.filter((th) => th.open)
  const answered = threads.filter((th) => !th.open)
  useWaitingPoll(waiting.length > 0, refresh)

  const list = (items: QuestionThread[]) => (
    <Stack spacing={2.5} divider={<Box sx={{ borderTop: 1, borderColor: 'divider' }} />}>
      {items.map((th) => (
        <ThreadView key={th.rootId} thread={th} connection={connection} runningSince={runningSince} fresh={fresh} showScope onData={refresh} />
      ))}
    </Stack>
  )

  return (
    <Box data-testid="ai-questions">
      <PageHeader title={t.pageTitle} subtitle={t.pageSubtitle} />
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, lg: 5 }}>
          <SectionCard id="ask-ai" title={t.generalTitle} subtitle={t.generalSubtitle}>
            <AskComposer scope={{ type: 'GENERAL', id: null }} connection={connection} onData={refresh} />
          </SectionCard>
        </Grid>
        <Grid size={{ xs: 12, lg: 7 }}>
          <Stack spacing={2} ref={ref}>
            {threads.length === 0 && (
              <SectionCard>
                <EmptyState compact icon="💬" title={t.emptyTitle} description={t.emptyBody} />
              </SectionCard>
            )}
            {waiting.length > 0 && <SectionCard title={`${t.waitingTitle} (${waiting.length})`}>{list(waiting)}</SectionCard>}
            {answered.length > 0 && <SectionCard title={`${t.answeredTitle} (${answered.length})`}>{list(answered)}</SectionCard>}
            {answered.length > 0 && <AiDisclaimer locale={locale} />}
          </Stack>
        </Grid>
      </Grid>
    </Box>
  )
}

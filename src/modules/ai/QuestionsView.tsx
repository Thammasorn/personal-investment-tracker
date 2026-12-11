'use client'
/** AI-18 (proposed): "คำถามของฉัน" — the mailbox: write something general, and every letter sent to the AI anywhere in the app. */
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useLocale, useT } from '@/i18n/client'
import type { AskConnection, QuestionThread } from '@/server/ai/questions'
import { AiDisclaimer, EmptyState, PageHeader, SectionCard } from '@/ui'
import { AskComposer, LetterList, useWaitingPoll } from './AskAiPanel'
import { askMessages } from './ask-messages'

const FILTERS = ['ALL', 'UNREAD', 'WAITING', 'ANSWERED'] as const
type Filter = (typeof FILTERS)[number]

export function QuestionsView({ threads, connection, runningSince }: { threads: QuestionThread[]; connection: AskConnection; runningSince: string | null }) {
  const t = useT(askMessages)
  const locale = useLocale()
  const router = useRouter()
  const refresh = () => router.refresh()
  const [filter, setFilter] = useState<Filter>('ALL')
  // a letter opened under "ยังไม่อ่าน" stays listed there until the owner picks another filter
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set())
  const answered = (th: QuestionThread) => th.items.some((q) => q.status === 'ANSWERED')
  const groups: Record<Filter, QuestionThread[]> = {
    ALL: threads,
    UNREAD: threads.filter((th) => th.unseen),
    WAITING: threads.filter((th) => th.open),
    ANSWERED: threads.filter(answered),
  }
  if (filter === 'UNREAD' && groups.UNREAD.some((th) => !kept.has(th.rootId))) setKept(new Set([...kept, ...groups.UNREAD.map((th) => th.rootId)]))
  const shown = filter === 'UNREAD' ? threads.filter((th) => th.unseen || kept.has(th.rootId)) : groups[filter]
  const pick = (f: Filter) => {
    setFilter(f)
    setKept(new Set())
  }
  useWaitingPoll(groups.WAITING.length > 0, refresh)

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
          <Stack spacing={2}>
            {threads.length === 0 ? (
              <SectionCard>
                <EmptyState compact icon="📮" title={t.emptyTitle} description={t.emptyBody} />
              </SectionCard>
            ) : (
              <SectionCard title={t.boxTitle} subtitle={t.boxSubtitle}>
                <Box sx={{ overflowX: 'auto', mx: -0.5, px: 0.5, mb: 0.5 }}>
                  <ToggleButtonGroup exclusive size="small" value={filter} onChange={(_, v: Filter | null) => v && pick(v)} aria-label={t.filterLabel} data-testid="ask-filter">
                    {FILTERS.map((f) => (
                      <ToggleButton key={f} value={f} sx={{ whiteSpace: 'nowrap', gap: 0.75 }}>
                        {t.filter[f]}
                        <Box component="span" className="tnum" sx={{ opacity: 0.7 }}>
                          {groups[f].length}
                        </Box>
                      </ToggleButton>
                    ))}
                  </ToggleButtonGroup>
                </Box>
                {shown.length === 0 ? (
                  <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                    {t.filterEmpty}
                  </Typography>
                ) : (
                  <LetterList key={filter} threads={shown} connection={connection} runningSince={runningSince} showScope onData={refresh} />
                )}
              </SectionCard>
            )}
            {threads.some(answered) && <AiDisclaimer locale={locale} />}
          </Stack>
        </Grid>
      </Grid>
    </Box>
  )
}

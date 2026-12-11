'use client'
/**
 * AI-18 (proposed): "ถาม AI เรื่องนี้" — a mailbox between the owner and the AI, not a chat. The owner
 * writes a question, an opinion or a request where it comes up and sends it; every subject is one
 * letter in the list under the composer (waiting → being answered → replied), opened to read the
 * AI's reply and to write back. `AskAiPanel` is one place (composer + its letters), `LetterList` is
 * the list (also used by the "คำถามของฉัน" page) and `AskAiLazy` loads a panel from a client-only screen.
 * The app runs no AI itself, so the composer says honestly how fast an answer can come.
 */
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import DraftsOutlinedIcon from '@mui/icons-material/DraftsOutlined'
import ExpandLessOutlinedIcon from '@mui/icons-material/ExpandLessOutlined'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import MailOutlinedIcon from '@mui/icons-material/MailOutlined'
import MarkEmailUnreadOutlinedIcon from '@mui/icons-material/MarkEmailUnreadOutlined'
import NoteAddOutlinedIcon from '@mui/icons-material/NoteAddOutlined'
import PersonOutlineOutlinedIcon from '@mui/icons-material/PersonOutlineOutlined'
import ReplyOutlinedIcon from '@mui/icons-material/ReplyOutlined'
import ScheduleSendOutlinedIcon from '@mui/icons-material/ScheduleSendOutlined'
import SendOutlinedIcon from '@mui/icons-material/SendOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import Collapse from '@mui/material/Collapse'
import IconButton from '@mui/material/IconButton'
import Skeleton from '@mui/material/Skeleton'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type ElementType, type ReactNode } from 'react'
import { toast } from 'sonner'
import { QUESTION_MAX_CHARS, QUESTION_MIN_CHARS, answerLead, questionTitle } from '@/domain/ai-questions'
import type { AiQuestionUrgency } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatDateTime } from '@/lib/format'
import { routes } from '@/lib/routes'
import { askQuestionAction, cancelQuestionAction, getAskPanelAction, markAnswersSeenAction, saveAnswerNoteAction } from '@/server/ai/actions'
import type { AskConnection, AskPanelData, QuestionScopeRef, QuestionThread, QuestionView } from '@/server/ai/questions'
import type { PastelName } from '@/theme/tokens'
import { AiDisclaimer, LinkButton, PastelChip, PastelIcon, ReadableText, useConfirm } from '@/ui'
import { Glyph } from '@/ui/Glyph'
import { askMessages, type AskMessages } from './ask-messages'
import { MarkdownView } from './MarkdownView'

const POLL_MS = 30_000

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/* ───────────────────────────── composer ───────────────────────────── */

export function AskComposer({
  scope,
  connection,
  onData,
  autoFocus,
}: {
  scope: QuestionScopeRef
  connection: AskConnection
  onData: (d: AskPanelData) => void
  autoFocus?: boolean
}) {
  const t = useT(askMessages)
  const [text, setText] = useState('')
  const [urgency, setUrgency] = useState<AiQuestionUrgency>('NOW')
  const [busy, setBusy] = useState(false)

  if (connection === 'NONE') {
    return (
      <Alert
        severity="info"
        icon={false}
        action={
          <LinkButton href={routes.aiPrompts()} size="small" variant="contained" sx={{ whiteSpace: 'nowrap' }}>
            {t.connectCta}
          </LinkButton>
        }
      >
        {t.hint.none}
      </Alert>
    )
  }

  const send = async () => {
    if (busy || text.trim().length < QUESTION_MIN_CHARS) return
    setBusy(true)
    const res = await askQuestionAction({ scopeType: scope.type, scopeId: scope.id, body: text, urgency: connection === 'RUNNER' ? urgency : 'NOW' })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.sent)
    setText('')
    onData(res.data)
  }

  const hint = connection === 'TOKEN' ? t.hint.token : urgency === 'NOW' ? t.hint.runnerNow : t.hint.runnerLater
  return (
    <Stack spacing={1.25} data-testid="ask-composer">
      <TextField
        value={text}
        onChange={(e) => setText(e.target.value.slice(0, QUESTION_MAX_CHARS))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send()
        }}
        placeholder={t.placeholder}
        multiline
        minRows={2}
        maxRows={8}
        fullWidth
        autoFocus={autoFocus}
        helperText={text.length > QUESTION_MAX_CHARS * 0.8 ? t.counter(text.length, QUESTION_MAX_CHARS) : undefined}
        slotProps={{ htmlInput: { 'aria-label': t.placeholder, 'data-testid': 'ask-input' } }}
      />
      {text === '' && (
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, alignItems: 'center' }}>
          <Typography variant="caption" color="text.secondary">
            {t.examples}
          </Typography>
          {t.suggestions[scope.type].map((s) => (
            <Box
              key={s}
              component="button"
              type="button"
              onClick={() => setText(s)}
              sx={{
                font: 'inherit',
                fontSize: '0.8rem',
                textAlign: 'left',
                cursor: 'pointer',
                border: 0,
                borderRadius: 999,
                px: 1.25,
                py: 0.5,
                color: 'text.primary',
                bgcolor: 'var(--pt-surface-2)',
                '&:hover': { bgcolor: 'var(--pt-grey-bg)' },
              }}
            >
              {s}
            </Box>
          ))}
        </Stack>
      )}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} sx={{ alignItems: { sm: 'center' } }}>
        {connection === 'RUNNER' && (
          <ToggleButtonGroup exclusive size="small" value={urgency} onChange={(_, v: AiQuestionUrgency | null) => v && setUrgency(v)} aria-label={t.urgencyLabel} sx={{ alignSelf: { xs: 'flex-start', sm: 'center' }, flexShrink: 0 }}>
            <ToggleButton value="NOW">{t.urgency.NOW}</ToggleButton>
            <ToggleButton value="NEXT_RUN">{t.urgency.NEXT_RUN}</ToggleButton>
          </ToggleButtonGroup>
        )}
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1, minWidth: 0, lineHeight: 1.5 }}>
          {hint}
        </Typography>
        <Button
          variant="contained"
          onClick={() => void send()}
          loading={busy}
          disabled={text.trim().length < QUESTION_MIN_CHARS}
          endIcon={<SendOutlinedIcon />}
          sx={{ flexShrink: 0, alignSelf: { xs: 'stretch', sm: 'center' } }}
          data-testid="ask-send"
        >
          {t.send}
        </Button>
      </Stack>
    </Stack>
  )
}

/* ───────────────────────────── one letter ───────────────────────────── */

type Tone = Extract<PastelName, 'sky' | 'butter' | 'grey' | 'coral' | 'mint'>

function stateOf(q: QuestionView, connection: AskConnection, runningSince: string | null, t: AskMessages): { tone: Tone; label: string } | null {
  if (q.status === 'EXPIRED') return { tone: 'grey', label: t.state.expired }
  if (q.status !== 'OPEN') return null
  if (runningSince && runningSince >= q.createdAt) return { tone: 'sky', label: t.state.running }
  if (connection !== 'RUNNER') return { tone: 'butter', label: t.state.waiting }
  return q.urgency === 'NOW' ? { tone: 'butter', label: t.state.soon } : { tone: 'grey', label: t.state.nextRun }
}

/** Where the whole letter stands — the icon and chip of its row: a new reply beats waiting beats read. */
function letterState(thread: QuestionThread, unread: boolean, connection: AskConnection, runningSince: string | null, t: AskMessages): { tone: Tone; label: string; Icon: ElementType } {
  if (unread) return { tone: 'coral', label: t.letter.newReply, Icon: MarkEmailUnreadOutlinedIcon }
  const waiting = thread.items.findLast((q) => q.status === 'OPEN')
  const state = waiting && stateOf(waiting, connection, runningSince, t)
  if (state) return { ...state, Icon: state.tone === 'sky' ? AutoAwesomeOutlinedIcon : ScheduleSendOutlinedIcon }
  if (!thread.items.some((q) => q.status === 'ANSWERED')) return { tone: 'grey', label: t.letter.noAnswer, Icon: MailOutlinedIcon }
  return { tone: 'mint', label: t.letter.answered, Icon: DraftsOutlinedIcon }
}

/** The reply in one line for the row: its first point, without the "สรุป:" label answers usually open with. */
const previewOf = (answer: string | null) => answerLead(answer, 160).replace(/^(?:สรุป|summary)\s*[:：]\s*/i, '')

/** Who wrote this part of the letter, and when. */
function Sender({ tone, icon, who, at, children }: { tone: PastelName; icon: ReactNode; who: string; at: string | null; children?: ReactNode }) {
  const locale = useLocale()
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
      <PastelIcon tone={tone} size={24}>
        {icon}
      </PastelIcon>
      <Typography variant="caption" sx={{ fontWeight: 600 }}>
        {who}
      </Typography>
      <Typography variant="caption" color="text.secondary" className="tnum">
        {formatDateTime(at, locale)}
      </Typography>
      {children}
    </Stack>
  )
}

function Answer({ q, fresh, t }: { q: QuestionView; fresh: boolean; t: AskMessages }) {
  const [open, setOpen] = useState(false)
  return (
    <Stack spacing={0.75} data-testid="ask-answer">
      <Sender tone="lilac" icon={<Glyph icon="✨" />} who={t.letter.ai} at={q.answeredAt}>
        {fresh && <PastelChip tone="coral">{t.newAnswer}</PastelChip>}
      </Sender>
      <Box sx={{ minWidth: 0 }}>
        <ReadableText text={q.answer} />
        {q.detailMarkdown && (
          <Box sx={{ mt: 0.75 }}>
            <Button size="small" color="inherit" onClick={() => setOpen((v) => !v)} endIcon={open ? <ExpandLessOutlinedIcon /> : <ExpandMoreOutlinedIcon />} sx={{ ml: -0.75, color: 'text.secondary' }}>
              {open ? t.detailHide : t.detail}
            </Button>
            <Collapse in={open} unmountOnExit>
              <Box sx={{ mt: 0.5, p: 1.5, borderRadius: 3, bgcolor: 'var(--pt-surface-2)', overflowX: 'auto' }}>
                <MarkdownView markdown={q.detailMarkdown} />
              </Box>
            </Collapse>
          </Box>
        )}
        {q.sources.length > 0 && (
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.75, overflowWrap: 'anywhere' }}>
            {t.sources}:{' '}
            {q.sources.slice(0, 6).map((s, i) => (
              <Box component="a" key={s} href={s} target="_blank" rel="noopener noreferrer" sx={{ color: 'inherit', mr: 1 }}>
                [{i + 1}] {hostOf(s)}
              </Box>
            ))}
          </Typography>
        )}
      </Box>
    </Stack>
  )
}

const NO_ITEMS: readonly QuestionView[] = []
const unseenOf = (items: readonly QuestionView[]) => items.filter((q) => q.status === 'ANSWERED' && !q.seen).map((q) => q.id)
const unseenIds = (threads: QuestionThread[]) => threads.flatMap((th) => unseenOf(th.items))

/**
 * The replies of a letter count as read once the letter is open and scrolls into view. Returns the
 * ref for the open letter and the ids that were unread on this visit (they keep their "ใหม่" chip
 * until the owner leaves).
 */
function useSeenAnswers(items: readonly QuestionView[]) {
  const ref = useRef<HTMLDivElement>(null)
  const sent = useRef(new Set<string>())
  const unseen = unseenOf(items)
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set(unseen))
  if (unseen.some((id) => !fresh.has(id))) setFresh(new Set([...fresh, ...unseen]))
  const key = unseen.join(',')
  useEffect(() => {
    const ids = key ? key.split(',').filter((id) => !sent.current.has(id)) : []
    if (ids.length === 0) return
    const fire = () => {
      for (const id of ids) sent.current.add(id)
      void markAnswersSeenAction({ ids })
    }
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return fire()
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      io.disconnect()
      fire()
    })
    io.observe(el)
    return () => io.disconnect()
  }, [key])
  return { ref, fresh }
}

/** One subject: a row that says where it stands, opened to read the question, the AI's reply and any follow-ups. */
function Letter({
  thread,
  connection,
  runningSince,
  showScope,
  defaultOpen = false,
  onData,
}: {
  thread: QuestionThread
  connection: AskConnection
  runningSince: string | null
  showScope?: boolean
  defaultOpen?: boolean
  onData: (d: AskPanelData) => void
}) {
  const t = useT(askMessages)
  const locale = useLocale()
  const confirm = useConfirm()
  const [open, setOpen] = useState(defaultOpen)
  // a letter that was opened once no longer looks unread, whatever the server still says
  const [opened, setOpened] = useState(defaultOpen)
  const { ref, fresh } = useSeenAnswers(open ? thread.items : NO_ITEMS)
  const first = thread.items[0]!
  const last = thread.items[thread.items.length - 1]!
  const lastAnswer = thread.items.findLast((q) => q.status === 'ANSWERED')
  const answered = !!lastAnswer
  // the record the letter is about was deleted (its name can no longer be found)
  const gone = thread.scope.id !== null && thread.scope.label === null
  const [reply, setReply] = useState<string | null>(null)
  const [busy, setBusy] = useState<'reply' | 'note' | null>(null)
  const [noteId, setNoteId] = useState(thread.items.find((q) => q.notePageId)?.notePageId ?? null)
  const state = letterState(thread, thread.unseen && !opened, connection, runningSince, t)
  const scopeText = [t.scope[thread.scope.type], gone ? t.gone : thread.scope.label].filter(Boolean).join(' · ')

  const toggle = () => {
    setOpen((v) => !v)
    setOpened(true)
  }
  const cancel = async (q: QuestionView) => {
    if (!(await confirm({ title: t.cancelTitle, message: t.cancelBody, confirmLabel: t.cancel, destructive: true }))) return
    const res = await cancelQuestionAction({ id: q.id })
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.cancelled)
    onData(res.data)
  }
  const sendReply = async () => {
    if (busy || !reply || reply.trim().length < QUESTION_MIN_CHARS) return
    setBusy('reply')
    const res = await askQuestionAction({ scopeType: thread.scope.type, scopeId: thread.scope.id, body: reply, parentId: thread.rootId })
    setBusy(null)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.sent)
    setReply(null)
    onData(res.data)
  }
  const saveNote = async () => {
    setBusy('note')
    const res = await saveAnswerNoteAction({ id: thread.rootId })
    setBusy(null)
    if (!res.ok) return void toast.error(res.error)
    setNoteId(res.data.notePageId)
    toast.success(t.noteSaved)
  }

  return (
    <Box data-testid="ask-thread" data-open={thread.open} data-state={state.tone}>
      <ButtonBase
        onClick={toggle}
        aria-expanded={open}
        disableRipple
        data-testid="ask-letter"
        sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25, width: 'calc(100% + 16px)', mx: -1, px: 1, py: 1.25, borderRadius: '18px', textAlign: 'left', '&:hover, &.Mui-focusVisible': { bgcolor: 'var(--pt-surface-2)' } }}
      >
        <PastelIcon tone={state.tone} size={36} sx={{ mt: 0.25 }}>
          <state.Icon />
        </PastelIcon>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline' }}>
            <Typography
              variant="body2"
              sx={{ flex: 1, minWidth: 0, fontWeight: state.tone === 'coral' ? 700 : 500, lineHeight: 1.5, overflowWrap: 'anywhere', display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: { xs: 2, sm: 1 }, overflow: 'hidden' }}
            >
              {questionTitle(first.body, 160)}
            </Typography>
            <Typography variant="caption" color="text.secondary" className="tnum" sx={{ flexShrink: 0 }}>
              {formatDate(thread.lastActivityAt, locale, 'dayMonth')}
            </Typography>
          </Stack>
          <Typography variant="caption" color="text.secondary" component="div" noWrap>
            {lastAnswer ? t.letter.preview(previewOf(lastAnswer.answer)) : t.letter.sentAt(formatDateTime(first.createdAt, locale))}
          </Typography>
          <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 1, rowGap: 0.5, alignItems: 'center', mt: 0.5 }}>
            <PastelChip tone={state.tone}>{state.label}</PastelChip>
            {showScope && (
              <Typography variant="caption" color="text.secondary" noWrap sx={{ minWidth: 0 }}>
                {scopeText}
              </Typography>
            )}
            {thread.items.length > 1 && (
              <Typography variant="caption" color="text.secondary">
                {t.letter.followUps(thread.items.length - 1)}
              </Typography>
            )}
          </Stack>
        </Box>
        <ExpandMoreOutlinedIcon fontSize="small" sx={{ mt: 0.5, flexShrink: 0, color: 'text.secondary', transition: 'transform .2s', transform: open ? 'rotate(180deg)' : 'none' }} />
      </ButtonBase>

      <Collapse in={open} unmountOnExit>
        <Stack spacing={2} ref={ref} sx={{ pt: 0.75, pb: 1.5, pl: { xs: 0, sm: 5.75 } }}>
          {showScope && thread.scope.type !== 'GENERAL' && !gone && (
            <Typography variant="caption" color="text.secondary">
              {t.letter.askedFrom}{' '}
              <Typography component={Link} href={thread.scope.href} variant="caption" sx={{ fontWeight: 600, color: 'text.primary', overflowWrap: 'anywhere' }}>
                {thread.scope.label ?? t.scope[thread.scope.type]}
              </Typography>
            </Typography>
          )}
          {thread.items.map((q, i) => {
            const qState = stateOf(q, connection, runningSince, t)
            return (
              <Stack key={q.id} spacing={2}>
                <Stack spacing={0.75}>
                  <Sender tone="grey" icon={<PersonOutlineOutlinedIcon />} who={i === 0 ? t.letter.you : t.letter.youFollowUp} at={q.createdAt}>
                    {qState && (
                      <PastelChip tone={qState.tone}>
                        {q.status === 'OPEN' && <Glyph icon={qState.tone === 'sky' ? '✨' : '⏳'} />} {qState.label}
                      </PastelChip>
                    )}
                    {q.status === 'OPEN' && (
                      <Tooltip title={t.cancel}>
                        <IconButton size="small" aria-label={t.cancel} onClick={() => void cancel(q)} sx={{ m: -0.5 }}>
                          <CloseOutlinedIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                      </Tooltip>
                    )}
                  </Sender>
                  <Box sx={{ bgcolor: 'var(--pt-surface-2)', borderRadius: '14px', px: 1.75, py: 1.25 }} data-testid="ask-question">
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.6 }}>
                      {q.body}
                    </Typography>
                  </Box>
                </Stack>
                {q.status === 'ANSWERED' && <Answer q={q} fresh={fresh.has(q.id)} t={t} />}
              </Stack>
            )
          })}

          {(last.status !== 'OPEN' || answered) &&
            (reply === null ? (
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, ml: -0.75 }}>
                {last.status !== 'OPEN' && (
                  <Button size="small" startIcon={<ReplyOutlinedIcon />} onClick={() => setReply(last.status === 'EXPIRED' ? last.body : '')} disabled={connection === 'NONE'}>
                    {last.status === 'EXPIRED' ? t.askAgain : t.followUp}
                  </Button>
                )}
                {answered &&
                  (noteId ? (
                    <LinkButton href={routes.note(noteId)} size="small" color="inherit" sx={{ color: 'text.secondary' }}>
                      {t.openNote}
                    </LinkButton>
                  ) : (
                    <Button size="small" color="inherit" startIcon={<NoteAddOutlinedIcon />} onClick={() => void saveNote()} loading={busy === 'note'} sx={{ color: 'text.secondary' }}>
                      {t.saveNote}
                    </Button>
                  ))}
                {lastAnswer?.answerReportId && (
                  <LinkButton href={routes.aiReport(lastAnswer.answerReportId)} size="small" color="inherit" sx={{ color: 'text.secondary' }}>
                    {t.openReport}
                  </LinkButton>
                )}
              </Stack>
            ) : (
              <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-end' }}>
                <TextField
                  value={reply}
                  onChange={(e) => setReply(e.target.value.slice(0, QUESTION_MAX_CHARS))}
                  placeholder={t.followUpPlaceholder}
                  size="small"
                  multiline
                  maxRows={6}
                  fullWidth
                  autoFocus
                  slotProps={{ htmlInput: { 'aria-label': t.followUpPlaceholder, 'data-testid': 'ask-reply-input' } }}
                />
                <Button variant="contained" size="small" onClick={() => void sendReply()} loading={busy === 'reply'} disabled={reply.trim().length < QUESTION_MIN_CHARS} sx={{ flexShrink: 0 }}>
                  {t.followUpSend}
                </Button>
                <IconButton size="small" aria-label={t.cancel} onClick={() => setReply(null)}>
                  <CloseOutlinedIcon fontSize="small" />
                </IconButton>
              </Stack>
            ))}
        </Stack>
      </Collapse>
    </Box>
  )
}

/**
 * The letters of one place, or of everything ("คำถามของฉัน" passes `showScope`), latest activity first —
 * a letter must not jump to another row the moment it is read. `openFirst` is for a place: its only
 * letter, or else the first unread one, starts open — that is where a notification lands.
 */
export function LetterList({
  threads,
  connection,
  runningSince,
  showScope,
  openFirst,
  onData,
}: {
  threads: QuestionThread[]
  connection: AskConnection
  runningSince: string | null
  showScope?: boolean
  openFirst?: boolean
  onData: (d: AskPanelData) => void
}) {
  const letters = [...threads].sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt) || a.rootId.localeCompare(b.rootId))
  const first = !openFirst ? null : letters.length === 1 ? letters[0]!.rootId : (letters.find((th) => th.unseen)?.rootId ?? null)
  return (
    <Stack divider={<Box sx={{ borderTop: 1, borderColor: 'divider' }} />} data-testid="ask-letters">
      {letters.map((th) => (
        <Letter key={th.rootId} thread={th} connection={connection} runningSince={runningSince} showScope={showScope} defaultOpen={th.rootId === first} onData={onData} />
      ))}
    </Stack>
  )
}

/* ───────────────────────────── shared behaviour ───────────────────────────── */

/** Runs `tick` every 30 s while something waits for the AI and the tab is visible. */
export function useWaitingPoll(waiting: boolean, tick: () => void) {
  const saved = useRef(tick)
  useEffect(() => {
    saved.current = tick
  })
  useEffect(() => {
    if (!waiting) return
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') saved.current()
    }, POLL_MS)
    return () => clearInterval(id)
  }, [waiting])
}

/* ───────────────────────────── one place ───────────────────────────── */

/** `disclaimer={false}` where the screen already shows its one `<AiDisclaimer />` (AI-08: once per screen). */
export function AskAiPanel({ initial, disclaimer = true }: { initial: AskPanelData; disclaimer?: boolean }) {
  const t = useT(askMessages)
  const locale = useLocale()
  const router = useRouter()
  const [data, setData] = useState(initial)
  // a server refresh brings newer data than what this panel fetched itself
  const [seenInitial, setSeenInitial] = useState(initial)
  if (seenInitial !== initial) {
    setSeenInitial(initial)
    setData(initial)
  }
  const { type, id } = data.scope

  useWaitingPoll(
    data.threads.some((th) => th.open),
    () => {
      void getAskPanelAction({ scopeType: type, scopeId: id }).then((res) => {
        if (!res.ok) return
        // an answer arrived: the rest of the page (status chips, AI cards) is stale too
        if (unseenIds(res.data.threads).length > unseenIds(data.threads).length) router.refresh()
        setData(res.data)
      })
    },
  )

  return (
    <Stack spacing={2.5} data-testid="ask-ai" data-scope={type}>
      <AskComposer scope={data.scope} connection={data.connection} onData={setData} />
      {data.threads.length > 0 && (
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 0.25 }}>
            {t.boxHere(data.threads.length + data.hidden)}
          </Typography>
          <LetterList threads={data.threads} connection={data.connection} runningSince={data.runningSince} openFirst onData={setData} />
        </Box>
      )}
      {data.hidden > 0 && (
        <LinkButton href={routes.aiQuestions()} size="small" color="inherit" sx={{ alignSelf: 'flex-start', color: 'text.secondary' }}>
          {t.more(data.hidden)}
        </LinkButton>
      )}
      {disclaimer && data.threads.some((th) => th.items.some((q) => q.status === 'ANSWERED')) && <AiDisclaimer dense locale={locale} />}
    </Stack>
  )
}

/**
 * For client-only screens (the inbox drawer): loads the panel of a place when it mounts. Stays a
 * single button until the owner wants to ask — unless that place already has a letter.
 */
export function AskAiLazy({ scope, label, disclaimer = true }: { scope: QuestionScopeRef; label: string; disclaimer?: boolean }) {
  const [data, setData] = useState<AskPanelData | null>(null)
  const [open, setOpen] = useState(false)
  const { type, id } = scope
  useEffect(() => {
    let alive = true
    void getAskPanelAction({ scopeType: type, scopeId: id }).then((res) => {
      if (alive && res.ok) setData(res.data)
    })
    return () => {
      alive = false
    }
  }, [type, id])

  if (!data) return open ? <Skeleton variant="rounded" height={96} /> : <AskToggle label={label} onClick={() => setOpen(true)} />
  if (!open && data.threads.length === 0) return <AskToggle label={label} onClick={() => setOpen(true)} />
  return (
    <Box>
      <Typography variant="overline" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
        {label}
      </Typography>
      <AskAiPanel initial={data} disclaimer={disclaimer} />
    </Box>
  )
}

function AskToggle({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="outlined" onClick={onClick} startIcon={<Glyph icon="✨" />} sx={{ alignSelf: 'flex-start' }} data-testid="ask-ai-toggle">
      {label}
    </Button>
  )
}

'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import NoteAddOutlinedIcon from '@mui/icons-material/NoteAddOutlined'
import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import FormControlLabel from '@mui/material/FormControlLabel'
import IconButton from '@mui/material/IconButton'
import MenuItem from '@mui/material/MenuItem'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import TextField from '@mui/material/TextField'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { useLocale, useT } from '@/i18n/client'
import type { Locale } from '@/domain/enums'
import { formatDate, intlLocale } from '@/lib/format'
import { routes } from '@/lib/routes'
import { addJournalAction, deleteJournalAction, expandJournalAction } from '@/server/review/actions'
import type { JournalEntryView, JournalFilters } from '@/server/review/journal'
import type { PastelName } from '@/theme/tokens'
import { EmptyState, FormDialog, InstrumentPicker, LinkButton, PageHeader, PastelChip, useConfirm, type InstrumentOption } from '@/ui'
import { reviewMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

const KINDS = ['BUY', 'SELL', 'SWITCH', 'ACCEPT', 'REJECT', 'SNOOZE', 'IPS_CHANGE', 'GOAL_SPLIT', 'REVIEW', 'NOTE'] as const
const MOODS = ['CALM', 'CONFIDENT', 'ANXIOUS', 'FOMO', 'UNSURE'] as const
const KIND_TONE: Record<string, PastelName> = {
  BUY: 'mint',
  SELL: 'coral',
  SWITCH: 'butter',
  ACCEPT: 'sky',
  REJECT: 'grey',
  SNOOZE: 'lilac',
  IPS_CHANGE: 'lavender',
  GOAL_SPLIT: 'sky',
  REVIEW: 'peach',
  NOTE: 'pink',
}
const MOOD_EMOJI: Record<string, string> = { CALM: '😌', CONFIDENT: '💪', ANXIOUS: '😟', FOMO: '😵‍💫', UNSURE: '🤔' }

const timeOf = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(intlLocale(locale), { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

type Props = {
  entries: JournalEntryView[]
  filters: JournalFilters
  instruments: { id: string; symbol: string }[]
  portfolios: { id: string; name: string }[]
}

/** REV-04: decision journal timeline with filters, add / delete and "ขยายเป็นโน้ต" (NOTE-14). */
export function JournalView({ entries, filters, instruments, portfolios }: Props) {
  const t = useT(reviewMessages)
  const locale = useLocale()
  const router = useRouter()
  const confirm = useConfirm()
  const [adding, setAdding] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const filtered = !!(filters.kind || filters.mood || filters.instrumentId)
  const showSystem = filters.show === 'all' || !!filters.kind

  const setFilter = (patch: Partial<JournalFilters>) => router.push(routes.journal({ ...filters, ...patch }))

  async function remove(e: JournalEntryView) {
    if (!(await confirm({ title: t.jDeleteTitle, message: t.jDeleteBody, confirmLabel: t.jDelete, destructive: true }))) return
    const res = await deleteJournalAction({ id: e.id })
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.jDeleted)
    router.refresh()
  }

  async function expand(e: JournalEntryView) {
    setBusyId(e.id)
    const res = await expandJournalAction({ id: e.id })
    setBusyId(null)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.jExpanded)
    router.push(routes.note(res.data.notePageId))
  }

  // group by day (Bangkok)
  const groups: { day: string; items: JournalEntryView[] }[] = []
  for (const e of entries) {
    const day = formatDate(e.createdAt, locale, 'long')
    const g = groups[groups.length - 1]
    if (g && g.day === day) g.items.push(e)
    else groups.push({ day, items: [e] })
  }

  return (
    <>
      <PageHeader
        title={t.jTitle}
        subtitle={t.jSubtitle}
        actions={
          <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={() => setAdding(true)} data-testid="journal-add">
            {t.jAdd}
          </Button>
        }
      />

      <Stack
        direction="row"
        useFlexGap
        spacing={1}
        sx={{ mb: 2, flexWrap: 'wrap', '& .MuiTextField-root': { flex: { xs: '1 1 40%', sm: '0 0 180px' } } }}
      >
        <TextField select size="small" label={t.jKind} value={filters.kind ?? ''} onChange={(e) => setFilter({ kind: e.target.value || undefined })}>
          <MenuItem value="">{t.jAll}</MenuItem>
          {KINDS.map((k) => (
            <MenuItem key={k} value={k}>
              {t.kinds[k]}
            </MenuItem>
          ))}
        </TextField>
        <TextField select size="small" label={t.jMood} value={filters.mood ?? ''} onChange={(e) => setFilter({ mood: e.target.value || undefined })}>
          <MenuItem value="">{t.jAll}</MenuItem>
          {MOODS.map((m) => (
            <MenuItem key={m} value={m}>
              <Glyph icon={MOOD_EMOJI[m]} /> {t.moods[m]}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label={t.jInstrument}
          value={filters.instrumentId ?? ''}
          onChange={(e) => setFilter({ instrumentId: e.target.value || undefined })}
        >
          <MenuItem value="">{t.jAll}</MenuItem>
          {instruments.map((i) => (
            <MenuItem key={i.id} value={i.id}>
              {i.symbol}
            </MenuItem>
          ))}
        </TextField>
        <FormControlLabel
          sx={{ ml: 0.5 }}
          control={
            <Switch
              size="small"
              checked={showSystem}
              disabled={!!filters.kind}
              onChange={(e) => setFilter({ show: e.target.checked ? 'all' : undefined })}
              slotProps={{ input: { 'aria-describedby': 'journal-system-help' } }}
              data-testid="journal-show-system"
            />
          }
          label={<Typography variant="body2">{t.jShowSystem}</Typography>}
        />
        <Typography id="journal-system-help" variant="caption" color="text.secondary" sx={{ alignSelf: 'center', flexBasis: { xs: '100%', md: 'auto' } }}>
          {t.jShowSystemHelp}
        </Typography>
        {filtered && (
          <Button onClick={() => router.push(routes.journal())} size="small">
            {t.jClear}
          </Button>
        )}
      </Stack>

      {entries.length === 0 ? (
        <Paper elevation={0} sx={{ border: '1px solid var(--pt-border)' }}>
          <EmptyState
            icon="📓"
            title={filtered ? t.jEmptyFiltered : t.jEmpty}
            action={
              filtered ? (
                <Button onClick={() => router.push(routes.journal())}>{t.jClear}</Button>
              ) : (
                <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={() => setAdding(true)}>
                  {t.jAdd}
                </Button>
              )
            }
          />
        </Paper>
      ) : (
        <Stack spacing={2.5}>
          {groups.map((g) => (
            <Box key={g.day}>
              <Typography variant="overline" color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>
                {g.day}
              </Typography>
              <Stack spacing={1} sx={{ borderLeft: '2px solid var(--pt-border)', pl: { xs: 1.5, sm: 2 }, ml: 0.5 }}>
                {g.items.map((e) => (
                  <Paper key={e.id} elevation={0} sx={{ p: { xs: 1.5, sm: 2 }, border: '1px solid var(--pt-border)' }} data-testid="journal-entry">
                    <Stack direction="row" useFlexGap spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5, mb: 0.75 }}>
                      <PastelChip tone={KIND_TONE[e.kind] ?? 'grey'} size="small">
                        {t.kinds[e.kind] ?? e.kind}
                      </PastelChip>
                      {e.auto && (
                        <PastelChip tone="grey" size="small" data-testid="journal-auto">
                          {t.jAuto}
                        </PastelChip>
                      )}
                      {e.repeats > 0 && (
                        <Typography variant="caption" color="text.secondary">
                          {t.jRepeats(e.repeats + 1)}
                        </Typography>
                      )}
                      {e.mood && (
                        <Typography variant="caption" color="text.secondary">
                          <Glyph icon={MOOD_EMOJI[e.mood]} /> {t.moods[e.mood] ?? e.mood}
                        </Typography>
                      )}
                      <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto !important' }}>
                        {timeOf(e.createdAt, locale)}
                      </Typography>
                    </Stack>
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                      {e.note}
                    </Typography>
                    <Stack direction="row" useFlexGap spacing={0.75} sx={{ mt: 1, alignItems: 'center', flexWrap: 'wrap', rowGap: 0.75 }}>
                      {e.instrument && (
                        <Chip size="small" variant="outlined" label={e.instrument.symbol} component={Link} href={routes.instrument(e.instrument.id)} clickable />
                      )}
                      {e.portfolio && (
                        <Chip size="small" variant="outlined" label={e.portfolio.name} component={Link} href={routes.portfolio(e.portfolio.id)} clickable />
                      )}
                      {e.actionItemId && (
                        <Chip size="small" variant="outlined" label={t.jFromAction} component={Link} href={routes.inbox(e.actionItemId)} clickable />
                      )}
                      <Box sx={{ flex: 1 }} />
                      {e.notePageId ? (
                        <LinkButton href={routes.note(e.notePageId)} size="small" startIcon={<OpenInNewOutlinedIcon />}>
                          {t.jOpenNote}
                        </LinkButton>
                      ) : (
                        <Button size="small" startIcon={<NoteAddOutlinedIcon />} loading={busyId === e.id} onClick={() => void expand(e)} data-testid="journal-expand">
                          {t.jExpand}
                        </Button>
                      )}
                      <Tooltip title={t.jDelete}>
                        <IconButton size="small" aria-label={t.jDelete} onClick={() => void remove(e)}>
                          <DeleteOutlineOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                  </Paper>
                ))}
              </Stack>
            </Box>
          ))}
        </Stack>
      )}

      <AddEntryDialog open={adding} onClose={() => setAdding(false)} portfolios={portfolios} onSaved={() => router.refresh()} />
    </>
  )
}

function AddEntryDialog({
  open,
  onClose,
  portfolios,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  portfolios: { id: string; name: string }[]
  onSaved: () => void
}) {
  const t = useT(reviewMessages)
  const [kind, setKind] = useState<(typeof KINDS)[number]>('NOTE')
  const [note, setNote] = useState('')
  const [mood, setMood] = useState<(typeof MOODS)[number] | null>(null)
  const [instrument, setInstrument] = useState<InstrumentOption | null>(null)
  const [portfolioId, setPortfolioId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function reset() {
    setKind('NOTE')
    setNote('')
    setMood(null)
    setInstrument(null)
    setPortfolioId('')
    setError(null)
  }

  async function submit() {
    setBusy(true)
    const res = await addJournalAction({ kind, note, mood, instrumentId: instrument?.id ?? null, portfolioId: portfolioId || null })
    setBusy(false)
    if (!res.ok) {
      setError(res.fieldErrors?.note ?? res.error)
      return
    }
    toast.success(t.jAdded)
    reset()
    onClose()
    onSaved()
  }

  return (
    <FormDialog open={open} onClose={onClose} title={t.jAdd} onSubmit={submit} busy={busy} disabled={!note.trim()}>
      <Stack spacing={3}>
        <TextField select label={t.jKind} value={kind} onChange={(e) => setKind(e.target.value as (typeof KINDS)[number])}>
          {KINDS.map((k) => (
            <MenuItem key={k} value={k}>
              {t.kinds[k]}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          label={t.jNote}
          placeholder={t.jNotePlaceholder}
          multiline
          minRows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          error={!!error}
          helperText={error ?? undefined}
          autoFocus
          slotProps={{ htmlInput: { maxLength: 2000, 'data-testid': 'journal-note' } }}
        />
        <Box>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 0.75 }}>
            {t.jMoodOptional}
          </Typography>
          <Stack direction="row" useFlexGap spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
            {MOODS.map((m) => (
              <Chip
                key={m}
                icon={<Glyph icon={MOOD_EMOJI[m]} />}
                label={t.moods[m]}
                color={mood === m ? 'primary' : 'default'}
                variant={mood === m ? 'filled' : 'outlined'}
                onClick={() => setMood(mood === m ? null : m)}
              />
            ))}
          </Stack>
        </Box>
        <InstrumentPicker value={instrument} onChange={setInstrument} label={t.jInstrument} />
        <TextField select label={t.jPortfolio} value={portfolioId} onChange={(e) => setPortfolioId(e.target.value)}>
          <MenuItem value="">{t.jNone}</MenuItem>
          {portfolios.map((p) => (
            <MenuItem key={p.id} value={p.id}>
              {p.name}
            </MenuItem>
          ))}
        </TextField>
      </Stack>
    </FormDialog>
  )
}

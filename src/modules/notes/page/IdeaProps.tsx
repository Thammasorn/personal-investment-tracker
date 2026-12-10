'use client'
/** NOTE-06: the pipeline properties of an IDEA page — status, conviction 1–5 and related symbols. */
import Box from '@mui/material/Box'
import ButtonBase from '@mui/material/ButtonBase'
import InputBase from '@mui/material/InputBase'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useState } from 'react'
import type { NoteProps } from '@/db/schema'
import { IDEA_STATUSES, type IdeaStatus } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { pastel } from '@/theme/tokens'
import { PastelChip } from '@/ui'
import { IDEA_STATUS_TONE } from '../lib/templates'
import { notesMessages } from '../messages'

/** Five dots; filled ones = conviction. Clickable when `onChange` is given (click the current value to clear). */
export function ConvictionDots({
  value,
  onChange,
  size = 10,
  showLabel,
}: {
  value: number | null
  onChange?: (n: number | undefined) => void
  size?: number
  /** read-only dots: also print "มั่นใจ 3/5" next to them so the dots are not a puzzle */
  showLabel?: boolean
}) {
  const all = useT(notesMessages)
  const t = all.idea
  return (
    <Stack direction="row" spacing={0.5} role={onChange ? 'radiogroup' : 'img'} aria-label={value ? t.convictionOf(value) : t.convictionNone} sx={{ alignItems: 'center' }}>
      {showLabel && !onChange && (
        <Typography component="span" variant="caption" color="text.secondary" className="tnum" aria-hidden sx={{ mr: 0.25, whiteSpace: 'nowrap' }}>
          {value ? all.ideas.convictionLabel(value) : t.convictionNone}
        </Typography>
      )}
      {[1, 2, 3, 4, 5].map((n) => {
        const dot = <Box sx={{ width: size, height: size, borderRadius: '50%', bgcolor: value && n <= value ? 'var(--pt-butter)' : 'var(--pt-grey-bg)', border: value && n <= value ? 'none' : '1px solid var(--pt-border)' }} />
        return onChange ? (
          <ButtonBase key={n} role="radio" aria-checked={value === n} aria-label={t.convictionOf(n)} onClick={() => onChange(value === n ? undefined : n)} sx={{ p: '3px', borderRadius: '50%' }}>
            {dot}
          </ButtonBase>
        ) : (
          <Box key={n}>{dot}</Box>
        )
      })}
    </Stack>
  )
}

export function StatusPicker({ status, onChange, disabled }: { status: IdeaStatus; onChange: (s: IdeaStatus) => void; disabled?: boolean }) {
  const t = useT(notesMessages)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const chip = (s: IdeaStatus) => (
    <PastelChip tone={IDEA_STATUS_TONE[s]} size="medium">
      <Box component="span" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: pastel[IDEA_STATUS_TONE[s]].main }} />
      {t.ideaStatus[s]}
    </PastelChip>
  )
  return (
    <>
      <ButtonBase disabled={disabled} aria-label={t.idea.status} aria-haspopup="menu" onClick={(e) => setAnchor(e.currentTarget)} sx={{ borderRadius: 999 }} data-testid="idea-status">
        {chip(status)}
      </ButtonBase>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {IDEA_STATUSES.map((s) => (
          <MenuItem key={s} selected={s === status} onClick={() => (setAnchor(null), s !== status && onChange(s))}>
            {chip(s)}
          </MenuItem>
        ))}
      </Menu>
    </>
  )
}

export function IdeaProps({ props, canEdit, onChange }: { props: NoteProps; canEdit: boolean; onChange: (patch: NoteProps) => void }) {
  const t = useT(notesMessages)
  const [draft, setDraft] = useState('')
  const symbols = props.symbols ?? []
  const addSymbol = () => {
    const s = draft.trim().toUpperCase()
    setDraft('')
    if (s && !symbols.includes(s)) onChange({ symbols: [...symbols, s] })
  }
  return (
    <Stack direction="row" sx={{ flexWrap: 'wrap', alignItems: 'center', columnGap: 2.5, rowGap: 1, p: 1.5, borderRadius: '14px', bgcolor: 'var(--pt-surface-2)', border: '1px solid var(--pt-border)' }} data-testid="idea-props">
      <StatusPicker status={props.status ?? 'NEW'} disabled={!canEdit} onChange={(status) => onChange({ status })} />
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Typography variant="caption" color="text.secondary">
          {t.idea.conviction}
        </Typography>
        <ConvictionDots value={props.conviction ?? null} size={12} onChange={canEdit ? (n) => onChange({ conviction: n }) : undefined} />
      </Stack>
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
        <Typography variant="caption" color="text.secondary">
          {t.idea.symbols}
        </Typography>
        {symbols.map((s) => (
          <ButtonBase key={s} disabled={!canEdit} aria-label={t.idea.removeSymbol(s)} title={canEdit ? t.idea.removeSymbol(s) : undefined} onClick={() => onChange({ symbols: symbols.filter((x) => x !== s) })} sx={{ borderRadius: 999 }}>
            <PastelChip tone="sky">{s}</PastelChip>
          </ButtonBase>
        ))}
        {canEdit && (
          <InputBase
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={addSymbol}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ',' || e.key === ' ') && !e.nativeEvent.isComposing) (e.preventDefault(), addSymbol())
            }}
            placeholder={t.idea.addSymbol}
            slotProps={{ input: { 'aria-label': t.idea.addSymbol, maxLength: 20 } }}
            sx={{ width: 132, fontSize: '0.8rem', px: 1, borderRadius: 999, border: '1px dashed var(--pt-border)' }}
          />
        )}
      </Stack>
    </Stack>
  )
}

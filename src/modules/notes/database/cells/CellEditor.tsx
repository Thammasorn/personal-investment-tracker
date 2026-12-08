'use client'
/**
 * The edit mode of one cell for every editable column type (NOTE-17): text (TEXT: Shift+Enter = new line), number
 * (parseNumberInput — the stored value is the exact canonical string), link (http/https/mailto only), date (typed incl.
 * พ.ศ., a whole range "3/12 → 7/12", or the calendar; the "วันสิ้นสุด" switch makes a range), SELECT / MULTI_SELECT
 * picker with "สร้าง “…”", INSTRUMENT search (InstrumentPicker). Enter / Tab / Shift+Tab confirm, Esc cancels,
 * clicking elsewhere confirms (invalid input is dropped then). Keys are ignored while an IME composes. CHECKBOX has no
 * editor (toggled in place) and LIVE is read-only.
 */
import CalendarMonthOutlined from '@mui/icons-material/CalendarMonthOutlined'
import Check from '@mui/icons-material/Check'
import Close from '@mui/icons-material/Close'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import FormControlLabel from '@mui/material/FormControlLabel'
import IconButton from '@mui/material/IconButton'
import InputBase from '@mui/material/InputBase'
import Popover from '@mui/material/Popover'
import Switch from '@mui/material/Switch'
import Typography from '@mui/material/Typography'
import { DateCalendar } from '@mui/x-date-pickers/DateCalendar'
import dayjs, { type Dayjs } from 'dayjs'
import { type FocusEvent, type HTMLAttributes, type JSX, type KeyboardEvent, type ReactNode, type Ref, type RefObject, useId, useRef, useState } from 'react'
import { DB_LIMITS, isDbUrl, optionKey, optionsOf, parseDateCellInput, parseDateInput, parseNumberInput, rowValue } from '@/domain/note-db'
import type { DateRangeValue, ISODate } from '@/domain/note-db/types'
import { useLocale, useT } from '@/i18n/client'
import { InstrumentPicker } from '@/ui'
import type { CellValue, DbColumnDTO, DbRowDTO } from '../contract'
import { useDbApi } from '../data/api'
import { resolveDbId, sameDbId } from '../data/optimistic'
import { dbMessages } from '../messages'
import { OptionChip } from './Chips'
import { dateEditText } from './date-text'

export type EditorDone = 'enter' | 'tab' | 'shiftTab' | 'escape' | 'blur' | 'picked'

export interface CellEditorProps {
  column: Pick<DbColumnDTO, 'id' | 'type' | 'config' | 'name'>
  row: Pick<DbRowDTO, 'title' | 'cells'>
  /** Type-to-replace: the first key typed on a selected cell. */
  initialText?: string
  /** The new value (TITLE: a string, '' allowed); only called when it differs from the stored one. */
  onCommit: (v: CellValue | null) => void
  onDone: (reason: EditorDone) => void
  /** SELECT / MULTI_SELECT: create an option by typing (resolves to its id). Absent → no "สร้าง" item. */
  createOption?: (name: string) => Promise<string>
  today: ISODate
  /** Accessible name (the column name). */
  label: string
}

const isEnter = (e: KeyboardEvent): boolean => e.code === 'Enter' || e.code === 'NumpadEnter' || e.key === 'Enter'
const isTab = (e: KeyboardEvent): boolean => e.code === 'Tab' || e.key === 'Tab'
const isEsc = (e: KeyboardEvent): boolean => e.code === 'Escape' || e.key === 'Escape'

const isRange = (v: CellValue | null): v is DateRangeValue => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Same stored value (lists in order, ranges by both ends). */
export function sameCellValue(a: CellValue | null, b: CellValue | null): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => x === b[i])
  if (isRange(a) && isRange(b)) return a.start === b.start && a.end === b.end
  return a === b
}

/** The editor's frame: a raised surface that sits over the cell. */
function Frame({ children, ...rest }: { children: ReactNode; ref?: Ref<HTMLDivElement> } & HTMLAttributes<HTMLDivElement> & { [data: `data-${string}`]: unknown }): JSX.Element {
  return (
    <Box
      data-testid="db-cell-editor"
      {...rest}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: 0.75,
        p: 0.75,
        bgcolor: 'background.paper',
        border: 1,
        borderColor: 'divider',
        borderRadius: 1.5,
        boxShadow: 6,
        fontSize: '0.875rem',
      }}
    >
      {children}
    </Box>
  )
}

const inputSx = {
  px: 1,
  py: 0.25,
  minHeight: 32,
  fontSize: '0.875rem',
  borderRadius: 1,
  bgcolor: 'action.hover',
  '&.Mui-focused': { outline: 2, outlineColor: 'primary.main' },
} as const

function ErrorText({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Typography role="alert" variant="caption" sx={{ color: 'error.main', px: 0.5 }}>
      {children}
    </Typography>
  )
}

export function CellEditor(p: CellEditorProps): JSX.Element {
  const current = p.column.type === 'TITLE' ? p.row.title : rowValue(p.row, p.column)
  const commit = (v: CellValue | null) => {
    if (p.column.type === 'TITLE') {
      const next = typeof v === 'string' ? v : ''
      if (next !== p.row.title) p.onCommit(next)
      return
    }
    if (!sameCellValue(v, current)) p.onCommit(v)
  }
  switch (p.column.type) {
    case 'SELECT':
    case 'MULTI_SELECT':
      return <OptionsEditor {...p} commit={commit} current={current} />
    case 'CHECKBOX':
    case 'LIVE':
      return <></>
    case 'DATE':
      return <DateEditor {...p} commit={commit} current={current} />
    case 'INSTRUMENT':
      return <InstrumentEditor {...p} commit={commit} current={current} />
    default:
      return <TextEditor {...p} commit={commit} current={current} />
  }
}

type Inner = CellEditorProps & { commit: (v: CellValue | null) => void; current: CellValue | null }

type Parsed = { ok: true; value: CellValue | null } | { ok: false; error: string }

function TextEditor(p: Inner): JSX.Element {
  const t = useT(dbMessages).cells
  const { type } = p.column
  const [draft, setDraft] = useState(p.initialText ?? (p.current === null ? '' : (p.current as string)))
  const [error, setError] = useState<string | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const settled = useRef(false)

  const parse = (text: string): Parsed => {
    switch (type) {
      case 'TITLE':
        return { ok: true, value: text.trim() }
      case 'TEXT':
        return { ok: true, value: text.trim() === '' ? null : text }
      case 'NUMBER': {
        const r = parseNumberInput(text)
        return r.ok ? { ok: true, value: r.value } : { ok: false, error: t.invalidNumber }
      }
      case 'URL': {
        const s = text.trim()
        if (s === '') return { ok: true, value: null }
        return isDbUrl(s) ? { ok: true, value: s } : { ok: false, error: t.invalidUrl }
      }
      default:
        return { ok: true, value: null }
    }
  }

  const finish = (reason: EditorDone) => {
    if (settled.current) return
    if (reason === 'escape') {
      settled.current = true
      p.onDone('escape')
      return
    }
    const r = parse(draft)
    if (!r.ok) {
      if (reason === 'blur') {
        settled.current = true
        p.onDone('escape') // invalid input is dropped when focus leaves
        return
      }
      setError(r.error)
      return
    }
    settled.current = true
    p.commit(r.value)
    p.onDone(reason)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return
    if (isEsc(e)) {
      e.preventDefault()
      e.stopPropagation()
      finish('escape')
    } else if (isEnter(e) && !(type === 'TEXT' && e.shiftKey)) {
      e.preventDefault()
      e.stopPropagation()
      finish('enter')
    } else if (isTab(e)) {
      e.preventDefault()
      e.stopPropagation()
      finish(e.shiftKey ? 'shiftTab' : 'tab')
    }
  }
  return (
    <Frame ref={wrapRef}>
      <InputBase
        autoFocus
        fullWidth
        multiline={type === 'TEXT'}
        minRows={type === 'TEXT' ? 3 : undefined}
        maxRows={type === 'TEXT' ? 12 : undefined}
        value={draft}
        sx={inputSx}
        slotProps={{
          input: {
            'aria-label': p.label,
            'aria-invalid': error !== null,
            maxLength: type === 'TITLE' ? DB_LIMITS.rowTitle : DB_LIMITS.text,
            inputMode: type === 'NUMBER' ? 'decimal' : type === 'URL' ? 'url' : undefined,
            className: type === 'NUMBER' ? 'tnum' : undefined,
          },
        }}
        onChange={(e) => {
          setDraft(e.target.value)
          setError(null)
        }}
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          // type-to-replace keeps the caret after the typed key; a plain edit selects nothing
          const el = e.target as HTMLInputElement | HTMLTextAreaElement
          const n = el.value.length
          el.setSelectionRange(n, n)
        }}
        onBlur={(e) => {
          if (e.relatedTarget instanceof Node && wrapRef.current?.contains(e.relatedTarget)) return
          finish('blur')
        }}
      />
      {error !== null ? <ErrorText>{error}</ErrorText> : null}
    </Frame>
  )
}

const toDayjs = (iso: string | null): Dayjs | null => (iso ? dayjs(iso) : null)
const fromDayjs = (d: Dayjs | null): ISODate | null => (d && d.isValid() ? (d.format('YYYY-MM-DD') as ISODate) : null)

/**
 * DATE editor (per-cell ranges): a typed date (D/M/พ.ศ., ISO, or a whole range "3/12 → 7/12") + the calendar, and the
 * "วันสิ้นสุด" switch. Switch on → a second input for the end date and the calendar picks the start, then the end
 * (a click before the start restarts the range there); end ≥ start. Tab in the start input of a range goes to the end
 * input; elsewhere Enter / Tab / clicking outside confirm and Esc cancels.
 */
function DateEditor(p: Inner): JSX.Element {
  const t = useT(dbMessages).cells
  const locale = useLocale()
  const cur = p.current as string | DateRangeValue | null
  const curStart = cur === null ? null : typeof cur === 'string' ? cur : cur.start
  const [ranged, setRanged] = useState(cur !== null && typeof cur === 'object')
  const [startText, setStartText] = useState(p.initialText ?? (curStart ? dateEditText(curStart, locale) : ''))
  const [endText, setEndText] = useState(cur !== null && typeof cur === 'object' ? dateEditText(cur.end, locale) : '')
  const [error, setError] = useState<string | null>(null)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [phase, setPhase] = useState<'start' | 'end'>('start')
  const wrapRef = useRef<HTMLDivElement>(null)
  const startRef = useRef<HTMLInputElement>(null)
  const endRef = useRef<HTMLInputElement>(null)
  const settled = useRef(false)

  const parse = (a: string, b: string, isRanged: boolean): Parsed => {
    const start = parseDateCellInput(a, p.today)
    if (start === 'invalid') return { ok: false, error: t.invalidDate }
    if (start !== null && typeof start === 'object') return { ok: true, value: start } // typed "3/12 → 7/12"
    if (!isRanged) return { ok: true, value: start }
    const end = parseDateInput(b, p.today)
    if (end === 'invalid') return { ok: false, error: t.invalidDate }
    if (start === null || end === null) return { ok: true, value: start ?? end }
    if (end < start) return { ok: false, error: t.endBeforeStart }
    return { ok: true, value: { start, end } }
  }

  const finish = (reason: EditorDone, texts?: { a: string; b: string; ranged: boolean }) => {
    if (settled.current) return
    if (reason === 'escape') {
      settled.current = true
      p.onDone('escape')
      return
    }
    const x = texts ?? { a: startText, b: endText, ranged }
    const r = parse(x.a, x.b, x.ranged)
    if (!r.ok) {
      if (reason === 'blur') {
        settled.current = true
        p.onDone('escape') // invalid input is dropped when focus leaves
        return
      }
      setError(r.error)
      return
    }
    settled.current = true
    p.commit(r.value)
    p.onDone(reason)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing || anchor !== null) return
    if (isEsc(e)) {
      e.preventDefault()
      e.stopPropagation()
      finish('escape')
    } else if (isEnter(e)) {
      e.preventDefault()
      e.stopPropagation()
      finish('enter')
    } else if (isTab(e)) {
      e.preventDefault()
      e.stopPropagation()
      if (ranged && !e.shiftKey && e.target === startRef.current) endRef.current?.focus()
      else if (ranged && e.shiftKey && e.target === endRef.current) startRef.current?.focus()
      else finish(e.shiftKey ? 'shiftTab' : 'tab')
    }
  }

  const toggle = (on: boolean) => {
    setRanged(on)
    setError(null)
    setPhase('start')
    if (on) {
      if (endText === '') setEndText(startText)
      requestAnimationFrame(() => endRef.current?.focus())
    } else setEndText('')
  }

  const onPick = (iso: ISODate) => {
    setError(null)
    if (!ranged) {
      setAnchor(null)
      finish('picked', { a: iso, b: '', ranged: false })
      return
    }
    const startIso = parseDateInput(startText, p.today)
    if (phase === 'start' || startIso === null || startIso === 'invalid' || iso < startIso) {
      setStartText(dateEditText(iso, locale))
      setPhase('end')
      return
    }
    setEndText(dateEditText(iso, locale))
    setAnchor(null)
    finish('picked', { a: startText, b: iso, ranged: true })
  }

  const calendarValue = (() => {
    const r = parseDateInput(phase === 'end' && ranged ? endText || startText : startText, p.today)
    return toDayjs(r === 'invalid' || r === null ? null : r)
  })()
  const input = (ref: RefObject<HTMLInputElement | null>, value: string, set: (v: string) => void, label: string, autoFocus: boolean) => (
    <InputBase
      inputRef={ref}
      value={value}
      autoFocus={autoFocus}
      placeholder={dateEditText(p.today, locale)}
      sx={{ ...inputSx, flex: 1, minWidth: 0 }}
      slotProps={{ input: { 'aria-label': label, 'aria-invalid': error !== null, maxLength: DB_LIMITS.text, inputMode: 'numeric' } }}
      onChange={(e) => {
        set(e.target.value)
        setError(null)
      }}
      onFocus={(e) => {
        const el = e.target as HTMLInputElement
        el.setSelectionRange(el.value.length, el.value.length)
      }}
    />
  )
  return (
    <Frame
      ref={wrapRef}
      data-ranged={ranged || undefined}
      onKeyDown={onKeyDown}
      onBlur={(e: FocusEvent<HTMLDivElement>) => {
        if (anchor !== null) return
        if (e.relatedTarget instanceof Node && wrapRef.current?.contains(e.relatedTarget)) return
        finish('blur')
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
        {input(startRef, startText, setStartText, ranged ? `${p.label} · ${t.startDate}` : p.label, true)}
        {ranged ? (
          <>
            <Box component="span" aria-hidden="true" sx={{ color: 'text.secondary' }}>
              →
            </Box>
            {input(endRef, endText, setEndText, `${p.label} · ${t.endDate}`, false)}
          </>
        ) : null}
        <IconButton
          size="small"
          aria-label={t.pickDate}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            setPhase('start')
            setAnchor(e.currentTarget)
          }}
        >
          <CalendarMonthOutlined fontSize="small" />
        </IconButton>
      </Box>
      <FormControlLabel
        sx={{ ml: 0, gap: 0.5, '& .MuiFormControlLabel-label': { fontSize: '0.8rem', color: 'text.secondary' } }}
        control={<Switch size="small" checked={ranged} onChange={(e) => toggle(e.target.checked)} />}
        label={t.endDateSwitch}
      />
      {error !== null ? <ErrorText>{error}</ErrorText> : null}
      <Popover
        open={anchor !== null}
        anchorEl={anchor}
        onClose={() => {
          setAnchor(null)
          startRef.current?.focus()
        }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      >
        {ranged ? (
          <Typography role="status" variant="caption" sx={{ display: 'block', px: 2, pt: 1.5, color: 'text.secondary' }}>
            {phase === 'start' ? t.pickingStart : t.pickingEnd}
          </Typography>
        ) : null}
        <DateCalendar
          value={calendarValue}
          onChange={(d: Dayjs | null) => {
            const iso = fromDayjs(d)
            if (iso) onPick(iso)
          }}
        />
      </Popover>
    </Frame>
  )
}

/** Draft placeholder while a create has not answered yet (never committed: addOption answers synchronously). */
const PENDING = '\u0000pending'

/** Plain keys handled by the picker never reach the grid / panel (Esc closes only the picker); Mod+K etc. pass. */
function stopKeys(e: KeyboardEvent): void {
  if (!e.metaKey && !e.ctrlKey) e.stopPropagation()
}

/**
 * SELECT / MULTI_SELECT editor: the picked chips on top, a search input, the options below. Typing filters; Enter
 * picks the highlighted item — "สร้าง “…”" is first and highlighted when no option has that name (an existing name,
 * any case, is picked instead of created) — then MULTI clears the input and stays for the next name while SELECT
 * closes; ↑/↓ move the highlight; Backspace on an empty input drops the last chip; Esc / Tab / clicking elsewhere close
 * and commit. Temp ids of options created here are shown by name and committed as server ids once known.
 */
function OptionsEditor(p: Inner): JSX.Element {
  const t = useT(dbMessages).cells
  const multi = p.column.type === 'MULTI_SELECT'
  const options = optionsOf(p.column)
  const initial = p.current === null ? [] : Array.isArray(p.current) ? p.current : [p.current as string]
  const [draft, setDraft] = useState<string[]>(initial)
  const [input, setInput] = useState(p.initialText ?? '')
  const [hi, setHi] = useState(0)
  const settled = useRef(false)
  // options created by this editor: id → name, and name key → id (one create per name, however fast Enter is); the
  // ref answers event handlers at once (two fast Enters), the state copy renders names and the "สร้าง" item
  const [known, setKnown] = useState(() => ({ names: new Map<string, string>(), ids: new Map<string, string>() }))
  const created = useRef(known)
  const remember = (key: string, id: string | null, name: string) => {
    const c = created.current
    const next = { names: new Map(c.names), ids: new Map(c.ids) }
    if (id === null) next.ids.delete(key)
    else {
      next.ids.set(key, id)
      next.names.set(id, name)
    }
    created.current = next
    setKnown(next)
  }
  const listId = useId()
  const canCreate = p.createOption !== undefined && options.length < DB_LIMITS.optionsPerColumn

  const optionOf = (id: string) => options.find((o) => o.id === id) ?? options.find((o) => o.id === resolveDbId(id))
  const nameOf = (id: string): string => optionOf(id)?.name ?? known.names.get(id) ?? ''
  const existingIn = (ids: ReadonlyMap<string, string>, name: string): string | undefined =>
    options.find((o) => optionKey(o.name) === optionKey(name))?.id ?? ids.get(optionKey(name))

  const q = input.trim()
  const matches = (name: string) => q === '' || name.toLocaleLowerCase().includes(q.toLocaleLowerCase())
  const fresh = [...known.ids.values()].filter((id) => optionOf(id) === undefined && matches(nameOf(id)))
  const shown = [...options.filter((o) => matches(o.name)).map((o) => o.id), ...fresh]
  const offerCreate = canCreate && q !== '' && existingIn(known.ids, q) === undefined
  type Item = { kind: 'create'; name: string } | { kind: 'option'; id: string }
  const items: Item[] = [...(offerCreate ? [{ kind: 'create' as const, name: q }] : []), ...shown.map((id) => ({ kind: 'option' as const, id }))]
  const active = Math.min(hi, Math.max(0, items.length - 1))
  const full = multi && draft.length >= DB_LIMITS.multi

  const finish = (reason: EditorDone, value: string[] | undefined) => {
    if (settled.current) return
    settled.current = true
    if (value !== undefined) {
      const ids = value.filter((x) => !x.startsWith(PENDING)).map(resolveDbId)
      p.commit(ids.length === 0 ? null : multi ? ids : ids[0]!)
    }
    p.onDone(reason)
  }

  const idFor = (item: Item): string | null => {
    if (item.kind === 'option') return item.id
    const existing = existingIn(created.current.ids, item.name)
    if (existing !== undefined) return existing
    if (!p.createOption) return null
    // a placeholder until addOption answers (a microtask later, with the temp id): a second Enter on the same name
    // in the meantime finds it and never creates twice
    const key = optionKey(item.name)
    const placeholder = `${PENDING}${key}`
    remember(key, placeholder, item.name)
    void p.createOption(item.name).then((x) => {
      if (x === '') {
        remember(key, null, item.name)
        setDraft((d) => d.filter((y) => y !== placeholder))
        return
      }
      remember(key, x, item.name)
      setDraft((d) => d.map((y) => (y === placeholder ? x : y)))
      if (!multi) finish('picked', [x])
    })
    return placeholder
  }

  const pick = (item: Item, toggle: boolean) => {
    const id = idFor(item)
    if (id === null) return
    if (!multi) {
      if (!id.startsWith(PENDING)) finish('picked', [id])
      return
    }
    setDraft((d) => {
      const has = d.some((x) => sameDbId(x, id))
      if (has) return toggle ? d.filter((x) => !sameDbId(x, id)) : d
      return d.length >= DB_LIMITS.multi ? d : [...d, id]
    })
    setInput('')
    setHi(0)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.code === 'ArrowDown' || e.key === 'ArrowDown') {
      e.preventDefault()
      setHi(Math.min(items.length - 1, active + 1))
    } else if (e.code === 'ArrowUp' || e.key === 'ArrowUp') {
      e.preventDefault()
      setHi(Math.max(0, active - 1))
    } else if (isEnter(e)) {
      e.preventDefault()
      const item = items[active]
      // an exact name (any case) always picks that option, whatever is highlighted
      const exact = q === '' ? undefined : existingIn(created.current.ids, q)
      if (exact !== undefined) pick({ kind: 'option', id: exact }, false)
      else if (q !== '' && item) pick(item, false)
      else if (q === '' && !multi && item) pick(item, false)
      else finish('enter', draft)
    } else if (isTab(e)) {
      e.preventDefault()
      finish(e.shiftKey ? 'shiftTab' : 'tab', draft)
    } else if (isEsc(e)) {
      e.preventDefault()
      finish('escape', draft) // closes and keeps what was picked
    } else if ((e.code === 'Backspace' || e.key === 'Backspace') && input === '' && multi && draft.length > 0) {
      e.preventDefault()
      setDraft((d) => d.slice(0, -1))
    }
  }

  const optionDomId = (i: number) => `${listId}-${i}`
  return (
    <Frame
      onKeyDown={stopKeys}
      onBlur={(e: FocusEvent<HTMLDivElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget)) finish('blur', draft)
      }}
    >
      {draft.length > 0 ? (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
          {draft.map((id) => {
            const name = nameOf(id)
            return (
              <Box key={id} component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25, maxWidth: '100%' }}>
                <OptionChip option={{ name, color: optionOf(id)?.color ?? 'grey' }} />
                {multi ? (
                  <IconButton
                    size="small"
                    aria-label={t.removeOption(name)}
                    tabIndex={-1}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setDraft((d) => d.filter((x) => x !== id))}
                    sx={{ p: 0.25, fontSize: '0.9rem' }}
                  >
                    <Close fontSize="inherit" aria-hidden="true" />
                  </IconButton>
                ) : null}
              </Box>
            )
          })}
        </Box>
      ) : null}
      <InputBase
        autoFocus
        fullWidth
        value={input}
        placeholder={canCreate ? t.pickOption : t.pickOptionOnly}
        sx={inputSx}
        slotProps={{
          input: {
            role: 'combobox',
            'aria-label': p.label,
            'aria-expanded': true,
            'aria-controls': listId,
            'aria-autocomplete': 'list',
            'aria-activedescendant': items.length > 0 ? optionDomId(active) : undefined,
          },
        }}
        onChange={(e) => {
          setInput(e.target.value)
          setHi(0)
        }}
        onKeyDown={onKeyDown}
      />
      <Box
        component="ul"
        id={listId}
        role="listbox"
        aria-label={p.label}
        aria-multiselectable={multi || undefined}
        sx={{ listStyle: 'none', m: 0, p: 0, maxHeight: 240, overflowY: 'auto' }}
      >
        {items.map((item, i) => {
          const selected = item.kind === 'option' && draft.some((x) => sameDbId(x, item.id))
          const disabled = item.kind === 'option' && full && !selected
          return (
            <Box
              component="li"
              key={item.kind === 'create' ? 'create' : item.id}
              id={optionDomId(i)}
              role="option"
              aria-selected={selected}
              aria-disabled={disabled || undefined}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setHi(i)}
              onClick={() => {
                if (!disabled) pick(item, true)
              }}
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 1,
                minHeight: 36,
                px: 1,
                borderRadius: 1,
                cursor: disabled ? 'default' : 'pointer',
                opacity: disabled ? 0.5 : 1,
                bgcolor: i === active ? 'action.hover' : 'transparent',
              }}
            >
              {item.kind === 'create' ? (
                <Box component="span" sx={{ color: 'primary.main', fontWeight: 500 }}>
                  {t.createOption(item.name)}
                </Box>
              ) : (
                <OptionChip option={{ name: nameOf(item.id), color: optionOf(item.id)?.color ?? 'grey' }} />
              )}
              {selected ? <Check fontSize="small" aria-hidden="true" sx={{ color: 'primary.main' }} /> : null}
            </Box>
          )
        })}
      </Box>
    </Frame>
  )
}

/**
 * INSTRUMENT editor: the app's instrument search (local table + live providers). Picking remembers how the instrument
 * reads (symbol / name / currency, before the server answers) and commits its id; "ล้างค่า" empties the cell.
 * Esc / Tab / clicking elsewhere close without a change.
 */
function InstrumentEditor(p: Inner): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages).cells
  const wrapRef = useRef<HTMLDivElement>(null)
  const settled = useRef(false)
  const done = (reason: EditorDone) => {
    if (settled.current) return
    settled.current = true
    p.onDone(reason)
  }
  return (
    <Frame
      ref={wrapRef}
      onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
        if (e.nativeEvent.isComposing) return
        if (isEsc(e)) {
          e.preventDefault()
          e.stopPropagation()
          done('escape')
        } else if (isTab(e)) {
          e.preventDefault()
          e.stopPropagation()
          done(e.shiftKey ? 'shiftTab' : 'tab')
        } else stopKeys(e)
      }}
      onBlur={(e: FocusEvent<HTMLDivElement>) => {
        const to = e.relatedTarget
        // the search results live in a portal (listbox) — moving there is not leaving the editor
        if (to instanceof Element && (wrapRef.current?.contains(to) || to.closest('[role="listbox"],[role="presentation"]'))) return
        done('blur')
      }}
    >
      <Box sx={{ minWidth: 260 }}>
        <InstrumentPicker
          value={null}
          autoFocus
          label={p.label}
          placeholder={t.pickInstrument}
          onChange={(o) => {
            if (!o) return
            api.rememberInstrument(o.id, { symbol: o.symbol, name: o.name, currency: o.currency })
            p.commit(o.id)
            done('picked')
          }}
        />
      </Box>
      {p.current !== null ? (
        <Button
          size="small"
          color="inherit"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            p.commit(null)
            done('picked')
          }}
          sx={{ alignSelf: 'flex-start', color: 'text.secondary' }}
        >
          {t.clear}
        </Button>
      ) : null}
    </Frame>
  )
}

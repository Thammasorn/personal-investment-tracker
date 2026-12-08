'use client'
/**
 * The database title, edited in place: placeholder "ฐานข้อมูลไม่มีชื่อ", focused once when this tab just inserted the
 * block, Enter / blur save (trimmed; empty allowed), Esc reverts. Read-only shows the text. The toolbar of the open
 * view sits on the same line.
 */
import Box from '@mui/material/Box'
import InputBase from '@mui/material/InputBase'
import Typography from '@mui/material/Typography'
import { type InputHTMLAttributes, type JSX, type ReactNode, useEffect, useRef, useState } from 'react'
import { DB_LIMITS } from '@/domain/note-db/limits'
import { useT } from '@/i18n/client'
import { sideMenuAnchor } from '../editor/side-menu-offset'
import { consumeDatabaseJustCreated } from './block-state'
import { useDbApi } from './data/api'
import { dbMessages } from './messages'

export interface DatabaseHeaderProps {
  blockId: string
  titleId: string
  children?: ReactNode
}

const titleSx = { fontSize: '1.25rem', fontWeight: 700, lineHeight: 1.4 } as const

export function DatabaseHeader(p: DatabaseHeaderProps): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages)
  const stored = api.db.title
  const [draft, setDraft] = useState(stored)
  const [prev, setPrev] = useState(stored)
  if (prev !== stored) {
    setPrev(stored)
    setDraft(stored)
  }
  const ref = useRef<HTMLInputElement>(null)
  const cancelled = useRef(false)
  const { blockId } = p
  useEffect(() => {
    if (consumeDatabaseJustCreated(blockId)) ref.current?.focus()
  }, [blockId])

  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false
      return
    }
    const next = draft.trim()
    if (next !== stored) api.renameDatabase(next)
    if (next !== draft) setDraft(next)
  }

  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, minWidth: 0 }}>
      {api.canEdit ? (
        <InputBase
          inputRef={ref}
          id={p.titleId}
          value={draft}
          placeholder={t.untitled}
          sx={{ flex: '1 1 220px', minWidth: 0, ...titleSx, '& input::placeholder': { color: 'text.secondary', opacity: 1 } }}
          slotProps={{
            input: {
              maxLength: DB_LIMITS.dbTitle,
              'aria-label': t.titleLabel,
              ...({ 'data-testid': 'db-title', ...sideMenuAnchor } as InputHTMLAttributes<HTMLInputElement>),
            },
          }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') {
              e.preventDefault()
              ;(e.target as HTMLInputElement).blur()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              cancelled.current = true
              setDraft(stored)
              ;(e.target as HTMLInputElement).blur()
            }
          }}
        />
      ) : (
        <Typography id={p.titleId} component="h3" data-testid="db-title" sx={{ flex: '1 1 220px', minWidth: 0, m: 0, ...titleSx, color: stored === '' ? 'text.secondary' : 'text.primary', overflowWrap: 'anywhere' }}>
          <span {...sideMenuAnchor}>{stored === '' ? t.untitled : stored}</span>
        </Typography>
      )}
      {p.children}
    </Box>
  )
}

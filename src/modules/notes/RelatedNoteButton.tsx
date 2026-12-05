'use client'
/** "สร้างโน้ต" of the RelatedNotes card (NOTE-05): creates a page already linked to the entity and opens it. */
import NoteAddOutlinedIcon from '@mui/icons-material/NoteAddOutlined'
import Button from '@mui/material/Button'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import type { NoteLinkEntity, NoteType } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { createNoteAction } from '@/server/notes/actions'
import { notesMessages } from './messages'

export function RelatedNoteButton({ entityType, entityId, label, type = 'GENERAL', variant = 'outlined' }: { entityType: NoteLinkEntity; entityId: string; label: string; type?: NoteType; variant?: 'outlined' | 'contained' | 'text' }) {
  const t = useT(notesMessages)
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  return (
    <Button
      size="small"
      variant={variant}
      loading={busy}
      startIcon={<NoteAddOutlinedIcon />}
      data-testid="related-notes-create"
      onClick={async () => {
        setBusy(true)
        const res = await createNoteAction({ type, title: label ? t.related.newTitle(label) : undefined, links: [{ entityType, entityId }] })
        if (!res.ok) {
          setBusy(false)
          toast.error(res.error)
          return
        }
        toast.success(t.toasts.created)
        router.push(routes.note(res.data.id))
      }}
    >
      {t.related.create}
    </Button>
  )
}

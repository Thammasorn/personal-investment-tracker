import Box from '@mui/material/Box'
import type { NoteLinkEntity } from '@/domain/enums'
import { getT } from '@/i18n/server'
import { routes } from '@/lib/routes'
import { listForEntity, resolveEntities } from '@/server/notes/pages'
import { requireUser } from '@/server/session'
import { EmptyState, LinkButton, SectionCard } from '@/ui'
import { excerptOf } from './lib/content-text'
import { notesMessages } from './messages'
import { RelatedNoteButton } from './RelatedNoteButton'
import { NoteRow } from './workspace/NoteRow'

const SHOWN = 5

/**
 * NOTE-05 slot — server component: a card listing the note pages linked to an entity (holding, portfolio, goal,
 * bucket, AI report), with "สร้างโน้ต" that creates a page already linked to it.
 */
export default async function RelatedNotes({ entityType, entityId, title }: { entityType: NoteLinkEntity; entityId: string; title?: string }) {
  const user = await requireUser()
  const t = await getT(notesMessages)
  const [rows, chips] = await Promise.all([listForEntity(user.id, entityType, entityId), resolveEntities(user.id, [{ entityType, entityId }])])
  const label = chips.get(`${entityType}:${entityId}`)?.label ?? ''
  const button = <RelatedNoteButton entityType={entityType} entityId={entityId} label={label} />
  return (
    <SectionCard title={title ?? `📝 ${t.related.title}`} action={rows.length > 0 ? button : undefined} dense>
      <Box data-testid="related-notes" sx={{ px: 1, pb: 1 }}>
        {rows.length === 0 ? (
          <EmptyState compact icon="📝" title={t.related.empty} description={t.related.emptyHint} action={button} />
        ) : (
          <>
            {rows.slice(0, SHOWN).map((r) => (
              <NoteRow key={r.id} id={r.id} title={r.title} icon={r.icon} type={r.type} snippet={excerptOf(r.contentText, 110)} updatedAt={r.updatedAt.toISOString()} />
            ))}
            {rows.length > SHOWN && (
              <Box sx={{ px: 1, pt: 0.5 }}>
                <LinkButton href={`${routes.noteSearch()}?entityType=${entityType}&entityId=${entityId}`} size="small">
                  {t.related.seeAll(rows.length)}
                </LinkButton>
              </Box>
            )}
          </>
        )}
      </Box>
    </SectionCard>
  )
}

import type { NoteLinkEntity } from '@/domain/enums'

/**
 * STUB — owned by the NOTE module (NOTE-05). Server component: a card listing the note pages
 * linked to an entity, with a "new note" button that creates a page already linked to it.
 */
export default async function RelatedNotes(_props: { entityType: NoteLinkEntity; entityId: string; title?: string }) {
  return null
}

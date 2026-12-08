import { NOTE_LINK_ENTITIES, NOTE_TYPES, type NoteLinkEntity, type NoteType } from '@/domain/enums'
import { isUuid } from '@/modules/notes/lib/page-content'
import { SearchScreen } from '@/modules/notes/search/SearchScreen'
import { resolveEntities, searchHits } from '@/server/notes/pages'
import { requireUser } from '@/server/session'

export const dynamic = 'force-dynamic'

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? '') : (v ?? ''))

/** NOTE-10: /notes/search?q=&type=&entityType=&entityId= */
export default async function NotesSearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser()
  const sp = await searchParams
  const q = one(sp.q).slice(0, 200)
  const typeRaw = one(sp.type)
  const type = (NOTE_TYPES as readonly string[]).includes(typeRaw) ? (typeRaw as NoteType) : null
  const etRaw = one(sp.entityType)
  const entityId = one(sp.entityId)
  const entityType = (NOTE_LINK_ENTITIES as readonly string[]).includes(etRaw) && isUuid(entityId) ? (etRaw as NoteLinkEntity) : null
  const [hits, chips] = await Promise.all([
    searchHits(user.id, q, { type: type ?? undefined, entityType: entityType ?? undefined, entityId: entityType ? entityId : undefined, limit: 50, includeRowBodies: true }),
    entityType ? resolveEntities(user.id, [{ entityType, entityId }]) : Promise.resolve(new Map()),
  ])
  const link = entityType ? (chips.get(`${entityType}:${entityId}`) ?? { entityType, entityId, label: '', href: null }) : null
  return <SearchScreen key={`${q}|${type}|${entityType}|${entityId}`} filters={{ q, type, link }} hits={hits} />
}

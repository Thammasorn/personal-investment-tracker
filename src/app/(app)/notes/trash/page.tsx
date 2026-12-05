import { TrashScreen } from '@/modules/notes/trash/TrashScreen'
import { listTrash } from '@/server/notes/pages'
import { requireUser } from '@/server/session'

export const dynamic = 'force-dynamic'

/** NOTE-12: trash with restore / purge (single or batch). */
export default async function NotesTrashPage() {
  const user = await requireUser()
  return <TrashScreen items={await listTrash(user.id)} />
}

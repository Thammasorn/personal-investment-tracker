import { FolderScreen } from '@/modules/notes/page/FolderScreen'
import { NotePageMissing, NotePageScreen } from '@/modules/notes/page/NotePageScreen'
import { isUuid } from '@/modules/notes/lib/page-content'
import { AppError } from '@/server/errors'
import { getPageView } from '@/server/notes/pages'
import { requireUser } from '@/server/session'

export const dynamic = 'force-dynamic'

/** NOTE-01…05 / 13 / 16: one note page — header (breadcrumb, icon, title, type, links) + the block editor. */
export default async function NotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await requireUser()
  if (!isUuid(id)) return <NotePageMissing />
  const view = await getPageView(user.id, id).catch((err: unknown) => {
    if (err instanceof AppError && err.code === 'NOT_FOUND') return null
    throw err
  })
  if (!view) return <NotePageMissing />
  if (view.page.props.folder) return <FolderScreen key={view.page.id} view={view} /> // NOTE-18
  return <NotePageScreen key={view.page.id} view={view} />
}

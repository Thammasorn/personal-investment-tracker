import type { ReactNode } from 'react'
import { NotesWorkspace } from '@/modules/notes/workspace/NotesWorkspace'
import { listTree } from '@/server/notes/pages'
import { requireUser } from '@/server/session'

/** NOTE-01 / NOTE-16: the two-pane notes workspace (tree panel + page) shared by every /notes screen. */
export default async function NotesLayout({ children }: { children: ReactNode }) {
  const user = await requireUser()
  const tree = await listTree(user.id)
  return <NotesWorkspace initialTree={tree}>{children}</NotesWorkspace>
}

'use client'
/** What every notes screen shares: the page tree (react-query), the mobile drawer, the quick switcher and the
 *  "new page" dialog. Provided by NotesWorkspace (the /notes layout). */
import { createContext, useContext } from 'react'
import type { NoteLinkEntity, NoteType } from '@/domain/enums'
import type { TreeNode } from '../lib/types'

export const TREE_KEY = ['notes-tree'] as const

export type NewPageRequest = {
  parentId?: string | null
  /** pre-selected type (the dialog still lets the user change it); with `instant` no dialog is shown */
  type?: NoteType
  instant?: boolean
  links?: { entityType: NoteLinkEntity; entityId: string }[]
  title?: string
}

export type NotesWorkspaceValue = {
  nodes: TreeNode[]
  refreshTree: () => void
  /** optimistic change of one row (title typed in the page header, favourite toggled…) */
  patchNode: (id: string, patch: Partial<TreeNode>) => void
  openDrawer: () => void
  closeDrawer: () => void
  openSwitcher: () => void
  newPage: (req?: NewPageRequest) => void
}

export const NotesWorkspaceContext = createContext<NotesWorkspaceValue | null>(null)

export function useNotesWorkspace(): NotesWorkspaceValue {
  const v = useContext(NotesWorkspaceContext)
  if (!v) throw new Error('useNotesWorkspace must be used inside the /notes layout')
  return v
}

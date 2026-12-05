'use client'
/** Structural page actions shared by the tree rows and the page header: create, duplicate, move, favourite,
 *  trash (with an "undo" toast). Each one keeps the tree in step. */
import { usePathname, useRouter } from 'next/navigation'
import { useCallback } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import {
  createNoteAction,
  deleteNoteAction,
  duplicateNoteAction,
  moveNoteAction,
  restoreNoteAction,
  updateNoteMetaAction,
} from '@/server/notes/actions'
import type { Placement } from '../lib/tree'
import { notesMessages } from '../messages'
import { useNotesWorkspace, type NewPageRequest } from './context'

export function usePageActions() {
  const t = useT(notesMessages)
  const ws = useNotesWorkspace()
  const router = useRouter()
  const pathname = usePathname()
  const { refreshTree, patchNode, closeDrawer } = ws

  const create = useCallback(
    async (req: NewPageRequest & { templateKey?: string } = {}): Promise<string | null> => {
      const res = await createNoteAction({ parentId: req.parentId ?? null, type: req.type, templateKey: req.templateKey ?? req.type, links: req.links, title: req.title })
      if (!res.ok) {
        toast.error(res.error)
        return null
      }
      refreshTree()
      closeDrawer()
      router.push(routes.note(res.data.id))
      return res.data.id
    },
    [refreshTree, closeDrawer, router],
  )

  const restore = useCallback(
    async (batch: string, openId?: string): Promise<void> => {
      const res = await restoreNoteAction({ batch })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      refreshTree()
      toast.success(t.toasts.restored)
      if (openId) router.push(routes.note(openId))
      else router.refresh()
    },
    [refreshTree, router, t],
  )

  const remove = useCallback(
    async (page: { id: string; title: string }): Promise<boolean> => {
      const res = await deleteNoteAction({ pageId: page.id })
      if (!res.ok) {
        toast.error(res.error)
        return false
      }
      refreshTree()
      const here = pathname === routes.note(page.id)
      if (here) router.push(res.data.parentId ? routes.note(res.data.parentId) : routes.notes())
      else router.refresh()
      toast.success(t.toasts.deleted(page.title || t.untitled, res.data.count - 1), {
        action: { label: t.toasts.undo, onClick: () => void restore(res.data.batch, here ? page.id : undefined) },
      })
      return true
    },
    [refreshTree, pathname, router, t, restore],
  )

  const duplicate = useCallback(
    async (page: { id: string; title: string }): Promise<void> => {
      const res = await duplicateNoteAction({ pageId: page.id, suffix: t.page.copySuffix })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      refreshTree()
      toast.success(t.toasts.duplicated(page.title || t.untitled), { action: { label: t.open, onClick: () => router.push(routes.note(res.data.id)) } })
    },
    [refreshTree, router, t],
  )

  const move = useCallback(
    async (pageId: string, to: Placement): Promise<void> => {
      const res = await moveNoteAction({ pageId, parentId: to.parentId, afterId: to.afterId })
      if (!res.ok) toast.error(res.error)
      refreshTree()
    },
    [refreshTree],
  )

  const setFavorite = useCallback(
    async (pageId: string, isFavorite: boolean): Promise<boolean> => {
      patchNode(pageId, { isFavorite })
      const res = await updateNoteMetaAction({ pageId, isFavorite })
      if (!res.ok) {
        patchNode(pageId, { isFavorite: !isFavorite })
        toast.error(res.error)
        return false
      }
      return true
    },
    [patchNode],
  )

  return { create, remove, restore, duplicate, move, setFavorite }
}

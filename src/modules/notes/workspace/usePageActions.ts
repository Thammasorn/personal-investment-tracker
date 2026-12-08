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
  setNoteFolderAction,
  updateNoteMetaAction,
} from '@/server/notes/actions'
import { appendPlacement, type Placement } from '../lib/tree'
import { notesMessages } from '../messages'
import { useNotesWorkspace, type NewPageRequest } from './context'

export function usePageActions() {
  const t = useT(notesMessages)
  const ws = useNotesWorkspace()
  const router = useRouter()
  const pathname = usePathname()
  const { nodes, refreshTree, patchNode, closeDrawer } = ws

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

  /** NOTE-18: a new folder, first in its level so it is in sight. No navigation — it shows up in the tree; with
   *  `moveId` that row goes straight into it. */
  const createFolder = useCallback(
    async (req: { parentId: string | null; title: string; moveId?: string }): Promise<string | null> => {
      const res = await createNoteAction({ folder: true, parentId: req.parentId, afterId: null, title: req.title })
      if (!res.ok) {
        toast.error(res.error)
        return null
      }
      if (req.moveId) {
        const moved = await moveNoteAction({ pageId: req.moveId, parentId: res.data.id, afterId: null })
        if (!moved.ok) toast.error(moved.error)
      }
      refreshTree()
      router.refresh()
      toast.success(t.toasts.folderCreated(req.title))
      return res.data.id
    },
    [refreshTree, router, t],
  )

  /** NOTE-18: "move to folder" — to the end of `dest` (null = out of every folder, end of the top level). */
  const moveTo = useCallback(
    async (page: { id: string; title: string }, dest: { id: string; title: string } | null): Promise<boolean> => {
      const res = await moveNoteAction({ pageId: page.id, ...appendPlacement(nodes, page.id, dest?.id ?? null) })
      refreshTree()
      if (!res.ok) {
        toast.error(res.error)
        return false
      }
      router.refresh() // the open page's breadcrumb
      toast.success(dest ? t.toasts.moved(page.title || t.untitled, dest.title || t.untitled) : t.toasts.movedTop(page.title || t.untitled))
      return true
    },
    [nodes, refreshTree, router, t],
  )

  const rename = useCallback(
    async (pageId: string, title: string): Promise<boolean> => {
      const res = await updateNoteMetaAction({ pageId, title })
      if (!res.ok) {
        toast.error(res.error)
        return false
      }
      patchNode(pageId, { title: res.data.title })
      router.refresh()
      return true
    },
    [patchNode, router],
  )

  /** NOTE-18: blank page ⇄ folder (the server refuses a page that has content). */
  const setFolder = useCallback(
    async (pageId: string, folder: boolean): Promise<boolean> => {
      const res = await setNoteFolderAction({ pageId, folder })
      if (!res.ok) {
        toast.error(res.error)
        return false
      }
      refreshTree()
      router.refresh()
      toast.success(folder ? t.toasts.toFolder : t.toasts.toPage)
      return true
    },
    [refreshTree, router, t],
  )

  return { create, remove, restore, duplicate, move, setFavorite, createFolder, moveTo, rename, setFolder }
}

'use client'
/**
 * Undo / redo of one database (NOTE-17), scoped to its block: Mod+Z inside the block (outside a text field) undoes
 * the last database change instead of the page editor's last edit. Operations run one at a time through a serial
 * queue; a failing step shows a toast and drops the entry. Deletes and type changes show an 8 s "เลิกทำ" toast.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { dbMessages } from '../messages'
import { ActionFailure } from './action'

/** One reversible operation. `undo` / `redo` reject on failure. */
export interface UndoEntry {
  label: string
  undo: () => Promise<void>
  redo: () => Promise<void>
}

/** Stable for the provider's lifetime: a push never re-renders a consumer. */
export interface UndoApi {
  /** Adds an entry on top (max 50) and clears the redo stack; `opts.toast` shows an 8 s undo toast. */
  push: (entry: UndoEntry, opts?: { toast?: string }) => void
  undo: () => Promise<void>
  redo: () => Promise<void>
}

const UndoContext = createContext<UndoApi | null>(null)

export function useUndo(): UndoApi {
  const api = useContext(UndoContext)
  if (!api) throw new Error('useUndo must be used inside <DbUndoProvider>')
  return api
}

export const UNDO_LIMIT = 50
export const UNDO_TOAST_MS = 8000

export function DbUndoProvider({ children }: { children: ReactNode }): ReactNode {
  const t = useT(dbMessages).undo
  const tr = useRef(t)
  useEffect(() => {
    tr.current = t
  }, [t])
  const undoStack = useRef<UndoEntry[]>([])
  const redoStack = useRef<UndoEntry[]>([])
  const toastIds = useRef(new Map<UndoEntry, string | number>())
  const tail = useRef<Promise<void> | null>(null)

  const enqueue = useCallback((op: () => Promise<void>): Promise<void> => {
    const prev = tail.current
    const run = prev ? prev.then(op) : op()
    tail.current = run
    void run.then(() => {
      if (tail.current === run) tail.current = null
    })
    return run
  }, [])

  const forgetToast = useCallback((entry: UndoEntry, dismiss: boolean) => {
    const id = toastIds.current.get(entry)
    if (id === undefined) return
    toastIds.current.delete(entry)
    if (dismiss) toast.dismiss(id)
  }, [])

  const runUndo = useCallback(async (entry: UndoEntry) => {
    try {
      await entry.undo()
      redoStack.current.push(entry)
      if (redoStack.current.length > UNDO_LIMIT) redoStack.current.shift()
    } catch (err) {
      toast.error(err instanceof ActionFailure ? err.message : tr.current.failed)
    }
  }, [])

  const undoEntry = useCallback(
    (entry: UndoEntry) => {
      forgetToast(entry, false)
      return enqueue(async () => {
        const i = undoStack.current.lastIndexOf(entry)
        if (i < 0) return
        undoStack.current.splice(i, 1)
        await runUndo(entry)
      })
    },
    [enqueue, forgetToast, runUndo],
  )

  const push = useCallback(
    (entry: UndoEntry, opts?: { toast?: string }) => {
      undoStack.current.push(entry)
      while (undoStack.current.length > UNDO_LIMIT) {
        const dropped = undoStack.current.shift()
        if (dropped) forgetToast(dropped, false)
      }
      redoStack.current = []
      if (opts?.toast) {
        const id = toast(opts.toast, {
          duration: UNDO_TOAST_MS,
          action: { label: tr.current.undo, onClick: () => void undoEntry(entry) },
        })
        toastIds.current.set(entry, id)
      }
    },
    [forgetToast, undoEntry],
  )

  const undo = useCallback(
    () =>
      enqueue(async () => {
        const entry = undoStack.current.pop()
        if (!entry) return
        forgetToast(entry, true)
        await runUndo(entry)
      }),
    [enqueue, forgetToast, runUndo],
  )

  const redo = useCallback(
    () =>
      enqueue(async () => {
        const entry = redoStack.current.pop()
        if (!entry) return
        try {
          await entry.redo()
          undoStack.current.push(entry)
          if (undoStack.current.length > UNDO_LIMIT) undoStack.current.shift()
        } catch (err) {
          toast.error(err instanceof ActionFailure ? err.message : tr.current.redoFailed)
        }
      }),
    [enqueue],
  )

  const api = useMemo<UndoApi>(() => ({ push, undo, redo }), [push, undo, redo])
  return <UndoContext value={api}>{children}</UndoContext>
}

/** Mod+Z / Mod+Shift+Z / Mod+Y (by `code`, so a Thai keyboard layout works too). */
export function undoKeyOf(e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'code' | 'key'>): 'undo' | 'redo' | null {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return null
  const z = e.code === 'KeyZ' || e.key.toLowerCase() === 'z'
  const y = e.code === 'KeyY' || e.key.toLowerCase() === 'y'
  if (z) return e.shiftKey ? 'redo' : 'undo'
  return y && !e.shiftKey ? 'redo' : null
}

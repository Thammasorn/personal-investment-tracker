'use client'
/**
 * Every write of one database (NOTE-17). One scoped queue per database (`note-db:<id>`): the optimistic patch lands
 * synchronously in the query cache, the action runs in order and reads `baseVersion` from the cache at send time,
 * the server DTO is reconciled. Failure → rollback (only pending write) or refetch + toast; VERSION_CONFLICT → the
 * server copy replaces the object, its older undo entries become no-ops. New rows / columns / views / options take a
 * temp id until the server id arrives (later writes resolve it through dbIdMap). Deletes and type changes push an
 * undo entry with the 8 s "เลิกทำ" toast; other edits push a silent entry (Mod+Z in the block).
 */
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef } from 'react'
import { toast } from 'sonner'
import { defaultColumnName, optionKey, optionsOf } from '@/domain/note-db'
import { OPTION_COLORS, type LiveConfig, type SelectOption } from '@/domain/note-db/types'
import { useT } from '@/i18n/client'
import * as actions from '@/server/notes/databases/actions'
import type {
  CellValue,
  ChangeColumnTypeResult,
  ColumnConfig,
  DatabaseResponse,
  DbColumnDTO,
  DbColumnType,
  DbRowDTO,
  DbViewDTO,
  ViewConfig,
} from '../contract'
import { dbMessages } from '../messages'
import { ActionFailure, tempId, unwrap } from './action'
import type { DbApi } from './api'
import {
  dbIdMap,
  findById,
  insertByPosition,
  placeAfter,
  previousId,
  reconcileRow,
  remapOptionInCells,
  removeRows,
  replaceColumn,
  replaceRow,
  replaceTempRows,
  replaceView,
  resolveCells,
  resolveDbId,
  type RowPatch,
} from './optimistic'
import { useUndo, type UndoEntry } from './undo'
import { dbQueryKey } from './useDatabase'

export type DbMutations = Omit<DbApi, 'db' | 'pageId' | 'canEdit' | 'today' | 'instruments' | 'live' | 'openRow'>

type Target = { kind: 'database' | 'row' | 'column' | 'view'; id: string }

interface Job {
  run: () => Promise<unknown>
  done?: (r: never) => void
  /** Cache before the optimistic patch (rollback when this is the only pending write). */
  snapshot: DatabaseResponse | undefined
  target?: Target
  /** Undo/redo runs: no toast here, the rejection reaches the undo provider (which toasts the message). */
  silent?: boolean
  /** VERSION_CONFLICT message override (revert of a type change). */
  conflictMessage?: string
}

/** Objects whose conflict replaced the cache: undo entries made before it are dropped. */
const conflictEpoch = new Map<string, number>()
const epochOf = (id: string): number => conflictEpoch.get(resolveDbId(id)) ?? 0

/** Server messages that mean "the column changed under you" (the cache is refetched, a softer toast is shown). */
const TYPE_CHANGED = ['ไม่พบคอลัมน์นี้ — อาจถูกลบไปแล้ว', 'ค่าที่กรอกไม่ถูกต้อง']

const notFound = (msg: string): ActionFailure => new ActionFailure('NOT_FOUND', msg)

function defaultConfig(type: DbColumnType): ColumnConfig {
  if (type === 'SELECT' || type === 'MULTI_SELECT') return { options: [] }
  if (type === 'NUMBER') return { decimals: null, thousands: true }
  return {}
}

/** Temp ids inside a column config (option ids) resolved; options still temp are sent as new (no id). */
function resolveConfig(config: ColumnConfig): ColumnConfig {
  if ('sourceColumnId' in config) {
    const live = config as LiveConfig
    return { ...live, sourceColumnId: resolveDbId(live.sourceColumnId) }
  }
  if (!('options' in config)) return config
  return {
    options: config.options.map((o) => {
      const id = resolveDbId(o.id)
      return (id.startsWith('tmp_') ? { name: o.name, color: o.color } : { ...o, id }) as SelectOption
    }),
  }
}

/** Temp column / option ids inside a view config resolved. */
function resolveViewConfig(c: ViewConfig): ViewConfig {
  const out: ViewConfig = { ...c }
  if (c.hiddenColumnIds) out.hiddenColumnIds = c.hiddenColumnIds.map(resolveDbId)
  if (c.cardColumnIds) out.cardColumnIds = c.cardColumnIds.map(resolveDbId)
  if (c.columnWidths) out.columnWidths = Object.fromEntries(Object.entries(c.columnWidths).map(([k, v]) => [resolveDbId(k), v]))
  if (c.sorts) out.sorts = c.sorts.map((s) => ({ ...s, columnId: resolveDbId(s.columnId) }))
  if (c.filters)
    out.filters = c.filters.map((f) => ({
      ...f,
      columnId: resolveDbId(f.columnId),
      ...(Array.isArray(f.value) ? { value: f.value.map(resolveDbId) } : {}),
    }))
  if (c.groupByColumnId) out.groupByColumnId = resolveDbId(c.groupByColumnId)
  if (c.dateColumnId) out.dateColumnId = resolveDbId(c.dateColumnId)
  return out
}

const nowIso = (): string => new Date().toISOString()

/** Outcome of a queued write, set when it settles: a failed original turns its undo entry into a no-op. */
interface Outcome {
  failed: boolean
}
/** What a queued delete answered (its restore batch), read at RUN time by the restore queued after it. */
interface BatchBox extends Outcome {
  batch: string | null
}
const batchBox = (): BatchBox => ({ batch: null, failed: false })

function track(o: Outcome, p: Promise<boolean>): Promise<boolean> {
  o.failed = false
  return p.then(
    (ok) => {
      if (!ok) o.failed = true
      return ok
    },
    (err: unknown) => {
      o.failed = true
      throw err
    },
  )
}

export function useDbMutations(o: { pageId: string; databaseId: string }): DbMutations {
  const { pageId, databaseId } = o
  const qc = useQueryClient()
  const undo = useUndo()
  const t = useT(dbMessages)
  const tRef = useRef(t)
  useEffect(() => {
    tRef.current = t
  }, [t])
  const mutationKey = ['note-db', 'write', databaseId]

  const mutation = useMutation<unknown, Error, Job>({
    mutationKey,
    scope: { id: `note-db:${databaseId}` },
    mutationFn: (job) => job.run(),
    onSuccess: (r, job) => (job.done as ((x: unknown) => void) | undefined)?.(r),
    onError: (err, job) => {
      const T = tRef.current.toasts
      const key = dbQueryKey(pageId, databaseId)
      const get = () => qc.getQueryData<DatabaseResponse>(key)
      const set = (fn: (d: DatabaseResponse) => DatabaseResponse) => qc.setQueryData<DatabaseResponse>(key, (d) => (d ? fn(d) : d))
      const f = err instanceof ActionFailure ? err : null
      if (f?.code === 'VERSION_CONFLICT' && job.target) {
        const current = (f.details as { current?: Record<string, unknown> } | undefined)?.current
        const tg = job.target
        conflictEpoch.set(resolveDbId(tg.id), epochOf(tg.id) + 1)
        if (current && typeof current === 'object' && get()) {
          if (tg.kind === 'row') set((d) => replaceRow(d, current as unknown as DbRowDTO))
          else if (tg.kind === 'column') set((d) => replaceColumn(d, current as unknown as DbColumnDTO))
          else if (tg.kind === 'view') set((d) => replaceView(d, current as unknown as DbViewDTO))
          else
            set((d) => ({
              ...d,
              title: typeof current.title === 'string' ? current.title : d.title,
              version: typeof current.version === 'number' ? current.version : d.version,
            }))
        } else void qc.invalidateQueries({ queryKey: key })
        if (!job.silent) toast.error(job.conflictMessage ?? T.conflict)
        return
      }
      if (qc.isMutating({ mutationKey }) <= 1 && job.snapshot) qc.setQueryData(key, job.snapshot)
      else void qc.invalidateQueries({ queryKey: key })
      if (job.silent) return
      if (f?.code === 'VALIDATION') {
        void qc.invalidateQueries({ queryKey: key })
        toast.error(TYPE_CHANGED.includes(f.message) ? T.typeChanged : f.message)
      } else if (f?.code === 'NOT_FOUND') {
        void qc.invalidateQueries({ queryKey: key })
        toast.error(T.saveFailed)
      } else if (f && f.code !== 'INTERNAL' && f.message !== '') toast.error(f.message)
      else toast.error(T.saveFailed)
    },
  })
  const mutateAsync = mutation.mutateAsync

  return useMemo<DbMutations>(() => {
    const key = dbQueryKey(pageId, databaseId)
    const T = () => tRef.current
    const get = (): DatabaseResponse | undefined => qc.getQueryData<DatabaseResponse>(key)
    const set = (fn: (d: DatabaseResponse) => DatabaseResponse): void => {
      qc.setQueryData<DatabaseResponse>(key, (d) => (d ? fn(d) : d))
    }
    /** Optimistic patch now, then the queued action → whether it succeeded. Silent jobs (undo/redo) reject instead
     *  of resolving false, so the undo provider reports the failure. */
    const submit = (job: Omit<Job, 'snapshot'>, optimistic?: (d: DatabaseResponse) => DatabaseResponse): Promise<boolean> => {
      const snapshot = get()
      void qc.cancelQueries({ queryKey: key })
      if (optimistic && snapshot) set(optimistic)
      const p = mutateAsync({ ...job, snapshot }).then(() => true)
      return job.silent ? p : p.catch(() => false)
    }
    const quiet = (p: Promise<unknown>): Promise<void> => p.then(() => undefined)
    /** An undo entry that becomes a no-op once a conflict replaced one of its objects. */
    const guarded = (ids: string[], entry: UndoEntry): UndoEntry => {
      const epochs = ids.map(epochOf)
      const stale = () => ids.some((id, i) => epochOf(id) !== epochs[i])
      return {
        label: entry.label,
        undo: () => (stale() ? Promise.resolve() : entry.undo()),
        redo: () => (stale() ? Promise.resolve() : entry.redo()),
      }
    }
    const row = (id: string) => {
      const r = findById(get()?.rows ?? [], id)
      if (!r) throw notFound(T().toasts.saveFailed)
      return r
    }
    const column = (id: string) => {
      const c = findById(get()?.columns ?? [], id)
      if (!c) throw notFound(T().toasts.saveFailed)
      return c
    }
    const view = (id: string) => {
      const v = findById(get()?.views ?? [], id)
      if (!v) throw notFound(T().toasts.saveFailed)
      return v
    }
    /** After an INSTRUMENT cell changed, the live values / refs come from a refetch. */
    const touchesInstrument = (cells: Record<string, unknown> | undefined): boolean => {
      const d = get()
      return !!cells && !!d && Object.keys(cells).some((k) => findById(d.columns, k)?.type === 'INSTRUMENT')
    }

    // ── database title ──
    const rename = (title: string, silent: boolean): Promise<boolean> =>
      submit(
        {
          silent,
          target: { kind: 'database', id: databaseId },
          run: () => unwrap(actions.renameDatabaseAction({ databaseId, baseVersion: get()?.version ?? 1, title })),
          done: (r: { title: string; version: number }) => set((d) => ({ ...d, title: r.title, version: r.version })),
        },
        (d) => ({ ...d, title }),
      )

    // ── rows ──
    type RowWrite = RowPatch & { move?: { afterRowId: string | null } }
    const writeRow = (rowId: string, p: RowWrite, silent: boolean): Promise<boolean> => {
      // what this client showed before the edit, so a save whose row version moved on (another tab edited other
      // cells) is rebased instead of refused
      const seen = findById(get()?.rows ?? [], rowId)
      const expect =
        seen && (p.title !== undefined || p.cells !== undefined)
          ? {
              ...(p.title !== undefined ? { title: seen.title } : {}),
              ...(p.cells !== undefined ? { cells: Object.fromEntries(Object.keys(p.cells).map((k) => [k, seen.cells[k] ?? null])) } : {}),
            }
          : undefined
      return submit(
        {
          silent,
          target: { kind: 'row', id: rowId },
          run: () => {
            const r = row(rowId)
            return unwrap(
              actions.updateRowAction({
                rowId: r.id,
                baseVersion: r.version,
                ...(p.title !== undefined ? { title: p.title } : {}),
                ...(p.cells !== undefined ? { cells: resolveCells(p.cells) } : {}),
                ...(expect
                  ? {
                      expect: {
                        ...(expect.title !== undefined ? { title: expect.title } : {}),
                        ...(expect.cells ? { cells: resolveCells(expect.cells) } : {}),
                      },
                    }
                  : {}),
                ...(p.move ? { move: { afterRowId: p.move.afterRowId === null ? null : resolveDbId(p.move.afterRowId) } } : {}),
              }),
            )
          },
          done: (r: { row: DbRowDTO }) => {
            set((d) => reconcileRow(d, r.row, { ...p, move: p.move !== undefined }))
            if (touchesInstrument(p.cells)) void qc.invalidateQueries({ queryKey: key })
          },
        },
        (d) => {
          let next = d
          if (p.title !== undefined || p.cells !== undefined)
            next = {
              ...next,
              rows: next.rows.map((r) => {
                if (!findById([r], rowId)) return r
                const c = { ...r.cells }
                for (const [k, v] of Object.entries(p.cells ?? {})) {
                  if (v === null) delete c[k]
                  else c[k] = v
                }
                return { ...r, ...(p.title !== undefined ? { title: p.title } : {}), cells: c }
              }),
            }
          if (p.move) {
            const r = findById(next.rows, rowId)
            if (r) next = { ...next, rows: placeAfter(next.rows, r, p.move.afterRowId) }
          }
          return next
        },
      )
    }

    const updateRow: DbMutations['updateRow'] = (rowId, patch, label, opts) => {
      const d = get()
      const r = d ? findById(d.rows, rowId) : undefined
      if (!d || !r) return
      const prev: RowWrite = {}
      if (patch.title !== undefined) prev.title = r.title
      if (patch.cells) prev.cells = Object.fromEntries(Object.keys(patch.cells).map((k) => [k, r.cells[k] ?? null]))
      if (patch.move) prev.move = { afterRowId: previousId(d.rows, rowId) }
      const out: Outcome = { failed: false }
      void track(out, writeRow(rowId, patch, false))
      const U = T().undo
      const lbl = label ?? (patch.move ? U.move : patch.cells === undefined ? U.title : U.value)
      undo.push(
        guarded([rowId], {
          label: lbl,
          undo: () => (out.failed ? Promise.resolve() : quiet(writeRow(rowId, prev, true))),
          redo: () => (out.failed ? Promise.resolve() : quiet(writeRow(rowId, patch, true))),
        }),
        opts?.toast !== undefined ? { toast: opts.toast } : undefined,
      )
    }

    /** Deletes rows (optimistic); the server's batch lands in `b`. */
    const removeRowsRun = (ids: string[], silent: boolean, b: BatchBox): Promise<boolean> =>
      track(
        b,
        submit(
          {
            silent,
            run: () => unwrap(actions.deleteRowsAction({ rowIds: ids.map(resolveDbId) })),
            done: (r: { batch: string }) => {
              b.batch = r.batch
            },
          },
          (d) => removeRows(d, ids),
        ),
      )
    /** Restores the batch in `b` (read when the queued job runs, i.e. after the delete answered). */
    const restoreRowsRun = (b: BatchBox, rows: DbRowDTO[]): Promise<void> =>
      quiet(
        submit(
          {
            silent: true,
            run: () => {
              const batch = b.batch
              if (batch === null) throw notFound(T().toasts.saveFailed)
              return unwrap(actions.restoreRowBatchAction({ batch }))
            },
            done: (r: { rows: DbRowDTO[] }) => {
              b.batch = null
              set((d) => ({ ...d, rows: insertByPosition(d.rows, r.rows) }))
            },
          },
          (d) => ({ ...d, rows: insertByPosition(d.rows, rows) }),
        ),
      )
    /** Undo entry of rows this client created (`ids` may still be temp ids; they resolve when the job runs). */
    const createdRowsEntry = (label: string, ids: string[], created: Outcome, serverRows: () => DbRowDTO[] | null): UndoEntry => {
      const b = batchBox()
      return {
        label,
        undo: () => (created.failed ? Promise.resolve() : quiet(removeRowsRun(ids, true, b))),
        redo: () => {
          const rows = serverRows()
          return created.failed || b.failed || !rows ? Promise.resolve() : restoreRowsRun(b, rows)
        },
      }
    }

    const createRows: DbMutations['createRows'] = (rows) => {
      const d = get()
      if (!d || rows.length === 0) return Promise.resolve([])
      const tmps = rows.map(() => tempId())
      const now = nowIso()
      const optimistic = (cur: DatabaseResponse): DatabaseResponse => {
        let list = cur.rows
        rows.forEach((r, i) => {
          const dto: DbRowDTO = { id: tmps[i]!, title: r.title ?? '', cells: r.cells ?? {}, position: '', version: 1, hasBody: false, createdAt: now, updatedAt: now }
          const after = r.afterRowId !== undefined ? r.afterRowId : i > 0 ? tmps[i - 1] : undefined
          list = placeAfter(list, dto, after)
        })
        return { ...cur, rows: list }
      }
      const created: Outcome = { failed: false }
      let serverRows: DbRowDTO[] | null = null
      void track(
        created,
        submit(
          {
            run: () =>
              unwrap(
                actions.createRowsAction({
                  databaseId,
                  rows: rows.map((r) => ({
                    ...(r.title !== undefined ? { title: r.title } : {}),
                    ...(r.cells !== undefined ? { cells: resolveCells(r.cells) } : {}),
                    ...(r.afterRowId !== undefined ? { afterRowId: r.afterRowId === null ? null : resolveDbId(r.afterRowId) } : {}),
                  })),
                }),
              ),
            done: (r: { rows: DbRowDTO[] }) => {
              tmps.forEach((tmp, i) => {
                const real = r.rows[i]?.id
                if (real) dbIdMap.set(tmp, real)
              })
              set((cur) => replaceTempRows(cur, tmps, r.rows))
              serverRows = r.rows
              if (rows.some((x) => touchesInstrument(x.cells))) void qc.invalidateQueries({ queryKey: key })
            },
          },
          optimistic,
        ),
      )
      undo.push(createdRowsEntry(T().undo.addRow, tmps, created, () => serverRows))
      return Promise.resolve(tmps)
    }

    const duplicateRow: DbMutations['duplicateRow'] = (rowId) => {
      const d = get()
      const src = d ? findById(d.rows, rowId) : undefined
      if (!d || !src) return
      const tmp = tempId()
      const now = nowIso()
      const dto: DbRowDTO = { ...src, id: tmp, version: 1, hasBody: false, createdAt: now, updatedAt: now }
      const created: Outcome = { failed: false }
      let serverRows: DbRowDTO[] | null = null
      void track(
        created,
        submit(
          {
            run: () => unwrap(actions.duplicateRowAction({ rowId: resolveDbId(src.id) })),
            done: (r: { rows: DbRowDTO[] }) => {
              const real = r.rows[0]
              if (real) dbIdMap.set(tmp, real.id)
              set((cur) => ({ ...cur, rows: insertByPosition(cur.rows.filter((x) => x.id !== tmp), r.rows) }))
              serverRows = r.rows
            },
          },
          (cur) => ({ ...cur, rows: placeAfter(cur.rows, dto, src.id) }),
        ),
      )
      undo.push(createdRowsEntry(T().undo.duplicateRow, [tmp], created, () => serverRows))
    }

    const deleteRows: DbMutations['deleteRows'] = (ids) => {
      const d = get()
      if (!d || ids.length === 0) return
      const deleted = d.rows.filter((r) => ids.some((id) => findById([r], id)))
      if (deleted.length === 0) return
      const real = deleted.map((r) => r.id)
      const b = batchBox()
      void removeRowsRun(real, false, b)
      undo.push(
        {
          label: T().undo.deleteRows,
          undo: () => (b.failed ? Promise.resolve() : restoreRowsRun(b, deleted)),
          redo: () => quiet(removeRowsRun(real, true, b)),
        },
        { toast: T().toasts.rowsDeleted(deleted.length) },
      )
    }

    // ── columns ──
    const writeColumn = (columnId: string, p: { name?: string; config?: ColumnConfig; afterColumnId?: string | null }, silent: boolean): Promise<boolean> =>
      submit(
        {
          silent,
          target: { kind: 'column', id: columnId },
          run: () => {
            const c = column(columnId)
            return unwrap(
              actions.updateColumnAction({
                columnId: c.id,
                baseVersion: c.version,
                ...(p.name !== undefined ? { name: p.name } : {}),
                ...(p.config !== undefined ? { config: resolveConfig(p.config) } : {}),
                ...(p.afterColumnId !== undefined ? { afterColumnId: p.afterColumnId === null ? null : resolveDbId(p.afterColumnId) } : {}),
              }),
            )
          },
          done: (r: { column: DbColumnDTO }) =>
            set((d) => {
              const next = replaceColumn(d, r.column)
              return p.afterColumnId !== undefined ? { ...next, columns: insertByPosition(next.columns, [r.column]) } : next
            }),
        },
        (d) => {
          const c = findById(d.columns, columnId)
          if (!c) return d
          const patched = { ...c, ...(p.name !== undefined ? { name: p.name } : {}), ...(p.config !== undefined ? { config: p.config } : {}) }
          const next = replaceColumn(d, patched)
          return p.afterColumnId !== undefined ? { ...next, columns: placeAfter(next.columns, patched, p.afterColumnId) } : next
        },
      )

    const updateColumn: DbMutations['updateColumn'] = (columnId, patch) => {
      const d = get()
      const c = d ? findById(d.columns, columnId) : undefined
      if (!d || !c) return
      const prev: { name?: string; config?: ColumnConfig; afterColumnId?: string | null } = {}
      if (patch.name !== undefined) prev.name = c.name
      if (patch.config !== undefined) prev.config = c.config
      if (patch.afterColumnId !== undefined) prev.afterColumnId = previousId(d.columns, columnId)
      const before = optionsOf(c)
      const after = patch.config ? optionsOf({ config: patch.config }) : before
      const removed = before.filter((x) => !after.some((y) => y.id === x.id))
      const out: Outcome = { failed: false }
      void track(out, writeColumn(columnId, patch, false))
      undo.push(
        guarded([columnId], {
          label: removed.length > 0 ? T().undo.deleteOption : T().undo.column,
          undo: () => (out.failed ? Promise.resolve() : quiet(writeColumn(columnId, prev, true))),
          redo: () => (out.failed ? Promise.resolve() : quiet(writeColumn(columnId, patch, true))),
        }),
        removed.length > 0 ? { toast: T().toasts.optionDeleted(removed[0]!.name) } : undefined,
      )
    }

    const deleteColumnRun = (columnId: string, silent: boolean, b: BatchBox): Promise<boolean> =>
      track(
        b,
        submit(
          {
            silent,
            run: () => unwrap(actions.deleteColumnAction({ columnId: resolveDbId(columnId) })),
            done: (r: { batch: string }) => {
              b.batch = r.batch
            },
          },
          (d) => ({ ...d, columns: d.columns.filter((c) => !findById([c], columnId)) }),
        ),
      )
    const restoreColumnRun = (b: BatchBox, col: DbColumnDTO): Promise<void> =>
      quiet(
        submit(
          {
            silent: true,
            run: () => {
              const batch = b.batch
              if (batch === null) throw notFound(T().toasts.saveFailed)
              return unwrap(actions.restoreColumnBatchAction({ batch }))
            },
            done: (r: { columns: DbColumnDTO[] }) => {
              b.batch = null
              set((d) => ({ ...d, columns: insertByPosition(d.columns, r.columns) }))
            },
          },
          (d) => ({ ...d, columns: insertByPosition(d.columns, [col]) }),
        ),
      )
    /** Delete ↔ restore toggle over one column. `col.current` is the column as it was (the server copy once a create
     *  answers); `deletedNow` = whether it is deleted right now; `created` = the create that made it. */
    const columnBatchEntry = (label: string, col: { current: DbColumnDTO }, deletedNow: boolean, b: BatchBox, created?: Outcome): UndoEntry => {
      let deleted = deletedNow
      const toggle = (): Promise<void> => {
        if (created?.failed || b.failed) return Promise.resolve()
        if (deleted) {
          deleted = false
          return restoreColumnRun(b, col.current)
        }
        deleted = true
        return quiet(deleteColumnRun(col.current.id, true, b))
      }
      return { label, undo: toggle, redo: toggle }
    }

    const createColumn: DbMutations['createColumn'] = (type, opts) => {
      const d = get()
      if (!d) return Promise.resolve('')
      const tmp = tempId()
      const base = opts?.live ? T().live.fields[opts.live.field] : T().types[type]
      const name = opts?.name ?? defaultColumnName(base, d.columns.map((c) => c.name))
      const config: ColumnConfig = opts?.live ? { sourceColumnId: opts.live.sourceColumnId, field: opts.live.field } : defaultConfig(type)
      const dto: DbColumnDTO = { id: tmp, type, name, config, position: '', version: 1 }
      const col = { current: dto }
      const created: Outcome = { failed: false }
      void track(
        created,
        submit(
          {
            run: () =>
              unwrap(
                actions.createColumnAction({
                  databaseId,
                  type: type as Exclude<DbColumnType, 'TITLE'>,
                  name,
                  ...(opts?.live ? { config: { sourceColumnId: resolveDbId(opts.live.sourceColumnId), field: opts.live.field } } : {}),
                  ...(opts?.afterColumnId !== undefined ? { afterColumnId: opts.afterColumnId === null ? null : resolveDbId(opts.afterColumnId) } : {}),
                }),
              ),
            done: (r: { column: DbColumnDTO }) => {
              dbIdMap.set(tmp, r.column.id)
              set((cur) => replaceColumn(cur, r.column))
              col.current = r.column
              if (type === 'LIVE') void qc.invalidateQueries({ queryKey: key })
            },
          },
          (cur) => ({ ...cur, columns: placeAfter(cur.columns, dto, opts?.afterColumnId) }),
        ),
      )
      // undo of "add column" = delete it (no toast); redo = restore
      undo.push(columnBatchEntry(T().undo.addColumn, col, false, batchBox(), created))
      return Promise.resolve(tmp)
    }

    const duplicateColumn: DbMutations['duplicateColumn'] = (columnId) => {
      const d = get()
      const src = d ? findById(d.columns, columnId) : undefined
      if (!d || !src || src.type === 'TITLE') return
      const tmp = tempId()
      const copy: DbColumnDTO = { ...src, id: tmp, name: defaultColumnName(T().defaults.columnCopy(src.name), d.columns.map((c) => c.name)), version: 1 }
      const col = { current: copy }
      const created: Outcome = { failed: false }
      void track(
        created,
        submit(
          {
            run: () => unwrap(actions.duplicateColumnAction({ columnId: resolveDbId(src.id) })),
            done: (r: { column: DbColumnDTO }) => {
              dbIdMap.set(tmp, r.column.id)
              set((cur) => {
                const next = replaceColumn(cur, r.column)
                return {
                  ...next,
                  rows: next.rows.map((x) => {
                    if (!(tmp in x.cells)) return x
                    const { [tmp]: v, ...rest } = x.cells
                    return { ...x, cells: { ...rest, [r.column.id]: v! } }
                  }),
                }
              })
              col.current = r.column
            },
          },
          (cur) => ({
            ...cur,
            columns: placeAfter(cur.columns, copy, src.id),
            rows: cur.rows.map((x) => (x.cells[src.id] === undefined ? x : { ...x, cells: { ...x.cells, [tmp]: x.cells[src.id]! } })),
          }),
        ),
      )
      undo.push(columnBatchEntry(T().undo.addColumn, col, false, batchBox(), created))
    }

    type Previous = ChangeColumnTypeResult['previous']
    const applyTypeRows = (d: DatabaseResponse, columnId: string, rows: DbRowDTO[]) =>
      rows.reduce((acc, r) => reconcileRow(acc, r, { cells: { [columnId]: null } }), d)

    /** The server's `previous` (what a revert needs) lands in `box` when the conversion answers. */
    type TypeBox = Outcome & { previous: Previous | null }
    const changeTypeRun = (columnId: string, type: DbColumnType, silent: boolean, box: TypeBox): Promise<boolean> =>
      track(
        box,
        submit(
          {
            silent,
            target: { kind: 'column', id: columnId },
            run: () => {
              const c = column(columnId)
              return unwrap(actions.changeColumnTypeAction({ columnId: c.id, baseVersion: c.version, type: type as Exclude<DbColumnType, 'TITLE'> }))
            },
            done: (r: ChangeColumnTypeResult) => {
              box.previous = r.previous
              set((d) => applyTypeRows(replaceColumn(d, r.column), r.column.id, r.rows))
              if (type === 'INSTRUMENT' || r.previous.type === 'INSTRUMENT') void qc.invalidateQueries({ queryKey: key })
            },
          },
          (d) => {
            const c = findById(d.columns, columnId)
            return c ? replaceColumn(d, { ...c, type, config: defaultConfig(type) }) : d
          },
        ),
      )
    /** Reverts to `box.previous` (read when the job runs, after the conversion answered); the optimistic patch uses
     *  it when known, else `local` (the column and its values as this client saw them before converting). */
    const revertTypeRun = (columnId: string, box: TypeBox, local: Pick<Previous, 'type' | 'config' | 'values'>): Promise<void> =>
      quiet(
        submit(
          {
            silent: true,
            target: { kind: 'column', id: columnId },
            conflictMessage: T().toasts.revertBlocked,
            run: () => {
              const previous = box.previous
              if (previous === null) throw notFound(T().toasts.saveFailed)
              return unwrap(actions.revertColumnTypeAction({ columnId: resolveDbId(columnId), previous })).catch((err: unknown) => {
                if (err instanceof ActionFailure && err.code === 'VERSION_CONFLICT') throw new ActionFailure(err.code, T().toasts.revertBlocked, err.details)
                throw err
              })
            },
            done: (r: { column: DbColumnDTO; rows: DbRowDTO[] }) => {
              set((d) => applyTypeRows(replaceColumn(d, r.column), r.column.id, r.rows))
              void qc.invalidateQueries({ queryKey: key })
            },
          },
          (d) => {
            const c = findById(d.columns, columnId)
            if (!c) return d
            const previous = box.previous ?? local
            const next = replaceColumn(d, { ...c, type: previous.type, config: previous.config })
            return {
              ...next,
              rows: next.rows.map((x) => {
                const v = previous.values[x.id]
                return v === undefined ? x : { ...x, cells: { ...x.cells, [c.id]: v } }
              }),
            }
          },
        ),
      )

    const changeColumnType: DbMutations['changeColumnType'] = (columnId, type) => {
      const d = get()
      const c = findById(d?.columns ?? [], columnId)
      if (!d || !c || c.type === 'TITLE' || type === 'TITLE' || c.type === 'LIVE' || type === 'LIVE' || c.type === type) return
      const values: Previous['values'] = {}
      for (const r of d.rows) {
        const v = r.cells[c.id]
        if (v !== undefined) values[r.id] = v
      }
      const local = { type: c.type, config: c.config, values }
      const box: TypeBox = { failed: false, previous: null }
      void changeTypeRun(columnId, type, false, box)
      undo.push(
        {
          label: T().undo.changeType,
          undo: () => (box.failed ? Promise.resolve() : revertTypeRun(columnId, box, local)),
          redo: () => (box.failed ? Promise.resolve() : quiet(changeTypeRun(columnId, type, true, box))),
        },
        { toast: T().toasts.typeConverted },
      )
    }

    const deleteColumn: DbMutations['deleteColumn'] = (columnId) => {
      const c = findById(get()?.columns ?? [], columnId)
      if (!c || c.type === 'TITLE') return
      const b = batchBox()
      void deleteColumnRun(columnId, false, b)
      undo.push(columnBatchEntry(T().undo.deleteColumn, { current: c }, true, b), { toast: T().toasts.columnDeleted(c.name) })
    }

    // One option per name in a column (trimmed, case-insensitive): typing an existing name answers its id. Each create
    // sends the CONFIRMED options plus its own new one only; other pending options stay in the optimistic column.
    const addOption: DbMutations['addOption'] = (columnId, rawName) => {
      const c = findById(get()?.columns ?? [], columnId)
      const name = rawName.trim()
      if (!c || name === '') return Promise.resolve('')
      const same = optionsOf(c).find((x) => optionKey(x.name) === optionKey(name))
      if (same) return Promise.resolve(same.id)
      const tmp = tempId()
      const existing = optionsOf(c)
      const color = OPTION_COLORS[(existing.length + 1) % OPTION_COLORS.length]!
      const pendingOf = (col: DbColumnDTO) => optionsOf(col).filter((x) => resolveDbId(x.id).startsWith('tmp_'))
      let sentIds = new Set<string>()
      void submit(
        {
          target: { kind: 'column', id: columnId },
          run: () => {
            const cur = column(columnId)
            const confirmed = (resolveConfig({ options: [...optionsOf(cur)] }) as { options: SelectOption[] }).options.filter((x) => typeof x.id === 'string')
            sentIds = new Set(confirmed.map((x) => x.id))
            const dup = confirmed.find((x) => optionKey(x.name) === optionKey(name))
            if (dup) return Promise.resolve({ column: cur, reuse: dup.id })
            return unwrap(actions.updateColumnAction({ columnId: cur.id, baseVersion: cur.version, config: { options: [...confirmed, { name, color }] } }))
          },
          done: (r: { column: DbColumnDTO; reuse?: string }) => {
            const created =
              r.reuse ??
              (optionsOf(r.column).find((x) => !sentIds.has(x.id) && optionKey(x.name) === optionKey(name)) ?? optionsOf(r.column).find((x) => optionKey(x.name) === optionKey(name)))?.id
            if (created) dbIdMap.set(tmp, created)
            set((d) => {
              const cur = findById(d.columns, columnId)
              const waiting = cur ? pendingOf(cur).filter((x) => x.id !== tmp) : []
              const server = r.reuse ? (cur ?? r.column) : r.column
              const merged =
                waiting.length > 0 && 'options' in server.config
                  ? { ...server, config: { options: [...optionsOf(server).filter((x) => x.id !== tmp), ...waiting] } }
                  : server
              const next = replaceColumn(d, merged)
              return created ? remapOptionInCells(next, merged.id, tmp, created) : next
            })
          },
        },
        (d) => {
          const cur = findById(d.columns, columnId)
          return cur ? replaceColumn(d, { ...cur, config: { options: [...optionsOf(cur), { id: tmp, name, color }] } }) : d
        },
      )
      return Promise.resolve(tmp)
    }

    // ── views ──
    const writeView = (viewId: string, p: { name?: string; config?: ViewConfig; afterViewId?: string | null }, silent: boolean): Promise<boolean> =>
      submit(
        {
          silent,
          target: { kind: 'view', id: viewId },
          run: () => {
            const v = view(viewId)
            return unwrap(
              actions.updateViewAction({
                viewId: v.id,
                baseVersion: v.version,
                ...(p.name !== undefined ? { name: p.name } : {}),
                ...(p.config !== undefined ? { config: resolveViewConfig(p.config) } : {}),
                ...(p.afterViewId !== undefined ? { afterViewId: p.afterViewId === null ? null : resolveDbId(p.afterViewId) } : {}),
              }),
            )
          },
          done: (r: { view: DbViewDTO }) =>
            set((d) => {
              const next = replaceView(d, r.view)
              return p.afterViewId !== undefined ? { ...next, views: insertByPosition(next.views, [r.view]) } : next
            }),
        },
        (d) => {
          const v = findById(d.views, viewId)
          if (!v) return d
          const patched = { ...v, ...(p.name !== undefined ? { name: p.name } : {}), ...(p.config !== undefined ? { config: p.config } : {}) }
          const next = replaceView(d, patched)
          return p.afterViewId !== undefined ? { ...next, views: placeAfter(next.views, patched, p.afterViewId) } : next
        },
      )

    const updateView: DbMutations['updateView'] = (viewId, patch, label) => {
      const d = get()
      const v = d ? findById(d.views, viewId) : undefined
      if (!d || !v) return
      const prev: { name?: string; config?: ViewConfig; afterViewId?: string | null } = {}
      if (patch.name !== undefined) prev.name = v.name
      if (patch.config !== undefined) prev.config = v.config
      if (patch.afterViewId !== undefined) prev.afterViewId = previousId(d.views, viewId)
      const out: Outcome = { failed: false }
      void track(out, writeView(viewId, patch, false))
      undo.push(
        guarded([viewId], {
          label: label ?? T().undo.viewConfig,
          undo: () => (out.failed ? Promise.resolve() : quiet(writeView(viewId, prev, true))),
          redo: () => (out.failed ? Promise.resolve() : quiet(writeView(viewId, patch, true))),
        }),
      )
    }

    const createView: DbMutations['createView'] = (type, opts) => {
      const d = get()
      if (!d) return Promise.resolve('')
      const tmp = tempId()
      const src = opts?.copyFromViewId ? findById(d.views, opts.copyFromViewId) : undefined
      const n = d.views.filter((v) => v.type === type).length + 1
      const name = T().views.defaultName(T().views[type], n)
      const config: ViewConfig = { ...(src?.config ?? {}) }
      if (type === 'KANBAN' && !config.groupByColumnId) {
        const g = d.columns.find((c) => c.type === 'SELECT') ?? d.columns.find((c) => c.type === 'CHECKBOX')
        if (g) config.groupByColumnId = g.id
      }
      if (type === 'CALENDAR' && !config.dateColumnId) {
        const g = d.columns.find((c) => c.type === 'DATE')
        if (g) config.dateColumnId = g.id
      }
      const dto: DbViewDTO = { id: tmp, type, name, config, position: '', version: 1 }
      void submit(
        {
          run: () => unwrap(actions.createViewAction({ databaseId, type, name, ...(src ? { copyFromViewId: resolveDbId(src.id) } : {}) })),
          done: (r: { view: DbViewDTO; createdColumn?: DbColumnDTO }) => {
            dbIdMap.set(tmp, r.view.id)
            set((cur) => {
              const next = { ...cur, views: insertByPosition(cur.views.filter((v) => v.id !== tmp), [r.view]) }
              return r.createdColumn ? { ...next, columns: insertByPosition(next.columns, [r.createdColumn]) } : next
            })
          },
        },
        (cur) => ({ ...cur, views: placeAfter(cur.views, dto, src ? src.id : undefined) }),
      )
      return Promise.resolve(tmp)
    }

    const deleteViewRun = (viewId: string, silent: boolean, b: BatchBox): Promise<boolean> =>
      track(
        b,
        submit(
          {
            silent,
            run: () => unwrap(actions.deleteViewAction({ viewId: resolveDbId(viewId) })),
            done: (r: { batch: string }) => {
              b.batch = r.batch
            },
          },
          (d) => ({ ...d, views: d.views.filter((v) => !findById([v], viewId)) }),
        ),
      )
    const deleteView: DbMutations['deleteView'] = (viewId) => {
      const d = get()
      const v = d ? findById(d.views, viewId) : undefined
      if (!d || !v) return
      if (d.views.length <= 1) {
        toast.error(T().toasts.lastView)
        return
      }
      const b = batchBox()
      void deleteViewRun(viewId, false, b)
      let deleted = true
      const toggle = (): Promise<void> => {
        if (b.failed) return Promise.resolve()
        if (!deleted) {
          deleted = true
          return quiet(deleteViewRun(v.id, true, b))
        }
        deleted = false
        return quiet(
          submit(
            {
              silent: true,
              run: () => {
                const batch = b.batch
                if (batch === null) throw notFound(T().toasts.saveFailed)
                return unwrap(actions.restoreViewBatchAction({ batch }))
              },
              done: (r: { views: DbViewDTO[] }) => {
                b.batch = null
                set((cur) => ({ ...cur, views: insertByPosition(cur.views, r.views) }))
              },
            },
            (cur) => ({ ...cur, views: insertByPosition(cur.views, [v]) }),
          ),
        )
      }
      undo.push({ label: T().undo.deleteView, undo: toggle, redo: toggle }, { toast: T().toasts.viewDeleted(v.name) })
    }

    return {
      renameDatabase: (title) => {
        const prev = get()?.title ?? ''
        if (prev === title) return
        const out: Outcome = { failed: false }
        void track(out, rename(title, false))
        undo.push(
          guarded([databaseId], {
            label: T().undo.rename,
            undo: () => (out.failed ? Promise.resolve() : quiet(rename(prev, true))),
            redo: () => (out.failed ? Promise.resolve() : quiet(rename(title, true))),
          }),
        )
      },
      createRows,
      updateRow,
      rememberInstrument: (id, ref) => set((d) => (d.instruments[id] ? d : { ...d, instruments: { ...d.instruments, [id]: ref } })),
      deleteRows,
      duplicateRow,
      createColumn,
      updateColumn,
      duplicateColumn,
      changeColumnType,
      deleteColumn,
      addOption,
      createView,
      updateView,
      deleteView,
    }
  }, [qc, undo, pageId, databaseId, mutateAsync])
}

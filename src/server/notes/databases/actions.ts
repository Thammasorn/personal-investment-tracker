'use server'
/**
 * NOTE-17 database actions. Thin: zod → service → typed result. No revalidatePath: the client keeps the database
 * in the react-query cache and patches it from these results.
 */
import {
  changeColumnTypeSchema,
  copyDatabaseSchema,
  createColumnSchema,
  createDatabaseSchema,
  createRowsSchema,
  createViewSchema,
  dbBatchSchema,
  deleteColumnSchema,
  deleteRowsSchema,
  deleteViewSchema,
  duplicateColumnSchema,
  duplicateRowSchema,
  ensureRowBodySchema,
  pasteDatabaseSchema,
  renameDatabaseSchema,
  revertColumnTypeSchema,
  updateColumnSchema,
  updateRowSchema,
  updateViewSchema,
} from '@/modules/notes/database/schemas'
import { action } from '../../action'
import { copyDatabase, pasteDatabase } from './copy'
import { ensureRowBody } from './row-pages'
import * as svc from './service'

export const createDatabaseAction = action(createDatabaseSchema, (input, { userId }) => svc.createDatabase(userId, input))
export const copyDatabaseAction = action(copyDatabaseSchema, (input, { userId }) => copyDatabase(userId, input))
export const pasteDatabaseAction = action(pasteDatabaseSchema, (input, { userId }) => pasteDatabase(userId, input))
export const renameDatabaseAction = action(renameDatabaseSchema, (input, { userId }) => svc.renameDatabase(userId, input))

export const createRowsAction = action(createRowsSchema, (input, { userId }) => svc.createRows(userId, input))
export const duplicateRowAction = action(duplicateRowSchema, (input, { userId }) => svc.duplicateRow(userId, input))
export const updateRowAction = action(updateRowSchema, (input, { userId }) => svc.updateRow(userId, input))
export const deleteRowsAction = action(deleteRowsSchema, (input, { userId }) => svc.deleteRows(userId, input))
export const restoreRowBatchAction = action(dbBatchSchema, (input, { userId }) => svc.restoreRowBatch(userId, input))
export const ensureRowBodyAction = action(ensureRowBodySchema, (input, { userId }) => ensureRowBody(userId, input.rowId))

export const createColumnAction = action(createColumnSchema, (input, { userId }) => svc.createColumn(userId, input))
export const updateColumnAction = action(updateColumnSchema, (input, { userId }) => svc.updateColumn(userId, input))
export const duplicateColumnAction = action(duplicateColumnSchema, (input, { userId }) => svc.duplicateColumn(userId, input))
export const changeColumnTypeAction = action(changeColumnTypeSchema, (input, { userId }) => svc.changeColumnType(userId, input))
export const revertColumnTypeAction = action(revertColumnTypeSchema, (input, { userId }) => svc.revertColumnType(userId, input))
export const deleteColumnAction = action(deleteColumnSchema, (input, { userId }) => svc.deleteColumn(userId, input))
export const restoreColumnBatchAction = action(dbBatchSchema, (input, { userId }) => svc.restoreColumnBatch(userId, input))

export const createViewAction = action(createViewSchema, (input, { userId }) => svc.createView(userId, input))
export const updateViewAction = action(updateViewSchema, (input, { userId }) => svc.updateView(userId, input))
export const deleteViewAction = action(deleteViewSchema, (input, { userId }) => svc.deleteView(userId, input))
export const restoreViewBatchAction = action(dbBatchSchema, (input, { userId }) => svc.restoreViewBatch(userId, input))

/**
 * Inputs of the database actions (NOTE-17). Shapes only: whether a value fits the column's current type / options is
 * the service's job (domain normalizeCellInput). Messages are Thai, like the rest of the notes server.
 */
import { z } from 'zod'
import { duplicateOptionIndexes } from '@/domain/note-db/cells'
import { DB_LIMITS as L } from '@/domain/note-db/limits'
import { DB_COLUMN_TYPES, DB_VIEW_TYPES, LIVE_FIELDS, OPTION_COLORS, type FilterOp } from '@/domain/note-db/types'

export const DB_MSG = {
  text: `ข้อความยาวเกิน ${L.text.toLocaleString()} ตัวอักษร`,
  name: `ชื่อยาวเกิน ${L.name} ตัวอักษร`,
  emptyName: 'กรุณาตั้งชื่อ',
  title: (max: number) => `ชื่อยาวเกิน ${max} ตัวอักษร`,
  multi: `เลือกได้สูงสุด ${L.multi} ตัวเลือกต่อช่อง`,
  columns: `มีคอลัมน์ได้สูงสุด ${L.columns} คอลัมน์`,
  rows: `มีแถวได้สูงสุด ${L.rows} แถว`,
  views: `มีมุมมองได้สูงสุด ${L.views} มุมมอง`,
  options: `มีตัวเลือกได้สูงสุด ${L.optionsPerColumn} ตัวเลือก`,
  rowsPerAction: `เพิ่มได้ครั้งละไม่เกิน ${L.rowsPerAction} แถว`,
  sorts: `เรียงได้สูงสุด ${L.sorts} เงื่อนไข`,
  filters: `กรองได้สูงสุด ${L.filters} เงื่อนไข`,
  width: `ความกว้างคอลัมน์ต้องอยู่ระหว่าง ${L.widthMin}–${L.widthMax} พิกเซล`,
  decimals: `ทศนิยมได้ 0–${L.decimalsMax} ตำแหน่ง`,
  duplicateOption: 'มีตัวเลือกชื่อนี้อยู่แล้ว',
  badValue: 'ค่าที่กรอกไม่ถูกต้อง',
} as const

export const dbColumnTypeSchema = z.enum(DB_COLUMN_TYPES)
/** Types a user may create / convert to (the TITLE column is fixed; LIVE is created with its own config). */
export const dbUserColumnTypeSchema = dbColumnTypeSchema.exclude(['TITLE'])
export const dbViewTypeSchema = z.enum(DB_VIEW_TYPES)
export const optionColorSchema = z.enum(OPTION_COLORS)

const id = z.string().uuid()

// ── cells ──

/** string (TEXT/URL/NUMBER/DATE/SELECT/INSTRUMENT) · string[] (MULTI_SELECT) · true (CHECKBOX) · { start, end }. */
export const cellValueSchema = z.union([
  z.string().max(L.text, { error: DB_MSG.text }),
  z.array(z.string().min(1).max(L.idMax)).max(L.multi, { error: DB_MSG.multi }),
  z.literal(true),
  z.object({ start: z.string().max(10), end: z.string().max(10) }).strict(),
])
/** updateRow `cells`: only sent keys change; `null` clears. */
export const cellsPatchSchema = z
  .record(id, cellValueSchema.nullable())
  .refine((r) => Object.keys(r).length <= L.columns, { error: DB_MSG.columns })
/** createRows `cells` (no null: absent = empty). */
export const cellsInputSchema = z
  .record(id, cellValueSchema)
  .refine((r) => Object.keys(r).length <= L.columns, { error: DB_MSG.columns })

// ── names / titles ──

const nameSchema = z.string().trim().min(1, { error: DB_MSG.emptyName }).max(L.name, { error: DB_MSG.name })
export const dbTitleSchema = z.string().trim().max(L.dbTitle, { error: DB_MSG.title(L.dbTitle) })
export const rowTitleSchema = z.string().trim().max(L.rowTitle, { error: DB_MSG.title(L.rowTitle) })

// ── column config ──

export const selectOptionInputSchema = z
  .object({
    /** Optional on input: the server assigns ids to new options. */
    id: id.optional(),
    name: nameSchema,
    color: optionColorSchema,
  })
  .strict()
export const selectConfigSchema = z
  .object({
    options: z
      .array(selectOptionInputSchema)
      .max(L.optionsPerColumn, { error: DB_MSG.options })
      .refine((options) => duplicateOptionIndexes(options).length === 0, { error: DB_MSG.duplicateOption }),
  })
  .strict()
export const numberConfigSchema = z
  .object({
    decimals: z.number().int().min(0, { error: DB_MSG.decimals }).max(L.decimalsMax, { error: DB_MSG.decimals }).nullable(),
    thousands: z.boolean(),
  })
  .strict()
export const liveConfigSchema = z.object({ sourceColumnId: id, field: z.enum(LIVE_FIELDS) }).strict()
export const emptyConfigSchema = z.object({}).strict()
/** Which branch applies is checked against the column type by the service. */
export const columnConfigSchema = z.union([selectConfigSchema, numberConfigSchema, liveConfigSchema, emptyConfigSchema])

// ── view config ──

export const FILTER_OPS = [
  'contains',
  'notContains',
  'equals',
  'isEmpty',
  'isNotEmpty',
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'isAnyOf',
  'isNoneOf',
  'hasAnyOf',
  'hasAllOf',
  'hasNoneOf',
  'is',
  'before',
  'after',
  'onOrAfter',
  'onOrBefore',
  'within',
  'checked',
  'unchecked',
] as const satisfies readonly FilterOp[]

/** The value shape each operator takes (an absent value = an incomplete filter, skipped by the domain). */
export type FilterValueKind = 'none' | 'string' | 'ids' | 'date' | 'dateRange'
export const FILTER_VALUE_KIND: Readonly<Record<FilterOp, FilterValueKind>> = {
  contains: 'string',
  notContains: 'string',
  equals: 'string',
  isEmpty: 'none',
  isNotEmpty: 'none',
  eq: 'string',
  neq: 'string',
  gt: 'string',
  gte: 'string',
  lt: 'string',
  lte: 'string',
  isAnyOf: 'ids',
  isNoneOf: 'ids',
  hasAnyOf: 'ids',
  hasAllOf: 'ids',
  hasNoneOf: 'ids',
  is: 'date',
  before: 'date',
  after: 'date',
  onOrAfter: 'date',
  onOrBefore: 'date',
  within: 'dateRange',
  checked: 'none',
  unchecked: 'none',
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
export const dateRefSchema = z.union([
  z.object({ kind: z.literal('date'), date: isoDate }).strict(),
  z.object({ kind: z.literal('today') }).strict(),
])
export const dateRangeRefSchema = z.object({ kind: z.literal('range'), start: isoDate, end: isoDate }).strict()
const filterStringSchema = z.string().max(L.text, { error: DB_MSG.text })
const filterIdsSchema = z.array(z.string().min(1).max(L.idMax)).max(L.filterValues)

export const viewFilterSchema = z
  .object({
    columnId: id,
    op: z.enum(FILTER_OPS),
    value: z.union([filterStringSchema, filterIdsSchema, dateRefSchema, dateRangeRefSchema]).optional(),
  })
  .strict()
  .superRefine((f, ctx) => {
    if (f.value === undefined) return
    const kind = FILTER_VALUE_KIND[f.op]
    const ok =
      kind === 'string'
        ? typeof f.value === 'string'
        : kind === 'ids'
          ? Array.isArray(f.value)
          : kind === 'date'
            ? typeof f.value === 'object' && !Array.isArray(f.value) && f.value.kind !== 'range'
            : kind === 'dateRange'
              ? typeof f.value === 'object' && !Array.isArray(f.value) && f.value.kind === 'range'
              : false
    if (!ok) ctx.addIssue({ code: 'custom', path: ['value'], message: DB_MSG.badValue })
  })
export const viewSortSchema = z.object({ columnId: id, dir: z.enum(['ASC', 'DESC']) }).strict()

const widthSchema = z.number().int().min(L.widthMin, { error: DB_MSG.width }).max(L.widthMax, { error: DB_MSG.width })
const columnIdListSchema = z.array(id).max(L.columns, { error: DB_MSG.columns })

export const viewConfigSchema = z
  .object({
    hiddenColumnIds: columnIdListSchema.optional(),
    columnWidths: z
      .record(id, widthSchema)
      .refine((r) => Object.keys(r).length <= L.columns, { error: DB_MSG.columns })
      .optional(),
    sorts: z.array(viewSortSchema).max(L.sorts, { error: DB_MSG.sorts }).optional(),
    filters: z.array(viewFilterSchema).max(L.filters, { error: DB_MSG.filters }).optional(),
    groupByColumnId: id.optional(),
    hideEmptyGroups: z.boolean().optional(),
    dateColumnId: id.optional(),
    cardColumnIds: columnIdListSchema.optional(),
  })
  .strict()

// ── common pieces ──

const baseVersion = z.number().int().positive()
/** `null` = first, omitted = last. */
const afterId = id.nullable().optional()
export const dbBatchSchema = z.object({ batch: id })

// ── actions ──

export const createDatabaseSchema = z.object({ pageId: id, view: dbViewTypeSchema })
export const copyDatabaseSchema = z.object({ sourceDatabaseId: id, targetPageId: id })
/** `duplicate` = another block of the same database is already in the page. */
export const pasteDatabaseSchema = z.object({ sourceDatabaseId: id, targetPageId: id, duplicate: z.boolean() })
export const renameDatabaseSchema = z.object({ databaseId: id, baseVersion, title: dbTitleSchema })

export const newRowSchema = z.object({
  title: rowTitleSchema.optional(),
  cells: cellsInputSchema.optional(),
  afterRowId: afterId,
})
export const createRowsSchema = z.object({
  databaseId: id,
  rows: z.array(newRowSchema).min(1).max(L.rowsPerAction, { error: DB_MSG.rowsPerAction }),
})
export const updateRowSchema = z.object({
  rowId: id,
  baseVersion,
  title: rowTitleSchema.optional(),
  cells: cellsPatchSchema.optional(),
  move: z.object({ afterRowId: afterId }).optional(),
  /** The sent fields as the client saw them before the edit (rebase on a stale version). */
  expect: z.object({ title: z.string().max(L.rowTitle).optional(), cells: cellsPatchSchema.optional() }).optional(),
})
export const duplicateRowSchema = z.object({ rowId: id })
export const deleteRowsSchema = z.object({
  rowIds: z.array(id).min(1).max(L.rowIdsPerAction, { error: DB_MSG.rows }),
})

export const createColumnSchema = z.object({
  databaseId: id,
  type: dbUserColumnTypeSchema,
  name: nameSchema.optional(),
  /** LIVE columns: which instrument column and which value. */
  config: liveConfigSchema.optional(),
  afterColumnId: afterId,
})
export const updateColumnSchema = z.object({
  columnId: id,
  baseVersion,
  name: nameSchema.optional(),
  config: columnConfigSchema.optional(),
  afterColumnId: afterId,
})
export const duplicateColumnSchema = z.object({ columnId: id })
export const changeColumnTypeSchema = z.object({ columnId: id, baseVersion, type: dbUserColumnTypeSchema })
/** The server re-validates every value against `previous.type` / `previous.config`. */
export const revertColumnTypeSchema = z.object({
  columnId: id,
  previous: z.object({
    type: dbColumnTypeSchema,
    config: columnConfigSchema,
    columnVersion: z.number().int().positive(),
    values: z.record(id, cellValueSchema),
  }),
})
export const deleteColumnSchema = z.object({ columnId: id })

export const createViewSchema = z.object({
  databaseId: id,
  type: dbViewTypeSchema,
  name: nameSchema.optional(),
  copyFromViewId: id.optional(),
})
export const updateViewSchema = z.object({
  viewId: id,
  baseVersion,
  name: nameSchema.optional(),
  config: viewConfigSchema.optional(),
  afterViewId: afterId,
})
export const deleteViewSchema = z.object({ viewId: id })
export const ensureRowBodySchema = z.object({ rowId: id })

export type CreateDatabaseInput = z.output<typeof createDatabaseSchema>
export type CopyDatabaseInput = z.output<typeof copyDatabaseSchema>
export type PasteDatabaseInput = z.output<typeof pasteDatabaseSchema>
export type RenameDatabaseInput = z.output<typeof renameDatabaseSchema>
export type CreateRowsInput = z.output<typeof createRowsSchema>
export type UpdateRowInput = z.output<typeof updateRowSchema>
export type DeleteRowsInput = z.output<typeof deleteRowsSchema>
export type CreateColumnInput = z.output<typeof createColumnSchema>
export type UpdateColumnInput = z.output<typeof updateColumnSchema>
export type ChangeColumnTypeInput = z.output<typeof changeColumnTypeSchema>
export type RevertColumnTypeInput = z.output<typeof revertColumnTypeSchema>
export type CreateViewInput = z.output<typeof createViewSchema>
export type UpdateViewInput = z.output<typeof updateViewSchema>
export type ColumnConfigInput = z.output<typeof columnConfigSchema>
export type ViewConfigInput = z.output<typeof viewConfigSchema>

// NOTE-17 databases inside note pages — services against a real Postgres.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { db } from '@/db'
import { noteDatabases, notePages } from '@/db/schema'
import { AppError } from '@/server/errors'
import { addTx, makeInstrument, makePortfolio, setPrice } from '../../../../tests/helpers/factories'
import { useTestDb } from '../../../../tests/helpers/db'
import { copyDatabase, pasteDatabase } from '../databases/copy'
import { ensureRowBody } from '../databases/row-pages'
import * as svc from '../databases/service'
import { getNotePageMarkdown } from '../index'
import {
  createPage,
  duplicatePage,
  getPageView,
  listRecent,
  listTrash,
  listTree,
  movePage,
  restoreBatch,
  saveContent,
  searchHits,
  softDelete,
} from '../pages'

const t = useTestDb()

const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p
    return 'OK'
  } catch (err) {
    return err instanceof AppError ? err.code : `THROWN:${String(err)}`
  }
}

const dbBlock = (databaseId: string) => ({ type: 'database', props: { databaseId } })

/** A page holding one new database (its block saved into the content, like the editor does). */
async function pageWithDb(userId: string, view: 'TABLE' | 'KANBAN' | 'CALENDAR' = 'TABLE', title = 'หน้าทดสอบ') {
  const page = await createPage(userId, { title })
  const res = await svc.createDatabase(userId, { pageId: page.id, view })
  const saved = await saveContent(userId, page.id, page.version, [dbBlock(res.databaseId)])
  return { page: { ...page, version: saved.version }, db: res.database, databaseId: res.databaseId }
}

const col = <C extends { type: string }>(d: { columns: C[] }, type: string): C => d.columns.find((c) => c.type === type)!

describe('databases — create and read', () => {
  it('NOTE-17: a new database has ชื่อ / สถานะ / วันที่, one view and three empty rows', async () => {
    const u = await t.user()
    const { db: d, page } = await pageWithDb(u)
    expect(d.pageId).toBe(page.id)
    expect(d.columns.map((c) => [c.type, c.name])).toEqual([
      ['TITLE', 'ชื่อ'],
      ['SELECT', 'สถานะ'],
      ['DATE', 'วันที่'],
    ])
    expect(d.views.map((v) => [v.type, v.name])).toEqual([['TABLE', 'ตาราง']])
    expect(d.rows).toHaveLength(3)
    const again = await svc.getDatabase(u, { pageId: page.id, databaseId: d.id })
    expect(again.rows.map((r) => r.id)).toEqual(d.rows.map((r) => r.id))
  })

  it('NOTE-17: a kanban starts grouped by สถานะ, a calendar by วันที่ (and without rows)', async () => {
    const u = await t.user()
    const k = await pageWithDb(u, 'KANBAN')
    expect(k.db.views[0]!.config.groupByColumnId).toBe(col(k.db, 'SELECT').id)
    const c = await pageWithDb(u, 'CALENDAR')
    expect(c.db.views[0]!.config.dateColumnId).toBe(col(c.db, 'DATE').id)
    expect(c.db.rows).toHaveLength(0)
  })

  it("NOTE-17: another owner's database, a wrong page or a trashed page → NOT_FOUND", async () => {
    const u = await t.user()
    const other = await t.user()
    const { db: d, page } = await pageWithDb(u)
    expect(await code(svc.getDatabase(other, { pageId: page.id, databaseId: d.id }))).toBe('NOT_FOUND')
    const elsewhere = await createPage(u, { title: 'อื่น' })
    expect(await code(svc.getDatabase(u, { pageId: elsewhere.id, databaseId: d.id }))).toBe('NOT_FOUND')
    expect(await code(svc.createRows(other, { databaseId: d.id, rows: [{}] }))).toBe('NOT_FOUND')
    await softDelete(u, page.id)
    expect(await code(svc.getDatabase(u, { pageId: page.id, databaseId: d.id }))).toBe('NOT_FOUND')
  })
})

describe('databases — rows', () => {
  it('NOTE-17: rows are created in place, cells validated against the column type', async () => {
    const u = await t.user()
    const { db: d } = await pageWithDb(u)
    const status = col(d, 'SELECT') as (typeof d.columns)[number]
    const doing = (status.config as { options: { id: string }[] }).options[1]!.id
    const first = d.rows[0]!
    const { rows } = await svc.createRows(u, {
      databaseId: d.id,
      rows: [
        { title: 'แถว A', cells: { [status.id]: doing }, afterRowId: first.id },
        { title: 'แถว B', afterRowId: first.id },
      ],
    })
    const after = await svc.getDatabase(u, { pageId: d.pageId, databaseId: d.id })
    expect(after.rows.map((r) => r.title)).toEqual(['', 'แถว A', 'แถว B', '', ''])
    expect(rows[0]!.cells[status.id]).toBe(doing)
    expect(await code(svc.createRows(u, { databaseId: d.id, rows: [{ cells: { [status.id]: 'not-an-option' } }] }))).toBe('VALIDATION')
    expect(await code(svc.createRows(u, { databaseId: d.id, rows: [{ cells: { [col(d, 'DATE').id]: '2026-02-31' } }] }))).toBe('VALIDATION')
  })

  it('NOTE-17: updateRow merges cells, checks the version and rebases when the sent cells are unchanged', async () => {
    const u = await t.user()
    const { db: d } = await pageWithDb(u)
    const date = col(d, 'DATE').id
    const row = d.rows[0]!
    const a = await svc.updateRow(u, { rowId: row.id, baseVersion: row.version, title: 'ซื้อ PTT', cells: { [date]: '2026-12-01' } })
    expect(a.row).toMatchObject({ title: 'ซื้อ PTT', cells: { [date]: '2026-12-01' }, version: row.version + 1 })
    // stale version without expect → conflict carrying the current row
    const err = await svc.updateRow(u, { rowId: row.id, baseVersion: row.version, title: 'x' }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AppError)
    expect((err as AppError).code).toBe('VERSION_CONFLICT')
    expect((err as AppError).details).toMatchObject({ target: 'row', current: { id: row.id, title: 'ซื้อ PTT' } })
    // stale version but the sent cell still holds what the sender saw → rebased
    const b = await svc.updateRow(u, {
      rowId: row.id,
      baseVersion: row.version,
      cells: { [date]: { start: '2026-12-01', end: '2026-12-05' } },
      expect: { cells: { [date]: '2026-12-01' } },
    })
    expect(b.row.cells[date]).toEqual({ start: '2026-12-01', end: '2026-12-05' })
    // null clears
    const c = await svc.updateRow(u, { rowId: row.id, baseVersion: b.row.version, cells: { [date]: null } })
    expect(c.row.cells[date]).toBeUndefined()
  })

  it('NOTE-17: delete is a batch that restore brings back; duplicate copies title + cells below', async () => {
    const u = await t.user()
    const { db: d } = await pageWithDb(u)
    const [r1, r2] = d.rows
    await svc.updateRow(u, { rowId: r1!.id, baseVersion: r1!.version, title: 'ต้นฉบับ' })
    const dup = await svc.duplicateRow(u, { rowId: r1!.id })
    let now = await svc.getDatabase(u, { pageId: d.pageId, databaseId: d.id })
    expect(now.rows.map((r) => r.title)).toEqual(['ต้นฉบับ', 'ต้นฉบับ', '', ''])
    expect(now.rows[1]!.id).toBe(dup.rows[0]!.id)
    const { batch } = await svc.deleteRows(u, { rowIds: [r1!.id, r2!.id] })
    now = await svc.getDatabase(u, { pageId: d.pageId, databaseId: d.id })
    expect(now.rows).toHaveLength(2)
    const restored = await svc.restoreRowBatch(u, { batch })
    expect(restored.rows.map((r) => r.id).sort()).toEqual([r1!.id, r2!.id].sort())
    expect((await svc.getDatabase(u, { pageId: d.pageId, databaseId: d.id })).rows).toHaveLength(4)
    expect(await code(svc.deleteRows(u, { rowIds: [r1!.id, '00000000-0000-4000-8000-000000000000'] }))).toBe('NOT_FOUND')
  })

  it('NOTE-17: moving a row puts it right after the anchor (null = first)', async () => {
    const u = await t.user()
    const { db: d } = await pageWithDb(u)
    const [a, b, c] = d.rows
    await svc.updateRow(u, { rowId: c!.id, baseVersion: c!.version, move: { afterRowId: null } })
    await svc.updateRow(u, { rowId: a!.id, baseVersion: a!.version, move: { afterRowId: b!.id } })
    const ids = (await svc.getDatabase(u, { pageId: d.pageId, databaseId: d.id })).rows.map((r) => r.id)
    expect(ids).toEqual([c!.id, b!.id, a!.id])
  })
})

describe('databases — columns and views', () => {
  it('NOTE-17: new columns get a free default name; TITLE cannot be deleted or converted', async () => {
    const u = await t.user()
    const { db: d } = await pageWithDb(u)
    const a = await svc.createColumn(u, { databaseId: d.id, type: 'TEXT' })
    const b = await svc.createColumn(u, { databaseId: d.id, type: 'TEXT' })
    expect([a.column.name, b.column.name]).toEqual(['ข้อความ', 'ข้อความ 2'])
    const title = col(d, 'TITLE')
    expect(await code(svc.deleteColumn(u, { columnId: title.id }))).toBe('VALIDATION')
    expect(await code(svc.changeColumnType(u, { columnId: title.id, baseVersion: 1, type: 'TEXT' }))).toBe('VALIDATION')
  })

  it('NOTE-17: a type change converts every row and can be reverted', async () => {
    const u = await t.user()
    const { db: d } = await pageWithDb(u)
    const text = (await svc.createColumn(u, { databaseId: d.id, type: 'TEXT' })).column
    const [r1, r2] = d.rows
    await svc.updateRow(u, { rowId: r1!.id, baseVersion: r1!.version, cells: { [text.id]: '1,250.50' } })
    await svc.updateRow(u, { rowId: r2!.id, baseVersion: r2!.version, cells: { [text.id]: 'abc' } })
    const changed = await svc.changeColumnType(u, { columnId: text.id, baseVersion: text.version, type: 'NUMBER' })
    expect(changed.column.type).toBe('NUMBER')
    const now = await svc.getDatabase(u, { pageId: d.pageId, databaseId: d.id })
    expect(now.rows.find((r) => r.id === r1!.id)!.cells[text.id]).toBe('1250.5')
    expect(now.rows.find((r) => r.id === r2!.id)!.cells[text.id]).toBeUndefined()
    const reverted = await svc.revertColumnType(u, { columnId: text.id, previous: changed.previous })
    expect(reverted.column.type).toBe('TEXT')
    const back = await svc.getDatabase(u, { pageId: d.pageId, databaseId: d.id })
    expect(back.rows.find((r) => r.id === r2!.id)!.cells[text.id]).toBe('abc')
  })

  it('NOTE-17: deleting a column keeps its values for undo; duplicate copies the values', async () => {
    const u = await t.user()
    const { db: d } = await pageWithDb(u)
    const date = col(d, 'DATE')
    const r = d.rows[0]!
    await svc.updateRow(u, { rowId: r.id, baseVersion: r.version, cells: { [date.id]: '2026-12-08' } })
    const copy = await svc.duplicateColumn(u, { columnId: date.id })
    expect(copy.column.name).toBe('วันที่ (สำเนา)')
    let now = await svc.getDatabase(u, { pageId: d.pageId, databaseId: d.id })
    expect(now.rows[0]!.cells[copy.column.id]).toBe('2026-12-08')
    const { batch } = await svc.deleteColumn(u, { columnId: date.id })
    now = await svc.getDatabase(u, { pageId: d.pageId, databaseId: d.id })
    expect(now.columns.some((c) => c.id === date.id)).toBe(false)
    expect(await code(svc.updateRow(u, { rowId: r.id, baseVersion: now.rows[0]!.version, cells: { [date.id]: '2026-12-09' } }))).toBe('VALIDATION')
    await svc.restoreColumnBatch(u, { batch })
    now = await svc.getDatabase(u, { pageId: d.pageId, databaseId: d.id })
    expect(now.rows[0]!.cells[date.id]).toBe('2026-12-08')
  })

  it('NOTE-17: a kanban view on a database without a select column creates สถานะ; the last view cannot go', async () => {
    const u = await t.user()
    const { db: d } = await pageWithDb(u)
    await svc.deleteColumn(u, { columnId: col(d, 'SELECT').id })
    const k = await svc.createView(u, { databaseId: d.id, type: 'KANBAN' })
    expect(k.createdColumn).toMatchObject({ type: 'SELECT', name: 'สถานะ' })
    expect(k.view).toMatchObject({ name: 'บอร์ด', config: { groupByColumnId: k.createdColumn!.id } })
    const t1 = d.views[0]!
    const del = await svc.deleteView(u, { viewId: t1.id })
    expect(await code(svc.deleteView(u, { viewId: k.view.id }))).toBe('VALIDATION')
    await svc.restoreViewBatch(u, { batch: del.batch })
    const upd = await svc.updateView(u, { viewId: t1.id, baseVersion: t1.version, config: { sorts: [{ columnId: col(d, 'TITLE').id, dir: 'DESC' }] } })
    expect(upd.view.config.sorts).toHaveLength(1)
    expect(await code(svc.updateView(u, { viewId: t1.id, baseVersion: upd.view.version, config: { dateColumnId: '00000000-0000-4000-8000-000000000000' } }))).toBe('VALIDATION')
  })
})

describe('databases — instruments and live values', () => {
  it('NOTE-17: INSTRUMENT cells must name a real instrument; LIVE columns show price and holdings', async () => {
    const u = await t.user()
    const { db: d } = await pageWithDb(u)
    const ins = await makeInstrument({ symbol: 'PTTX' })
    const pf = await makePortfolio(u)
    await addTx(u, pf.id, 'BUY', '2026-01-05', { instrumentId: ins.id, quantity: 100, price: 30, amount: 3000 })
    await setPrice(ins.id, '2026-12-04', 32)
    await setPrice(ins.id, '2026-12-05', 33)
    const instrument = (await svc.createColumn(u, { databaseId: d.id, type: 'INSTRUMENT' })).column
    expect(instrument.name).toBe('หุ้น/กองทุน')
    expect(await code(svc.createColumn(u, { databaseId: d.id, type: 'LIVE', config: { sourceColumnId: col(d, 'DATE').id, field: 'price' } }))).toBe('VALIDATION')
    const price = (await svc.createColumn(u, { databaseId: d.id, type: 'LIVE', config: { sourceColumnId: instrument.id, field: 'price' } })).column
    const value = (await svc.createColumn(u, { databaseId: d.id, type: 'LIVE', config: { sourceColumnId: instrument.id, field: 'valueThb' } })).column
    expect([price.name, value.name]).toEqual(['ราคาล่าสุด', 'มูลค่า (บาท)'])
    const r = d.rows[0]!
    expect(await code(svc.updateRow(u, { rowId: r.id, baseVersion: r.version, cells: { [instrument.id]: '00000000-0000-4000-8000-000000000000' } }))).toBe('VALIDATION')
    expect(await code(svc.updateRow(u, { rowId: r.id, baseVersion: r.version, cells: { [price.id]: '1' } }))).toBe('VALIDATION')
    await svc.updateRow(u, { rowId: r.id, baseVersion: r.version, cells: { [instrument.id]: ins.id } })
    const now = await svc.getDatabase(u, { pageId: d.pageId, databaseId: d.id })
    expect(now.instruments[ins.id]).toMatchObject({ symbol: 'PTTX' })
    expect(now.live[ins.id]).toMatchObject({ price: '33', quantity: '100', valueThb: '3300', unrealizedThb: '300', unrealizedPct: '10', dayChangePct: '3.13' })
    expect(now.priceAsOf).toBe('2026-12-05')
  })

  it('NOTE-17: converting a text column of symbols to INSTRUMENT matches them', async () => {
    const u = await t.user()
    const { db: d } = await pageWithDb(u)
    const ins = await makeInstrument({ symbol: 'ZZQQ' })
    const text = (await svc.createColumn(u, { databaseId: d.id, type: 'TEXT' })).column
    const r = d.rows[0]!
    await svc.updateRow(u, { rowId: r.id, baseVersion: r.version, cells: { [text.id]: 'zzqq' } })
    await svc.changeColumnType(u, { columnId: text.id, baseVersion: text.version, type: 'INSTRUMENT' })
    const now = await svc.getDatabase(u, { pageId: d.pageId, databaseId: d.id })
    expect(now.rows[0]!.cells[text.id]).toBe(ins.id)
  })
})

describe('databases — page integration', () => {
  it('NOTE-17: removing the block detaches the database; bringing it back re-attaches it', async () => {
    const u = await t.user()
    const { page, databaseId } = await pageWithDb(u)
    const s1 = await saveContent(u, page.id, page.version, [{ type: 'paragraph', content: 'ไม่มีตารางแล้ว' }])
    const [gone] = await db.select().from(noteDatabases).where(eq(noteDatabases.id, databaseId))
    expect(gone!.detachedAt).not.toBeNull()
    await saveContent(u, page.id, s1.version, [dbBlock(databaseId)])
    const [back] = await db.select().from(noteDatabases).where(eq(noteDatabases.id, databaseId))
    expect(back!.detachedAt).toBeNull()
  })

  it('NOTE-17: a row body is a hidden note page — created once, kept out of the tree / recent, titled like the row', async () => {
    const u = await t.user()
    const { page, db: d } = await pageWithDb(u, 'TABLE', 'วอตช์ลิสต์')
    const row = d.rows[0]!
    const a = await ensureRowBody(u, row.id)
    const b = await ensureRowBody(u, row.id)
    expect(b.pageId).toBe(a.pageId)
    await svc.updateRow(u, { rowId: row.id, baseVersion: row.version, title: 'ไอเดีย NVDA' })
    const view = await getPageView(u, a.pageId)
    expect(view.page.title).toBe('ไอเดีย NVDA')
    expect(view.dbRow).toMatchObject({ rowId: row.id, databaseId: d.id, hostPageId: page.id, hostTitle: 'วอตช์ลิสต์', gone: false })
    expect(view.breadcrumb.map((c) => c.id)).toEqual([page.id])
    expect((await listTree(u)).map((n) => n.id)).toEqual([page.id])
    expect((await listRecent(u)).map((r) => r.id)).not.toContain(a.pageId)
    expect((await getPageView(u, page.id)).children).toEqual([])
    // a body can't be moved, deleted on its own, or hold a sub-page / another database
    expect(await code(movePage(u, { pageId: a.pageId, parentId: null, afterId: null }))).toBe('VALIDATION')
    expect(await code(softDelete(u, a.pageId))).toBe('VALIDATION')
    expect(await code(createPage(u, { parentId: a.pageId, title: 'ย่อย' }))).toBe('VALIDATION')
    expect(await code(svc.createDatabase(u, { pageId: a.pageId, view: 'TABLE' }))).toBe('VALIDATION')
  })

  it('NOTE-17: search finds a live row body (not one of a deleted row)', async () => {
    const u = await t.user()
    const { db: d } = await pageWithDb(u)
    const row = d.rows[0]!
    const body = await ensureRowBody(u, row.id)
    const [p] = await db.select().from(notePages).where(eq(notePages.id, body.pageId))
    await saveContent(u, body.pageId, p!.version, [{ type: 'paragraph', content: 'เหตุผลการซื้อ อัลฟ่าคิว' }])
    expect((await searchHits(u, 'อัลฟ่าคิว', { includeRowBodies: true })).map((h) => h.id)).toEqual([body.pageId])
    expect(await searchHits(u, 'อัลฟ่าคิว')).toEqual([])
    await svc.deleteRows(u, { rowIds: [row.id] })
    expect(await searchHits(u, 'อัลฟ่าคิว', { includeRowBodies: true })).toEqual([])
  })

  it('NOTE-17: trashing the host page takes its row bodies along; restore brings everything back', async () => {
    const u = await t.user()
    const { page, db: d } = await pageWithDb(u)
    const body = await ensureRowBody(u, d.rows[0]!.id)
    const del = await softDelete(u, page.id)
    const trash = await listTrash(u)
    expect(trash).toHaveLength(1)
    expect(trash[0]).toMatchObject({ id: page.id, children: 0 })
    await restoreBatch(u, del.batch)
    expect((await getPageView(u, body.pageId)).page.deletedAt).toBeNull()
    expect((await svc.getDatabase(u, { pageId: page.id, databaseId: d.id })).rows).toHaveLength(3)
  })

  it('NOTE-17: duplicating a page deep-copies its databases and row bodies', async () => {
    const u = await t.user()
    const { page, db: d } = await pageWithDb(u, 'TABLE', 'ต้นฉบับ')
    const row = d.rows[0]!
    await svc.updateRow(u, { rowId: row.id, baseVersion: row.version, title: 'แถวหนึ่ง', cells: { [col(d, 'DATE').id]: '2026-12-08' } })
    const body = await ensureRowBody(u, row.id)
    const [bp] = await db.select().from(notePages).where(eq(notePages.id, body.pageId))
    await saveContent(u, body.pageId, bp!.version, [{ type: 'paragraph', content: 'บันทึกในแถว' }])
    const copy = await duplicatePage(u, page.id, (t) => `${t} (สำเนา)`)
    expect(copy.count).toBe(1)
    const view = await getPageView(u, copy.id)
    const newDbId = (view.page.content[0] as { props: { databaseId: string } }).props.databaseId
    expect(newDbId).not.toBe(d.id)
    const cd = await svc.getDatabase(u, { pageId: copy.id, databaseId: newDbId })
    expect(cd.rows.map((r) => r.title)).toEqual(['แถวหนึ่ง', '', ''])
    expect(cd.rows[0]!.cells[col(cd, 'DATE').id]).toBe('2026-12-08')
    expect(cd.rows[0]!.hasBody).toBe(true)
    expect(cd.views[0]!.config).toEqual({})
    const copiedBody = await ensureRowBody(u, cd.rows[0]!.id)
    expect(copiedBody.pageId).not.toBe(body.pageId)
    expect((await getPageView(u, copiedBody.pageId)).dbRow?.hostPageId).toBe(copy.id)
  })

  it('NOTE-17: pasting a database onto another page copies it with its bodies', async () => {
    const u = await t.user()
    const { db: d } = await pageWithDb(u)
    await ensureRowBody(u, d.rows[0]!.id)
    const target = await createPage(u, { title: 'ปลายทาง' })
    const { databaseId } = await copyDatabase(u, { sourceDatabaseId: d.id, targetPageId: target.id })
    const cd = await svc.getDatabase(u, { pageId: target.id, databaseId })
    expect(cd.rows).toHaveLength(3)
    const body = await ensureRowBody(u, cd.rows[0]!.id)
    expect((await getPageView(u, body.pageId)).dbRow?.hostPageId).toBe(target.id)
  })

  it('NOTE-17: the page as Markdown shows the database as a table (first view, display values)', async () => {
    const u = await t.user()
    const { page, db: d } = await pageWithDb(u)
    await svc.renameDatabase(u, { databaseId: d.id, baseVersion: d.version, title: 'แผนซื้อ' })
    const status = col(d, 'SELECT')
    const done = (status.config as { options: { id: string; name: string }[] }).options[2]!
    const r = d.rows[0]!
    await svc.updateRow(u, { rowId: r.id, baseVersion: r.version, title: 'ซื้อ | VOO', cells: { [status.id]: done.id } })
    const md = (await getNotePageMarkdown(u, page.id)).markdown
    expect(md).toContain('**แผนซื้อ**')
    expect(md).toContain('| ชื่อ | สถานะ | วันที่ |')
    expect(md).toContain(`| ซื้อ \\| VOO | ${done.name} |  |`)
  })

  it('NOTE-17: a pasted block keeps its database on the same page (cut + paste, undo) and copies it otherwise', async () => {
    const u = await t.user()
    const { page, db: d } = await pageWithDb(u)
    expect((await pasteDatabase(u, { sourceDatabaseId: d.id, targetPageId: page.id, duplicate: false })).databaseId).toBe(d.id)
    const second = await pasteDatabase(u, { sourceDatabaseId: d.id, targetPageId: page.id, duplicate: true })
    expect(second.databaseId).not.toBe(d.id)
    const other = await createPage(u, { title: 'อีกหน้า' })
    const moved = await pasteDatabase(u, { sourceDatabaseId: d.id, targetPageId: other.id, duplicate: false })
    expect(moved.databaseId).not.toBe(d.id)
    expect((await svc.getDatabase(u, { pageId: other.id, databaseId: moved.databaseId })).rows).toHaveLength(3)
    // no database inside a row body
    const body = await ensureRowBody(u, d.rows[0]!.id)
    expect(await code(pasteDatabase(u, { sourceDatabaseId: d.id, targetPageId: body.pageId, duplicate: false }))).toBe('VALIDATION')
  })
})

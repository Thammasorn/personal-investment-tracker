// NOTE module — contract functions (@/server/notes) and services against a real Postgres.
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/db'
import { files, noteLinks, notePages } from '@/db/schema'
import { AppError } from '@/server/errors'
import { makeInstrument, makePortfolio } from '../../../../tests/helpers/factories'
import { useTestDb } from '../../../../tests/helpers/db'
import { classifyUpload, openDownload, removeStored, storeUpload } from '../files'
import {
  addIdeaCard,
  appendMarkdownToPage,
  createNotePage,
  ensureSystemFolder,
  getNotePageMarkdown,
  linkNoteToEntity,
  listNotesForEntity,
  searchNotes,
} from '../index'
import {
  addLink,
  applyTemplate,
  createPage,
  duplicatePage,
  fixGeneratedTitleEra,
  getPageRow,
  getPageView,
  listIdeas,
  listLinks,
  listRecent,
  listTrash,
  listTree,
  lookup,
  movePage,
  purgeBatch,
  removeLink,
  resolveRefs,
  restoreBatch,
  saveContent,
  searchHits,
  setFolder,
  softDelete,
  updateMeta,
} from '../pages'

const t = useTestDb()
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'))

const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p
    return 'OK'
  } catch (err) {
    return err instanceof AppError ? err.code : `THROWN:${String(err)}`
  }
}
const titles = async (userId: string) => (await listTree(userId)).map((n) => `${'·'.repeat(n.depth)}${n.title}`)

let uploadDir = ''
beforeAll(async () => {
  uploadDir = await mkdtemp(path.join(tmpdir(), 'pt-notes-'))
  process.env.UPLOAD_DIR = uploadDir
})
afterAll(async () => {
  await rm(uploadDir, { recursive: true, force: true })
})

describe('createNotePage', () => {
  it('NOTE-09 / AI-11: creates a page from Markdown with type, parent and links; the body becomes blocks + search text', async () => {
    const u = await t.user()
    const nvda = await makeInstrument({ symbol: 'NVDA', market: 'US', currency: 'USD', name: 'NVIDIA Corporation' })
    const folder = await ensureSystemFolder(u, 'AI_ROOT', { title: 'งานวิจัยจาก Claude', icon: '🤖' })
    const { id } = await createNotePage(u, {
      parentId: folder,
      type: 'AI_RESEARCH',
      title: 'NVDA deep dive',
      markdown: '# NVDA deep dive\n\n## สรุป\n\nรายได้ **data center** โตแรง\n\n- ความเสี่ยง: ส่งออกจีน\n\n| ตัวชี้วัด | ค่า |\n| --- | --- |\n| P/E | 45 |',
      links: [{ entityType: 'INSTRUMENT', entityId: nvda.id }],
      lastEditedBy: 'AI',
    })
    const row = await getPageRow(u, id)
    expect(row.type).toBe('AI_RESEARCH')
    expect(row.parentId).toBe(folder)
    expect(row.depth).toBe(1)
    expect(row.icon).toBe('🤖')
    expect(row.lastEditedBy).toBe('AI')
    expect(row.version).toBe(1)
    expect((row.content as { type: string }[]).map((b) => b.type)).toEqual(['heading', 'paragraph', 'bulletListItem', 'table']) // the H1 that repeats the title is dropped
    expect(row.contentText).toBe('สรุป รายได้ data center โตแรง ความเสี่ยง: ส่งออกจีน ตัวชี้วัด ค่า P/E 45')
    expect(await listLinks(u, id)).toMatchObject([{ entityType: 'INSTRUMENT', label: 'NVDA', sublabel: 'NVIDIA Corporation' }])
  })

  it('NOTE-04: templateKey applies the Thai template; IDEA pages enter the pipeline as NEW', async () => {
    const u = await t.user()
    const { id } = await createNotePage(u, { title: 'ไอเดีย: หุ้นโรงไฟฟ้า', type: 'IDEA', templateKey: 'IDEA', props: { conviction: 9, symbols: [' gulf ', 'GULF', 'bgrim'] } })
    const row = await getPageRow(u, id)
    expect(row.props).toEqual({ status: 'NEW', conviction: 5, symbols: ['GULF', 'BGRIM'] })
    expect(row.contentText).toContain('สมมติฐาน')
    expect(row.icon).toBe('💡')
    const ideas = await listIdeas(u)
    expect(ideas).toMatchObject([{ id, status: 'NEW', conviction: 5, symbols: ['GULF', 'BGRIM'] }])
  })

  it('BR-N4: the same aiReportId never creates a second page — even after the first went to the trash', async () => {
    const u = await t.user()
    const reportId = '11111111-2222-4333-8444-555555555555'
    const a = await createNotePage(u, { title: 'รายงานสัปดาห์', aiReportId: reportId, markdown: 'หนึ่ง' })
    const b = await createNotePage(u, { title: 'รายงานสัปดาห์ (ซ้ำ)', aiReportId: reportId, markdown: 'สอง' })
    expect(b.id).toBe(a.id)
    await softDelete(u, a.id)
    expect((await createNotePage(u, { title: 'อีกรอบ', aiReportId: reportId })).id).toBe(a.id)
    expect(await db.select().from(notePages).where(eq(notePages.userId, u))).toHaveLength(1)
  })

  it('NOTE-01: nesting stops at 10 levels; an unknown or foreign parent is refused', async () => {
    const u = await t.user()
    const other = await t.user()
    let parentId: string | null = null
    for (let depth = 0; depth <= 9; depth++) parentId = (await createNotePage(u, { title: `ชั้น ${depth}`, parentId })).id
    expect(await code(createNotePage(u, { title: 'ชั้น 10', parentId }))).toBe('VALIDATION')
    expect(await code(createNotePage(other, { title: 'x', parentId }))).toBe('VALIDATION')
    expect((await listTree(u)).at(-1)?.depth).toBe(9)
  })

  it('BR-N2: content over the limits and unknown block types are rejected', async () => {
    const u = await t.user()
    expect(await code(createNotePage(u, { title: 'x', content: [{ type: 'audio' }] }))).toBe('VALIDATION')
    expect(await code(createNotePage(u, { title: 'x', content: Array.from({ length: 5001 }, () => ({ type: 'paragraph' })) }))).toBe('VALIDATION')
    expect(await code(createNotePage(u, { title: 'ก'.repeat(201) }))).toBe('VALIDATION')
  })
})

describe('appendMarkdownToPage / getNotePageMarkdown', () => {
  it('AI-11: appends to the end, bumps the version and round-trips as Markdown with mention labels', async () => {
    const u = await t.user()
    const nvda = await makeInstrument({ symbol: 'NVDA2', market: 'US', currency: 'USD' })
    const pf = await makePortfolio(u, { name: 'หุ้น US' })
    const { id: other } = await createNotePage(u, { title: 'Thesis NVDA' })
    const { id } = await createNotePage(u, {
      title: 'บันทึก',
      markdown: `ถือ @[x](mention:instrument:${nvda.id}) ตาม @[y](mention:page:${other})`,
      links: [{ entityType: 'PORTFOLIO', entityId: pf.id }],
    })
    const r = await appendMarkdownToPage(u, id, '## อัปเดต\n\n- เพิ่มน้ำหนัก', 'AI')
    expect(r.version).toBe(2)
    const md = await getNotePageMarkdown(u, id)
    expect(md.version).toBe(2)
    expect(md.title).toBe('บันทึก')
    expect(md.markdown).toBe(`ถือ @[NVDA2](mention:instrument:${nvda.id}) ตาม @[Thesis NVDA](mention:page:${other})\n\n## อัปเดต\n\n- เพิ่มน้ำหนัก`)
    expect(md.links).toEqual([{ entityType: 'PORTFOLIO', entityId: pf.id }])
    expect(md.excerpt).toContain('@NVDA2') // instrument mentions are searchable by symbol
    expect((await getPageRow(u, id)).lastEditedBy).toBe('AI')
    expect((await appendMarkdownToPage(u, id, '   ')).version).toBe(2) // nothing to append
    expect(await code(appendMarkdownToPage(await t.user(), id, 'x'))).toBe('NOT_FOUND')
  })
})

describe('ensureSystemFolder', () => {
  it('NOTE-08: idempotent per systemKey; nests month folders under the root', async () => {
    const u = await t.user()
    const root = await ensureSystemFolder(u, 'AI_ROOT', { title: 'งานวิจัยจาก Claude', icon: '🤖' })
    const again = await ensureSystemFolder(u, 'AI_ROOT', { title: 'ชื่ออื่น' })
    expect(again).toBe(root)
    const [m1, m2] = await Promise.all([
      ensureSystemFolder(u, 'AI_MONTH:2026-12', { title: '2026-12', parentId: root }),
      ensureSystemFolder(u, 'AI_MONTH:2026-12', { title: '2026-12', parentId: root }),
    ])
    expect(m1).toBe(m2)
    expect(await titles(u)).toEqual(['งานวิจัยจาก Claude', '·2026-12'])
    expect((await listTree(u))[0]).toMatchObject({ system: true, icon: '🤖' })
    // another user's key is another folder
    expect(await ensureSystemFolder(await t.user(), 'AI_ROOT', { title: 'x' })).not.toBe(root)
    // renaming keeps the key (the UI cannot change it)
    await updateMeta(u, root, { title: 'Claude', props: { tags: ['ai'] } })
    expect(await ensureSystemFolder(u, 'AI_ROOT', { title: 'x' })).toBe(root)
  })
})

describe('entity links', () => {
  it('NOTE-05: link / unlink, list pages of an entity newest first, scoped to the owner', async () => {
    const u = await t.user()
    const stranger = await t.user()
    const ins = await makeInstrument()
    const a = await createNotePage(u, { title: 'A' })
    const b = await createNotePage(u, { title: 'B', links: [{ entityType: 'INSTRUMENT', entityId: ins.id }] })
    await linkNoteToEntity(u, a.id, { entityType: 'INSTRUMENT', entityId: ins.id })
    await linkNoteToEntity(u, a.id, { entityType: 'INSTRUMENT', entityId: ins.id }) // idempotent
    expect(await db.select().from(noteLinks).where(eq(noteLinks.pageId, a.id))).toHaveLength(1)
    await saveContent(u, a.id, 1, [{ type: 'paragraph', content: 'แก้ล่าสุด' }])
    expect((await listNotesForEntity(u, 'INSTRUMENT', ins.id)).map((n) => n.title)).toEqual(['A', 'B'])
    expect(await listNotesForEntity(stranger, 'INSTRUMENT', ins.id)).toEqual([])
    expect(await code(linkNoteToEntity(stranger, a.id, { entityType: 'INSTRUMENT', entityId: ins.id }))).toBe('NOT_FOUND')
    // the UI path refuses things that are not the user's
    const foreignPf = await makePortfolio(stranger)
    expect(await code(addLink(u, a.id, { entityType: 'PORTFOLIO', entityId: foreignPf.id }, { strict: true }))).toBe('VALIDATION')
    await removeLink(u, a.id, { entityType: 'INSTRUMENT', entityId: ins.id })
    expect((await listNotesForEntity(u, 'INSTRUMENT', ins.id)).map((n) => n.title)).toEqual(['B'])
    await softDelete(u, b.id)
    expect(await listNotesForEntity(u, 'INSTRUMENT', ins.id)).toEqual([])
  })
})

describe('saveContent', () => {
  it('NOTE-03: a save with a stale version never overwrites — VERSION_CONFLICT', async () => {
    const u = await t.user()
    const { id } = await createNotePage(u, { title: 'หน้า' })
    const first = await saveContent(u, id, 1, [{ type: 'paragraph', content: 'ฉบับแรก' }])
    expect(first.version).toBe(2)
    expect(await code(saveContent(u, id, 1, [{ type: 'paragraph', content: 'เขียนทับ' }]))).toBe('VERSION_CONFLICT')
    expect((await getPageRow(u, id)).contentText).toBe('ฉบับแรก')
    expect((await saveContent(u, id, 2, [{ type: 'paragraph', content: 'ฉบับสอง' }])).version).toBe(3)
    // a rename does not bump the content version (it must not conflict with an open editor)
    expect((await updateMeta(u, id, { title: 'ชื่อใหม่', isFavorite: true })).version).toBe(3)
    // external images are never stored as images
    await saveContent(u, id, 3, [{ type: 'image', props: { url: 'https://evil.example/x.png', name: 'x' } }])
    expect(((await getPageRow(u, id)).content as { type: string }[])[0]!.type).toBe('paragraph')
    await softDelete(u, id)
    expect(await code(saveContent(u, id, 4, []))).toBe('NOT_FOUND')
    expect(await code(saveContent(await t.user(), id, 4, []))).toBe('NOT_FOUND')
  })

  it('NOTE-04: applyTemplate fills a blank page and switches its type', async () => {
    const u = await t.user()
    const { id } = await createNotePage(u, { title: 'ตัดสินใจขาย TSLA' })
    const r = await applyTemplate(u, id, 'JOURNAL')
    expect(r.version).toBe(2)
    expect(r.meta).toMatchObject({ type: 'JOURNAL', icon: '📓', version: 2 })
    expect((await getPageRow(u, id)).contentText).toContain('อารมณ์ตอนนั้น')
  })
})

describe('tree operations', () => {
  it('NOTE-01: create in order, move (reorder / nest), refuse cycles and too-deep moves, duplicate the subtree', async () => {
    const u = await t.user()
    const a = (await createNotePage(u, { title: 'A' })).id
    const b = (await createNotePage(u, { title: 'B' })).id
    const c = (await createNotePage(u, { title: 'C' })).id
    const a1 = (await createNotePage(u, { title: 'A1', parentId: a, content: [{ type: 'paragraph', content: 'เนื้อหา A1' }] })).id
    expect(await titles(u)).toEqual(['A', '·A1', 'B', 'C'])

    await movePage(u, { pageId: c, parentId: null, afterId: null }) // to the top
    expect(await titles(u)).toEqual(['C', 'A', '·A1', 'B'])
    await movePage(u, { pageId: a, parentId: b, afterId: null }) // nest A (with A1) under B
    expect(await titles(u)).toEqual(['C', 'B', '·A', '··A1'])
    expect((await getPageRow(u, a1)).depth).toBe(2)
    expect((await getPageView(u, a1)).breadcrumb.map((x) => x.title)).toEqual(['B', 'A'])
    expect((await getPageView(u, b)).children.map((x) => x.title)).toEqual(['A'])

    expect(await code(movePage(u, { pageId: b, parentId: a1, afterId: null }))).toBe('VALIDATION') // into its own subtree
    expect(await code(movePage(u, { pageId: c, parentId: null, afterId: a1 }))).toBe('CONFLICT') // stale neighbour
    expect(await code(movePage(await t.user(), { pageId: c, parentId: null, afterId: null }))).toBe('NOT_FOUND')

    // links travel with a copy; block ids and sub-page references are remapped
    const ins = await makeInstrument()
    await addLink(u, a, { entityType: 'INSTRUMENT', entityId: ins.id })
    await saveContent(u, a, 1, [{ id: 'blk', type: 'subpage', props: { pageId: a1 } }])
    const copy = await duplicatePage(u, b, (title) => `${title} (สำเนา)`)
    expect(copy.count).toBe(3)
    expect(await titles(u)).toEqual(['C', 'B', '·A', '··A1', 'B (สำเนา)', '·A', '··A1'])
    const tree = await listTree(u)
    const copyA = tree.filter((n) => n.title === 'A')[1]!
    const copyA1 = tree.filter((n) => n.title === 'A1')[1]!
    const block = (await getPageRow(u, copyA.id)).content[0] as { id?: string; props: { pageId: string } }
    expect(block.props.pageId).toBe(copyA1.id)
    expect(block.id).toBeUndefined()
    expect((await listLinks(u, copyA.id)).map((l) => l.entityId)).toEqual([ins.id])
    expect((await getPageRow(u, copyA1.id)).contentText).toBe('เนื้อหา A1')
  })

  it('NOTE-01: a move that would exceed 10 levels is refused', async () => {
    const u = await t.user()
    let parentId: string | null = null
    for (let depth = 0; depth <= 8; depth++) parentId = (await createNotePage(u, { title: `ชั้น ${depth}`, parentId })).id
    const x = (await createNotePage(u, { title: 'X' })).id
    await createNotePage(u, { title: 'X1', parentId: x })
    expect(await code(movePage(u, { pageId: x, parentId, afterId: null }))).toBe('VALIDATION')
  })

  it('rows that share the default order key are re-keyed on the next insert', async () => {
    const u = await t.user()
    await db.insert(notePages).values([
      { userId: u, title: 'หนึ่ง' },
      { userId: u, title: 'สอง' },
    ])
    const [first] = await listTree(u)
    await createNotePage(u, { title: 'แทรก' })
    await movePage(u, { pageId: (await listTree(u)).at(-1)!.id, parentId: null, afterId: first!.id })
    expect((await titles(u))[1]).toBe('แทรก')
    expect(new Set((await listTree(u)).map((n) => n.position)).size).toBe(3)
  })
})

describe('trash', () => {
  it('NOTE-12: soft delete of the subtree with one batch, restore, delete forever', async () => {
    const u = await t.user()
    const root = (await createNotePage(u, { title: 'โฟลเดอร์' })).id
    const a = (await createNotePage(u, { title: 'A', parentId: root })).id
    const a1 = (await createNotePage(u, { title: 'A1', parentId: a })).id
    await createNotePage(u, { title: 'B', parentId: root })
    await updateMeta(u, a, { isFavorite: true })

    const del = await softDelete(u, a)
    expect(del.count).toBe(2)
    expect(await titles(u)).toEqual(['โฟลเดอร์', '·B'])
    const rows = await db.select().from(notePages).where(eq(notePages.deletedBatch, del.batch))
    expect(rows.map((r) => r.title).sort()).toEqual(['A', 'A1'])
    expect(await listTrash(u)).toMatchObject([{ id: a, title: 'A', children: 1, batch: del.batch }])
    expect(await code(getPageRow(u, a1))).toBe('NOT_FOUND')
    expect((await getPageView(u, a1)).page.deletedAt).not.toBeNull() // the screen can still offer "restore"
    expect(await searchNotes(u, 'A1')).toEqual([])

    // the parent goes too → restoring the child alone is refused until the parent is back
    const delRoot = await softDelete(u, root)
    expect(await code(restoreBatch(u, del.batch))).toBe('CONFLICT')
    await restoreBatch(u, delRoot.batch)
    const back = await restoreBatch(u, del.batch)
    expect(back.rootId).toBe(a)
    expect(await titles(u)).toEqual(['โฟลเดอร์', '·B', '·A', '··A1'])
    expect((await getPageRow(u, a)).isFavorite).toBe(false)
    expect(await listTrash(u)).toEqual([])

    const again = await softDelete(u, a)
    expect(await code(purgeBatch(await t.user(), again.batch))).toBe('NOT_FOUND')
    expect((await purgeBatch(u, again.batch)).count).toBe(2)
    expect(await db.select().from(notePages).where(eq(notePages.id, a1))).toEqual([])
    expect(await code(restoreBatch(u, again.batch))).toBe('NOT_FOUND')
    await softDelete(u, root)
    expect((await purgeBatch(u, 'ALL')).count).toBe(2)
    expect(await db.select().from(notePages).where(eq(notePages.userId, u))).toEqual([])
  })

  it('NOTE-12: a trashed page view carries its batch so the page screen can restore it', async () => {
    const u = await t.user()
    const a = (await createNotePage(u, { title: 'A' })).id
    const del = await softDelete(u, a)
    const view = await getPageView(u, a)
    expect(view.page.deletedBatch).toBe(del.batch)
    await restoreBatch(u, view.page.deletedBatch!)
    expect((await getPageView(u, a)).page).toMatchObject({ deletedAt: null, deletedBatch: null })
  })
})

describe('ideas, favourites, recent', () => {
  it('NOTE-06: the pipeline lists IDEA pages with status / conviction / symbols; a status change moves the card', async () => {
    const u = await t.user()
    const ins = await makeInstrument({ symbol: 'IDEA1' })
    const a = (await createNotePage(u, { type: 'IDEA', title: 'ไอเดีย A', props: { status: 'RESEARCHING', conviction: 3, symbols: ['IDEA1'] }, links: [{ entityType: 'INSTRUMENT', entityId: ins.id }] })).id
    const b = (await createNotePage(u, { type: 'IDEA', title: 'ไอเดีย B', templateKey: 'IDEA' })).id
    await createNotePage(u, { title: 'ไม่ใช่ไอเดีย' })
    const ideas = await listIdeas(u)
    expect(ideas.map((i) => i.id).sort()).toEqual([a, b].sort())
    expect(ideas.find((i) => i.id === a)).toMatchObject({ status: 'RESEARCHING', conviction: 3, symbols: ['IDEA1'], links: [{ entityType: 'INSTRUMENT', label: 'IDEA1' }] })
    expect(ideas.find((i) => i.id === b)).toMatchObject({ status: 'NEW', conviction: null })

    await updateMeta(u, a, { props: { status: 'READY' } })
    const moved = (await listIdeas(u)).find((i) => i.id === a)!
    expect(moved).toMatchObject({ status: 'READY', conviction: 3, symbols: ['IDEA1'] }) // a partial patch keeps the rest
  })

  it('NOTE-11: favourites never touch updatedAt; recent = latest edits without system folders', async () => {
    const u = await t.user()
    const folder = await ensureSystemFolder(u, 'AI_ROOT', { title: 'งานวิจัยจาก Claude' })
    const a = (await createNotePage(u, { title: 'A' })).id
    const b = (await createNotePage(u, { title: 'B' })).id
    const before = (await getPageRow(u, a)).updatedAt
    await updateMeta(u, a, { isFavorite: true })
    expect((await getPageRow(u, a)).updatedAt).toEqual(before)
    expect((await listTree(u)).filter((n) => n.isFavorite).map((n) => n.id)).toEqual([a])

    const row = await getPageRow(u, a)
    await saveContent(u, a, row.version, [{ type: 'paragraph', content: 'แก้ล่าสุด' }])
    const recent = await listRecent(u, 5)
    expect(recent.map((r) => r.id)).toEqual([a, b])
    expect(recent.some((r) => r.id === folder)).toBe(false)
  })
})

describe('search', () => {
  it('NOTE-10: title + body, Thai, every word must match, type / link filters, title hits first', async () => {
    const u = await t.user()
    const ins = await makeInstrument()
    await createNotePage(u, { title: 'บันทึกทั่วไป', markdown: 'วันนี้อ่านงบของปตท. กำไรจากโรงกลั่นฟื้นตัว' })
    const thesis = await createNotePage(u, { title: 'Thesis: โรงกลั่นไทย', type: 'THESIS', markdown: 'เหตุผลที่ถือ: ค่าการกลั่น 100% ดีขึ้น', links: [{ entityType: 'INSTRUMENT', entityId: ins.id }] })
    await createNotePage(u, { title: 'ไอเดีย AI', type: 'IDEA', markdown: 'data_center โต' })
    await ensureSystemFolder(u, 'JOURNAL_ROOT', { title: 'โรงกลั่น (โฟลเดอร์ระบบ)' })

    expect((await searchNotes(u, 'โรงกลั่น')).map((n) => n.title)).toEqual(['Thesis: โรงกลั่นไทย', 'บันทึกทั่วไป'])
    expect((await searchNotes(u, 'โรงกลั่น กำไร')).map((n) => n.title)).toEqual(['บันทึกทั่วไป'])
    expect((await searchNotes(u, 'THESIS')).map((n) => n.title)).toEqual(['Thesis: โรงกลั่นไทย']) // case-insensitive
    expect((await searchNotes(u, 'โรงกลั่น', { type: 'THESIS' })).map((n) => n.id)).toEqual([thesis.id])
    expect((await searchNotes(u, '', { entityType: 'INSTRUMENT', entityId: ins.id })).map((n) => n.id)).toEqual([thesis.id])
    expect(await searchNotes(u, '100%')).toHaveLength(1) // % and _ are literals, not wildcards
    expect(await searchNotes(u, 'data_center')).toHaveLength(1)
    expect(await searchNotes(u, 'data%center')).toEqual([])
    expect(await searchNotes(await t.user(), 'โรงกลั่น')).toEqual([])
    expect(await searchNotes(u, '')).toHaveLength(3)
    expect(await searchNotes(u, '', { limit: 1 })).toHaveLength(1)

    const hits = await searchHits(u, 'กำไร')
    expect(hits).toMatchObject([{ title: 'บันทึกทั่วไป', matchedInTitle: false, trail: [] }])
    expect(hits[0]!.snippet).toContain('กำไรจากโรงกลั่น')
    expect((await listRecent(u, 10)).map((r) => r.title)).not.toContain('โรงกลั่น (โฟลเดอร์ระบบ)')
  })

  it('NOTE-15: lookup finds pages and instruments for the @ menu; refs resolve live titles', async () => {
    const u = await t.user()
    const ins = await makeInstrument({ symbol: 'ZZTOP', name: 'ZZ Top Holdings' })
    const pf = await makePortfolio(u, { name: 'พอร์ตเกษียณ' })
    const page = await createNotePage(u, { title: 'แผนเกษียณ' })
    const items = await lookup(u, 'zz', ['page', 'instrument'])
    expect(items).toEqual([{ kind: 'instrument', id: ins.id, title: 'ZZTOP', sublabel: 'ZZ Top Holdings' }])
    expect((await lookup(u, 'เกษียณ', ['page', 'portfolio'])).map((i) => `${i.kind}:${i.title}`)).toEqual(['page:แผนเกษียณ', 'portfolio:พอร์ตเกษียณ'])
    expect((await lookup(u, '', ['page'])).map((i) => i.id)).toEqual([page.id])
    expect((await lookup(await t.user(), 'เกษียณ', ['page', 'portfolio', 'goal', 'bucket']))).toEqual([])
    await softDelete(u, page.id)
    const refs = await resolveRefs(u, [page.id, 'junk'], [ins.id])
    expect(refs.pages[page.id]).toEqual({ title: 'แผนเกษียณ', icon: null, deleted: true })
    expect(refs.instruments[ins.id]).toEqual({ symbol: 'ZZTOP', name: 'ZZ Top Holdings' })
    expect((await resolveRefs(await t.user(), [page.id], [])).pages).toEqual({})
    expect(pf.id).toBeTruthy()
  })
})

describe('files', () => {
  it('BR-N2: the type comes from the magic bytes; images are png / jpeg / gif / webp only; ≤ 20 MB', async () => {
    expect(await classifyUpload(PNG, 'photo.jpg')).toEqual({ ok: true, kind: 'IMAGE', ext: 'png', mime: 'image/png' })
    expect(await classifyUpload(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'logo.svg')).toMatchObject({ ok: true, kind: 'ATTACHMENT' })
    expect(await classifyUpload(new TextEncoder().encode('MZ\u0000\u0000binary'), 'tool.exe')).toEqual({ ok: false, code: 'UNSUPPORTED_TYPE' })
    expect(await classifyUpload(new TextEncoder().encode('<script>alert(1)</script>'), 'x.html')).toEqual({ ok: false, code: 'UNSUPPORTED_TYPE' })
    expect(await classifyUpload(new TextEncoder().encode('a,b\n1,2'), 'data.csv')).toMatchObject({ ok: true, kind: 'ATTACHMENT', mime: 'text/csv' })
    expect(await classifyUpload(new Uint8Array(0), 'empty.png')).toEqual({ ok: false, code: 'UNSUPPORTED_TYPE' })
    expect(await classifyUpload(new Uint8Array(20 * 1024 * 1024 + 1), 'big.txt')).toEqual({ ok: false, code: 'TOO_LARGE' })
  })

  it('BR-N2: stores under UPLOAD_DIR, serves to the owner only with safe headers, and purging a page removes its files', async () => {
    const u = await t.user()
    const { id: pageId } = await createNotePage(u, { title: 'มีรูป' })
    const up = await storeUpload(u, { name: '../../กราฟ:รายได้.png', bytes: PNG, pageId })
    expect(up).toMatchObject({ kind: 'IMAGE', mime: 'image/png', name: '....กราฟรายได้.png', size: PNG.length })
    expect(up.url).toBe(`/api/files/${up.id}`)
    const doc = await storeUpload(u, { name: 'note.txt', bytes: new TextEncoder().encode('สวัสดี') })

    const res = await openDownload(u, up.id)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('content-disposition')).toMatch(/^inline; filename=/)
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG)
    const att = await openDownload(u, doc.id)
    expect(att.headers.get('content-disposition')).toMatch(/^attachment; /)
    expect(att.headers.get('content-security-policy')).toContain('sandbox')
    await att.arrayBuffer()
    expect(await code(openDownload(await t.user(), up.id))).toBe('NOT_FOUND')
    expect(await code(openDownload(u, 'nope'))).toBe('NOT_FOUND')
    expect(await code(storeUpload(u, { name: 'x.exe', bytes: new TextEncoder().encode('MZ\u0000') }))).toBe('VALIDATION')
    expect(await code(storeUpload(await t.user(), { name: 'a.png', bytes: PNG, pageId }))).toBe('NOT_FOUND')

    // a copy of the page keeps the image alive when the original is purged; purging the copy removes the bytes
    await saveContent(u, pageId, 1, [{ type: 'image', props: { url: up.url, name: up.name } }])
    const copy = await duplicatePage(u, pageId, (x) => `${x} 2`)
    const del = await softDelete(u, pageId)
    expect((await purgeBatch(u, del.batch)).storageKeys).toEqual([])
    expect((await db.select().from(files).where(eq(files.id, up.id)))[0]!.pageId).toBe(copy.id)
    const del2 = await softDelete(u, copy.id)
    const purged = await purgeBatch(u, del2.batch)
    expect(purged.storageKeys).toHaveLength(1)
    await removeStored(purged.storageKeys)
    expect(await code(openDownload(u, up.id))).toBe('NOT_FOUND')
    const left = (await readdir(uploadDir, { recursive: true })).filter((f) => /\.(png|txt)$/.test(String(f)))
    expect(left).toHaveLength(1) // only note.txt (not attached to a page) remains
  })
})

describe('folders', () => {
  it('NOTE-18: a folder is a container — in the tree with its pages, but never a note in recent / search', async () => {
    const u = await t.user()
    // type, template and content are ignored: a folder has none
    const folder = await createPage(u, { folder: true, title: 'หุ้นปันผล', type: 'IDEA', templateKey: 'IDEA', content: [{ type: 'paragraph', content: 'x' }] })
    expect(folder).toMatchObject({ type: 'GENERAL', icon: '📁', content: [], props: { folder: true } })
    const sub = await createPage(u, { folder: true, title: 'ธนาคาร', parentId: folder.id })
    const page = await createNotePage(u, { title: 'KBANK ปันผลสม่ำเสมอ', parentId: sub.id, markdown: 'จ่ายปันผลทุกปี' })
    await createNotePage(u, { title: 'หน้านอกโฟลเดอร์' })

    expect((await listTree(u)).map((n) => `${'·'.repeat(n.depth)}${n.title}${n.folder ? '/' : ''}`)).toEqual(['หุ้นปันผล/', '·ธนาคาร/', '··KBANK ปันผลสม่ำเสมอ', 'หน้านอกโฟลเดอร์'])
    expect((await listRecent(u, 10)).map((r) => r.title).sort()).toEqual(['KBANK ปันผลสม่ำเสมอ', 'หน้านอกโฟลเดอร์'])
    expect((await searchNotes(u, 'ปันผล')).map((n) => n.id)).toEqual([page.id]) // the folder named "หุ้นปันผล" is not a hit
    expect((await searchHits(u, 'KBANK'))[0]).toMatchObject({ trail: ['หุ้นปันผล', 'ธนาคาร'] })
    expect((await getPageView(u, page.id)).breadcrumb.map((c) => c.title)).toEqual(['หุ้นปันผล', 'ธนาคาร'])
  })

  it('NOTE-18: a folder never takes content or a note type; rename, icon and favourite work as on a page', async () => {
    const u = await t.user()
    const folder = await createPage(u, { folder: true, title: 'กองทุน' })
    expect(await code(saveContent(u, folder.id, folder.version, [{ type: 'paragraph', content: 'ซ่อนอยู่' }]))).toBe('VALIDATION')
    expect(await code(appendMarkdownToPage(u, folder.id, 'ต่อท้าย'))).toBe('VALIDATION')
    expect(await code(applyTemplate(u, folder.id, 'THESIS'))).toBe('VALIDATION')
    expect((await getPageRow(u, folder.id)).content).toEqual([])

    const meta = await updateMeta(u, folder.id, { title: 'กองทุนลดหย่อน', type: 'IDEA', icon: '🏦', isFavorite: true, props: { tags: ['rmf'] } })
    expect(meta).toMatchObject({ title: 'กองทุนลดหย่อน', type: 'GENERAL', icon: '🏦', isFavorite: true, props: { folder: true, tags: ['rmf'] } })
    expect(meta.props.status).toBeUndefined()
  })

  it('NOTE-18: only a blank page becomes a folder; a folder turns back into a page; pages inside stay put', async () => {
    const u = await t.user()
    const blank = await createNotePage(u, { title: 'ว่าง', type: 'RESEARCH' })
    const written = await createNotePage(u, { title: 'มีเนื้อหา', markdown: 'เขียนไว้แล้ว' })
    await createNotePage(u, { title: 'หน้าข้างใน', parentId: blank.id })
    expect(await code(setFolder(u, written.id, true))).toBe('VALIDATION')
    expect((await getPageRow(u, written.id)).props.folder).toBeUndefined()

    expect(await setFolder(u, blank.id, true)).toMatchObject({ type: 'GENERAL', icon: '📁', props: { folder: true } })
    expect(await titles(u)).toEqual(['ว่าง', '·หน้าข้างใน', 'มีเนื้อหา'])
    const back = await setFolder(u, blank.id, false)
    expect(back).toMatchObject({ type: 'GENERAL', icon: null })
    expect(back.props.folder).toBeUndefined()
    const row = await getPageRow(u, blank.id)
    expect((await saveContent(u, blank.id, row.version, [{ type: 'paragraph', content: 'เขียนได้อีกครั้ง' }])).version).toBe(row.version + 1)

    const system = await ensureSystemFolder(u, 'JOURNAL_ROOT', { title: 'บันทึกการตัดสินใจ' })
    expect(await code(setFolder(u, system, true))).toBe('VALIDATION')
  })

  it('NOTE-18: move into / out of a folder, duplicate and trash take the whole folder', async () => {
    const u = await t.user()
    const folder = await createPage(u, { folder: true, title: 'โฟลเดอร์' })
    const a = await createNotePage(u, { title: 'A' })
    const b = await createNotePage(u, { title: 'B' })
    await movePage(u, { pageId: a.id, parentId: folder.id, afterId: null })
    await movePage(u, { pageId: b.id, parentId: folder.id, afterId: a.id })
    expect(await titles(u)).toEqual(['โฟลเดอร์', '·A', '·B'])
    expect(await code(movePage(u, { pageId: folder.id, parentId: a.id, afterId: null }))).toBe('VALIDATION') // into its own page
    await movePage(u, { pageId: a.id, parentId: null, afterId: folder.id })
    expect(await titles(u)).toEqual(['โฟลเดอร์', '·B', 'A'])

    const copy = await duplicatePage(u, folder.id, (title) => `${title} (สำเนา)`)
    expect(copy.count).toBe(2)
    expect((await listTree(u)).filter((n) => n.folder).map((n) => n.title)).toEqual(['โฟลเดอร์', 'โฟลเดอร์ (สำเนา)'])

    const gone = await softDelete(u, folder.id)
    expect(gone.count).toBe(2)
    expect(await listTrash(u)).toMatchObject([{ title: 'โฟลเดอร์', icon: '📁', children: 1 }])
    await restoreBatch(u, gone.batch)
    expect((await listTree(u)).find((n) => n.id === folder.id)).toMatchObject({ folder: true })
    expect((await listTree(u)).find((n) => n.id === b.id)).toMatchObject({ parentId: folder.id, depth: 1 })
  })
})

describe('addIdeaCard', () => {
  it('NOTE-06 / IDEA-07: puts an idea on the board from outside notes, once per instrument', async () => {
    const u = await t.user()
    const inst = await makeInstrument()
    const a = await addIdeaCard(u, { title: `ไอเดีย: ${inst.symbol}`, instrumentId: inst.id, source: 'STOCK_IDEAS', conviction: 3 })
    expect(a.created).toBe(true)
    const [row] = await db.select().from(notePages).where(eq(notePages.id, a.id))
    expect(row).toMatchObject({ type: 'IDEA', lastEditedBy: 'SYSTEM' })
    expect(row!.props).toMatchObject({ status: 'NEW', symbols: [inst.symbol], conviction: 3, tags: ['จากไอเดียหุ้น'] })
    expect(row!.contentText.length).toBeGreaterThan(0) // IDEA template
    const links = await db.select().from(noteLinks).where(eq(noteLinks.pageId, a.id))
    expect(links.map((l) => [l.entityType, l.entityId])).toEqual([['INSTRUMENT', inst.id]])

    const again = await addIdeaCard(u, { title: 'อีกครั้ง', instrumentId: inst.id, source: 'STOCK_IDEAS' })
    expect(again).toEqual({ id: a.id, created: false })
    const free = await addIdeaCard(u, { title: 'ธีม AI infra', source: 'USER', markdown: 'จดไว้ก่อน' })
    expect(free.created).toBe(true)
    await expect(addIdeaCard(u, { title: '  ', source: 'USER' })).rejects.toThrow()
  })
})

describe('calendar era of generated titles', () => {
  it('NOTE-14: AI / system titles are written in ค.ศ.; the one-off fix converts old ones and leaves user titles', async () => {
    const u = await t.user()
    const ai = await createNotePage(u, { title: 'ไอเดียหุ้นประจำสัปดาห์ 9 ธ.ค. 2569', type: 'AI_RESEARCH', lastEditedBy: 'AI' })
    expect((await getPageRow(u, ai.id)).title).toBe('ไอเดียหุ้นประจำสัปดาห์ 9 ธ.ค. 2026')
    const mine = await createNotePage(u, { title: 'จดเอง 9 ธ.ค. 2569' })
    expect((await getPageRow(u, mine.id)).title).toBe('จดเอง 9 ธ.ค. 2569')

    // rows written before the rule
    const old = await createNotePage(u, { title: 'placeholder', type: 'REVIEW', lastEditedBy: 'SYSTEM' })
    await db.update(notePages).set({ title: 'ทบทวนประจำเดือน พ.ย. 2569' }).where(eq(notePages.id, old.id))
    const before = (await getPageRow(u, old.id)).updatedAt
    expect(await fixGeneratedTitleEra(u)).toBe(1)
    const after = await getPageRow(u, old.id)
    expect(after.title).toBe('ทบทวนประจำเดือน พ.ย. 2026')
    expect(after.updatedAt.getTime()).toBe(before.getTime())
    expect((await getPageRow(u, mine.id)).title).toBe('จดเอง 9 ธ.ค. 2569')
    expect(await fixGeneratedTitleEra(u)).toBe(0)
  })
})


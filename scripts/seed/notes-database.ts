/**
 * Demo database in a note page (NOTE-17): "วอตช์ลิสต์หุ้น" — a table of stocks with a status, a target price, the
 * date to review, and live columns (latest price, change today, value held, unrealised P&L) pulled from the demo
 * portfolio. Idempotent: skipped when the page already exists.
 */
import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { notePages } from '@/db/schema'
import type { SelectOption } from '@/domain/note-db/types'
import { ensureRowBody } from '@/server/notes/databases/row-pages'
import * as svc from '@/server/notes/databases/service'
import { createPage, getPageRow, saveContent } from '@/server/notes/pages'
import type { SeedContext } from '../seed-demo'

const TITLE = 'วอตช์ลิสต์หุ้น'

export async function seed(ctx: Pick<SeedContext, 'userId' | 'today' | 'instrumentId'>) {
  const { userId } = ctx
  const [done] = await db
    .select({ id: notePages.id })
    .from(notePages)
    .where(and(eq(notePages.userId, userId), eq(notePages.title, TITLE), isNull(notePages.deletedAt)))
    .limit(1)
  if (done) return

  const page = await createPage(userId, { title: TITLE, icon: '📋' })
  const { databaseId, database } = await svc.createDatabase(userId, { pageId: page.id, view: 'TABLE' })
  await svc.renameDatabase(userId, { databaseId, baseVersion: database.version, title: 'หุ้นที่จับตา' })
  const status = database.columns.find((c) => c.type === 'SELECT')!
  const date = database.columns.find((c) => c.type === 'DATE')!
  await svc.updateColumn(userId, {
    columnId: status.id,
    baseVersion: status.version,
    name: 'สถานะ',
    config: {
      options: [
        { name: 'กำลังศึกษา', color: 'sky' },
        { name: 'รอจังหวะซื้อ', color: 'butter' },
        { name: 'ถืออยู่', color: 'mint' },
        { name: 'ตัดออก', color: 'grey' },
      ],
    },
  })
  await svc.updateColumn(userId, { columnId: date.id, baseVersion: date.version, name: 'ทบทวนครั้งถัดไป' })
  const stock = (await svc.createColumn(userId, { databaseId, type: 'INSTRUMENT', afterColumnId: null })).column
  const target = (await svc.createColumn(userId, { databaseId, type: 'NUMBER', name: 'ราคาเป้าหมาย' })).column
  for (const field of ['price', 'dayChangePct', 'valueThb', 'unrealizedPct'] as const) {
    await svc.createColumn(userId, { databaseId, type: 'LIVE', config: { sourceColumnId: stock.id, field } })
  }
  const fresh = await svc.getDatabase(userId, { pageId: page.id, databaseId })
  const options = (fresh.columns.find((c) => c.id === status.id)!.config as { options: SelectOption[] }).options
  const opt = (name: string) => options.find((o) => o.name === name)!.id
  const addDays = (n: number) => {
    const d = new Date(`${ctx.today}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
  }
  const rows: [string, string, string, string, number][] = [
    ['NVDA ชิป AI', 'NVDA', 'ถืออยู่', '200', 14],
    ['VOO กองหลักระยะยาว', 'VOO', 'ถืออยู่', '650', 30],
    ['AVGO ชิปเครือข่าย', 'AVGO', 'รอจังหวะซื้อ', '300', 7],
    ['PTT ปันผล', 'PTT', 'กำลังศึกษา', '38', 3],
    ['TSLA', 'TSLA', 'ตัดออก', '', 60],
  ]
  // the three empty starter rows go: this demo shows filled rows only
  await svc.deleteRows(userId, { rowIds: fresh.rows.map((r) => r.id) })
  const created = await svc.createRows(userId, {
    databaseId,
    rows: rows.map(([title, symbol, s, price, inDays]) => ({
      title,
      cells: {
        [stock.id]: ctx.instrumentId(symbol),
        [status.id]: opt(s),
        [date.id]: addDays(inDays),
        ...(price ? { [target.id]: price } : {}),
      },
    })),
  })
  const view = fresh.views[0]!
  await svc.updateView(userId, { viewId: view.id, baseVersion: view.version, config: { columnWidths: { [fresh.columns.find((c) => c.type === 'TITLE')!.id]: 220 } } })
  await svc.createView(userId, { databaseId, type: 'KANBAN', name: 'บอร์ดตามสถานะ' })
  await svc.createView(userId, { databaseId, type: 'CALENDAR', name: 'ปฏิทินทบทวน' })

  const body = await ensureRowBody(userId, created.rows[0]!.id)
  const bodyRow = await getPageRow(userId, body.pageId)
  await saveContent(userId, body.pageId, bodyRow.version, [
    { type: 'heading', props: { level: 2 }, content: 'เหตุผลที่ถือ' },
    { type: 'bulletListItem', content: 'ผู้นำ GPU สำหรับงาน AI — ลูกค้าคลาวด์รายใหญ่ยังลงทุนต่อเนื่อง' },
    { type: 'bulletListItem', content: 'ทบทวนเมื่องบไตรมาสออก: ดูอัตรากำไรขั้นต้นและยอดขาย Data Center' },
  ])

  const intro = [
    { type: 'paragraph', content: 'ตารางนี้ดึงราคาล่าสุดและกำไร/ขาดทุนจากพอร์ตให้อัตโนมัติ — กดที่ชื่อแถวเพื่อจดเหตุผลของแต่ละตัว' },
    { type: 'database', props: { databaseId } },
  ]
  const pageRow = await getPageRow(userId, page.id)
  await saveContent(userId, page.id, pageRow.version, intro)
}

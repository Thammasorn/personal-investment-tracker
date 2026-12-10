/**
 * Demo notebook (NOTE module): a how-to page, an NVDA thesis linked to the holding, a decision-journal entry that
 * matches the seeded NVDA trim, a small research folder and investment ideas in every pipeline stage.
 * Idempotent: skipped when the how-to page already exists (use `--reset` to rebuild).
 */
import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { notePages } from '@/db/schema'
import { createNotePage } from '@/server/notes'
import { createPage, fixGeneratedTitleEra, updateMeta } from '@/server/notes/pages'
import type { SeedContext } from '../seed-demo'

const GUIDE_TITLE = 'วิธีใช้สมุดโน้ต'

export async function seed(ctx: SeedContext) {
  const { userId } = ctx
  // one-off, idempotent: generated titles from before the ค.ศ. switch ("9 ธ.ค. 2569" → "9 ธ.ค. 2026")
  await fixGeneratedTitleEra(userId)
  const [done] = await db
    .select({ id: notePages.id })
    .from(notePages)
    .where(and(eq(notePages.userId, userId), eq(notePages.title, GUIDE_TITLE), isNull(notePages.deletedAt)))
    .limit(1)
  if (done) return

  const nvda = ctx.instrumentId('NVDA')
  const us = ctx.portfolioId('us')
  const mention = (symbol: string) => `@[${symbol}](mention:instrument:${ctx.instrumentId(symbol)})`

  /* ── how-to (pinned) ── */
  const guide = await createNotePage(userId, {
    title: GUIDE_TITLE,
    icon: '📘',
    markdown: [
      '> สมุดโน้ตนี้เก็บ **ไอเดีย เหตุผลที่ถือ บันทึกการตัดสินใจ และงานวิจัยจาก Claude** ไว้ที่เดียว และผูกกับหุ้น พอร์ต หรือเป้าหมายจริงได้',
      '',
      '## เริ่มต้นใน 1 นาที',
      '- กด **หน้าใหม่** แล้วเลือกประเภท ระบบจะวางหัวข้อให้พร้อมเขียน',
      '- พิมพ์ `/` เพื่อแทรกหัวข้อ รายการ ตาราง รูป หรือไฟล์แนบ',
      '- พิมพ์ `@` เพื่ออ้างถึงหน้าอื่นหรือหุ้น เช่น ' + mention('NVDA'),
      '- ระบบบันทึกให้อัตโนมัติ ดูสถานะได้มุมขวาบน',
      '',
      '## จัดระเบียบ',
      '- [x] ลากหน้าในแถบซ้ายเพื่อจัดลำดับ หรือย้ายเข้าไปเป็นหน้าย่อย',
      '- [x] กดดาว ⭐ เพื่อปักหมุดหน้าที่ใช้บ่อย',
      '- [ ] ลองกด **Ctrl K** (หรือ ⌘K) เพื่อค้นหาทั้งสมุด',
      '',
      '## ไอเดียลงทุน',
      'โน้ตประเภท *ไอเดีย* มีสถานะ ความมั่นใจ และสัญลักษณ์ที่เกี่ยวข้อง — ดูภาพรวมได้ที่ **ไอเดียที่กำลังศึกษา**',
      '',
      '## ส่งออก',
      'ทุกหน้าคัดลอกหรือดาวน์โหลดเป็น Markdown ได้จากเมนู ⋯ ของหน้า',
    ].join('\n'),
  })
  await updateMeta(userId, guide.id, { isFavorite: true })

  /* ── NVDA thesis (linked to the holding + portfolio) ── */
  const thesis = await createNotePage(userId, {
    type: 'THESIS',
    title: 'NVDA — ผู้นำชิป AI',
    links: [
      { entityType: 'INSTRUMENT', entityId: nvda },
      { entityType: 'PORTFOLIO', entityId: us },
    ],
    markdown: [
      '## เหตุผลที่ถือ',
      '- เป็นผู้นำ GPU สำหรับศูนย์ข้อมูล AI ส่วนแบ่งตลาดสูงมาก',
      '- ซอฟต์แวร์ CUDA ทำให้ลูกค้าย้ายค่ายยาก (switching cost สูง)',
      '- รายได้ศูนย์ข้อมูลโตต่อเนื่อง กำไรขั้นต้นเกิน 70%',
      '',
      '## ตัวชี้วัดที่ต้องตาม',
      '| ตัวชี้วัด | เป้า | ล่าสุด |',
      '| --- | --- | --- |',
      '| รายได้ศูนย์ข้อมูลโต (YoY) | > 50% | ตามงบไตรมาสล่าสุด |',
      '| อัตรากำไรขั้นต้น | > 70% | ตามงบไตรมาสล่าสุด |',
      '| น้ำหนักในพอร์ต US | ≤ 15% | ดูหน้าพอร์ต |',
      '',
      '## เงื่อนไขที่จะขาย',
      '- [ ] กำไรขั้นต้นต่ำกว่า 60% สองไตรมาสติด',
      '- [ ] ลูกค้ารายใหญ่หันไปใช้ชิปของตัวเองจนยอดสั่งซื้อลดชัดเจน',
      '- [ ] น้ำหนักเกิน 20% ของพอร์ต → ขายลดน้ำหนัก',
      '',
      '## บันทึกการทบทวน',
      '> ต.ค. 2025: ขายลด 15 หุ้นหลังราคาขึ้นแรง เพื่อคุมน้ำหนักให้อยู่ในกรอบ',
    ].join('\n'),
  })
  await updateMeta(userId, thesis.id, { isFavorite: true })

  /* ── decision journal ── */
  const journalRoot = await createNotePage(userId, { title: 'บันทึกการตัดสินใจ', icon: '🗂️' })
  await createNotePage(userId, {
    parentId: journalRoot.id,
    type: 'JOURNAL',
    title: 'ลดน้ำหนัก NVDA 15 หุ้น',
    links: [{ entityType: 'INSTRUMENT', entityId: nvda }],
    markdown: [
      '## ตัดสินใจอะไร',
      `ขาย ${mention('NVDA')} 15 หุ้น (6 ต.ค. 2025)`,
      '',
      '## เหตุผล',
      '- น้ำหนัก NVDA ในพอร์ต US ขึ้นไปเกินกรอบที่ตั้งไว้',
      '- thesis ยังไม่เปลี่ยน — ขายเพื่อคุมความเสี่ยง ไม่ใช่เพราะไม่เชื่อแล้ว',
      '',
      '## อารมณ์ตอนนั้น',
      'กลัวพลาดขาขึ้นต่อ (FOMO) นิดหน่อย แต่ทำตามกฎที่ตั้งไว้',
      '',
      '## จะวัดผลเมื่อไร',
      '- [ ] ทบทวนอีกครั้งหลังประกาศงบไตรมาสถัดไป',
    ].join('\n'),
  })

  /* ── research folder (NOTE-18) ── */
  const research = await createPage(userId, { title: 'คลังงานวิจัย', folder: true })
  await createNotePage(userId, {
    parentId: research.id,
    type: 'RESEARCH',
    title: 'เปรียบเทียบกองทุน RMF หุ้นสหรัฐ',
    markdown: [
      '## คำถาม',
      'กอง RMF หุ้นสหรัฐกองไหนเหมาะกับการถือยาว 10 ปีขึ้นไป',
      '',
      '## สิ่งที่พบ',
      '- กองที่ลงทุนตามดัชนี Nasdaq-100 ค่าธรรมเนียมต่ำกว่ากองเชิงรุกโดยเฉลี่ย',
      '- ความผันผวนสูง เหมาะกับเงินที่ไม่ต้องใช้ก่อนอายุ 55',
      '',
      '## สรุป',
      '> ใช้ K-USXNDQRMF เป็นแกนหลักต่อไป ทบทวนค่าธรรมเนียมปีละครั้ง',
    ].join('\n'),
  })

  /* ── idea pipeline (NOTE-06): one or more ideas per stage ── */
  const ideas: { title: string; status: 'NEW' | 'RESEARCHING' | 'READY' | 'ACTED' | 'DROPPED'; conviction: number; symbols: string[]; body: string[] }[] = [
    {
      title: 'COST — ร้านสมาชิกที่ลูกค้าภักดี',
      status: 'NEW',
      conviction: 2,
      symbols: ['COST'],
      body: ['## สมมติฐาน', 'รายได้ค่าสมาชิกสม่ำเสมอ อัตราต่ออายุสูงมาก', '', '## ทำไมตอนนี้', 'ยังไม่แน่ใจ — ราคาแพงเมื่อเทียบกับกำไร (P/E สูง)'],
    },
    {
      title: 'ธีมพลังงานสะอาดในไทย',
      status: 'NEW',
      conviction: 1,
      symbols: [],
      body: ['## สมมติฐาน', 'นโยบายรัฐหนุนโซลาร์และไฟฟ้าหมุนเวียน', '', '## สิ่งที่ต้องหาเพิ่ม', '- [ ] รายชื่อบริษัทที่ได้ประโยชน์จริง'],
    },
    {
      title: 'AMD — ผู้ท้าชิงชิป AI',
      status: 'RESEARCHING',
      conviction: 3,
      symbols: ['AMD'],
      body: ['## สมมติฐาน', 'ส่วนแบ่ง GPU ศูนย์ข้อมูลเพิ่มขึ้นจากฐานต่ำ', '', '## ความเสี่ยง', '- แข่งกับ NVDA โดยตรง', '- ซอฟต์แวร์ยังตามหลัง'],
    },
    {
      title: 'PTT — ปันผลสูงช่วงน้ำมันฟื้น',
      status: 'READY',
      conviction: 4,
      symbols: ['PTT'],
      body: ['## แผนเข้า–ออก', '- ซื้อเพิ่มเมื่อ yield เกิน 6%', '- ขึ้น XD เดือนหน้า — ถือรับปันผล', '', '## ความเสี่ยง', 'ราคาน้ำมันกลับลงแรง'],
    },
    {
      title: 'PLTR — ขายทำกำไรบางส่วน',
      status: 'ACTED',
      conviction: 4,
      symbols: ['PLTR'],
      body: ['## ผลลัพธ์', 'ขายไปครึ่งหนึ่งหลังราคาขึ้นเกินมูลค่าที่ประเมิน บันทึกไว้ในบันทึกการตัดสินใจแล้ว'],
    },
    {
      title: 'TSLA — รอจังหวะ',
      status: 'DROPPED',
      conviction: 1,
      symbols: ['TSLA'],
      body: ['## เหตุผลที่พับไว้', 'ความผันผวนสูงเกินกรอบความเสี่ยงของพอร์ต และยังประเมินมูลค่าไม่ได้'],
    },
  ]
  const ideaRoot = await createNotePage(userId, { title: 'ไอเดียลงทุน', icon: '🌱' })
  for (const i of ideas) {
    const known = i.symbols.filter((s) => ['COST', 'AMD', 'PTT', 'PLTR', 'TSLA'].includes(s))
    await createNotePage(userId, {
      parentId: ideaRoot.id,
      type: 'IDEA',
      title: i.title,
      props: { status: i.status, conviction: i.conviction, symbols: i.symbols },
      links: known.map((s) => ({ entityType: 'INSTRUMENT' as const, entityId: ctx.instrumentId(s) })),
      markdown: i.body.join('\n'),
    })
  }
}

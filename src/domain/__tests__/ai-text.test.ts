// AI-04 / AI-15: long AI text fields (rationale, thesis_check, risks …) → paragraphs and lists of short points.
import { describe, expect, it } from 'vitest'
import { readableBlocks, splitLabel } from '../ai-text'

describe('readableBlocks', () => {
  it('AI-15: one point per line starting with "- " becomes a list, each point with its leading label', () => {
    const blocks = readableBlocks('- สรุป: ถือต่อ ยังไม่ต้องทำอะไร\n- ตัวเลข: รายได้ +12% ใน 6 เดือน\n- ไม่มีข่าวใหม่')
    expect(blocks).toEqual([
      {
        type: 'list',
        ordered: false,
        items: [
          { label: 'สรุป', text: 'ถือต่อ ยังไม่ต้องทำอะไร' },
          { label: 'ตัวเลข', text: 'รายได้ +12% ใน 6 เดือน' },
          { label: null, text: 'ไม่มีข่าวใหม่' },
        ],
      },
    ])
  })

  it('AI-15: an older report written on one line as "1) … 2) … 3) …" is split into a numbered list', () => {
    const text =
      '1) ภาพใหญ่: เศรษฐกิจเวียดนามโตเร็ว และการเข้า FTSE EM จะมีเงิน passive ทยอยเข้าถึงปี 2027 (ประมาณการ 1.5–6 พันล้านดอลลาร์) แต่ต่างชาติยังขายสุทธิ ' +
      '2) เทียบกลุ่ม: ผลตอบแทนใกล้ค่าเฉลี่ยกองเวียดนาม ปัญหาไม่ใช่ตัวกอง แต่คือ \'สัดส่วน\' ' +
      '3) ทำไมสับเปลี่ยน: หากตลาดลง 30% (เคยเกิดในปี 2022) พอร์ตรวมจะหายราว 7% การสับเปลี่ยน ~30% (≈148,000 บาท) ไป SCBWORLD(SSF) ' +
      '4) เงื่อนไขภาษี: SSF ต้องถือ 10 ปีนับจากวันซื้อ — ห้ามขาย'
    const [list, ...rest] = readableBlocks(text)
    expect(rest).toEqual([])
    expect(list?.type).toBe('list')
    if (list?.type !== 'list') return
    expect(list.ordered).toBe(true)
    expect(list.items.map((i) => i.label)).toEqual(['ภาพใหญ่', 'เทียบกลุ่ม', 'ทำไมสับเปลี่ยน', 'เงื่อนไขภาษี'])
    expect(list.items[2]!.text).toContain('(เคยเกิดในปี 2022)')
    expect(list.items[3]!.text).toBe('SSF ต้องถือ 10 ปีนับจากวันซื้อ — ห้ามขาย')
  })

  it('AI-15: text before the first number stays a paragraph; "(1) … (2) …" and "1. … 2. … 3. …" also count', () => {
    expect(readableBlocks('เหตุผลหลักมี 2 ข้อ 1) ราคาแพง 2) กำไรชะลอ')).toEqual([
      { type: 'paragraph', text: 'เหตุผลหลักมี 2 ข้อ' },
      { type: 'list', ordered: true, items: [{ label: null, text: 'ราคาแพง' }, { label: null, text: 'กำไรชะลอ' }] },
    ])
    expect(readableBlocks('(1) ราคาแพง (2) กำไรชะลอ')[0]).toMatchObject({ type: 'list', ordered: true, items: [{ text: 'ราคาแพง' }, { text: 'กำไรชะลอ' }] })
    expect(readableBlocks('1. ราคาแพง 2. กำไรชะลอ 3. หนี้สูง')[0]).toMatchObject({ type: 'list', items: [{ text: 'ราคาแพง' }, { text: 'กำไรชะลอ' }, { text: 'หนี้สูง' }] })
  })

  it('AI-15: numbers that are not a list are left alone — a lone "1)", a rank in brackets, decimals, years', () => {
    for (const text of [
      'ซื้อเพิ่มรอบที่ 1) แล้วรอดูงบ',
      'ไตรมาส 1. รายได้โต ไตรมาส 2. ชะลอ',
      'P/E 22.4 เทียบกลุ่ม 18.1 ในปี 2026 (ประมาณการ 1.5–6 พันล้านดอลลาร์)',
      'ผู้ใช้ไม่ได้ระบุเหตุผลที่ถือ — เรื่องเล่ายังจริง แต่ราคาไม่ตอบสนอง: ดัชนีต่ำกว่าสิ้น ส.ค. ~9.7%',
    ]) {
      expect(readableBlocks(text)).toEqual([{ type: 'paragraph', text }])
    }
    const ranked = readableBlocks('1) ผลงาน: ดีกว่ากลุ่ม (อันดับ 2) ของปีนี้ 2) ค่าธรรมเนียม: ต่ำ')
    expect(ranked[0]).toMatchObject({ type: 'list', items: [{ label: 'ผลงาน', text: 'ดีกว่ากลุ่ม (อันดับ 2) ของปีนี้' }, { label: 'ค่าธรรมเนียม', text: 'ต่ำ' }] })
  })

  it('AI-05: an action-item body keeps its shape — blank lines split paragraphs, "•" lines become a list', () => {
    const body = 'เหตุผล\nคำแนะนำเปลี่ยนจาก "ถือต่อ" เป็น "สับเปลี่ยน"\n\nก่อนสับเปลี่ยน\n• ตรวจค่าธรรมเนียม\n• ดูเวลาตัดรอบ\n\nกด "รับ" เพื่อร่างรายการ'
    expect(readableBlocks(body)).toEqual([
      { type: 'paragraph', text: 'เหตุผล\nคำแนะนำเปลี่ยนจาก "ถือต่อ" เป็น "สับเปลี่ยน"' },
      { type: 'paragraph', text: 'ก่อนสับเปลี่ยน' },
      { type: 'list', ordered: false, items: [{ label: null, text: 'ตรวจค่าธรรมเนียม' }, { label: null, text: 'ดูเวลาตัดรอบ' }] },
      { type: 'paragraph', text: 'กด "รับ" เพื่อร่างรายการ' },
    ])
  })

  it('AI-15: numbered lines and bullets separated by blank lines stay one list; empty input gives nothing', () => {
    expect(readableBlocks('1. ราคาแพง\n\n2. กำไรชะลอ')).toEqual([{ type: 'list', ordered: true, items: [{ label: null, text: 'ราคาแพง' }, { label: null, text: 'กำไรชะลอ' }] }])
    expect(readableBlocks('- a\r\n\r\n- b')).toMatchObject([{ type: 'list', ordered: false, items: [{ text: 'a' }, { text: 'b' }] }])
    expect(readableBlocks('  \n ')).toEqual([])
    expect(readableBlocks(null)).toEqual([])
  })
})

describe('splitLabel', () => {
  it('AI-15: a short lead before ": " is the label; Markdown bold is read as a label and never shown as asterisks', () => {
    expect(splitLabel('ภาพใหญ่: เศรษฐกิจโตเร็ว')).toEqual({ label: 'ภาพใหญ่', text: 'เศรษฐกิจโตเร็ว' })
    expect(splitLabel('**ความเสี่ยง:** ค่าเงินผันผวน')).toEqual({ label: 'ความเสี่ยง', text: 'ค่าเงินผันผวน' })
    expect(splitLabel('**ความเสี่ยง** ค่าเงินผันผวน')).toEqual({ label: 'ความเสี่ยง', text: 'ค่าเงินผันผวน' })
    expect(splitLabel('กำไร **โต 20%** ต่อปี')).toEqual({ label: null, text: 'กำไร โต 20% ต่อปี' })
  })

  it('AI-15: times, links and long sentences are not labels', () => {
    for (const text of [
      'ประกาศงบเวลา 20:30 น.',
      'ดูที่ https://example.com/a: b',
      'เพราะรายได้จากศูนย์ข้อมูลโตต่อเนื่องสามไตรมาสติดและบริษัทยังปรับเป้าทั้งปีขึ้นอีกครั้ง: ถือต่อ',
      '10: ไม่ใช่หัวข้อ',
    ]) {
      expect(splitLabel(text).label).toBeNull()
    }
  })
})

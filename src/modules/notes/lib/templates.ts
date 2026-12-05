/**
 * NOTE-04: built-in Thai page templates as BlockNote PARTIAL blocks (string content, string table cells, no ids —
 * BlockNote assigns ids on first load). One template per note type; the headings are the thinking prompts.
 */
import type { NoteBlock } from '@/domain/markdown'
import type { IdeaStatus, NoteType } from '@/domain/enums'
import type { PastelName } from '@/theme/tokens'

export const NOTE_TYPE_META: Record<NoteType, { icon: string; tone: PastelName }> = {
  GENERAL: { icon: '📄', tone: 'grey' },
  IDEA: { icon: '💡', tone: 'butter' },
  THESIS: { icon: '🎯', tone: 'lavender' },
  RESEARCH: { icon: '🔬', tone: 'sky' },
  JOURNAL: { icon: '📓', tone: 'peach' },
  REVIEW: { icon: '🧭', tone: 'mint' },
  AI_RESEARCH: { icon: '🤖', tone: 'lilac' },
}

export const IDEA_STATUS_TONE: Record<IdeaStatus, PastelName> = {
  NEW: 'grey',
  RESEARCHING: 'sky',
  READY: 'butter',
  ACTED: 'mint',
  DROPPED: 'coral',
}

/** Types the user can pick when creating a page (AI_RESEARCH pages are written by Claude). */
export const USER_NOTE_TYPES = ['GENERAL', 'IDEA', 'THESIS', 'RESEARCH', 'JOURNAL', 'REVIEW'] as const satisfies readonly NoteType[]

export type TemplateKey = Exclude<NoteType, 'GENERAL' | 'AI_RESEARCH'>
export const TEMPLATE_KEYS = ['IDEA', 'THESIS', 'RESEARCH', 'JOURNAL', 'REVIEW'] as const satisfies readonly TemplateKey[]

const h2 = (text: string): NoteBlock => ({ type: 'heading', props: { level: 2 }, content: text })
const p = (text = ''): NoteBlock => (text ? { type: 'paragraph', content: text } : { type: 'paragraph' })
const hint = (text: string): NoteBlock => ({
  type: 'paragraph',
  content: [{ type: 'text', text, styles: { italic: true, textColor: 'gray' } }],
})
const quote = (text: string): NoteBlock => ({ type: 'quote', content: text })
const bullet = (text = ''): NoteBlock => (text ? { type: 'bulletListItem', content: text } : { type: 'bulletListItem' })
const check = (text: string): NoteBlock => ({ type: 'checkListItem', content: text })
const table = (rows: readonly (readonly string[])[]): NoteBlock => ({
  type: 'table',
  content: { type: 'tableContent', headerRows: 1, rows: rows.map((cells) => ({ cells: [...cells] })) },
})

const TEMPLATES: Record<TemplateKey, () => NoteBlock[]> = {
  IDEA: () => [
    quote('ไอเดียนี้คืออะไร — เขียนให้จบในหนึ่งประโยค'),
    h2('สมมติฐาน'),
    hint('เราเชื่อว่าอะไรจะเกิดขึ้น และทำไมตลาดยังไม่ได้ให้ราคากับเรื่องนี้'),
    p(),
    h2('ทำไมตอนนี้'),
    hint('มีอะไรเปลี่ยนไป: ผลประกอบการ นโยบาย ราคา หรือข่าว'),
    p(),
    h2('ตัวเลขสำคัญ'),
    table([
      ['ตัวชี้วัด', 'ตอนนี้', 'ที่คาดไว้', 'ที่มา'],
      ['รายได้ / กำไรโต', '', '', ''],
      ['P/E หรือ P/BV', '', '', ''],
      ['ปันผล', '', '', ''],
    ]),
    h2('ความเสี่ยง'),
    bullet('อะไรที่จะทำให้สมมติฐานนี้ผิด'),
    bullet(),
    h2('แผนเข้า–ออก'),
    check('ราคาที่อยากเข้า / ทยอยซื้อกี่ไม้'),
    check('ขนาดที่จะถือ (ไม่เกินกี่ % ของพอร์ต)'),
    check('เงื่อนไขที่จะขายหรือเลิกสนใจ'),
  ],
  THESIS: () => [
    quote('ถือตัวนี้เพราะอะไร — สรุปให้ตัวเองในอนาคตอ่านแล้วเข้าใจทันที'),
    h2('เหตุผลที่ถือ'),
    bullet('ธุรกิจทำเงินจากอะไร และได้เปรียบคู่แข่งตรงไหน'),
    bullet('อะไรจะทำให้มูลค่าเพิ่มขึ้นใน 3–5 ปี'),
    h2('ตัวชี้วัดที่ต้องตาม'),
    table([
      ['ตัวชี้วัด', 'ระดับที่สบายใจ', 'ระดับที่ต้องทบทวน'],
      ['', '', ''],
      ['', '', ''],
    ]),
    h2('เงื่อนไขที่จะขาย'),
    check('เหตุผลที่ถือไม่เป็นจริงแล้ว'),
    check('น้ำหนักในพอร์ตเกินกรอบที่ตั้งไว้'),
    check('เจอโอกาสที่ดีกว่าอย่างชัดเจน'),
    h2('บันทึกการทบทวน'),
    hint('เพิ่มหนึ่งบรรทัดทุกครั้งที่ทบทวน: วันที่ — อะไรเปลี่ยน — ยังถือต่อไหม'),
    bullet(),
  ],
  RESEARCH: () => [
    h2('คำถามที่อยากตอบ'),
    p(),
    h2('สิ่งที่พบ'),
    bullet(),
    h2('ตัวเลขและแหล่งอ้างอิง'),
    table([
      ['ข้อมูล', 'ค่า', 'แหล่งที่มา'],
      ['', '', ''],
    ]),
    h2('สรุป — แล้วจะทำอะไรต่อ'),
    check(''),
  ],
  JOURNAL: () => [
    h2('ตัดสินใจอะไร'),
    hint('ซื้อ / ขาย / ถือต่อ / ไม่ทำอะไร — ตัวไหน เท่าไร ราคาเท่าไร'),
    p(),
    h2('เหตุผล'),
    bullet(),
    h2('อารมณ์ตอนนั้น'),
    hint('มั่นใจ กลัวตกรถ กังวล เบื่อ? เขียนตามจริง — ไว้ดูย้อนหลังว่าอารมณ์พาไปทางไหน'),
    p(),
    h2('จะวัดผลเมื่อไร'),
    check('วันที่จะกลับมาดู และจะดูจากอะไรว่าตัดสินใจถูก'),
  ],
  REVIEW: () => [
    h2('ช่วงที่ผ่านมาเกิดอะไรขึ้น'),
    bullet(),
    h2('อะไรที่ทำได้ดี'),
    bullet(),
    h2('อะไรที่อยากทำต่างออกไป'),
    bullet(),
    h2('สิ่งที่จะทำต่อ'),
    check(''),
  ],
}

export function isTemplateKey(key: string): key is TemplateKey {
  return (TEMPLATE_KEYS as readonly string[]).includes(key)
}

/** Content of a built-in template, or [] for an unknown key / GENERAL (a blank page). Case-insensitive. */
export function templateContent(key: string | null | undefined): NoteBlock[] {
  const k = (key ?? '').toUpperCase()
  return isTemplateKey(k) ? TEMPLATES[k]() : []
}

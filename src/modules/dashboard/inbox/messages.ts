import { defineMessages } from '@/i18n'

/** Strings of the inbox priority list and the AI view on rule cards (DASH-03). */
export const inboxMessages = defineMessages({
  th: {
    group: {
      urgent: 'เร่งด่วน — ต้องตัดสินใจ',
      soon: 'ใกล้ครบกำหนด (ภายใน 7 วัน)',
      consider: 'ควรพิจารณา',
      info: 'แจ้งให้ทราบ',
    },
    groupHint: {
      urgent: '',
      soon: 'เรียงจากวันครบกำหนดที่ใกล้ที่สุด',
      consider: 'เรียงจากจำนวนเงินที่เกี่ยวข้องมากที่สุด',
      info: 'ไม่ต้องตัดสินใจ — อ่านแล้วกด "รับทราบ"',
    },
    showMore: (n: number) => `ดูอีก ${n} รายการ`,
    showLess: 'ย่อรายการ',
    aiAgrees: 'AI เห็นด้วย',
    aiViewTitle: 'มุมมองจาก AI',
    aiViewHint: 'รายงานของ AI พูดถึงเรื่องเดียวกันนี้ จึงรวมไว้ในรายการเดียว',
    aiViewOpen: 'อ่านในรายงาน AI',
  },
  en: {
    group: {
      urgent: 'Urgent — decide now',
      soon: 'Due soon (within 7 days)',
      consider: 'To consider',
      info: 'For your information',
    },
    groupHint: {
      urgent: '',
      soon: 'Nearest due date first',
      consider: 'Largest amount first',
      info: 'No decision needed — read and acknowledge',
    },
    showMore: (n: number) => `Show ${n} more`,
    showLess: 'Show less',
    aiAgrees: 'AI agrees',
    aiViewTitle: 'The AI’s view',
    aiViewHint: 'An AI report talks about the same thing, so it is merged into this item',
    aiViewOpen: 'Read in the AI report',
  },
})

/** Strings of the shared UI kit itself (instrument picker, glossary). Module texts live with their modules. */
import { defineMessages } from '@/i18n'

export const uiMessages = defineMessages({
  th: {
    picker: {
      label: 'หลักทรัพย์ / กองทุน',
      placeholder: 'พิมพ์ชื่อย่อ เช่น AAPL, PTT, K-USA',
      notFound: 'ไม่พบ ลองพิมพ์ชื่อย่อให้ครบ',
      typeToSearch: 'พิมพ์เพื่อค้นหา',
      searching: 'กำลังค้นหา…',
      createFailed: 'เพิ่มหลักทรัพย์นี้ไม่สำเร็จ ลองเลือกอีกครั้ง',
    },
    /** one plain sentence per term — shown when the user taps a dotted word (`<Term>`) */
    glossary: {
      ips: 'แผนลงทุน (IPS = Investment Policy Statement): สิ่งที่คุณเขียนไว้ล่วงหน้าว่าพอร์ตนี้จะถืออะไร สัดส่วนเท่าไร และจะปรับเมื่อไร',
      thesis: 'Thesis คือเหตุผลที่คุณถือหุ้นตัวนี้ และเงื่อนไขที่จะทำให้ขาย เขียนไว้เพื่อกลับมาตรวจว่ายังจริงอยู่ไหม',
      rebalance: 'ปรับสัดส่วน (Rebalance): ขายส่วนที่โตเกินและซื้อส่วนที่ขาด ให้พอร์ตกลับมาตรงกับแผน',
      drift: 'ส่วนต่างจากเป้า: น้ำหนักจริงของสินทรัพย์ลบด้วยน้ำหนักที่ตั้งเป้าไว้ ยิ่งห่างแปลว่าความเสี่ยงต่างจากที่ตั้งใจ',
      dca: 'DCA: ลงทุนจำนวนเท่าเดิมเป็นประจำ (เช่น ทุกเดือน) ไม่ต้องจับจังหวะตลาด',
      nav: 'NAV คือราคาต่อหน่วยของกองทุน คำนวณจากมูลค่าทรัพย์สินของกองหารจำนวนหน่วย ประกาศวันละครั้ง',
      twr: 'TWR: ผลตอบแทนของตัวพอร์ตเอง ไม่นับผลจากจังหวะที่คุณเติมหรือถอนเงิน ใช้เทียบกับดัชนี',
      xirr: 'XIRR: ผลตอบแทนต่อปีของเงินคุณจริง ๆ โดยนับจังหวะและจำนวนที่เติมหรือถอนด้วย',
      yieldOnCost: 'ปันผลเทียบต้นทุน: เงินปันผลต่อปีหารด้วยเงินที่คุณจ่ายซื้อ (ไม่ใช่ราคาตลาดวันนี้)',
      lookThrough: 'Look-through: นับหุ้นที่อยู่ข้างใน ETF/กองทุนรวมด้วย เพื่อดูว่าจริง ๆ แล้วถือบริษัทหรือกลุ่มใดมากแค่ไหน',
      drawdown: 'ลดลงจากจุดสูงสุด (Drawdown): มูลค่าตอนนี้ต่ำกว่าจุดสูงสุดที่เคยไปถึงกี่เปอร์เซ็นต์',
      role: 'บทบาทในพอร์ต: Core = แกนหลักถือยาว · Growth = หวังเติบโต ผันผวนกว่า · Dividend = เน้นปันผล · Speculative = เก็งกำไร ควรเป็นส่วนน้อย',
    },
  },
  en: {
    picker: {
      label: 'Stock / fund',
      placeholder: 'Type a ticker, e.g. AAPL, PTT, K-USA',
      notFound: 'Not found — try the full ticker',
      typeToSearch: 'Type to search',
      searching: 'Searching…',
      createFailed: 'Could not add this instrument — pick it again',
    },
    glossary: {
      ips: 'Investment plan (IPS = Investment Policy Statement): what you wrote down in advance — what this portfolio holds, in what weights, and when to adjust',
      thesis: 'Thesis: why you hold this stock and what would make you sell, written down so you can check whether it still holds',
      rebalance: 'Rebalance: sell what has grown past its target and buy what is short, so the portfolio matches the plan again',
      drift: 'Drift: the actual weight of an asset minus its target weight. The larger it is, the further the risk is from what you intended',
      dca: 'DCA: investing the same amount regularly (e.g. monthly) instead of timing the market',
      nav: 'NAV: the price of one fund unit — the fund’s assets divided by its units, published once a day',
      twr: 'TWR: the return of the portfolio itself, ignoring when you added or withdrew money. Use it to compare with an index',
      xirr: 'XIRR: the yearly return on your actual money, counting when and how much you added or withdrew',
      yieldOnCost: 'Yield on cost: yearly dividends divided by what you paid (not today’s price)',
      lookThrough: 'Look-through: also counting the stocks inside ETFs and funds, to see how much of a company or sector you really hold',
      drawdown: 'Drawdown: how far the value is below the highest point it has reached',
      role: 'Role in the portfolio: Core = long-term base · Growth = higher growth, more volatile · Dividend = income · Speculative = a bet, keep it small',
    },
  },
})

export type GlossaryKey = keyof (typeof uiMessages)['th']['glossary']

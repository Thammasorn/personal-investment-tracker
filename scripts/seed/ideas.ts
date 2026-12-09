/**
 * Demo data for the ideas page (IDEA-01…08 proposed): the market-regime indices, statements for
 * the demo stocks, "my styles", and one weekly STOCK_IDEAS report posted through the real ingest
 * service (two new names plus one the demo owner already holds, which the app refuses). Idempotent:
 * the report id is the ISO week, and re-sending it creates nothing.
 */
import { parseAiReport } from '@/domain/ai-report'
import { isoWeekKey } from '@/domain/dates'
import { ingestReportWithIdeas } from '@/server/ideas/ingest'
import { saveIdeaSettings } from '@/server/ideas/store'
import { refreshFundamentals } from '@/server/market/fundamentals'
import { refreshRegimeIndices } from '@/server/market/regime'
import type { SeedContext } from '../seed-demo'

export async function seed(ctx: SeedContext) {
  const { userId, today } = ctx
  await refreshRegimeIndices()
  await refreshFundamentals()
  await saveIdeaSettings(userId, { styles: ['GROWTH', 'DIVIDEND'], note: 'ชอบธุรกิจที่เข้าใจง่าย ไม่เอาหุ้นที่ยังขาดทุน' })

  const raw = {
    report_id: `${isoWeekKey(today)}-ideas`,
    type: 'STOCK_IDEAS',
    period: { start: today, end: today },
    summary: [
      'ตลาดสหรัฐฯ ยังเป็นขาขึ้น ส่วนตลาดไทยยังต้องระวัง',
      'รอบนี้มี 2 ไอเดียที่เข้าแนว Growth และปันผลตามที่คุณเลือก',
      'ทั้งสองตัวควรดูงบไตรมาสถัดไปก่อนตัดสินใจ',
    ],
    market_context: '- สหรัฐ: ดัชนีอยู่เหนือเส้นค่าเฉลี่ย 200 วัน\n- ไทย: ดัชนียังแกว่งใกล้เส้นค่าเฉลี่ย',
    ideas: [
      {
        symbol: 'V',
        market: 'US',
        name: 'Visa Inc.',
        lenses: ['GROWTH', 'MOMENTUM'],
        headline: 'เครือข่ายชำระเงินระดับโลก รายได้และกำไรโตสม่ำเสมอ (ตัวอย่างสำหรับบัญชีเดโม)',
        why: '- ธุรกิจ: เก็บค่าธรรมเนียมจากทุกรายการที่วิ่งผ่านเครือข่าย ไม่ต้องรับความเสี่ยงสินเชื่อ\n- ลักษณะ: อัตรากำไรสูงและใช้เงินลงทุนน้อย\n- บทบาท: ช่วยกระจายออกจากหุ้นเทคที่พอร์ตถืออยู่มาก',
        risks: '- กฎระเบียบ: ถูกตรวจสอบเรื่องค่าธรรมเนียมในหลายประเทศ\n- ราคา: หุ้นคุณภาพแบบนี้มักซื้อขายที่ P/E สูง',
        what_to_check: '- งบไตรมาสถัดไป: ปริมาณธุรกรรมยังโตไหม\n- เทียบราคา: P/E เทียบกับค่าเฉลี่ยของตัวเอง',
        entry_note: '- ทยอยเป็นไม้: ไม่จำเป็นต้องซื้อครั้งเดียว',
        conviction: 3,
        sources: ['https://investor.visa.com/'],
      },
      {
        symbol: 'BBL',
        market: 'SET',
        name: 'Bangkok Bank',
        lenses: ['DIVIDEND', 'VALUE'],
        headline: 'ธนาคารขนาดใหญ่ จ่ายปันผลสม่ำเสมอ ซื้อขายต่ำกว่ามูลค่าทางบัญชี (ตัวอย่างสำหรับบัญชีเดโม)',
        why: '- ธุรกิจ: ธนาคารพาณิชย์รายใหญ่ ฐานลูกค้าธุรกิจกว้าง\n- ปันผล: จ่ายทุกปี\n- บทบาท: เพิ่มน้ำหนักหุ้นปันผลไทยที่พอร์ตยังมีน้อย',
        risks: '- วัฏจักร: กำไรธนาคารขึ้นกับดอกเบี้ยและคุณภาพสินเชื่อ\n- การเติบโต: สินเชื่อโตช้าในเศรษฐกิจที่ชะลอ',
        what_to_check: '- หนี้เสีย (NPL) และการตั้งสำรองในงบล่าสุด\n- อัตราการจ่ายปันผลเทียบกำไร',
        conviction: 3,
        sources: ['https://www.bangkokbank.com/th-TH/Investor-Relations'],
      },
      // already held by the demo owner → the app answers ALREADY_KNOWN and stores nothing for it
      { symbol: 'NVDA', market: 'US', headline: 'ถืออยู่แล้ว — ใช้ทดสอบว่าระบบไม่รับชื่อซ้ำ' },
    ],
    recommendations: [],
    disclaimer: 'ข้อมูลประกอบการตัดสินใจ ไม่ใช่คำแนะนำการลงทุน',
  }
  const parsed = parseAiReport(raw)
  if (!parsed.ok) throw new Error(`seed/ideas: demo report is invalid — ${JSON.stringify(parsed.issues)}`)
  await ingestReportWithIdeas(userId, parsed.data, raw)
}

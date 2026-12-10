/**
 * AI-18 demo: questions left for the AI in a few places — one answered on a goal (with a comparison
 * table), one each on the tax page and on a sinking fund, a thread on a stock whose follow-up still
 * waits, one about all portfolios that is not urgent, and a general one already read. The answers go through the real ingest as a
 * QUESTION_ANSWERS report. Idempotent: skipped when the user already has questions.
 */
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { aiQuestions, buckets, goals } from '@/db/schema'
import { parseAiReport } from '@/domain/ai-report'
import { ingestReport } from '@/server/ai/ingest'
import { askQuestion, markAnswersSeen } from '@/server/ai/questions'
import type { SeedContext } from '../seed-demo'

export async function seedQuestions(ctx: SeedContext) {
  const { userId, today } = ctx
  const [existing] = await db.select({ id: aiQuestions.id }).from(aiQuestions).where(eq(aiQuestions.userId, userId)).limit(1)
  if (existing) return
  const [goal] = await db.select().from(goals).where(eq(goals.userId, userId)).orderBy(goals.priority, goals.createdAt).limit(1)
  const tsla = ctx.instrumentId('TSLA')

  const general = await askQuestion(userId, { scope: { type: 'GENERAL', id: null }, body: 'ถ้าดอกเบี้ยสหรัฐลดลงปีหน้า พอร์ตฉันได้หรือเสีย' })
  const stock = await askQuestion(userId, { scope: { type: 'INSTRUMENT', id: tsla }, body: 'ฉันคิดว่า TSLA แพงไปแล้ว ควรลดน้ำหนักก่อนงบไตรมาสหน้าไหม' })
  const goalQ = goal
    ? await askQuestion(userId, { scope: { type: 'GOAL', id: goal.id }, body: 'เพื่อให้ถึงเป้าหมายนี้ ควรลงทุนหุ้นรายตัวหรือซื้อกองทุนดี เมื่อเทียบข้อจำกัดด้านภาษีเงินได้' })
    : null
  const [bucket] = await db.select({ id: buckets.id }).from(buckets).where(eq(buckets.portfolioId, ctx.portfolioId('bucketTax'))).limit(1)
  const taxQ = await askQuestion(userId, { scope: { type: 'TAX', id: null }, body: 'ถ้าเงินไม่พอซื้อครบทั้ง RMF และ ThaiESG ปีนี้ ควรซื้ออย่างไหนก่อน' })
  const bucketQ = bucket
    ? await askQuestion(userId, { scope: { type: 'BUCKET', id: bucket.id }, body: 'ถ้าขาย TISCO วันนี้แล้วขาดทุนนิดหน่อย ยังควรขายก่อนถึงวันใช้เงินไหม' })
    : null
  const answered = [general, stock, goalQ, taxQ, bucketQ].filter(Boolean).length

  const raw = {
    report_id: `${today}-answers-demo`,
    type: 'QUESTION_ANSWERS',
    generated_at: `${today}T08:40:00+07:00`,
    summary: [`ตอบคำถามที่ฝากไว้ ${answered} ข้อ: เป้าหมาย ลดหย่อนภาษี เงินพัก หุ้น TSLA และผลของดอกเบี้ยสหรัฐ`, 'ไม่มีรายการใหม่ที่ต้องซื้อขายนอกจากที่อยู่ในสิ่งที่ต้องทำแล้ว'],
    question_answers: [
      {
        id: general.id,
        answer:
          '- สรุป: โดยรวมได้ประโยชน์เล็กน้อย เพราะพอร์ตส่วนใหญ่เป็นหุ้นเติบโตและกองตราสารหนี้\n- หุ้นเติบโต: ดอกเบี้ยที่ลดลงมักหนุนมูลค่าหุ้นที่กำไรอยู่ไกลในอนาคต\n- ค่าเงิน: ถ้าดอลลาร์อ่อนตาม มูลค่าพอร์ต US เมื่อคิดเป็นบาทจะลดลงบางส่วน\n- ข้อควรระวัง: ถ้าดอกเบี้ยลดเพราะเศรษฐกิจชะลอแรง กำไรบริษัทจะลดลงด้วย',
        sources: ['https://www.federalreserve.gov/monetarypolicy.htm'],
      },
      {
        id: stock.id,
        answer:
          '- สรุป: เห็นด้วยบางส่วน — ราคาแพงกว่ากลุ่มจริง แต่ยังไม่ถึงเงื่อนไขขายที่คุณเขียนไว้\n- ตัวเลข: น้ำหนักในพอร์ตยังไม่เกินเกณฑ์รายตัวที่ตั้งไว้\n- ทางเลือก: ถ้ากังวลผลงบ ลดราว 20% ของจำนวนที่ถือก็พอให้นอนหลับ โดยไม่ทิ้งเหตุผลที่ถือ\n- จะเช็คอีกครั้ง: หลังประกาศงบไตรมาสหน้า',
        sources: ['https://ir.tesla.com/'],
      },
      ...(goalQ
        ? [
            {
              id: goalQ.id,
              answer:
                '- สรุป: ใช้กองทุนเป็นแกนหลัก แล้วเก็บหุ้นรายตัวไว้ไม่เกินราว 20–30% ของเงินเป้าหมายนี้\n- ภาษี: กองทุนลดหย่อน (RMF / ThaiESG) ได้คืนภาษีตามฐานภาษีของคุณทันทีในปีที่ซื้อ ซึ่งหุ้นรายตัวไม่มี\n- เงื่อนไข: เงินในกองลดหย่อนถูกล็อกตามกฎของแต่ละประเภท จึงเหมาะกับเป้าหมายระยะยาวเท่านั้น\n- หุ้นรายตัว: กำไรจากการขายหุ้นไทยในตลาดไม่เสียภาษี แต่ปันผลถูกหัก ณ ที่จ่าย และต้องใช้เวลาติดตามมากกว่า\n- สิ่งที่ควรทำต่อ: ใช้สิทธิลดหย่อนที่เหลือของปีนี้ก่อนวันตัดรอบ',
              detail_markdown:
                '| ทางเลือก | สิทธิทางภาษี | ข้อจำกัด | เหมาะกับ |\n| --- | --- | --- | --- |\n| กองทุนลดหย่อน (RMF / ThaiESG) | หักลดหย่อนได้ในปีที่ซื้อ | ต้องถือตามเงื่อนไขของแต่ละประเภท | เป้าหมายระยะยาว |\n| กองทุนรวมทั่วไป / ETF | ไม่มีสิทธิลดหย่อน | ไม่ล็อกเงิน | แกนหลักที่ยืดหยุ่น |\n| หุ้นรายตัว | กำไรขายหุ้นไทยในตลาดได้รับยกเว้น ปันผลหัก ณ ที่จ่าย | ต้องติดตามเอง กระจายความเสี่ยงยากกว่า | ส่วนเสริม |\n\nตัวเลขสิทธิที่เหลือและอัตราภาษีของคุณอยู่ในหน้าวางแผนลดหย่อนภาษี',
              sources: ['https://www.rd.go.th/', 'https://www.sec.or.th/'],
            },
          ]
        : []),
      {
        id: taxQ.id,
        answer:
          '- สรุป: ซื้อ ThaiESG ก่อน แล้วใช้เงินที่เหลือซื้อ RMF\n- ระยะถือ: ThaiESG ถือ 5 ปีนับจากวันที่ซื้อ ส่วน RMF ต้องถือถึงอายุ 55\n- สิทธิ: ThaiESG มีวงเงินของตัวเอง ไม่กินเพดานรวมของกลุ่มเกษียณ\n- ภาษี: ประหยัดได้เท่ากันต่อบาทที่ซื้อ เพราะอยู่ฐานภาษีเดียวกัน\n- ข้อควรระวัง: RMF ต้องซื้อต่อเนื่องอย่างน้อยปีเว้นปี ปีนี้ซื้อไปแล้วจึงไม่ผิดเงื่อนไข',
        sources: ['https://www.rd.go.th/', 'https://www.sec.or.th/'],
      },
      ...(bucketQ
        ? [
            {
              id: bucketQ.id,
              answer:
                '- สรุป: ควรขาย — เงินก้อนนี้มีวันใช้ที่เลื่อนไม่ได้ จึงไม่ควรรอให้ราคากลับมา\n- เทียบกัน: ขาดทุนเล็กน้อยวันนี้เป็นจำนวนที่รู้แน่ แต่ถ้าถือต่อแล้วราคาลงแรงจะซื้อกองลดหย่อนได้ไม่ครบ\n- ปันผล: ไม่มีรอบจ่ายก่อนวันใช้เงิน การถือต่อจึงไม่ได้อะไรเพิ่ม\n- ถ้ายังชอบหุ้นตัวนี้: ซื้อกลับในพอร์ตหุ้นไทยปันผล ซึ่งไม่มีกำหนดใช้เงิน',
              sources: ['https://www.set.or.th/'],
            },
          ]
        : []),
    ],
    recommendations: [],
    disclaimer: 'ข้อมูลประกอบการตัดสินใจ ไม่ใช่คำแนะนำการลงทุน',
  }
  const parsed = parseAiReport(raw)
  if (!parsed.ok) throw new Error(`seed/ai-questions: invalid demo report — ${parsed.issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`)
  await ingestReport(userId, parsed.data, raw, { notify: false })
  await markAnswersSeen(userId, [general.id])

  // still waiting: a follow-up on the stock, and a question about all portfolios that is not urgent
  await askQuestion(userId, { scope: { type: 'INSTRUMENT', id: tsla }, body: 'ถ้าลด 20% ควรย้ายเงินส่วนนั้นไปไว้ที่ไหน', parentId: stock.id })
  await askQuestion(userId, { scope: { type: 'ALLOCATION', id: null }, body: 'พอร์ตรวมของฉันกระจุกในหุ้นเทคมากเกินไปไหม ควรมีตราสารหนี้เพิ่มหรือเปล่า', urgency: 'NEXT_RUN' })
}

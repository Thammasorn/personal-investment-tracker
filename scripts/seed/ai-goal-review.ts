/**
 * GOAL-10 demo: one "ขอ AI ช่วยปรับพอร์ตให้ถึงเป้า" answer for the first goal, posted through the real
 * ingest (→ goal review on the goal page, inbox item, note page linked to the goal). The proposal
 * moves a little from stocks into bonds and raises the monthly contribution, so the page shows a
 * before → after the app re-simulated. Idempotent: the report_id carries the date.
 */
import { parseAiReport } from '@/domain/ai-report'
import { ingestReport } from '@/server/ai/ingest'
import { computeValuation } from '@/server/core/valuation'
import { getGoalRiskModels, getGoalSummaries } from '@/server/goals'
import type { SeedContext } from '../seed-demo'

export async function seedGoalReview(ctx: SeedContext) {
  const { userId, today } = ctx
  const valuation = await computeValuation(userId, { today })
  const goals = await getGoalSummaries(userId, valuation)
  const models = await getGoalRiskModels(userId, goals, valuation)
  const goal = goals.find((g) => models.has(g.id) && g.verdict !== 'ACHIEVED')
  if (!goal) return
  const model = models.get(goal.id)!
  const us = valuation.portfolios.find((p) => p.id === ctx.portfolioId('us'))
  const top = us?.holdings.slice().sort((a, b) => b.valueThb - a.valueThb)[0]
  const growth = model.mix.filter((m) => m.group !== 'CASH_LIKE' && m.group !== 'BOND')
  const growthTotal = growth.reduce((a, m) => a + m.weightPct, 0)
  const proposed = [
    ...growth.map((m) => ({ group: m.group, weight_pct: Math.round((m.weightPct / growthTotal) * 70) })),
    { group: 'BOND', weight_pct: 22 },
    { group: 'CASH_LIKE', weight_pct: 8 },
  ]
  const monthly = Math.ceil((goal.monthlyContribution * 1.15) / 500) * 500

  const raw = {
    report_id: `goal-${goal.id.slice(0, 8)}-${today}-demo`,
    type: 'GOAL_PLAN_REVIEW',
    generated_at: `${today}T09:00:00+07:00`,
    summary: [
      `เป้าหมาย "${goal.name}" มีโอกาสถึงตามแผนตอนนี้ แต่เงินเกือบทั้งหมดอยู่ในหุ้น ปีที่ตลาดแย่อาจลดลงเกือบ 30%`,
      `เสนอให้ย้ายราว 20% ไปตราสารหนี้ และเพิ่มเงินเติมเป็นเดือนละ ${monthly.toLocaleString('th-TH')} บาท`,
      'โอกาสถึงเป้ายังใกล้เดิม แต่กรณีตลาดแย่เสียหายน้อยลงและความผันผวนอยู่ในกรอบ',
    ],
    goal_reviews: [
      {
        goal_ref: goal.id,
        summary: `ลดหุ้นจากราว ${Math.round(model.growthPct)}% เหลือ 70% ใส่ตราสารหนี้ 22% และเติมเพิ่มเป็นเดือนละ ${monthly.toLocaleString('th-TH')} บาท — โอกาสใกล้เดิม แต่ปีแย่ ๆ เจ็บน้อยลง`,
        proposed_mix: proposed,
        monthly_contribution_thb: monthly,
        rationale:
          '- สรุป: แผนตอนนี้ถึงเป้าได้ แต่พึ่งหุ้นต่างประเทศเกือบทั้งหมด\n- ทำไม: ความผันผวนราว 15% ต่อปีอยู่ปลายกรอบของระดับความเสี่ยงที่ประเมินไว้\n- ตัวเลข: เติมเพิ่มเล็กน้อยชดเชยผลตอบแทนที่คาดลดลงจากการถือตราสารหนี้',
        risks: '- ตราสารหนี้: ราคาลดลงได้ถ้าดอกเบี้ยขึ้นเร็ว\n- เงินเติม: ต้องทำได้ต่อเนื่องทุกเดือน',
        steps: '- เดือนนี้: ปรับยอดลงทุนประจำเดือนที่โบรกเกอร์\n- ภายในเดือนนี้: ลดหุ้นตัวที่น้ำหนักมากที่สุดตามรายการด้านล่าง แล้วซื้อกองตราสารหนี้ระยะกลาง\n- ทุกปี: กลับมาดูการ์ดโอกาสถึงเป้าอีกครั้ง',
        confidence: 0.6,
        sources: ['https://www.set.or.th/th/market/index/set/overview', 'https://www.bot.or.th/th/statistics/interest-rate.html'],
      },
    ],
    recommendations: top
      ? [
          {
            kind: 'TRIM',
            severity: 'NORMAL',
            target: { goal_ref: goal.id, portfolio_ref: us!.id, symbol: top.symbol, market: top.market, pct: 20 },
            rationale: '- สรุป: ลดตัวที่น้ำหนักมากที่สุดราว 20% เพื่อนำไปลงตราสารหนี้ตามแผนของเป้าหมาย\n- เหตุผล: ลดความผันผวนของเงินก้อนนี้ให้อยู่ในกรอบ',
            risks: '- ภาษี/ค่าธรรมเนียม: การขายมีค่าธรรมเนียมและอาจมีภาษีเงินได้จากต่างประเทศ',
            confidence: 0.6,
            sources: ['https://www.sec.or.th/'],
          },
        ]
      : [],
    disclaimer: 'ข้อมูลประกอบการตัดสินใจ ไม่ใช่คำแนะนำการลงทุน ผู้ใช้เป็นผู้ตัดสินใจเอง',
  }
  const parsed = parseAiReport(raw)
  if (!parsed.ok) throw new Error(`demo goal review invalid: ${JSON.stringify(parsed.issues)}`)
  await ingestReport(userId, parsed.data, raw, { valuation, notify: false })
}

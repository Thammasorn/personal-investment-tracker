/**
 * Demo data for AI: one realistic weekly Claude report posted through the real ingest service
 * (→ recommendations, inbox items, NOTE-08 page, notification) and a demo API token so the
 * tokens page and the AI_STALE rule have something to show. Idempotent: the report_id is the ISO
 * week, a repeated run is a no-op; the token is only created when none exists.
 */
import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { apiTokens, buckets } from '@/db/schema'
import { parseAiReport } from '@/domain/ai-report'
import { addDays, isoWeekKey } from '@/domain/dates'
import { ingestReport } from '@/server/ai/ingest'
import { createApiToken } from '@/server/ai/tokens'
import { getWatchlistForAi } from '@/server/watch/ai-contract'
import type { SeedContext } from '../seed-demo'
import { seedGoalReview } from './ai-goal-review'
import { seedOccasionalReports } from './ai-occasional'
import { seedQuestions } from './ai-questions'
import { seedResearch } from './ai-research'

export async function seed(ctx: SeedContext) {
  const { userId, today } = ctx
  const [bucket] = await db
    .select({ id: buckets.id })
    .from(buckets)
    .where(and(eq(buckets.userId, userId), eq(buckets.portfolioId, ctx.portfolioId('bucketTax'))))
  const esg = ctx.price('K-TNZ-ThaiESG', today)
  const peer = ctx.price('B-TOP-THAIESG', today)
  const tsla = ctx.price('TSLA', today)

  // AI-14: answer one AI_CHECK condition of a buy plan, when the watch module has one
  let watchlistSignals: Record<string, unknown>[] = []
  try {
    const plans = await getWatchlistForAi(userId)
    const plan = plans.find((p) => p.conditions.some((c) => c.type === 'AI_CHECK'))
    const cond = plan?.conditions.find((c) => c.type === 'AI_CHECK')
    if (plan && cond) {
      watchlistSignals = [
        {
          symbol: plan.symbol,
          market: plan.market,
          condition_id: cond.id,
          met: false,
          value: 'P/E 38.4', // above the plan's 35 → not met (keep consistent with met: false)
          note: `ยังไม่ผ่าน: ${cond.text} — ราคาปัจจุบันยังสะท้อนการเติบโตที่คาดไว้สูง รอให้ราคาปรับตัวหรือกำไรไตรมาสถัดไปโตตามคาดก่อน`,
          sources: ['https://www.macrotrends.net/'],
        },
      ]
    }
  } catch {
    watchlistSignals = []
  }

  const raw = {
    report_id: `${isoWeekKey(today)}-weekly`,
    type: 'WEEKLY_PORTFOLIO_REVIEW',
    period: { start: addDays(today, -6), end: today },
    generated_at: `${today}T07:05:00+07:00`,
    summary: [
      'ภาพรวมพอร์ตยังเป็นไปตามแผน — หุ้น US ฟื้นตามตลาด แต่ TSLA ยังลงต่อและห่างจากเหตุผลที่ซื้อไว้',
      `กอง K-TNZ-ThaiESG ให้ผลตอบแทนแพ้ B-TOP-THAIESG ต่อเนื่อง 6 เดือน ควรพิจารณาสับเปลี่ยนภายในประเภท ThaiESG`,
      'เงินพักลดหย่อนปลายปีครบกำหนดในไม่กี่สัปดาห์ แต่ยังมีส่วนที่อยู่ในสินทรัพย์ผันผวน ควรย้ายไปตลาดเงิน',
    ],
    market_context:
      'สัปดาห์นี้ดัชนี S&P 500 บวกราว 1.2% จากความคาดหวังว่าเฟดจะลดดอกเบี้ยต้นปีหน้า ขณะที่ SET ปรับลง 0.8% จากแรงขายของต่างชาติ ค่าเงินบาทแข็งค่าเล็กน้อย',
    body_markdown: [
      '## ภาพรวม',
      '',
      'พอร์ตโดยรวม**ยังอยู่ในกรอบ IPS** ไม่มีพอร์ตใดเกิน band ของการปรับสัดส่วน จุดที่ต้องตัดสินใจมี 3 เรื่องตามรายการด้านล่าง',
      '',
      '## กองลดหย่อน ThaiESG',
      '',
      '| กอง | 3 เดือน | 6 เดือน | 1 ปี |',
      '|---|---|---|---|',
      '| K-TNZ-ThaiESG | −4.1% | −7.9% | −9.6% |',
      '| B-TOP-THAIESG | +1.2% | +2.4% | +3.8% |',
      '',
      `NAV ล่าสุด K-TNZ-ThaiESG ≈ ${esg.toFixed(4)} บาท เทียบ B-TOP-THAIESG ≈ ${peer.toFixed(4)} บาท ส่วนต่างผลตอบแทนมาจากน้ำหนักหุ้นพลังงานและค่าธรรมเนียมที่สูงกว่า`,
      '',
      '## TSLA',
      '',
      `ราคาล่าสุดราว ${tsla.toFixed(2)} USD ยอดส่งมอบไตรมาสล่าสุดต่ำกว่าคาด และไทม์ไลน์ robotaxi เลื่อนออกไป — เหตุผลที่ถือ (robotaxi / energy storage) ยังไม่เห็นความคืบหน้าที่วัดผลได้`,
      '',
      '> ข้อมูลประกอบการตัดสินใจ ไม่ใช่คำแนะนำการลงทุน',
    ].join('\n'),
    portfolio_findings: [
      { portfolio_ref: ctx.portfolioId('us'), status: 'GREEN', finding: 'น้ำหนักรายตัวอยู่ในกรอบ IPS ทั้งหมด หุ้นเทคโนโลยีรวมราว 45% ยังไม่เกินเพดาน', metrics: { drift_pct: 2.1 } },
      { portfolio_ref: ctx.portfolioId('tax'), status: 'YELLOW', finding: 'กอง ThaiESG หนึ่งกองแพ้กองเทียบเคียงต่อเนื่อง และลดลงจากจุดสูงสุดเกินเกณฑ์ที่ตั้งไว้', metrics: { drawdown_pct: -14.2 } },
      { portfolio_ref: ctx.portfolioId('bucketTax'), status: 'RED', finding: 'ครบกำหนดจ่ายในไม่กี่สัปดาห์ แต่ยังมีเงินบางส่วนในสินทรัพย์ผันผวน', metrics: { months_left: 1 } },
    ],
    holding_findings: [
      { symbol: 'TSLA', market: 'US', signal: 'REVIEW_THESIS', finding: 'ยอดส่งมอบต่ำกว่าคาด 2 ไตรมาสติด และไทม์ไลน์ robotaxi เลื่อน', sources: ['https://ir.tesla.com/', 'https://www.reuters.com/business/autos-transportation/'] },
      { symbol: 'NVDA', market: 'US', signal: 'HOLD', finding: 'รายได้ data center โตต่อเนื่อง guidance ไตรมาสหน้าสูงกว่าคาด', sources: ['https://investor.nvidia.com/'] },
      { symbol: 'K-TNZ-ThaiESG', market: 'TH_FUND', signal: 'SWITCH', finding: 'ผลตอบแทน 6 เดือนต่ำกว่าค่าเฉลี่ยกลุ่ม ThaiESG ราว 10%', sources: ['https://www.finnomena.com/fund/'] },
    ],
    recommendations: [
      {
        kind: 'SWITCH_FUND',
        severity: 'NORMAL',
        target: { from: 'K-TNZ-ThaiESG', to: 'B-TOP-THAIESG', amount_thb: 40000, portfolio_ref: ctx.portfolioId('tax') },
        rationale:
          '- สรุป: สับเปลี่ยน K-TNZ-ThaiESG ไป B-TOP-THAIESG ราว 40,000 บาท\n- ผลงาน: แพ้ต่อเนื่อง 6 เดือน (−7.9% เทียบ +2.4%) และค่าธรรมเนียมรวมสูงกว่า\n- ภาษี: ทั้งสองกองเป็นประเภท ThaiESG สับเปลี่ยนกันได้โดยไม่ผิดเงื่อนไข',
        risks: '- เวลา: สับเปลี่ยนข้าม บลจ. ใช้ 2–4 วันทำการ ระหว่างนั้นเงินไม่ได้ลงทุน\n- กระจุกตัว: กองปลายทางถือหุ้นใหญ่ 10 ตัวเป็นหลัก ผันผวนระยะสั้นได้',
        confidence: 0.7,
        sources: ['https://www.finnomena.com/fund/', 'https://www.sec.or.th/'],
      },
      {
        kind: 'REVIEW_THESIS',
        severity: 'NORMAL',
        target: { symbol: 'TSLA', portfolio_ref: ctx.portfolioId('us') },
        rationale: 'เหตุผลที่ถือคือ robotaxi / energy storage แต่ยังไม่มีความคืบหน้าที่วัดได้ และราคาลงเกินเงื่อนไขขายที่เขียนไว้ใกล้ระดับ drawdown 35% แล้ว',
        risks: 'ข่าวเทคโนโลยีใหม่อาจทำให้ราคาเด้งแรง การขายตอนนี้อาจพลาดรอบฟื้น',
        confidence: 0.6,
        sources: ['https://ir.tesla.com/'],
      },
      {
        kind: 'MOVE_BUCKET_TO_SAFE',
        severity: 'CRITICAL',
        target: { bucket_ref: bucket?.id, portfolio_ref: ctx.portfolioId('bucketTax') },
        rationale: 'เงินก้อนนี้ต้องใช้ซื้อกองลดหย่อนก่อนสิ้นปี เหลือเวลาไม่ถึง 3 เดือน ไม่ควรมีสินทรัพย์ที่ราคาขึ้นลงได้',
        risks: 'ถ้าขายตอนนี้อาจขาดทุนเล็กน้อย แต่ป้องกันความเสี่ยงที่ราคาจะลงแรงก่อนวันใช้เงิน',
        confidence: 0.85,
        sources: [],
      },
      {
        kind: 'HOLD',
        severity: 'INFO',
        target: { symbol: 'VOO' },
        rationale: 'กองหลักของพอร์ต US ยังทำหน้าที่ตามแผน DCA ต่อได้ตามปกติ',
        confidence: 0.8,
      },
    ],
    ...(watchlistSignals.length ? { watchlist_signals: watchlistSignals } : {}),
    // DASH-05: market calendar for the dashboard's "next 14 days" (demo dates relative to today)
    upcoming_events: [
      {
        kind: 'MACRO',
        date: addDays(today, 2),
        time: '20:30',
        title: 'ตัวเลขการจ้างงานนอกภาคเกษตรสหรัฐ (Non-farm Payrolls)',
        country: 'US',
        importance: 'HIGH',
        note: 'ถ้าตลาดแรงงานร้อนกว่าคาด Fed อาจลดดอกเบี้ยช้าลง หุ้น US ในพอร์ตอาจผันผวน',
        sources: ['https://www.bls.gov/schedule/news_release/empsit.htm'],
      },
      {
        kind: 'MACRO',
        date: addDays(today, 5),
        time: '20:30',
        title: 'ตัวเลขเงินเฟ้อสหรัฐ (CPI)',
        country: 'US',
        importance: 'HIGH',
        note: 'เงินเฟ้อสูงกว่าคาดมักกดดันหุ้นเติบโตอย่าง TSLA และ NVDA',
        sources: ['https://www.bls.gov/schedule/news_release/cpi.htm'],
      },
      {
        kind: 'MACRO',
        date: addDays(today, 10),
        time: '02:00',
        title: 'Fed ประกาศอัตราดอกเบี้ย (FOMC)',
        country: 'US',
        importance: 'HIGH',
        note: 'ทิศทางดอกเบี้ยกระทบทั้งหุ้น US และค่าเงินบาท (มูลค่าพอร์ต US ในรูปบาท)',
        sources: ['https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'],
      },
      {
        kind: 'MACRO',
        date: addDays(today, 12),
        time: '14:00',
        title: 'กนง. ประกาศอัตราดอกเบี้ยนโยบาย',
        country: 'TH',
        importance: 'MEDIUM',
        note: 'กระทบผลตอบแทนกองตลาดเงินที่ใช้พักเงินลดหย่อนปลายปี',
        sources: ['https://www.bot.or.th/th/our-roles/monetary-policy/mpc-publication/mpc-schedule.html'],
      },
      {
        kind: 'EARNINGS',
        date: addDays(today, 8),
        symbol: 'TSLA',
        market: 'US',
        importance: 'MEDIUM',
        note: 'ตัวที่ต้องทบทวนเหตุผลที่ถืออยู่แล้ว ดูยอดส่งมอบและความคืบหน้า robotaxi',
        sources: ['https://ir.tesla.com/'],
      },
    ],
    disclaimer: 'ข้อมูลประกอบการตัดสินใจ ไม่ใช่คำแนะนำการลงทุน ผู้ใช้เป็นผู้ตัดสินใจเอง',
  }

  const parsed = parseAiReport(raw)
  if (!parsed.ok) throw new Error(`demo AI report invalid: ${JSON.stringify(parsed.issues)}`)
  await ingestReport(userId, parsed.data, raw)

  const [tok] = await db.select({ id: apiTokens.id }).from(apiTokens).where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
  if (!tok) await createApiToken(userId, { name: 'Claude weekly (demo)', scopes: ['ai:read', 'ai:write', 'notes:read', 'notes:write'], expiresAt: null })

  // AI-15: daily asset research, follow-ups, allocation review
  await seedResearch(ctx)

  // GOAL-10: an AI answer to "ขอ AI ช่วยปรับพอร์ตให้ถึงเป้า" for the first goal
  await seedGoalReview(ctx)

  // tax fund review, sinking-fund plan, earnings digest and one ad-hoc answer (MCP)
  await seedOccasionalReports(ctx)
  await seedQuestions(ctx)
}

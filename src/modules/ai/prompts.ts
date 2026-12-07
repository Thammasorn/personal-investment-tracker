/**
 * AI-07 Prompt Library — one standard Thai prompt per report type, built from requirements §14.
 * Pure (no IO) so the client page can fill {APP_URL} / token as the user types.
 */
import type { AiReportType } from '@/domain/enums'

export type PromptVars = { appUrl: string; token: string }

export const TOKEN_PLACEHOLDER = '<วาง_TOKEN_ที่นี่>'

export type ScheduleHint = {
  /** cron expression in Asia/Bangkok */
  cron: string | null
  th: string
  en: string
}

/** AI-07 recommended cadence. */
export const RECOMMENDED_SCHEDULE: Record<AiReportType, ScheduleHint> = {
  WEEKLY_PORTFOLIO_REVIEW: { cron: '0 7 * * 6', th: 'ทุกวันเสาร์ 07:00', en: 'Every Saturday 07:00' },
  MONTHLY_STRATEGY_REVIEW: { cron: '0 7 1 * *', th: 'วันที่ 1 ของทุกเดือน 07:00', en: '1st of every month 07:00' },
  TAX_FUND_SWITCH_REVIEW: { cron: '0 8 2 1-9 * ; 0 8 * 10-12 6', th: 'ทุกเดือน (วันที่ 2) และทุกเสาร์ช่วง ต.ค.–ธ.ค.', en: 'Monthly (2nd), weekly on Saturdays Oct–Dec' },
  SINKING_FUND_PLAN: { cron: '0 8 26 * *', th: 'วันที่ 26 ของทุกเดือน (หลังวันเติมเงิน)', en: '26th of every month (after the top-up day)' },
  EARNINGS_DIGEST: { cron: '0 8 * * 0', th: 'ทุกวันอาทิตย์ช่วงประกาศงบ', en: 'Sundays during earnings season' },
  AD_HOC: { cron: null, th: 'เมื่อต้องการ', en: 'On demand' },
}

/** DASH-05: the dashboard's "next 14 days" shows these next to the user's own dates. */
const UPCOMING_EVENTS_FOCUS =
  'ปฏิทิน 14 วันข้างหน้า ใส่ใน upcoming_events: (1) kind = "MACRO" ตัวเลขเศรษฐกิจ/การประชุมธนาคารกลางที่กระทบพอร์ตนี้ เช่น การจ้างงานนอกภาคเกษตร (Non-farm Payrolls), เงินเฟ้อ CPI/PCE, การประชุม FOMC, กนง. (2) kind = "EARNINGS" วันประกาศงบของหุ้นที่ถือหรือมีแผนซื้อ (symbol ตาม snapshot) — ใส่ date, time เป็นเวลาไทย HH:mm ถ้าทราบ, title ภาษาไทยสั้น ๆ, country, importance HIGH/MEDIUM (ไม่ต้องใส่ LOW) และ note 1 บรรทัดว่ากระทบพอร์ตอย่างไร พร้อม sources; ใส่เฉพาะวันที่ยืนยันแล้ว ไม่เกิน 15 รายการ'

const FOCUS: Record<AiReportType, string[]> = {
  WEEKLY_PORTFOLIO_REVIEW: [
    'ตรวจทุกพอร์ตเทียบกับ Investment Policy (ips): drift เทียบ rebalance_band_pct, drawdown เทียบ drawdown_limit_pct, จำนวนหลักทรัพย์เทียบ max_holdings',
    'ข่าวสำคัญของ holding แต่ละตัวในสัปดาห์นี้ (งบ, คำแนะนำนักวิเคราะห์, เหตุการณ์บริษัท) และผลต่อ thesis ที่ผู้ใช้เขียนไว้',
    'กองลดหย่อน (tax.funds): เทียบผลงานกับ peers ที่ same_type = true และระบุว่าควรพิจารณาสับเปลี่ยนหรือไม่ พร้อมเหตุผลและความเสี่ยง',
    'Sinking fund (buckets): ตรวจว่าการวางเงินสอดคล้องกับ months_left และ ladder.max_risky_pct หรือไม่',
    'ตรวจเงื่อนไข AI_CHECK ของแผนซื้อใน snapshot.watchlist แต่ละข้อ ระบุ met true/false/null พร้อมเหตุผลและแหล่งอ้างอิง แล้วใส่ใน watchlist_signals (ใช้ condition_id จาก snapshot, null = ข้อมูลไม่พอ)',
    UPCOMING_EVENTS_FOCUS,
  ],
  MONTHLY_STRATEGY_REVIEW: [
    'ทบทวนความคืบหน้าเป้าหมาย (goals) — verdict, progress_pct, required_monthly_thb — และบอกว่าแผนออมรายเดือนยังพอหรือไม่',
    'ทบทวน IPS ของแต่ละพอร์ต: สัดส่วนเป้าหมายยังเหมาะกับ risk_level และระยะเวลาหรือไม่ ควรปรับอะไร',
    'ประเมินการกระจุกตัว (น้ำหนักรายตัว/รายอุตสาหกรรม) และ health_score ที่ต่ำ',
    'thesis ที่ next_review_date เลยมาแล้ว: ระบุว่าเหตุผลที่ถือยังเป็นจริงหรือไม่',
  ],
  TAX_FUND_SWITCH_REVIEW: [
    'ดู tax.rooms และ total_room_thb: ปีนี้ยังซื้อกองลดหย่อนได้อีกเท่าไร ก่อน cutoff_date',
    'tax.funds: เทียบผลตอบแทน 3/6/12 เดือนกับ peers ที่ same_type = true เท่านั้น (ต่างประเภทสับเปลี่ยนไม่ได้)',
    'ถ้าแนะนำสับเปลี่ยน ใช้ kind = "SWITCH_FUND" และ target = { "from": "<กองเดิม>", "to": "<กองใหม่>", "amount_thb": <จำนวน> } พร้อม risks ที่ระบุค่าธรรมเนียม เวลาตัดรอบ และระยะเวลาเงินออก–เข้า',
    'tax.lots: ห้ามแนะนำขายหน่วยที่ยังไม่ครบเงื่อนไข (eligible_sell_date ยังไม่ถึง)',
  ],
  SINKING_FUND_PLAN: [
    'ทุก bucket: เทียบ balance_thb กับ target_thb และ projected_shortfall_thb ถ้าขาด แนะนำเงินเติมต่อเดือน',
    'ตรวจว่า volatile_pct ไม่เกิน ladder.max_risky_pct ตาม months_left ถ้าเกิน ใช้ kind = "MOVE_BUCKET_TO_SAFE" และ target = { "bucket_ref": "<ref>", "amount_thb": <จำนวนที่ควรย้าย> }',
    'เสนอที่พักเงินที่ให้ผลตอบแทนดีกว่าเงินฝากสำหรับ idle_cash_thb (ตลาดเงิน/ตราสารหนี้ระยะสั้น) พร้อมแหล่งข้อมูลอัตราผลตอบแทน',
  ],
  EARNINGS_DIGEST: [
    'สรุปงบการเงินล่าสุดของหุ้นที่ถืออยู่ซึ่งประกาศในช่วงนี้: รายได้ กำไร guidance เทียบกับคาดการณ์',
    'บอกว่าผลประกอบการสนับสนุนหรือขัดกับ thesis.reason / exit_condition ของผู้ใช้ ถ้าขัด ใช้ kind = "REVIEW_THESIS"',
  ],
  AD_HOC: [
    'วิจัยหัวข้อที่ผู้ใช้ระบุ (เช่น เจาะลึกหุ้นหนึ่งตัว) โดยใช้ snapshot เป็นบริบทของพอร์ต',
    'ถ้าเป็นงานวิจัยอิสระที่ไม่ต้องมีคำแนะนำ ให้บันทึกลงสมุดโน้ตด้วย POST {APP_URL}/api/ai/notes แทนการส่งรายงาน',
  ],
}

const REPORT_ID_HINT: Record<AiReportType, string> = {
  WEEKLY_PORTFOLIO_REVIEW: '<ปี>-W<สัปดาห์>-weekly เช่น 2026-W49-weekly',
  MONTHLY_STRATEGY_REVIEW: '<ปี>-<เดือน>-monthly เช่น 2026-12-monthly',
  TAX_FUND_SWITCH_REVIEW: '<ปี>-<เดือน>-<วัน>-tax เช่น 2026-12-06-tax',
  SINKING_FUND_PLAN: '<ปี>-<เดือน>-sinking เช่น 2026-12-sinking',
  EARNINGS_DIGEST: '<ปี>-W<สัปดาห์>-earnings',
  AD_HOC: 'adhoc-<วันที่>-<หัวข้อสั้น ๆ>',
}

export function schemaExample(type: AiReportType): string {
  return JSON.stringify(
    {
      report_id: REPORT_ID_HINT[type].split(' ')[0],
      type,
      period: { start: 'YYYY-MM-DD', end: 'YYYY-MM-DD' },
      generated_at: 'YYYY-MM-DDTHH:mm:ss+07:00',
      summary: ['สรุปบรรทัดที่ 1', 'สรุปบรรทัดที่ 2', 'สรุปบรรทัดที่ 3'],
      market_context: 'ภาพรวมตลาดสั้น ๆ',
      body_markdown: '## บทวิเคราะห์ฉบับเต็ม (Markdown)',
      portfolio_findings: [{ portfolio_ref: '<ref จาก snapshot เช่น us-stock-1>', status: 'GREEN | YELLOW | RED', finding: '...', metrics: { drift_pct: 6.2 } }],
      holding_findings: [{ symbol: 'XXXX', market: 'US | SET | TH_FUND', signal: 'REVIEW_THESIS', finding: '...', sources: ['https://...'] }],
      recommendations: [
        {
          kind: 'SWITCH_FUND | REBALANCE | TRIM | ADD | HOLD | REVIEW_THESIS | MOVE_BUCKET_TO_SAFE',
          severity: 'INFO | NORMAL | CRITICAL',
          target: { symbol: 'XXXX', from: 'FUND_A', to: 'FUND_B', amount_thb: 20000, portfolio_ref: 'us-stock-1', bucket_ref: 'bucket-1' },
          rationale: 'เหตุผล',
          risks: 'ข้อควรระวัง',
          confidence: 0.6,
          sources: ['https://...'],
        },
      ],
      ...(type === 'WEEKLY_PORTFOLIO_REVIEW'
        ? { watchlist_signals: [{ symbol: 'XXXX', market: 'US', condition_id: '<id จาก snapshot.watchlist>', met: true, value: 'P/E 22.4', note: 'เหตุผลสั้น ๆ', sources: ['https://...'] }] }
        : {}),
      ...(type === 'WEEKLY_PORTFOLIO_REVIEW'
        ? {
            upcoming_events: [
              { kind: 'MACRO', date: 'YYYY-MM-DD', time: '20:30', title: 'ตัวเลขเงินเฟ้อสหรัฐ (CPI)', country: 'US', importance: 'HIGH', note: 'ถ้าสูงกว่าคาด หุ้นเทคในพอร์ต US อาจผันผวน', sources: ['https://...'] },
              { kind: 'EARNINGS', date: 'YYYY-MM-DD', symbol: 'XXXX', market: 'US', importance: 'MEDIUM', note: 'น้ำหนักในพอร์ต 8%', sources: ['https://...'] },
            ],
          }
        : {}),
      disclaimer: 'ข้อมูลประกอบการตัดสินใจ ไม่ใช่คำแนะนำการลงทุน',
    },
    null,
    2,
  )
}

/** The full prompt for one report type, with the app URL and token filled in. */
export function buildPrompt(type: AiReportType, vars: PromptVars): string {
  const url = vars.appUrl.replace(/\/+$/, '')
  const token = vars.token.trim() || TOKEN_PLACEHOLDER
  const focus = FOCUS[type].map((f, i) => `   ${String.fromCharCode(97 + i)}) ${f.replace('{APP_URL}', url)}`)
  return [
    'คุณคือผู้ช่วยวิจัยพอร์ตการลงทุนส่วนตัว ตอบเป็นภาษาไทยที่อ่านง่ายสำหรับคนที่ไม่ใช่ผู้เชี่ยวชาญ',
    '',
    `1. เรียก GET ${url}/api/ai/snapshot พร้อม header "Authorization: Bearer ${token}"`,
    '   (ข้อมูลไม่ระบุตัวตน: พอร์ต holdings น้ำหนัก ต้นทุน IPS thesis ระดับความเสี่ยง bucket วันครบกำหนด และสิทธิลดหย่อนที่เหลือ)',
    '2. วิเคราะห์ตามหัวข้อของรายงานนี้:',
    ...focus,
    '3. ค้นข้อมูลจากแหล่งที่เชื่อถือได้ (เว็บไซต์ทางการ ตลาดหลักทรัพย์ บลจ. สำนักข่าวการเงิน) และแนบลิงก์ใน sources ของทุกข้อสรุป',
    '4. สร้าง JSON ตาม schema ด้านล่าง — summary สั้น 3 บรรทัด, ทุก recommendation มี rationale, risks และ confidence (0–1)',
    `   report_id ต้องไม่ซ้ำต่อรอบ: ${REPORT_ID_HINT[type]} (ส่งซ้ำด้วย report_id เดิมจะไม่ถูกบันทึกซ้ำ)`,
    `   ใช้ portfolio_ref / bucket_ref ตามค่า "ref" หรือ "id" ใน snapshot และ symbol ตามที่ปรากฏใน snapshot`,
    `5. POST JSON ไปที่ ${url}/api/ai/reports พร้อม header "Authorization: Bearer ${token}" และ "Content-Type: application/json"`,
    '   ถ้าได้ 422 ให้แก้ตามข้อความ error แล้วส่งใหม่ — ได้ 200/201 แปลว่าบันทึกแล้ว',
    '',
    'กติกาที่ต้องทำตาม',
    '- ห้ามแนะนำให้ใช้เงินจาก bucket ที่ครบกำหนดภายใน 3 เดือนไปลงสินทรัพย์ผันผวน',
    '- กองลดหย่อนสับเปลี่ยนได้เฉพาะกองประเภทเดียวกัน (RMF → RMF, ThaiESG → ThaiESG)',
    '- ไม่ต้องสั่งซื้อขายใด ๆ แอปจะร่างรายการให้ผู้ใช้ยืนยันเอง',
    '- ระบุชัดว่าเป็นข้อมูลประกอบการตัดสินใจ ผู้ใช้เป็นผู้ตัดสินใจเอง',
    '- ถ้าไม่มีอะไรควรทำ ให้ส่ง recommendations เป็น HOLD หรือ [] และบอกเหตุผลใน summary',
    '',
    'JSON schema (ตัวอย่าง):',
    schemaExample(type),
  ].join('\n')
}

export function curlSnapshot(vars: PromptVars): string {
  const url = vars.appUrl.replace(/\/+$/, '')
  return `curl -s -H "Authorization: Bearer ${vars.token.trim() || TOKEN_PLACEHOLDER}" ${url}/api/ai/snapshot | head -c 600`
}

export function curlReport(vars: PromptVars): string {
  const url = vars.appUrl.replace(/\/+$/, '')
  return [
    `curl -s -X POST ${url}/api/ai/reports \\`,
    `  -H "Authorization: Bearer ${vars.token.trim() || TOKEN_PLACEHOLDER}" \\`,
    '  -H "Content-Type: application/json" \\',
    `  -d '{"report_id":"test-${new Date().getFullYear()}-1","type":"AD_HOC","summary":["ทดสอบการเชื่อมต่อ"]}'`,
  ].join('\n')
}

export function cronExample(appUrl: string): string {
  const url = appUrl.replace(/\/+$/, '')
  return [
    '# crontab -e   (เวลาเครื่องเป็น Asia/Bangkok)',
    `PORTRACKER_URL=${url}`,
    'PORTRACKER_TOKEN=ptk_...',
    `0 7 * * 6   /path/to/portracker/scripts/claude-research.sh WEEKLY_PORTFOLIO_REVIEW >> ~/claude-research.log 2>&1`,
    `0 7 1 * *   /path/to/portracker/scripts/claude-research.sh MONTHLY_STRATEGY_REVIEW >> ~/claude-research.log 2>&1`,
    `0 8 2 1-9 * /path/to/portracker/scripts/claude-research.sh TAX_FUND_SWITCH_REVIEW >> ~/claude-research.log 2>&1`,
    `0 8 * 10-12 6 /path/to/portracker/scripts/claude-research.sh TAX_FUND_SWITCH_REVIEW >> ~/claude-research.log 2>&1`,
  ].join('\n')
}

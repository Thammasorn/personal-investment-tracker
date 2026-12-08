/**
 * AI-07 Prompt Library — one standard Thai prompt per report type, built from requirements §14.
 * Pure (no IO) so the client page can fill {APP_URL} / token as the user types.
 */
import type { AiReportType } from '@/domain/enums'

export type PromptVars = { appUrl: string; token: string; /** AI-17: daily research cut down to the user's "ask now" requests */ onDemand?: boolean }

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
  DAILY_ASSET_RESEARCH: { cron: '30 6 * * *', th: 'ทุกวัน 06:30 (หลังตลาด US ปิด)', en: 'Every day 06:30 (after the US close)' },
}

/** DASH-05: the dashboard's "next 14 days" shows these next to the user's own dates. */
const UPCOMING_EVENTS_FOCUS =
  'ปฏิทิน 14 วันข้างหน้า ใส่ใน upcoming_events: (1) kind = "MACRO" ตัวเลขเศรษฐกิจ/การประชุมธนาคารกลางที่กระทบพอร์ตนี้ เช่น การจ้างงานนอกภาคเกษตร (Non-farm Payrolls), เงินเฟ้อ CPI/PCE, การประชุม FOMC, กนง. (2) kind = "EARNINGS" วันประกาศงบของหุ้นที่ถือหรือมีแผนซื้อ (symbol ตาม snapshot) — ใส่ date, time เป็นเวลาไทย HH:mm ถ้าทราบ, title ภาษาไทยสั้น ๆ, country, importance HIGH/MEDIUM (ไม่ต้องใส่ LOW) และ note 1 บรรทัดว่ากระทบพอร์ตอย่างไร พร้อม sources; ใส่เฉพาะวันที่ยืนยันแล้ว ไม่เกิน 15 รายการ'

/** AI-15: the multi-level review in the weekly / monthly reports. */
const ALLOCATION_FOCUS =
  'ภาพรวมพอร์ตทีละชั้น (ทุกพอร์ตรวมกัน → แต่ละพอร์ต → รายตัว) ตามกรอบใน snapshot.allocation_framework (ผู้ใช้แก้ได้ในแอป) — ใช้ตัวเลขการกระจุกตัวจาก snapshot.exposures (look-through ETF/กองทุนแล้ว, flags = เกินเกณฑ์ของผู้ใช้) ใส่ผลใน allocation_review.levels และแผนโยกย้ายใน allocation_review.rotation_plan (NOW = ควรทำเลย → แอปสร้างงานให้, PREPARE = เตรียมไว้พร้อม trigger → แอปนัดให้คุณเช็คทุกวัน)'

/** WATCH-03: the app only flags; Claude decides keep / add / merge / cut per flagged holding. */
const HYGIENE_FOCUS =
  'พอร์ตที่มี hygiene_flags (ตัวเล็กเกินไป / ซ้ำซ้อน / thesis เก่า / เกินจำนวนตามแผน — แอปแค่ติดธงจากตัวเลข ไม่ได้เลือกแทน): ตัดสินทีละตัวว่า เก็บ / เพิ่ม / รวม / ตัด โดยดูธุรกิจจริง thesis และข่าว — รวมเข้าตัวอื่น = kind "REBALANCE" พร้อม target.trades ขาย/ซื้อ 2 ขา (symbol + amount_thb), ตัด = kind "TRIM" พร้อม target.symbol และ pct 100, เพิ่ม = kind "ADD", เก็บไว้ = kind "HOLD" พร้อมเหตุผล; ห้ามแนะนำรวมหุ้นต่างธุรกิจกันเพียงเพราะอยู่ sector เดียวกัน'

const FOCUS: Record<AiReportType, string[]> = {
  WEEKLY_PORTFOLIO_REVIEW: [
    'ตรวจทุกพอร์ตเทียบกับ Investment Policy (ips): drift เทียบ rebalance_band_pct, drawdown เทียบ drawdown_limit_pct, จำนวนหลักทรัพย์เทียบ max_holdings',
    HYGIENE_FOCUS,
    'ข่าวสำคัญของ holding แต่ละตัวในสัปดาห์นี้ (งบ, คำแนะนำนักวิเคราะห์, เหตุการณ์บริษัท) และผลต่อ thesis ที่ผู้ใช้เขียนไว้',
    'กองลดหย่อน (tax.funds): เทียบผลงานกับ peers ที่ same_type = true และระบุว่าควรพิจารณาสับเปลี่ยนหรือไม่ (โดยเฉพาะกองที่ switch_signal = true) ถ้าแนะนำ ใช้ kind "SWITCH_FUND" พร้อม target from/to/amount_thb เหตุผลและความเสี่ยง',
    'Sinking fund (buckets): ตรวจว่าการวางเงินสอดคล้องกับ months_left และ ladder.max_risky_pct หรือไม่',
    'ตรวจเงื่อนไข AI_CHECK ของแผนซื้อใน snapshot.watchlist แต่ละข้อ ระบุ met true/false/null พร้อมเหตุผลและแหล่งอ้างอิง แล้วใส่ใน watchlist_signals (ใช้ condition_id จาก snapshot, null = ข้อมูลไม่พอ)',
    UPCOMING_EVENTS_FOCUS,
    ALLOCATION_FOCUS,
  ],
  MONTHLY_STRATEGY_REVIEW: [
    'ทบทวนความคืบหน้าเป้าหมาย (goals) — verdict, progress_pct, required_monthly_thb — และบอกว่าแผนออมรายเดือนยังพอหรือไม่',
    'ทบทวน IPS ของแต่ละพอร์ต: สัดส่วนเป้าหมายยังเหมาะกับ risk_level และระยะเวลาหรือไม่ ควรปรับอะไร',
    'ประเมินการกระจุกตัว (น้ำหนักรายตัว/รายอุตสาหกรรม) และ health_score ที่ต่ำ',
    `${HYGIENE_FOCUS} — รอบรายเดือนให้ครบทุกตัวที่ติดธง`,
    'thesis ที่ next_review_date เลยมาแล้ว: ระบุว่าเหตุผลที่ถือยังเป็นจริงหรือไม่',
    `${ALLOCATION_FOCUS} — รอบรายเดือนให้ละเอียดกว่ารายสัปดาห์ ใส่สถานการณ์จำลอง (scenarios) 2–4 แบบในชั้นรวม`,
  ],
  TAX_FUND_SWITCH_REVIEW: [
    'ดู tax.rooms และ total_room_thb: ปีนี้ยังซื้อกองลดหย่อนได้อีกเท่าไร ก่อน cutoff_date',
    'tax.funds: เทียบผลตอบแทน 3/6/12 เดือนกับ peers ที่ same_type = true เท่านั้น (ต่างประเภทสับเปลี่ยนไม่ได้) — กองที่ switch_signal = true แอปเตือนจากตัวเลข (switch_reasons) แต่ไม่ได้เลือกกองปลายทาง ให้คุณตัดสินว่าควรสับเปลี่ยนไหม ไปกองไหน โดยดูค่าธรรมเนียม นโยบายการลงทุน และความเสี่ยงประกอบ ไม่ใช่ผลตอบแทนช่วงสั้นอย่างเดียว',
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
  DAILY_ASSET_RESEARCH: [],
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
  DAILY_ASSET_RESEARCH: '<ปี>-<เดือน>-<วัน>-daily-assets เช่น 2026-12-08-daily-assets',
}

const FOLLOW_UP_EXAMPLE = [
  { key: 'xxxx-q4-earnings', symbol: 'XXXX', market: 'US', due_date: 'YYYY-MM-DD', task: 'เช็คงบ Q4: รายได้ data center ยังโต > 50% ไหม', reason: 'เป็นตัวชี้ว่า thesis ยังจริง', check_depth: 'FULL', sources: ['https://...'] },
  { key: 'set-foreign-flow-banks', due_date: 'YYYY-MM-DD', task: 'สิ้นเดือนเช็คว่าเงินต่างชาติกลับเข้ากลุ่มธนาคารไทยหรือยัง', check_depth: 'NEWS' },
]
const FOLLOW_UP_RESULT_EXAMPLE = [
  { id: '<id จาก follow_ups_due>', status: 'DONE | RESCHEDULE | CANCEL', result: 'ผลที่เช็คได้ 1–2 บรรทัด', new_due_date: 'YYYY-MM-DD (เฉพาะ RESCHEDULE)' },
]
const ALLOCATION_EXAMPLE = {
  levels: [
    {
      level: 'TOTAL',
      verdict: 'GREEN | YELLOW | RED',
      headline: 'ทุกพอร์ตรวมกันกระจุกในหุ้นเทค US มากเกินไป',
      concentrations: [{ dimension: 'SINGLE_NAME | SECTOR | COUNTRY | CURRENCY | ASSET_CLASS', key: 'NVDA', weight_pct: 18.5, verdict: 'OK | WATCH | TOO_HIGH', comment: 'ถือตรง 12% + อยู่ใน QQQ/กองเทค 6.5%' }],
      risks: [{ type: 'CONCENTRATION', level: 'HIGH', text: '...' }],
      scenarios: [{ name: 'หุ้นเทคร่วง 30%', impact_pct: -14, note: '...' }],
    },
    { level: 'PORTFOLIO', portfolio_ref: '<ref จาก snapshot>', verdict: 'YELLOW', headline: '...' },
  ],
  rotation_plan: [
    { from: { symbol: 'XXXX', portfolio_ref: '<ref>' }, to: { symbol: 'VOO', category: 'ETF ทั้งตลาด US' }, amount_thb: 50000, reason: '...', risks: '...', priority: 'NOW | PREPARE', trigger: '(PREPARE) ถ้า XXXX เกิน 20% ของพอร์ต', confidence: 0.6, sources: ['https://...'] },
  ],
}

/** The shape every long text field should have: one short point per line, lead word first (see WRITING_RULES). */
const EXAMPLE_RATIONALE =
  '- สรุป: ควรย้ายราว 30% ของกองนี้ ไม่ต้องย้ายทั้งหมด\n- เหตุผล: ผลตอบแทน 12 เดือนแพ้ค่าเฉลี่ยกลุ่ม 4% และค่าธรรมเนียมสูงกว่า\n- ตัวเลข: ≈20,000 บาท คิดเป็น 5% ของพอร์ต'

export function schemaExample(type: AiReportType): string {
  return JSON.stringify(
    {
      report_id: REPORT_ID_HINT[type].split(' ')[0],
      type,
      period: { start: 'YYYY-MM-DD', end: 'YYYY-MM-DD' },
      generated_at: 'YYYY-MM-DDTHH:mm:ss+07:00',
      summary: ['สรุปบรรทัดที่ 1', 'สรุปบรรทัดที่ 2', 'สรุปบรรทัดที่ 3'],
      market_context: '- สหรัฐ: ภาพรวมสั้น ๆ 1 ประโยค\n- ไทย: ภาพรวมสั้น ๆ 1 ประโยค',
      body_markdown: '## หัวข้อ\n\n- บทวิเคราะห์ฉบับเต็ม (Markdown) แบ่งด้วยหัวข้อและ bullet',
      portfolio_findings: [{ portfolio_ref: '<ref จาก snapshot เช่น us-stock-1>', status: 'GREEN | YELLOW | RED', finding: '- สรุป: ...\n- ตัวเลข: ...', metrics: { drift_pct: 6.2 } }],
      holding_findings: [{ symbol: 'XXXX', market: 'US | SET | TH_FUND', signal: 'REVIEW_THESIS', finding: '- สรุป: ...\n- ข่าว: ...', sources: ['https://...'] }],
      recommendations: [
        {
          kind: 'SWITCH_FUND | REBALANCE | TRIM | ADD | HOLD | REVIEW_THESIS | MOVE_BUCKET_TO_SAFE',
          severity: 'INFO | NORMAL | CRITICAL',
          target: { symbol: 'XXXX', from: 'FUND_A', to: 'FUND_B', amount_thb: 20000, portfolio_ref: 'us-stock-1', bucket_ref: 'bucket-1' },
          rationale: EXAMPLE_RATIONALE,
          risks: '- ค่าธรรมเนียม: ขาออก 0.5% ของเงินที่ย้าย\n- จังหวะ: เงินออก–เข้าใช้ 3–5 วันทำการ ช่วงนั้นไม่ได้ลงทุน',
          confidence: 0.6,
          sources: ['https://...'],
        },
      ],
      ...(type === 'WEEKLY_PORTFOLIO_REVIEW' || type === 'MONTHLY_STRATEGY_REVIEW' ? { allocation_review: ALLOCATION_EXAMPLE } : {}),
      follow_ups: FOLLOW_UP_EXAMPLE,
      follow_up_results: FOLLOW_UP_RESULT_EXAMPLE,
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

/** AI-15: tasks for the future self — the same rules in every prompt. */
const FOLLOW_UP_RULES = [
  'งานนัดตัวเองในอนาคต (follow-ups)',
  '- snapshot.follow_ups คือสิ่งที่คุณ (หรือผู้ใช้) นัดไว้ — ตัวที่ due_date ถึงแล้ว ให้เช็คแล้วตอบใน follow_up_results (DONE พร้อมผล, RESCHEDULE พร้อม new_due_date ถ้ายังไม่ถึงเวลา, CANCEL ถ้าไม่เกี่ยวแล้ว)',
  '- เมื่อเจอเหตุการณ์ในอนาคตที่ควรกลับมาดู (วันประกาศงบ ประชุมธนาคารกลาง ผลคดี/อนุมัติยา เปิดตัวสินค้า ครบกำหนดเงื่อนไข) ให้สร้าง follow_ups: due_date = วันที่ควรเช็ค, task = สิ่งที่ต้องเช็คให้ชัดว่าวัดอะไร, check_depth = FULL ถ้าต้องวิเคราะห์ใหม่ทั้งตัว',
  '- ใส่ key ที่คงที่ (เช่น "nvda-2027q1-earnings") เพื่อไม่ให้ซ้ำ ดูของเดิมก่อนสร้างใหม่ ไม่เกิน 10 รายการต่อหลักทรัพย์',
]

/**
 * How to write the text fields — the same rules in every prompt. The app shows "- " lines as a list
 * with the lead word in bold (`readableBlocks` in `@/domain/ai-text`).
 */
export const WRITING_RULES = [
  'วิธีเขียนให้อ่านง่าย (ผู้ใช้อ่านบนมือถือ ข้อความยาวติดกันเป็นพรืดอ่านไม่ไหว)',
  '- ช่องข้อความยาว (rationale, thesis_check, finding, market_context, reason และ risks ที่เป็นข้อความ): เขียนเป็นข้อสั้น ๆ ข้อละบรรทัด ขึ้นต้นด้วย "- " และคั่นแต่ละข้อด้วย "\\n" ใน JSON — ห้ามเขียนเป็นย่อหน้าเดียวยาว ๆ และห้ามเรียงเลขข้อต่อกันในบรรทัดเดียว (เช่น "1) … 2) …")',
  '- แต่ละข้อ = 1 ประเด็น ไม่เกิน 2 ประโยค ขึ้นต้นด้วยหัวข้อสั้น ๆ ตามด้วย ": " เช่น "- ภาพใหญ่: เศรษฐกิจโตเร็ว แต่ต่างชาติยังขายสุทธิ" (แอปทำหัวข้อเป็นตัวหนาให้เอง)',
  '- ไม่เกิน 5 ข้อต่อช่อง เรียงจากสำคัญที่สุด: ข้อแรกคือข้อสรุปหรือสิ่งที่ควรทำ แล้วตามด้วยเหตุผล ตัวเลข และเงื่อนไขหรือข้อควรระวัง; ถ้ามีประเด็นเดียว เขียนประโยคเดียวได้ ไม่ต้องมี "- "',
  '- ตัวเลขมีหน่วยและช่วงเวลาเสมอ (เช่น "+12% ใน 6 เดือน", "≈148,000 บาท") ศัพท์เฉพาะอธิบายสั้น ๆ ในวงเล็บครั้งแรกที่ใช้',
  '- ช่องสั้น (headline, summary แต่ละบรรทัด, news.summary, *_evidence, risks[].text, comment, note): 1 ประโยค ไม่ต้องมี "- "',
  '- ช่องเหล่านี้เป็นข้อความธรรมดา ไม่ใช้ Markdown (**, #, ตาราง) — ใช้ Markdown ได้เฉพาะใน body_markdown ซึ่งให้แบ่งด้วยหัวข้อ (##) และ bullet แทนย่อหน้ายาว',
]

function dailyPrompt(url: string, token: string, onDemand = false): string {
  return [
    onDemand
      ? 'คุณคือผู้ช่วยวิจัยการลงทุนส่วนตัว ผู้ใช้เพิ่งกดขอให้วิเคราะห์บางตัวตอนนี้ (หรือถามคำถาม) — รอบนี้ทำเฉพาะสิ่งที่ขอ ตอบเป็นภาษาไทยที่อ่านง่ายสำหรับคนที่ไม่ใช่ผู้เชี่ยวชาญ'
      : 'คุณคือผู้ช่วยวิจัยการลงทุนส่วนตัว ไล่ดูหลักทรัพย์ทุกตัวของผู้ใช้ทุกเช้า ตอบเป็นภาษาไทยที่อ่านง่ายสำหรับคนที่ไม่ใช่ผู้เชี่ยวชาญ',
    '',
    `1. เรียก GET ${url}/api/ai/research-queue${onDemand ? '?only=requested' : ''} พร้อม header "Authorization: Bearer ${token}"`,
    ...(onDemand
      ? [
          '   รอบนี้ items มีเฉพาะตัวที่ผู้ใช้ขอ (requested = true) — วิเคราะห์ทุกตัวแบบ FULL และตอบ follow_ups_due / general_follow_ups_due ทุกข้อใน follow_up_results (status DONE พร้อม result ที่ตอบคำถามตรง ๆ)',
          '   ถ้า items และ general_follow_ups_due ว่างทั้งคู่ ให้หยุดโดยไม่ต้องส่งรายงาน',
        ]
      : []),
    '   ได้ items = หลักทรัพย์ที่ต้องดูวันนี้ แต่ละตัวมี kind (STOCK / ETF / FUND), depth (NEWS / FULL), last_action, last_headline,',
    '   instructions (คำสั่งเฉพาะตัวจากผู้ใช้ — ต้องทำตาม), follow_ups_due (งานที่นัดไว้ซึ่งครบกำหนด) และ frameworks = กรอบวิเคราะห์ที่ผู้ใช้ตั้งไว้',
    `2. เรียก GET ${url}/api/ai/snapshot (header เดียวกัน) เพื่อดูบริบท: น้ำหนักในพอร์ต ต้นทุน เหตุผลที่ถือ (thesis) ระดับความเสี่ยง`,
    '3. ทุกตัว: ค้นข่าว 1–3 วันล่าสุด สรุปข่าวที่มีผลจริง (news: date, title, summary, impact POS/NEG/NEUTRAL, url) แล้วให้ action + headline 1 บรรทัด',
    '   depth = FULL: วิเคราะห์ครบตาม frameworks.STOCK / frameworks.ETF / frameworks.FUND ตาม kind แล้วใส่ top_down (หุ้น/ETF) หรือ fund (กองทุน) และ composition (ETF/กองทุน)',
    '   depth = NEWS แต่มีข่าวใหญ่ (งบ, M&A, guidance เปลี่ยน, ผู้บริหารลาออก, คดี) ให้ยกระดับเป็น FULL เองและใส่ depth = "FULL"',
    '4. ตอบ follow_ups_due ทุกข้อ (และ general_follow_ups_due) ใน follow_up_results และสร้าง follow_ups ใหม่ตามกติกาด้านล่าง (ดู open_follow_ups ก่อน)',
    '5. ค้นจากแหล่งที่เชื่อถือได้ (เว็บไซต์บริษัท ตลาดหลักทรัพย์ บลจ. สำนักข่าวการเงิน) แนบลิงก์ใน sources ของทุกตัว',
    `6. POST JSON ไปที่ ${url}/api/ai/reports พร้อม header "Authorization: Bearer ${token}" และ "Content-Type: application/json"`,
    `   report_id: ${onDemand ? '<ปี>-<เดือน>-<วัน>-ask-<ชั่วโมงนาที> เช่น 2026-12-08-ask-1430 (ต้องไม่ซ้ำกับรอบเช้า)' : REPORT_ID_HINT.DAILY_ASSET_RESEARCH} — ถ้าได้ 422 ให้แก้ตามข้อความ error แล้วส่งใหม่; ได้ 200/201 = บันทึกแล้ว (ดู assets.ignored ว่ามีสัญลักษณ์ที่แอปไม่รู้จักไหม)`,
    '',
    'ความหมายของ action',
    '- BUY ซื้อ (ตัวที่ยังไม่ถือ/อยู่ในแผนซื้อ) · ADD ซื้อเพิ่ม (ใส่ amount_thb ถ้ามีตัวเลขที่เหมาะ) · HOLD ถือต่อ · TRIM ลดน้ำหนัก (ใส่ pct = % ของจำนวนที่ถือ)',
    '- SELL ขายทั้งหมด · SWITCH สับเปลี่ยนกองทุน (ใส่ switch_to = กองปลายทางประเภทเดียวกัน) · WATCH เฝ้าดู ยังไม่ทำอะไร · AVOID ยังไม่ควรซื้อ',
    '',
    'กติกาที่ต้องทำตาม',
    '- action ที่ต่างจาก last_action จะขึ้นเป็นงานให้ผู้ใช้ตัดสินใจ เปลี่ยนเมื่อมีเหตุผลใหม่จริงเท่านั้น อย่าแกว่งไปมาตามราคารายวัน',
    '- conviction 1–5 (ความมั่นใจ), risk_level LOW/MEDIUM/HIGH, risks แยกรายด้าน; headline บอกว่าเกิดอะไรขึ้นและควรทำอะไร',
    '- rationale และ thesis_check เขียนเป็นข้อสั้น ๆ ตาม "วิธีเขียนให้อ่านง่าย" ด้านล่าง',
    '- ถ้าวันนี้ไม่มีข่าวสำคัญ ให้ news = [] และคง action เดิม พร้อม headline สั้น ๆ ว่าไม่มีอะไรเปลี่ยน',
    '- summary 3 บรรทัด: ภาพรวมวันนี้ ตัวที่เปลี่ยนคำแนะนำ และสิ่งที่ต้องจับตา',
    '- ห้ามแนะนำให้ใช้เงินจาก bucket ที่ครบกำหนดภายใน 3 เดือนไปลงสินทรัพย์ผันผวน, กองลดหย่อนสับเปลี่ยนได้เฉพาะประเภทเดียวกัน, ห้ามแนะนำขาย lot ที่ยังไม่ครบเงื่อนไขภาษี',
    '- ไม่ต้องสั่งซื้อขายใด ๆ แอปจะร่างรายการให้ผู้ใช้ยืนยันเอง; ระบุชัดว่าเป็นข้อมูลประกอบการตัดสินใจ',
    '',
    ...WRITING_RULES,
    '',
    ...FOLLOW_UP_RULES,
    '',
    'JSON schema (ตัวอย่าง):',
    dailySchemaExample(),
  ].join('\n')
}

export function dailySchemaExample(): string {
  return JSON.stringify(
    {
      report_id: 'YYYY-MM-DD-daily-assets',
      type: 'DAILY_ASSET_RESEARCH',
      period: { start: 'YYYY-MM-DD', end: 'YYYY-MM-DD' },
      generated_at: 'YYYY-MM-DDTHH:mm:ss+07:00',
      summary: ['ภาพรวมวันนี้', 'ตัวที่เปลี่ยนคำแนะนำ', 'สิ่งที่ต้องจับตา'],
      asset_analyses: [
        {
          symbol: 'XXXX',
          market: 'US',
          kind: 'STOCK',
          depth: 'FULL',
          action: 'BUY | ADD | HOLD | TRIM | SELL | SWITCH | WATCH | AVOID',
          conviction: 4,
          headline: 'งบออกมาดีกว่าคาด อุตสาหกรรมยังโต แต่ราคาแพงกว่ากลุ่ม — ถือต่อ ไม่ไล่ซื้อ',
          pct: null,
          amount_thb: null,
          news: [{ date: 'YYYY-MM-DD', title: '...', summary: '...', impact: 'POS | NEG | NEUTRAL', url: 'https://...' }],
          top_down: {
            industry: 'Semiconductors',
            stage: 'EMERGING | GROWTH | MATURE | DECLINE',
            stage_evidence: '...',
            flow: 'INFLOW | NEUTRAL | OUTFLOW',
            flow_evidence: 'SMH มีเงินไหลเข้า 3 เดือนติด, กลุ่มชนะ S&P 500 8% ใน 6 เดือน',
            position: 'LEADER | CHALLENGER | LAGGARD',
            position_evidence: '...',
            valuation_vs_peers: 'CHEAP | FAIR | EXPENSIVE',
            valuation_evidence: '...',
            metrics: { pe: 45.2, fwd_pe: 32.1, ev_ebitda: 38, ps: 25, peg: 1.4, div_yield: 0.03 },
            peers: [{ symbol: 'AMD', pe: 120, fwd_pe: 35, growth_pct: 18, note: '...' }],
            fair_value: 150,
            upside_pct: 8.5,
          },
          risks: [{ type: 'BUSINESS | FINANCIAL | VALUATION | MACRO | REGULATORY | LIQUIDITY | CONCENTRATION | OTHER', level: 'LOW | MEDIUM | HIGH', text: '...' }],
          risk_level: 'MEDIUM',
          thesis_check: '- ยังจริง: รายได้ data center โต 60% ตามที่คาดไว้\n- ต้องจับตา: อัตรากำไรลดลง 2 ไตรมาสติด',
          rationale: '- สรุป: ถือต่อ ยังไม่ซื้อเพิ่ม\n- เหตุผล: งบดีกว่าคาด แต่ราคาแพงกว่ากลุ่ม (P/E 45 เทียบ 30)\n- จะเปลี่ยนใจเมื่อ: ราคาลงต่ำกว่ามูลค่าที่เหมาะสม 150 ดอลลาร์',
          sources: ['https://...'],
        },
        {
          symbol: 'K-XXXX-RMF',
          market: 'TH_FUND',
          kind: 'FUND',
          depth: 'FULL',
          action: 'SWITCH',
          switch_to: 'B-YYYY-RMF',
          conviction: 3,
          headline: '...',
          fund: { category: 'Global Equity', underlying: 'กองแม่ ...', master_fund: '...', peer_rank: 'ล่าง 25%', fee_pct: 1.8, return_1y_pct: 4.1, return_3y_pct: 3.2, volatility_pct: 15, max_drawdown_pct: -22, sharpe: 0.4, aum_trend: 'OUTFLOW', peers: [{ symbol: 'B-YYYY-RMF', return_1y_pct: 12.5, fee_pct: 1.1 }] },
          composition: {
            as_of: 'YYYY-MM-DD',
            top_holdings: [{ symbol: 'MSFT', name: 'Microsoft', weight_pct: 7.2 }],
            sectors: [{ key: 'Technology', weight_pct: 32 }],
            countries: [{ key: 'US', weight_pct: 68 }],
            currencies: [{ key: 'USD', weight_pct: 70 }],
          },
          risks: [],
          sources: ['https://...'],
        },
        { symbol: 'YYYY', market: 'SET', kind: 'STOCK', depth: 'NEWS', action: 'HOLD', headline: 'ไม่มีข่าวสำคัญ ถือต่อตามแผน', news: [], sources: [] },
      ],
      follow_ups: FOLLOW_UP_EXAMPLE,
      follow_up_results: FOLLOW_UP_RESULT_EXAMPLE,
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
  if (type === 'DAILY_ASSET_RESEARCH') return dailyPrompt(url, token, vars.onDemand)
  const focus = FOCUS[type].map((f, i) => `   ${String.fromCharCode(97 + i)}) ${f.replace('{APP_URL}', url)}`)
  return [
    'คุณคือผู้ช่วยวิจัยพอร์ตการลงทุนส่วนตัว ตอบเป็นภาษาไทยที่อ่านง่ายสำหรับคนที่ไม่ใช่ผู้เชี่ยวชาญ',
    '',
    `1. เรียก GET ${url}/api/ai/snapshot พร้อม header "Authorization: Bearer ${token}"`,
    '   (ข้อมูลไม่ระบุตัวตน: พอร์ต holdings น้ำหนัก ต้นทุน IPS thesis ระดับความเสี่ยง bucket วันครบกำหนด และสิทธิลดหย่อนที่เหลือ)',
    '2. วิเคราะห์ตามหัวข้อของรายงานนี้:',
    ...focus,
    '3. ค้นข้อมูลจากแหล่งที่เชื่อถือได้ (เว็บไซต์ทางการ ตลาดหลักทรัพย์ บลจ. สำนักข่าวการเงิน) และแนบลิงก์ใน sources ของทุกข้อสรุป',
    '4. สร้าง JSON ตาม schema ด้านล่าง — summary สั้น 3 บรรทัด, ทุก recommendation มี rationale, risks และ confidence (0–1) เขียนเป็นข้อสั้น ๆ ตาม "วิธีเขียนให้อ่านง่าย" ด้านล่าง',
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
    ...WRITING_RULES,
    '',
    ...FOLLOW_UP_RULES,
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

/** AI-16: registers the app's MCP endpoint in Claude Code (one command, run once). */
export function mcpCommand(appUrl: string, token: string): string {
  return `claude mcp add --scope user --transport http portracker ${appUrl.replace(/\/+$/, '') || 'https://<app>'}/api/mcp --header "Authorization: Bearer ${token}"`
}

export function cronExample(appUrl: string, token = ''): string {
  const url = appUrl.replace(/\/+$/, '')
  return [
    '# crontab -e   (เวลาเครื่องเป็น Asia/Bangkok)',
    `PORTRACKER_URL=${url}`,
    `PORTRACKER_TOKEN=${token.trim() || 'ptk_...'}`,
    `0 7 * * 6   /path/to/portracker/scripts/claude-research.sh WEEKLY_PORTFOLIO_REVIEW >> ~/claude-research.log 2>&1`,
    `0 7 1 * *   /path/to/portracker/scripts/claude-research.sh MONTHLY_STRATEGY_REVIEW >> ~/claude-research.log 2>&1`,
    `0 8 2 1-9 * /path/to/portracker/scripts/claude-research.sh TAX_FUND_SWITCH_REVIEW >> ~/claude-research.log 2>&1`,
    `0 8 * 10-12 6 /path/to/portracker/scripts/claude-research.sh TAX_FUND_SWITCH_REVIEW >> ~/claude-research.log 2>&1`,
    `30 6 * * *  /path/to/portracker/scripts/claude-research.sh DAILY_ASSET_RESEARCH >> ~/claude-research.log 2>&1`,
    '# ปุ่ม "ขอให้ AI วิเคราะห์" ในแอป: เช็คทุก 10 นาที ถ้าไม่มีคำขอจะจบทันทีโดยไม่เรียก Claude',
    `*/10 * * * * /path/to/portracker/scripts/claude-research.sh ON_DEMAND >> ~/claude-research.log 2>&1`,
  ].join('\n')
}

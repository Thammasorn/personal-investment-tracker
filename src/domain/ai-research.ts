/**
 * Daily asset research, AI follow-ups and the multi-level allocation review — pure part
 * (AI-15 proposed; extends AI-02/05/07/14, WATCH-04).
 *
 *  - report schema blocks   `asset_analyses`, `follow_ups`, `follow_up_results`, `allocation_review`
 *  - `DEFAULT_FRAMEWORKS`    the editable analysis frameworks (stock / ETF / fund / portfolio), Thai
 *  - `resolveResearchSettings`  user settings `ai_research` merged over defaults
 *  - `researchKindOf`, `pickResearchQueue`   which instruments get a NEWS or a FULL analysis today
 *  - `isActionChange`, `analysisToRecommendation`, `rotationToRecommendation`, `rotationToFollowUp`
 *
 * No IO here. Every schema is lenient: a descriptive label Claude spells differently is dropped
 * (`catch`) instead of rejecting the whole report; only the fields the app acts on are strict.
 */
import { z } from 'zod'
import type { AiRecommendationInput } from './ai-report'
import { addDays, diffDays, isValidISODate, type ISODate } from './dates'
import {
  ASSET_ACTIONS,
  ASSET_RESEARCH_KINDS,
  FUND_FLOWS,
  INDUSTRY_STAGES,
  PEER_POSITIONS,
  PORTFOLIO_STATUSES,
  RESEARCH_DEPTHS,
  RESEARCH_FRAMEWORK_KEYS,
  RISK_LEVELS,
  RISK_TYPES,
  VALUATION_VS_PEERS,
  type AssetAction,
  type AssetClass,
  type AssetResearchKind,
  type Market,
  type ResearchDepth,
  type ResearchFrameworkKey,
} from './enums'

/* ───────────────────────────── schema helpers ───────────────────────────── */

const upper = (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase().replace(/[\s-]+/g, '_') : v)
const isoDate = z.string().trim().refine(isValidISODate, 'ต้องเป็นวันที่รูปแบบ YYYY-MM-DD')
const sourceList = z.array(z.string().trim().max(2000)).max(30).optional()
const text = (max: number) => z.string().trim().max(max)
const optText = (max: number) =>
  z.preprocess((v) => (v === null ? undefined : typeof v === 'number' ? String(v) : v), z.string().trim().max(max).optional())

/** number | "12.5%" | "1,200" | null → number | undefined; garbage → undefined */
const optNum = z
  .preprocess((v) => {
    if (v === null || v === '') return undefined
    if (typeof v === 'string') {
      const n = Number(v.replace(/[,%\s]/g, ''))
      return Number.isFinite(n) ? n : undefined
    }
    return v
  }, z.number().finite().optional())
  .catch(undefined)

/** enum with aliases; an unknown value becomes undefined instead of failing the report */
function softEnum<const T extends readonly [string, ...string[]]>(values: T, aliases: Record<string, T[number]> = {}) {
  return z
    .preprocess((v) => {
      const u = upper(v)
      return typeof u === 'string' && aliases[u] ? aliases[u] : u
    }, z.enum(values).optional())
    .catch(undefined)
}

const ACTION_ALIASES: Record<string, AssetAction> = {
  STRONG_BUY: 'BUY',
  ACCUMULATE: 'ADD',
  BUY_MORE: 'ADD',
  KEEP: 'HOLD',
  NEUTRAL: 'HOLD',
  REDUCE: 'TRIM',
  TAKE_PROFIT: 'TRIM',
  STRONG_SELL: 'SELL',
  EXIT: 'SELL',
  SWITCH_FUND: 'SWITCH',
  MONITOR: 'WATCH',
  WAIT: 'WATCH',
}

/* ───────────────────────────── asset_analyses ───────────────────────────── */

const newsItem = z.looseObject({
  date: isoDate.optional().catch(undefined),
  title: text(300),
  summary: optText(1500),
  impact: softEnum(['POS', 'NEG', 'NEUTRAL'] as const, { POSITIVE: 'POS', NEGATIVE: 'NEG', MIXED: 'NEUTRAL' }),
  url: optText(2000),
})

const peerRow = z.looseObject({
  symbol: text(64),
  name: optText(200),
  pe: optNum,
  fwd_pe: optNum,
  ev_ebitda: optNum,
  ps: optNum,
  growth_pct: optNum,
  margin_pct: optNum,
  return_1y_pct: optNum,
  fee_pct: optNum,
  note: optText(300),
})

const riskItem = z.looseObject({
  type: softEnum(RISK_TYPES),
  level: softEnum(RISK_LEVELS, { MED: 'MEDIUM', MODERATE: 'MEDIUM' }),
  text: text(1000),
})

const slice = z.looseObject({ key: text(120), weight_pct: optNum })

export const compositionSchema = z.looseObject({
  as_of: isoDate.optional().catch(undefined),
  top_holdings: z
    .array(z.looseObject({ symbol: optText(64), name: optText(200), weight_pct: optNum }))
    .max(50)
    .optional()
    .catch(undefined),
  sectors: z.array(slice).max(40).optional().catch(undefined),
  countries: z.array(slice).max(60).optional().catch(undefined),
  currencies: z.array(slice).max(20).optional().catch(undefined),
})
export type Composition = z.output<typeof compositionSchema>

export const assetAnalysisSchema = z.looseObject({
  symbol: text(64).min(1),
  market: optText(16),
  kind: softEnum(ASSET_RESEARCH_KINDS, { EQUITY: 'STOCK', MUTUAL_FUND: 'FUND' }),
  depth: softEnum(RESEARCH_DEPTHS, { DEEP: 'FULL', DAILY: 'NEWS' }),
  action: z.preprocess((v) => {
    const u = upper(v)
    return typeof u === 'string' && ACTION_ALIASES[u] ? ACTION_ALIASES[u] : u
  }, z.enum(ASSET_ACTIONS)),
  /** 1 (low) – 5 (high) */
  conviction: optNum.pipe(z.number().min(0).max(5).optional()).catch(undefined),
  /** one Thai line — what happened / what to do */
  headline: text(400).min(1, 'ต้องมี headline'),
  /** TRIM: % of the position; ADD / BUY: amount in THB; SWITCH: destination fund */
  pct: optNum,
  amount_thb: optNum,
  switch_to: optText(64),
  news: z.array(newsItem).max(15).optional().catch(undefined),
  top_down: z
    .looseObject({
      industry: optText(200),
      stage: softEnum(INDUSTRY_STAGES, { EARLY: 'EMERGING', MATURITY: 'MATURE', DECLINING: 'DECLINE' }),
      stage_evidence: optText(1500),
      flow: softEnum(FUND_FLOWS, { IN: 'INFLOW', OUT: 'OUTFLOW', MIXED: 'NEUTRAL' }),
      flow_evidence: optText(1500),
      position: softEnum(PEER_POSITIONS, { FOLLOWER: 'CHALLENGER', MIDDLE: 'CHALLENGER' }),
      position_evidence: optText(1500),
      valuation_vs_peers: softEnum(VALUATION_VS_PEERS, { UNDERVALUED: 'CHEAP', FAIRLY_VALUED: 'FAIR', OVERVALUED: 'EXPENSIVE' }),
      valuation_evidence: optText(1500),
      metrics: z.record(z.string(), optNum).optional().catch(undefined),
      peers: z.array(peerRow).max(12).optional().catch(undefined),
      fair_value: optNum,
      upside_pct: optNum,
    })
    .optional()
    .catch(undefined),
  fund: z
    .looseObject({
      category: optText(200),
      underlying: optText(500),
      master_fund: optText(200),
      peer_rank: optText(100),
      fee_pct: optNum,
      return_1y_pct: optNum,
      return_3y_pct: optNum,
      volatility_pct: optNum,
      max_drawdown_pct: optNum,
      sharpe: optNum,
      aum_trend: softEnum(FUND_FLOWS, { UP: 'INFLOW', DOWN: 'OUTFLOW', FLAT: 'NEUTRAL' }),
      peers: z.array(peerRow).max(12).optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
  /** ETF / fund look-through (feeds the exposure view) */
  composition: compositionSchema.optional().catch(undefined),
  risks: z.array(riskItem).max(12).optional().catch(undefined),
  risk_level: softEnum(RISK_LEVELS, { MED: 'MEDIUM', MODERATE: 'MEDIUM' }),
  thesis_check: optText(2000),
  rationale: optText(5000),
  sources: sourceList,
})
export type AssetAnalysisInput = z.output<typeof assetAnalysisSchema>

/* ───────────────────────────── follow-ups ───────────────────────────── */

export const followUpSchema = z.looseObject({
  /** idempotency key chosen by Claude, e.g. "nvda-q4-earnings" */
  key: optText(120),
  symbol: optText(64),
  market: optText(16),
  due_date: isoDate,
  task: text(500).min(1, 'ต้องมี task'),
  reason: optText(1000),
  check_depth: softEnum(RESEARCH_DEPTHS, { DEEP: 'FULL' }),
  sources: sourceList,
})
export type FollowUpInput = z.output<typeof followUpSchema>

export const followUpResultSchema = z.looseObject({
  /** the follow-up `id` from the research queue / snapshot (or its `key`) */
  id: text(120).min(1),
  status: z.preprocess((v) => {
    const u = upper(v)
    const alias: Record<string, string> = { COMPLETED: 'DONE', CHECKED: 'DONE', CANCELLED: 'CANCEL', CANCELED: 'CANCEL', POSTPONE: 'RESCHEDULE', SNOOZE: 'RESCHEDULE' }
    return typeof u === 'string' && alias[u] ? alias[u] : u
  }, z.enum(['DONE', 'RESCHEDULE', 'CANCEL'])),
  result: optText(2000),
  new_due_date: isoDate.optional().catch(undefined),
})
export type FollowUpResultInput = z.output<typeof followUpResultSchema>

/** Open follow-ups per instrument (and for the macro list) — keeps an over-eager AI in check. */
export const MAX_OPEN_FOLLOW_UPS_PER_INSTRUMENT = 10
/** An open follow-up this many days past due without an answer expires. */
export const FOLLOW_UP_EXPIRE_DAYS = 14

/* ───────────────────────────── allocation_review ───────────────────────────── */

export const ROTATION_PRIORITIES = ['NOW', 'PREPARE'] as const
export type RotationPriority = (typeof ROTATION_PRIORITIES)[number]

const concentrationVerdicts = ['OK', 'WATCH', 'TOO_HIGH'] as const
export type ConcentrationVerdict = (typeof concentrationVerdicts)[number]

export const allocationReviewSchema = z.looseObject({
  levels: z
    .array(
      z.looseObject({
        level: z.preprocess(upper, z.enum(['TOTAL', 'PORTFOLIO'])),
        portfolio_ref: optText(100),
        verdict: softEnum(PORTFOLIO_STATUSES),
        headline: text(500).min(1),
        concentrations: z
          .array(
            z.looseObject({
              dimension: optText(40),
              key: text(120),
              weight_pct: optNum,
              verdict: softEnum(concentrationVerdicts, { HIGH: 'TOO_HIGH', OVER: 'TOO_HIGH', FINE: 'OK' }),
              comment: optText(1000),
            }),
          )
          .max(30)
          .optional()
          .catch(undefined),
        risks: z.array(riskItem).max(12).optional().catch(undefined),
        scenarios: z
          .array(z.looseObject({ name: text(200), impact_pct: optNum, note: optText(500) }))
          .max(10)
          .optional()
          .catch(undefined),
      }),
    )
    .max(30)
    .optional(),
  rotation_plan: z
    .array(
      z.looseObject({
        from: z
          .looseObject({ symbol: optText(64), market: optText(16), portfolio_ref: optText(100), bucket_ref: optText(100), label: optText(200) })
          .optional(),
        to: z.looseObject({ symbol: optText(64), market: optText(16), category: optText(200), label: optText(200) }).optional(),
        amount_thb: optNum,
        pct: optNum,
        reason: text(3000).min(1),
        risks: optText(2000),
        priority: softEnum(ROTATION_PRIORITIES, { IMMEDIATE: 'NOW', LATER: 'PREPARE', WATCH: 'PREPARE' }),
        /** PREPARE: the condition that turns the plan into an action, e.g. "ถ้า NVDA เกิน 20% ของพอร์ต" */
        trigger: optText(500),
        due_date: isoDate.optional().catch(undefined),
        confidence: optNum,
        sources: sourceList,
      }),
    )
    .max(20)
    .optional(),
})
export type AllocationReviewInput = z.output<typeof allocationReviewSchema>
export type RotationItem = NonNullable<AllocationReviewInput['rotation_plan']>[number]

/** Reads `allocation_review` back from a stored payload (null when absent / unreadable). */
export function parseAllocationReview(raw: unknown): AllocationReviewInput | null {
  if (!raw || typeof raw !== 'object') return null
  const r = allocationReviewSchema.safeParse(raw)
  return r.success && (r.data.levels?.length || r.data.rotation_plan?.length) ? r.data : null
}

/* ───────────────────────────── settings ───────────────────────────── */

export type ResearchSettings = {
  enabled: boolean
  /** user-edited framework texts; empty / missing = the default */
  frameworks: Partial<Record<ResearchFrameworkKey, string>>
  /** extra instructions for one instrument, keyed by instrument id */
  perInstrument: Record<string, string>
  /** a FULL analysis older than this is refreshed */
  fullRefreshDays: number
  /** at most this many FULL analyses per daily run (oldest first) */
  maxFullPerRun: number
  /** also research the symbols of active buy plans */
  includeWatchlist: boolean
}

export const DEFAULT_RESEARCH_SETTINGS: ResearchSettings = {
  enabled: true,
  frameworks: {},
  perInstrument: {},
  fullRefreshDays: 7,
  maxFullPerRun: 5,
  includeWatchlist: true,
}

export const FRAMEWORK_MAX_CHARS = 8000
export const INSTRUCTION_MAX_CHARS = 2000

const clampInt = (v: unknown, lo: number, hi: number, dflt: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : dflt

export function resolveResearchSettings(stored: Partial<ResearchSettings> | null | undefined): ResearchSettings {
  const s = stored ?? {}
  const frameworks: ResearchSettings['frameworks'] = {}
  for (const k of RESEARCH_FRAMEWORK_KEYS) {
    const v = s.frameworks?.[k]
    if (typeof v === 'string' && v.trim()) frameworks[k] = v.slice(0, FRAMEWORK_MAX_CHARS)
  }
  const perInstrument: Record<string, string> = {}
  for (const [id, v] of Object.entries(s.perInstrument ?? {})) {
    if (typeof v === 'string' && v.trim()) perInstrument[id] = v.trim().slice(0, INSTRUCTION_MAX_CHARS)
  }
  return {
    enabled: typeof s.enabled === 'boolean' ? s.enabled : DEFAULT_RESEARCH_SETTINGS.enabled,
    frameworks,
    perInstrument,
    fullRefreshDays: clampInt(s.fullRefreshDays, 1, 60, DEFAULT_RESEARCH_SETTINGS.fullRefreshDays),
    maxFullPerRun: clampInt(s.maxFullPerRun, 0, 50, DEFAULT_RESEARCH_SETTINGS.maxFullPerRun),
    includeWatchlist: typeof s.includeWatchlist === 'boolean' ? s.includeWatchlist : DEFAULT_RESEARCH_SETTINGS.includeWatchlist,
  }
}

/** The framework text in effect (user's own, else the default). */
export function frameworkText(settings: Pick<ResearchSettings, 'frameworks'>, key: ResearchFrameworkKey): string {
  return settings.frameworks[key]?.trim() || DEFAULT_FRAMEWORKS[key]
}

/* ───────────────────────────── default frameworks (editable) ───────────────────────────── */

export const DEFAULT_FRAMEWORKS: Record<ResearchFrameworkKey, string> = {
  STOCK: [
    'วิเคราะห์แบบ top-down จากใหญ่ไปเล็ก:',
    '1) อุตสาหกรรม: ตอนนี้อยู่ช่วงไหนของวัฏจักร (EMERGING เริ่มต้น / GROWTH เติบโต / MATURE อิ่มตัว / DECLINE ถดถอย) พร้อมหลักฐาน เช่น การเติบโตของรายได้ทั้งอุตสาหกรรม การลงทุน (capex) ดีมานด์ และการแข่งขัน',
    '2) เงินไหลเข้าหรือไม่: ดู flow ของ sector ETF, relative strength ของกลุ่มเทียบดัชนี 3 และ 6 เดือน, สำหรับหุ้นไทยดูแรงซื้อขายของต่างชาติ/สถาบัน — สรุปเป็น INFLOW / NEUTRAL / OUTFLOW',
    '3) Leader หรือ laggard: เทียบกับคู่แข่งหลัก 3–5 ราย ด้านส่วนแบ่งตลาด การเติบโตของรายได้/กำไร margin และผลตอบแทนราคา 1 ปี — LEADER / CHALLENGER / LAGGARD',
    '4) ถูกหรือแพง: P/E, forward P/E, EV/EBITDA, P/S, PEG เทียบกลุ่มเดียวกันและค่าเฉลี่ยย้อนหลังของตัวเอง — CHEAP / FAIR / EXPENSIVE ใส่ตาราง peers',
    '5) ข่าวและ catalyst ที่กำลังจะเกิด (งบ, ผลิตภัณฑ์ใหม่, คดี, นโยบาย)',
    '6) ความเสี่ยงรายด้าน (ธุรกิจ การเงิน/หนี้ valuation มหภาค กฎระเบียบ) และน้ำหนักของหุ้นนี้ในพอร์ต',
    '7) เทียบกับเหตุผลที่ผู้ใช้ถือ (thesis) ว่ายังจริงอยู่ไหม แล้วสรุป action',
  ].join('\n'),
  ETF: [
    '1) ETF นี้ถือธีม/อุตสาหกรรม/ตลาดอะไร แล้ววิเคราะห์ top-down ของธีมนั้น: อยู่ช่วงไหนของวัฏจักร และเงินไหลเข้าหรือออก',
    '2) เงินไหลเข้า ETF ตัวนี้เอง (AUM / fund flows 1–3 เดือน)',
    '3) ค่าใช้จ่าย (expense ratio) และ tracking difference เทียบ ETF ทางเลือกที่ถือสิ่งเดียวกัน — มีตัวที่ถูกกว่าหรือดีกว่าไหม',
    '4) การกระจุกตัว: น้ำหนัก 10 อันดับแรก และซ้ำกับหุ้นรายตัวที่ผู้ใช้ถืออยู่แล้วหรือไม่',
    '5) valuation ของดัชนีอ้างอิง (P/E เทียบค่าเฉลี่ยในอดีต) — ถูก / พอดี / แพง',
    '6) ใส่ composition (top_holdings, sectors, countries) เพื่อให้แอปคำนวณการกระจุกตัวแบบ look-through',
  ].join('\n'),
  FUND: [
    'กองทุนไม่ใช่บริษัท จึงไม่วัดแบบ leader/laggard ของอุตสาหกรรม แต่ดูแบบนี้:',
    '1) กองนี้ลงทุนในอะไร (ถ้าเป็น feeder fund ให้ดูกองแม่/master fund) แล้ววิเคราะห์ top-down ของสินทรัพย์/ภูมิภาค/ธีมนั้น: วัฏจักรและเงินไหลเข้า',
    '2) เทียบกองหมวด AIMC เดียวกัน: ผลตอบแทน 3 เดือน/6 เดือน/1 ปี/3 ปี, ความผันผวน, max drawdown, Sharpe — อยู่ในกลุ่มบน กลาง หรือล่าง (peer_rank)',
    '3) ค่าธรรมเนียมรวม (TER) เทียบกองคล้ายกัน, ขนาดกอง (AUM) เพิ่มหรือลด',
    '4) การเปลี่ยนแปลงสำคัญ: ผู้จัดการกอง นโยบาย กองแม่ การปันผล',
    '5) ข้อจำกัดภาษี: กอง RMF/ThaiESG/SSF ที่ยังไม่ครบเงื่อนไข (ดู tax.lots ใน snapshot) ห้ามแนะนำขาย — ถ้าควรเปลี่ยนให้ใช้ SWITCH ไปกองประเภทเดียวกันเท่านั้น และใส่ switch_to',
    '6) ใส่ composition (top_holdings, sectors, countries) ถ้าหาได้ เพื่อให้แอปคำนวณการกระจุกตัวแบบ look-through',
  ].join('\n'),
  PORTFOLIO: [
    'ไล่ดูทีละชั้น จากใหญ่ไปเล็ก: (1) ทุกพอร์ตรวมกัน → (2) แต่ละพอร์ต → (3) รายตัวที่เป็นต้นเหตุ',
    '- การกระจุกตัว: ใช้ตัวเลขจาก snapshot.exposures (แอปคำนวณแบบ look-through แล้ว เช่น NVDA ที่ถือตรง + อยู่ใน ETF/กองทุน) ดูรายตัว, sector, ประเทศ, ค่าเงิน, ประเภทสินทรัพย์ — ตัวไหนเกินเกณฑ์ (flags) และตัวไหนใกล้เกิน',
    '- ความเสี่ยงซ้อน: หลายตัวที่ขึ้นลงพร้อมกัน (เช่น หุ้นเทค + กองเทคโลก + ETF Nasdaq) ถือว่าเป็นความเสี่ยงเดียวกัน',
    '- เทียบความเสี่ยงรวมกับ risk_level ของผู้ใช้ ระยะเวลาของเป้าหมาย (goals) และเงินที่ต้องใช้เร็ว (buckets)',
    '- สถานการณ์จำลอง 2–4 แบบ (เช่น ดอกเบี้ยสหรัฐขึ้น, หุ้นเทคร่วง 30%, บาทแข็ง 10%) ว่าพอร์ตรวมจะกระทบประมาณกี่ %',
    '- แผนโยกย้าย: ลดอะไร → ไปไหน (ระบุตัวหรือประเภทสินทรัพย์), จำนวนเงิน, เหตุผล; NOW = ควรทำเลย, PREPARE = เตรียมไว้พร้อมเงื่อนไข (trigger) ที่จะทำ',
    '- คำนึงถึงภาษี (lot ที่ล็อกอยู่) ค่าธรรมเนียม และอย่าแนะนำให้ขายหมดเพียงเพื่อความสวยงามของตัวเลข',
  ].join('\n'),
}

/* ───────────────────────────── queue ───────────────────────────── */

/** Which framework an instrument gets; null = not researched (cash, deposits, money market). */
export function researchKindOf(assetClass: AssetClass | string, market: Market | string): AssetResearchKind | null {
  if (assetClass === 'ETF') return 'ETF'
  if (assetClass === 'EQUITY') return market === 'TH_FUND' ? 'FUND' : 'STOCK'
  if (assetClass === 'FUND_EQUITY' || assetClass === 'FUND_MIXED' || assetClass === 'FUND_FIXED_INCOME' || assetClass === 'FUND_SHORT_BOND') return 'FUND'
  if (assetClass === 'OTHER' && market === 'TH_FUND') return 'FUND'
  return null
}

export type QueueCandidate = {
  key: string
  lastFullDate: ISODate | null
  /** a due follow-up asked for a FULL check */
  forceFull: boolean
  weightPct: number
}

/**
 * NEWS for everyone, FULL for: due follow-ups (always), then never-analysed, then the oldest FULL
 * older than `fullRefreshDays` (larger weight first on ties) — at most `maxFullPerRun` in total
 * (forced ones always count and are never dropped).
 */
export function pickResearchQueue(
  items: readonly QueueCandidate[],
  today: ISODate,
  opts: Pick<ResearchSettings, 'fullRefreshDays' | 'maxFullPerRun'>,
): Map<string, ResearchDepth> {
  const out = new Map<string, ResearchDepth>(items.map((i) => [i.key, 'NEWS']))
  const forced = items.filter((i) => i.forceFull)
  for (const f of forced) out.set(f.key, 'FULL')
  const due = items
    .filter((i) => !i.forceFull && (i.lastFullDate === null || diffDays(i.lastFullDate, today) >= opts.fullRefreshDays))
    .sort((a, b) => {
      if (a.lastFullDate === null && b.lastFullDate !== null) return -1
      if (b.lastFullDate === null && a.lastFullDate !== null) return 1
      if (a.lastFullDate && b.lastFullDate && a.lastFullDate !== b.lastFullDate) return a.lastFullDate < b.lastFullDate ? -1 : 1
      return b.weightPct - a.weightPct
    })
  const room = Math.max(0, opts.maxFullPerRun - forced.length)
  for (const d of due.slice(0, room)) out.set(d.key, 'FULL')
  return out
}

/* ───────────────────────────── actions ───────────────────────────── */

/** Actions that ask the user to do something at the broker. */
export const ACTIONABLE_ASSET_ACTIONS: readonly AssetAction[] = ['BUY', 'ADD', 'TRIM', 'SELL', 'SWITCH']

/** A new inbox item only when the advice changes into something to do (repeating it daily is noise). */
export function isActionChange(prev: AssetAction | null, next: AssetAction): boolean {
  return prev !== next && ACTIONABLE_ASSET_ACTIONS.includes(next)
}

export const ASSET_ACTION_TH: Record<AssetAction, string> = {
  BUY: 'ซื้อ',
  ADD: 'ซื้อเพิ่ม',
  HOLD: 'ถือต่อ',
  TRIM: 'ลดน้ำหนัก',
  SELL: 'ขาย',
  SWITCH: 'สับเปลี่ยน',
  WATCH: 'เฝ้าดู',
  AVOID: 'ยังไม่ควรซื้อ',
}

const riskLines = (a: Pick<AssetAnalysisInput, 'risks'>) => (a.risks ?? []).map((r) => `• ${r.text}`).join('\n') || undefined

/** The §11 recommendation an action change turns into (→ inbox item + drafts on accept). */
export function analysisToRecommendation(a: AssetAnalysisInput, prev: AssetAction | null): AiRecommendationInput | null {
  const base = {
    rationale: [prev ? `คำแนะนำเปลี่ยนจาก "${ASSET_ACTION_TH[prev]}" เป็น "${ASSET_ACTION_TH[a.action]}"` : null, a.headline, a.rationale]
      .filter(Boolean)
      .join('\n'),
    risks: riskLines(a),
    confidence: a.conviction !== undefined ? a.conviction / 5 : undefined,
    sources: a.sources,
  }
  const t = { symbol: a.symbol, market: a.market }
  switch (a.action) {
    case 'TRIM':
      return { kind: 'TRIM', severity: 'NORMAL', target: { ...t, ...(a.pct !== undefined ? { pct: a.pct } : {}), ...(a.amount_thb !== undefined ? { amount_thb: a.amount_thb } : {}) }, ...base }
    case 'SELL':
      return { kind: 'TRIM', severity: 'NORMAL', target: { ...t, pct: 100 }, ...base }
    case 'ADD':
    case 'BUY':
      return { kind: 'ADD', severity: 'NORMAL', target: { ...t, ...(a.amount_thb !== undefined ? { amount_thb: a.amount_thb } : {}) }, ...base }
    case 'SWITCH':
      return a.switch_to
        ? { kind: 'SWITCH_FUND', severity: 'NORMAL', target: { from: a.symbol, to: a.switch_to, market: a.market, ...(a.amount_thb !== undefined ? { amount_thb: a.amount_thb } : {}) }, ...base }
        : { kind: 'REVIEW_THESIS', severity: 'NORMAL', target: t, ...base }
    default:
      return null
  }
}

/** A NOW rotation → one recommendation (two legs when the destination is a known symbol). */
export function rotationToRecommendation(r: RotationItem): AiRecommendationInput | null {
  const from = r.from?.symbol
  const to = r.to?.symbol
  if (!from && !r.from?.portfolio_ref) return null
  const base = {
    severity: 'NORMAL' as const,
    rationale: [r.reason, r.to?.category && !to ? `ปลายทางที่แนะนำ: ${r.to.category}` : null].filter(Boolean).join('\n'),
    risks: r.risks,
    confidence: r.confidence,
    sources: r.sources,
  }
  if (from && to) {
    return {
      kind: 'REBALANCE',
      target: {
        portfolio_ref: r.from?.portfolio_ref,
        amount_thb: r.amount_thb,
        trades: [
          { symbol: from, side: 'SELL', amount_thb: r.amount_thb },
          { symbol: to, side: 'BUY', amount_thb: r.amount_thb },
        ],
      },
      ...base,
    }
  }
  if (from) return { kind: 'TRIM', target: { symbol: from, market: r.from?.market, pct: r.pct, amount_thb: r.amount_thb, portfolio_ref: r.from?.portfolio_ref }, ...base }
  return { kind: 'REBALANCE', target: { portfolio_ref: r.from?.portfolio_ref, amount_thb: r.amount_thb }, ...base }
}

const rotationLabel = (r: RotationItem) => ({
  from: r.from?.symbol || r.from?.label || r.from?.portfolio_ref || 'สินทรัพย์เดิม',
  to: r.to?.symbol || r.to?.category || r.to?.label || 'สินทรัพย์ใหม่',
})

/** A PREPARE rotation → a follow-up that the daily run checks until the trigger happens. */
export function rotationToFollowUp(r: RotationItem, today: ISODate): FollowUpInput {
  const l = rotationLabel(r)
  return {
    key: `rotation:${l.from}:${l.to}`.slice(0, 120),
    symbol: r.from?.symbol,
    market: r.from?.market,
    due_date: r.due_date && r.due_date > today ? r.due_date : addDays(today, 7),
    task: `เตรียมโยก ${l.from} → ${l.to}${r.trigger ? ` เมื่อ ${r.trigger}` : ''} — เช็คว่าเงื่อนไขเกิดแล้วหรือยัง`.slice(0, 500),
    reason: r.reason.slice(0, 1000),
    check_depth: 'NEWS',
    sources: r.sources,
  }
}

export function rotationTitle(r: RotationItem): string {
  const l = rotationLabel(r)
  return `${l.from} → ${l.to}`
}

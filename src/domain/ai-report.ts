/**
 * AI research integration — pure part (AI-02/03/05/10/12, NOTE-08, TAX-06, §11 schema).
 *
 *  - `parseAiReport`        zod validation of the §11 report JSON (+ optional `body_markdown`)
 *  - mapping helpers        recommendation → action item kind / severity / title / body / symbols
 *  - `buildReportMarkdown`  the NOTE-08 note page body (summary, findings, recommendations, sources, full text)
 *  - `scrubText`, `portfolioRefs`   anonymisation helpers for the snapshot (AI-01)
 *  - schedule helpers       expected report periods and the AI_STALE check (AI-10)
 *  - `unitsFor`             draft-transaction units from an amount and a price (AI-05)
 *
 * No IO here. Thai is the primary voice of every generated text.
 */
import { z } from 'zod'
import { questionAnswerSchema } from './ai-questions'
import { allocationReviewSchema, assetAnalysisSchema, followUpResultSchema, followUpSchema } from './ai-research'
import { diffDays, isValidISODate, type ISODate } from './dates'
import {
  AI_RECOMMENDATION_KINDS,
  AI_REPORT_TYPES,
  PORTFOLIO_STATUSES,
  RISK_GROUPS,
  type AiRecommendationKind,
  type AiReportType,
  type AssetAction,
  type Market,
  type Severity,
} from './enums'
import type { MacroForAi } from './macro'
import { D, Decimal, type Num } from './money'

/* ───────────────────────────── schema (§11) ───────────────────────────── */

const upper = (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase() : v)
/** number | numeric string ("20,000") → number */
const num = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() !== '' ? Number(v.replace(/,/g, '').trim()) : v),
  z.number(),
)
const isoDate = z.string().trim().refine(isValidISODate, 'ต้องเป็นวันที่รูปแบบ YYYY-MM-DD')
const sourceList = z.array(z.string().trim().max(2000)).max(50).optional()

const SEVERITY_ALIASES: Record<string, Severity> = { LOW: 'INFO', MEDIUM: 'NORMAL', HIGH: 'CRITICAL', WARN: 'NORMAL', WARNING: 'NORMAL' }
const severity = z.preprocess((v) => {
  const u = upper(v)
  return typeof u === 'string' && SEVERITY_ALIASES[u] ? SEVERITY_ALIASES[u] : u
}, z.enum(['INFO', 'NORMAL', 'CRITICAL']))

const tradeLeg = z.looseObject({
  symbol: z.string().trim().min(1).max(64),
  side: z.preprocess(upper, z.enum(['BUY', 'SELL'])).optional(),
  amount_thb: num.optional(),
  units: num.optional(),
})

const target = z.looseObject({
  /** SWITCH_FUND: source / destination fund symbols */
  from: z.string().trim().max(64).optional(),
  to: z.string().trim().max(64).optional(),
  /** TRIM / ADD / HOLD / REVIEW_THESIS */
  symbol: z.string().trim().max(64).optional(),
  market: z.string().trim().max(16).optional(),
  amount_thb: num.optional(),
  units: num.optional(),
  /** TRIM: share of the position to sell, % */
  pct: num.optional(),
  /** a `ref` or `id` from the snapshot */
  portfolio_ref: z.string().trim().max(100).optional(),
  /** GOAL-10: the goal (id from goal-context / snapshot) this recommendation serves */
  goal_ref: z.string().trim().max(100).optional(),
  bucket_ref: z.string().trim().max(100).optional(),
  /** REBALANCE: explicit legs */
  trades: z.array(tradeLeg).max(50).optional(),
})

export const aiRecommendationSchema = z.looseObject({
  kind: z.preprocess(upper, z.enum(AI_RECOMMENDATION_KINDS)),
  severity: severity.optional(),
  target: target.optional(),
  rationale: z.string().trim().max(5000).optional(),
  risks: z.string().trim().max(5000).optional(),
  /** 0–1 (a 0–100 value is accepted and scaled) */
  confidence: num.pipe(z.number().min(0).max(100)).optional(),
  sources: sourceList,
})

/** DASH-05: what an upcoming event is — an economic release / central-bank decision, or a company's results date */
export const UPCOMING_EVENT_KINDS = ['MACRO', 'EARNINGS'] as const
export type UpcomingEventKind = (typeof UPCOMING_EVENT_KINDS)[number]

const IMPORTANCE_ALIASES: Record<string, 'HIGH' | 'MEDIUM' | 'LOW'> = { CRITICAL: 'HIGH', NORMAL: 'MEDIUM', INFO: 'LOW' }

export const aiUpcomingEventSchema = z
  .looseObject({
    kind: z.preprocess(upper, z.enum(UPCOMING_EVENT_KINDS)),
    date: isoDate,
    /** Bangkok time "HH:mm", when known */
    time: z
      .string()
      .trim()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'time ต้องเป็นเวลาไทยรูปแบบ HH:mm')
      .nullish(),
    /** short Thai title, e.g. "Fed ประกาศอัตราดอกเบี้ย (FOMC)" */
    title: z.string().trim().max(200).nullish(),
    /** EARNINGS: the company */
    symbol: z.string().trim().max(64).nullish(),
    market: z.string().trim().max(16).nullish(),
    /** MACRO: US, TH, CN, EU… */
    country: z.string().trim().max(16).nullish(),
    importance: z.preprocess((v) => {
      const u = upper(v)
      return typeof u === 'string' && IMPORTANCE_ALIASES[u] ? IMPORTANCE_ALIASES[u] : u
    }, z.enum(['HIGH', 'MEDIUM', 'LOW'])).optional(),
    /** one line: why it matters for this portfolio */
    note: z.string().trim().max(500).nullish(),
    sources: sourceList,
  })
  .refine((e) => !!(e.title || e.symbol), { message: 'ต้องมี title หรือ symbol', path: ['title'] })

export type AiUpcomingEvent = z.output<typeof aiUpcomingEventSchema>

/**
 * Reads `upcoming_events` back from a stored raw payload. Invalid items are skipped one by one,
 * so one bad row never hides the rest.
 */
export function parseUpcomingEvents(raw: unknown): AiUpcomingEvent[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const r = aiUpcomingEventSchema.safeParse(item)
    return r.success ? [r.data] : []
  })
}

/** GOAL-10 (proposed): Claude's plan for one goal — the app re-runs the Monte Carlo on it. */
export const goalReviewSchema = z.looseObject({
  /** the goal's id (goal-context `goal.id`) or its snapshot ref */
  goal_ref: z.string().trim().min(1).max(100),
  summary: z.string().trim().min(1).max(2000),
  /** the mix Claude proposes for the goal's money, % per risk group */
  proposed_mix: z
    .array(z.looseObject({ group: z.preprocess(upper, z.enum(RISK_GROUPS)), weight_pct: num }))
    .max(RISK_GROUPS.length)
    .optional(),
  /** proposed base monthly contribution / target date / target, when Claude suggests changing them */
  monthly_contribution_thb: num.optional(),
  target_date: isoDate.optional(),
  target_thb: num.optional(),
  rationale: z.string().trim().max(5000).optional(),
  risks: z.string().trim().max(5000).optional(),
  /** what to do, in order (the concrete trades are `recommendations` with `target.goal_ref`) */
  steps: z.string().trim().max(5000).optional(),
  confidence: num.optional(),
  sources: sourceList,
})
export type GoalReviewInput = z.output<typeof goalReviewSchema>

export const aiReportSchema = z.looseObject({
  report_id: z.string().trim().min(1, 'ต้องมี report_id').max(200),
  type: z.preprocess(upper, z.enum(AI_REPORT_TYPES)),
  period: z.object({ start: isoDate.optional(), end: isoDate.optional() }).optional(),
  generated_at: z.string().trim().max(40).optional(),
  summary: z.preprocess(
    (v) => (typeof v === 'string' ? v.split(/\n+/) : v),
    z.array(z.string().trim().max(1000)).transform((a) => a.filter((s) => s !== '')).pipe(z.array(z.string()).min(1, 'summary ต้องมีอย่างน้อย 1 บรรทัด').max(20)),
  ),
  market_context: z.string().trim().max(10000).optional(),
  /** AI-12: full analysis as Markdown */
  body_markdown: z.string().max(500_000).optional(),
  portfolio_findings: z
    .array(
      z.looseObject({
        portfolio_ref: z.string().trim().max(100).optional(),
        status: z.preprocess(upper, z.enum(PORTFOLIO_STATUSES)).optional(),
        finding: z.string().trim().max(5000),
        metrics: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .max(50)
    .optional(),
  holding_findings: z
    .array(
      z.looseObject({
        symbol: z.string().trim().min(1).max(64),
        market: z.string().trim().max(16).optional(),
        signal: z.string().trim().max(40).optional(),
        finding: z.string().trim().max(5000),
        sources: sourceList,
      }),
    )
    .max(200)
    .optional(),
  recommendations: z.array(aiRecommendationSchema).max(50).optional(),
  /** AI-14 / WATCH-10: Claude's verdict on the AI_CHECK conditions of buy plans */
  watchlist_signals: z
    .array(
      z.looseObject({
        symbol: z.string().trim().min(1).max(64),
        market: z.string().trim().max(16).optional(),
        condition_id: z.string().trim().max(100).nullish(),
        met: z.boolean().nullable(),
        value: z.preprocess((v) => (typeof v === 'number' ? String(v) : v), z.string().trim().max(200).nullish()),
        note: z.string().trim().max(2000).nullish(),
        sources: sourceList,
      }),
    )
    .max(200)
    .optional(),
  /** DASH-05: macro releases and earnings dates in the coming weeks (dashboard "next 14 days") */
  upcoming_events: z.array(aiUpcomingEventSchema).max(50).optional(),
  /** AI-15: per-instrument daily research (news + action; top-down / valuation on FULL days) */
  asset_analyses: z.array(assetAnalysisSchema).max(150).optional(),
  /** AI-15: tasks Claude schedules for its future self */
  follow_ups: z.array(followUpSchema).max(30).optional(),
  /** AI-15: answers to the follow-ups that were due */
  follow_up_results: z.array(followUpResultSchema).max(60).optional(),
  /** AI-15: multi-level concentration / risk review and the rotation plan */
  allocation_review: allocationReviewSchema.optional(),
  /** GOAL-10: one entry per goal reviewed (GOAL_PLAN_REVIEW) */
  goal_reviews: z.array(goalReviewSchema).max(10).optional(),
  /** AI-18: answers to the questions the owner left for the AI (any report type) */
  question_answers: z.array(questionAnswerSchema).max(40).optional(),
  disclaimer: z.string().trim().max(2000).optional(),
})

export type AiReportInput = z.output<typeof aiReportSchema>
export type AiRecommendationInput = z.output<typeof aiRecommendationSchema>
export type AiTarget = NonNullable<AiRecommendationInput['target']>

export type ParseIssue = { path: string; message: string }
export type ParseResult = { ok: true; data: AiReportInput } | { ok: false; issues: ParseIssue[]; missing: string[] }

const REQUIRED = ['report_id', 'type', 'summary'] as const

/** Validates a report body. `missing` lists required §11 fields that are absent (→ HTTP 422). */
export function parseAiReport(raw: unknown): ParseResult {
  const r = aiReportSchema.safeParse(raw)
  if (r.success) return { ok: true, data: r.data }
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const missing = REQUIRED.filter((k) => obj[k] === undefined || obj[k] === null || obj[k] === '')
  return {
    ok: false,
    missing: [...missing],
    issues: r.error.issues.slice(0, 20).map((i) => ({ path: i.path.join('.') || '(root)', message: i.message })),
  }
}

/* ───────────────────────────── labels ───────────────────────────── */

export const REPORT_TYPE_LABEL: Record<AiReportType, { th: string; en: string }> = {
  WEEKLY_PORTFOLIO_REVIEW: { th: 'รายงานประจำสัปดาห์', en: 'Weekly review' },
  MONTHLY_STRATEGY_REVIEW: { th: 'ทบทวนกลยุทธ์ประจำเดือน', en: 'Monthly strategy' },
  TAX_FUND_SWITCH_REVIEW: { th: 'ทบทวนกองลดหย่อนภาษี', en: 'Tax fund review' },
  SINKING_FUND_PLAN: { th: 'แผนเงินพักรอจ่าย', en: 'Sinking fund plan' },
  EARNINGS_DIGEST: { th: 'สรุปงบการเงิน', en: 'Earnings digest' },
  AD_HOC: { th: 'งานวิจัยเฉพาะเรื่อง', en: 'Ad-hoc research' },
  DAILY_ASSET_RESEARCH: { th: 'AI ไล่ดูรายตัวประจำวัน', en: 'Daily asset research' },
  STOCK_IDEAS: { th: 'ไอเดียหุ้นประจำสัปดาห์', en: 'Weekly stock ideas' },
  GOAL_PLAN_REVIEW: { th: 'ปรับพอร์ตให้ถึงเป้าหมาย', en: 'Goal plan review' },
  QUESTION_ANSWERS: { th: 'ตอบคำถามที่ฝากไว้', en: 'Answers to your questions' },
}

export const REC_KIND_LABEL: Record<AiRecommendationKind, { th: string; en: string }> = {
  SWITCH_FUND: { th: 'สับเปลี่ยนกอง', en: 'Switch fund' },
  REBALANCE: { th: 'ปรับสัดส่วน', en: 'Rebalance' },
  TRIM: { th: 'ลดน้ำหนัก', en: 'Trim' },
  ADD: { th: 'ซื้อเพิ่ม', en: 'Add' },
  HOLD: { th: 'ถือต่อ', en: 'Hold' },
  REVIEW_THESIS: { th: 'ทบทวนเหตุผลที่ถือ', en: 'Review thesis' },
  MOVE_BUCKET_TO_SAFE: { th: 'ย้ายเงินพักไปที่ปลอดภัย', en: 'Move bucket to safety' },
}

/** TAX-06: what to check before switching a tax-saving fund. */
export const SWITCH_CAUTIONS = [
  'สับเปลี่ยนได้เฉพาะกองประเภทเดียวกัน (เช่น ThaiESG → ThaiESG, RMF → RMF) มิฉะนั้นถือเป็นการขายและผิดเงื่อนไขลดหย่อน',
  'ตรวจค่าธรรมเนียมสับเปลี่ยนออก/เข้า และค่าธรรมเนียมโอนย้ายถ้าข้าม บลจ.',
  'ดูเวลาตัดรอบคำสั่งของแต่ละกอง — ส่งหลังเวลาจะได้ราคาของวันทำการถัดไป',
  'เงินออกจากกองเดิมและเข้ากองใหม่ไม่พร้อมกัน ระหว่างนั้นเงินไม่ได้ลงทุนและราคาอาจเปลี่ยน',
]

/* ───────────────────────────── mapping ───────────────────────────── */

/** 0–1; values above 1 are read as percentages. */
export function normaliseConfidence(c: number | null | undefined): number | null {
  if (c === null || c === undefined || !Number.isFinite(c)) return null
  const v = c > 1 ? c / 100 : c
  return Math.min(1, Math.max(0, Math.round(v * 1000) / 1000))
}

/** Action Inbox kind of a recommendation. */
export function actionKindFor(kind: AiRecommendationKind): 'SWITCH_FUND' | 'AI_RECOMMENDATION' {
  return kind === 'SWITCH_FUND' ? 'SWITCH_FUND' : 'AI_RECOMMENDATION'
}

/** What Claude says about one instrument: an asset-analysis action, or REVIEW for REVIEW_THESIS. */
export type AiViewAction = AssetAction | 'REVIEW'

/**
 * What a stored recommendation means for one instrument (WATCH-03 / TAX-06 "AI view" chips):
 * a two-leg REBALANCE is TRIM on the sell leg and ADD on the buy leg, a SWITCH_FUND is SWITCH on
 * the fund it leaves and BUY on the one it enters, TRIM of 100 % is SELL. `counterpart` is the
 * other side of a move. Null when the recommendation is not about the instrument. `isSubject`
 * marks a recommendation the ingest already resolved to this instrument.
 */
export function recActionFor(
  rec: { kind: string; target: Record<string, unknown> },
  symbol: string,
  isSubject = false,
): { action: AiViewAction; counterpart: string | null } | null {
  const sym = symbol.trim().toUpperCase()
  const t = rec.target
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const is = (v: unknown) => str(v)?.toUpperCase() === sym
  const trades = Array.isArray(t.trades) ? t.trades.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null) : []
  const subject = isSubject || is(t.symbol) || is(t.from)
  switch (rec.kind) {
    case 'SWITCH_FUND':
      if (is(t.to)) return { action: 'BUY', counterpart: str(t.from) }
      return subject ? { action: 'SWITCH', counterpart: str(t.to) } : null
    case 'REBALANCE': {
      const leg = trades.find((x) => is(x.symbol))
      const other = (side: string) => str(trades.find((x) => !is(x.symbol) && String(x.side ?? '').toUpperCase() === side)?.symbol)
      if (leg) return String(leg.side ?? '').toUpperCase() === 'SELL' ? { action: 'TRIM', counterpart: other('BUY') } : { action: 'ADD', counterpart: other('SELL') }
      if (is(t.to)) return { action: 'ADD', counterpart: str(t.from) }
      return subject ? { action: 'TRIM', counterpart: str(t.to) } : null
    }
    case 'TRIM':
      return subject ? { action: Number(t.pct) >= 100 ? 'SELL' : 'TRIM', counterpart: null } : null
    case 'ADD':
      return subject ? { action: 'ADD', counterpart: null } : null
    case 'HOLD':
      return subject ? { action: 'HOLD', counterpart: null } : null
    case 'REVIEW_THESIS':
      return subject ? { action: 'REVIEW', counterpart: null } : null
    default:
      return null
  }
}

export function severityFor(rec: Pick<AiRecommendationInput, 'kind' | 'severity'>): Severity {
  return rec.severity ?? (rec.kind === 'HOLD' ? 'INFO' : 'NORMAL')
}

/** Recommendations that ask the user to do something (HOLD only confirms the plan). */
export function actionableCount(recs: readonly Pick<AiRecommendationInput, 'kind'>[] | undefined): number {
  return (recs ?? []).filter((r) => r.kind !== 'HOLD').length
}

/** The single instrument a recommendation is about (the source fund of a switch). */
export function primarySymbol(rec: Pick<AiRecommendationInput, 'target'>): string | null {
  const t = rec.target
  return t?.symbol || t?.from || t?.trades?.[0]?.symbol || null
}

/** Every instrument symbol a recommendation mentions. */
export function recSymbols(rec: Pick<AiRecommendationInput, 'target'>): string[] {
  const t = rec.target
  if (!t) return []
  const out = [t.symbol, t.from, t.to, ...(t.trades ?? []).map((x) => x.symbol)].filter((s): s is string => !!s)
  return [...new Set(out)]
}

/** Only http(s) links are kept as sources. */
export function safeSources(list: readonly string[] | undefined): string[] {
  return [...new Set((list ?? []).map((s) => s.trim()).filter((s) => /^https?:\/\/\S+$/i.test(s)))]
}

export type RecLabels = { symbol?: string | null; from?: string | null; to?: string | null; portfolio?: string | null; bucket?: string | null }

/** Thai action-item title — what the AI suggests, in one line. */
export function recTitle(rec: Pick<AiRecommendationInput, 'kind' | 'target'>, l: RecLabels = {}): string {
  const t = rec.target
  const sym = l.symbol ?? primarySymbol(rec) ?? ''
  switch (rec.kind) {
    case 'SWITCH_FUND':
      return `AI แนะนำ: พิจารณาสับเปลี่ยน ${l.from ?? t?.from ?? (sym || 'กองเดิม')} → ${l.to ?? t?.to ?? 'กองใหม่'}`
    case 'REBALANCE':
      return `AI แนะนำ: ปรับสัดส่วน${l.portfolio ? ` ${l.portfolio}` : 'พอร์ต'}ให้กลับตามแผน`
    case 'TRIM':
      return `AI แนะนำ: พิจารณาลดน้ำหนัก ${sym}`.trim()
    case 'ADD':
      return `AI แนะนำ: พิจารณาซื้อเพิ่ม ${sym}`.trim()
    case 'HOLD':
      return `AI: ถือ ${sym || 'ตามแผน'} ต่อได้`.trim()
    case 'REVIEW_THESIS':
      return `AI แนะนำ: ทบทวนเหตุผลที่ถือ ${sym}`.trim()
    case 'MOVE_BUCKET_TO_SAFE':
      return `AI แนะนำ: ย้ายเงินพัก${l.bucket ? ` "${l.bucket}"` : ''} ไปสินทรัพย์ปลอดภัย`
  }
}

const pctText = (c: number | null) => (c === null ? null : `${Math.round(c * 100)}%`)
const baht = (n: number) => `${Math.round(n).toLocaleString('en-US')} บาท`

/** Thai action-item body: why, the numbers, what to watch out for, and what "accept" does. */
export function recBody(
  rec: AiRecommendationInput,
  opts: { sameFundType?: boolean | null; fundType?: string | null } = {},
): string {
  const lines: string[] = []
  if (rec.rationale) lines.push('เหตุผล', rec.rationale, '')
  const amount = rec.target?.amount_thb
  if (amount !== undefined && amount > 0) lines.push(`จำนวนเงินที่แนะนำ: ประมาณ ${baht(amount)}`, '')
  if (rec.risks) lines.push('ข้อควรระวัง', rec.risks, '')
  if (rec.kind === 'SWITCH_FUND') {
    if (opts.sameFundType === false) {
      lines.push('⚠️ กองปลายทางไม่ใช่กองลดหย่อนประเภทเดียวกัน — การสับเปลี่ยนนี้อาจผิดเงื่อนไขภาษี ตรวจสอบก่อนตัดสินใจ', '')
    }
    lines.push('ก่อนสับเปลี่ยน', ...SWITCH_CAUTIONS.map((c) => `• ${c}`), '')
  }
  if (rec.kind === 'MOVE_BUCKET_TO_SAFE') {
    lines.push('เงินที่ต้องใช้จ่ายเร็ว ๆ นี้ไม่ควรอยู่ในสินทรัพย์ที่ราคาขึ้นลงแรง เพราะถ้าราคาตกตอนต้องใช้เงินจะขาดทุนจริง', '')
  }
  const conf = pctText(normaliseConfidence(rec.confidence))
  if (conf) lines.push(`ความมั่นใจของ AI: ${conf}`)
  const draftable = ['SWITCH_FUND', 'TRIM', 'ADD', 'REBALANCE', 'MOVE_BUCKET_TO_SAFE'].includes(rec.kind)
  lines.push(
    draftable
      ? 'กด "รับ" = ระบบร่างรายการซื้อขายไว้ให้ (ยังไม่ส่งคำสั่งใด ๆ) ทำรายการจริงที่โบรกเกอร์/บลจ. แล้วกลับมายืนยัน'
      : 'เป็นข้อมูลประกอบการตัดสินใจ — คุณเป็นผู้ตัดสินใจเอง',
  )
  return lines.join('\n').trim()
}

/* ───────────────────────────── NOTE-08 page ───────────────────────────── */

const STATUS_TH: Record<string, string> = { GREEN: '🟢 ตามแผน', YELLOW: '🟡 ควรดู', RED: '🔴 ต้องตัดสินใจ' }

/** Every http(s) link in the report, de-duplicated, in order of appearance. */
export function collectSources(r: AiReportInput): string[] {
  return safeSources([
    ...(r.holding_findings ?? []).flatMap((h) => h.sources ?? []),
    ...(r.recommendations ?? []).flatMap((x) => x.sources ?? []),
    ...(r.upcoming_events ?? []).flatMap((e) => e.sources ?? []),
    ...(r.asset_analyses ?? []).flatMap((a) => [...(a.sources ?? []), ...(a.news ?? []).map((n) => n.url ?? '')]),
    ...(r.allocation_review?.rotation_plan ?? []).flatMap((x) => x.sources ?? []),
    ...(r.question_answers ?? []).flatMap((a) => a.sources ?? []),
  ])
}

/** "NVDA ประกาศงบ" / the macro title — one Thai line for an upcoming event. */
export function upcomingEventTitle(e: Pick<AiUpcomingEvent, 'kind' | 'title' | 'symbol'>): string {
  if (e.kind === 'EARNINGS') return e.title || `${e.symbol} ประกาศงบ`
  return e.title || e.symbol || ''
}

const oneLine = (s: string) => s.replace(/\s*\n\s*/g, ' ').trim()

/**
 * Markdown body of the NOTE-08 page. `portfolioLabel` turns a `portfolio_ref` into a readable name;
 * `reportHref` links back to the structured report (BR-N3: the raw JSON stays in `ai_reports`).
 */
export function buildReportMarkdown(
  r: AiReportInput,
  ctx: { reportHref: string; portfolioLabel?: (ref: string) => string | null; recTitles?: string[] },
): string {
  const out: string[] = []
  out.push('## สรุป', ...r.summary.map((s) => `- ${oneLine(s)}`), '')
  if (r.market_context) out.push('## ภาพรวมตลาด', r.market_context.trim(), '')
  if (r.portfolio_findings?.length) {
    out.push('## ข้อค้นพบรายพอร์ต')
    for (const f of r.portfolio_findings) {
      const label = (f.portfolio_ref && ctx.portfolioLabel?.(f.portfolio_ref)) || f.portfolio_ref || 'พอร์ต'
      out.push(`- **${label}**${f.status ? ` ${STATUS_TH[f.status] ?? f.status}` : ''} — ${oneLine(f.finding)}`)
    }
    out.push('')
  }
  if (r.holding_findings?.length) {
    out.push('## ข้อค้นพบรายหลักทรัพย์')
    for (const h of r.holding_findings) {
      const src = safeSources(h.sources)
      out.push(`- **${h.symbol}**${h.signal ? ` (${h.signal})` : ''} — ${oneLine(h.finding)}${src.length ? ` ${src.map((u, i) => `[${i + 1}](${u})`).join(' ')}` : ''}`)
    }
    out.push('')
  }
  if (r.recommendations?.length) {
    out.push('## คำแนะนำ')
    r.recommendations.forEach((rec, i) => {
      out.push(`### ${i + 1}. ${ctx.recTitles?.[i] ?? recTitle(rec)}`)
      if (rec.rationale) out.push(`**เหตุผล:** ${oneLine(rec.rationale)}`, '')
      if (rec.risks) out.push(`**ข้อควรระวัง:** ${oneLine(rec.risks)}`, '')
      const conf = pctText(normaliseConfidence(rec.confidence))
      if (conf) out.push(`**ความมั่นใจ:** ${conf}`, '')
      const src = safeSources(rec.sources)
      if (src.length) out.push(...src.map((u) => `- ${u}`), '')
    })
  }
  if (r.upcoming_events?.length) {
    out.push('## เหตุการณ์ที่ต้องจับตา')
    for (const e of [...r.upcoming_events].sort((a, b) => a.date.localeCompare(b.date))) {
      const when = `${e.date}${e.time ? ` ${e.time}` : ''}`
      const where = e.kind === 'MACRO' && e.country ? ` (${e.country})` : ''
      out.push(`- **${when}** ${upcomingEventTitle(e)}${where}${e.note ? ` — ${oneLine(e.note)}` : ''}`)
    }
    out.push('')
  }
  const review = r.allocation_review
  if (review?.levels?.length) {
    out.push('## ภาพรวมพอร์ตทีละชั้น')
    for (const l of review.levels) {
      const label = l.level === 'TOTAL' ? 'ทุกพอร์ตรวมกัน' : (l.portfolio_ref && ctx.portfolioLabel?.(l.portfolio_ref)) || l.portfolio_ref || 'พอร์ต'
      out.push(`- **${label}**${l.verdict ? ` ${STATUS_TH[l.verdict] ?? l.verdict}` : ''} — ${oneLine(l.headline)}`)
      for (const c of l.concentrations ?? []) {
        if (c.verdict === 'OK') continue
        out.push(`  - ${c.key}${c.weight_pct !== undefined ? ` ${c.weight_pct}%` : ''}${c.comment ? ` — ${oneLine(c.comment)}` : ''}`)
      }
    }
    out.push('')
  }
  if (review?.rotation_plan?.length) {
    out.push('## แผนโยกย้าย')
    for (const x of review.rotation_plan) {
      const from = x.from?.symbol || x.from?.label || x.from?.portfolio_ref || '?'
      const to = x.to?.symbol || x.to?.category || x.to?.label || '?'
      const when = x.priority === 'NOW' ? 'ทำเลย' : `เตรียมไว้${x.trigger ? ` (เมื่อ ${oneLine(x.trigger)})` : ''}`
      out.push(`- **${from} → ${to}**${x.amount_thb ? ` ~${baht(x.amount_thb)}` : ''} · ${when} — ${oneLine(x.reason)}`)
    }
    out.push('')
  }
  if (r.follow_ups?.length) {
    out.push('## AI นัดกลับมาเช็ค')
    for (const f of [...r.follow_ups].sort((a, b) => a.due_date.localeCompare(b.due_date))) {
      out.push(`- **${f.due_date}**${f.symbol ? ` ${f.symbol}` : ''} — ${oneLine(f.task)}`)
    }
    out.push('')
  }
  if (r.body_markdown?.trim()) out.push('## บทวิเคราะห์ฉบับเต็ม', r.body_markdown.trim(), '')
  const all = collectSources(r)
  if (all.length) out.push('## แหล่งอ้างอิง', ...all.map((u) => `- ${u}`), '')
  out.push('---', `> ${oneLine(r.disclaimer || 'ข้อมูลประกอบการตัดสินใจ ไม่ใช่คำแนะนำการลงทุน — คุณเป็นผู้ตัดสินใจเอง')}`, '', `[ดูรายงานต้นฉบับในแอป](${ctx.reportHref})`, '', '## บันทึกของฉัน', '')
  return out.join('\n')
}

/* ───────────────────────────── anonymisation (AI-01) ───────────────────────────── */

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
/** 6+ digits, optionally separated by spaces / dashes — account, card, phone or ID numbers */
const LONG_DIGITS_RE = /\d(?:[\s-]?\d){5,}/g

/** Removes e-mails, long digit runs and the given personal names from a free text. */
export function scrubText(s: string | null | undefined, names: readonly string[] = []): string | null {
  if (s === null || s === undefined) return null
  let out = s.replace(EMAIL_RE, '[email]').replace(LONG_DIGITS_RE, '[number]')
  for (const n of names) {
    const name = n.trim()
    if (name.length < 2) continue
    out = out.split(name).join('[name]')
  }
  return out
}

/** Stable, human-friendly references for portfolios ("us-stock-1", "tax-fund-1"), in the given order. */
export function portfolioRefs(list: readonly { id: string; type: string }[]): Map<string, string> {
  const seen = new Map<string, number>()
  const out = new Map<string, string>()
  for (const p of list) {
    const base = p.type.toLowerCase().replace(/_/g, '-')
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    out.set(p.id, `${base}-${n}`)
  }
  return out
}

/* ───────────────────────────── schedule (AI-07 / AI-10) ───────────────────────────── */

export type AiScheduleEntry = { enabled: boolean; everyDays: number }
export type AiScheduleMap = Record<AiReportType, AiScheduleEntry>

/** AI-07 recommended cadence: weekly Saturday, monthly on the 1st, tax monthly (weekly Oct–Dec). */
export const DEFAULT_AI_SCHEDULE: AiScheduleMap = {
  WEEKLY_PORTFOLIO_REVIEW: { enabled: true, everyDays: 7 },
  MONTHLY_STRATEGY_REVIEW: { enabled: true, everyDays: 31 },
  TAX_FUND_SWITCH_REVIEW: { enabled: true, everyDays: 31 },
  SINKING_FUND_PLAN: { enabled: false, everyDays: 31 },
  EARNINGS_DIGEST: { enabled: false, everyDays: 7 },
  AD_HOC: { enabled: false, everyDays: 0 },
  DAILY_ASSET_RESEARCH: { enabled: false, everyDays: 1 },
  STOCK_IDEAS: { enabled: false, everyDays: 7 },
  GOAL_PLAN_REVIEW: { enabled: false, everyDays: 0 },
  QUESTION_ANSWERS: { enabled: false, everyDays: 0 },
}

/** AI-10: a report may be this many days late before the user is warned. */
export const AI_STALE_GRACE_DAYS = 2

export function resolveSchedule(stored: Partial<Record<string, Partial<AiScheduleEntry>>> | null | undefined): AiScheduleMap {
  const out = { ...DEFAULT_AI_SCHEDULE }
  for (const type of AI_REPORT_TYPES) {
    const s = stored?.[type]
    if (!s) continue
    out[type] = {
      enabled: typeof s.enabled === 'boolean' ? s.enabled : DEFAULT_AI_SCHEDULE[type].enabled,
      everyDays: typeof s.everyDays === 'number' && s.everyDays >= 0 ? Math.round(s.everyDays) : DEFAULT_AI_SCHEDULE[type].everyDays,
    }
  }
  out.AD_HOC = { enabled: false, everyDays: 0 }
  return out
}

/** Expected days between two reports; the tax review runs weekly in Oct–Dec (tax season). */
export function effectivePeriodDays(type: AiReportType, everyDays: number, today: ISODate): number {
  const month = Number(today.slice(5, 7))
  if (type === 'TAX_FUND_SWITCH_REVIEW' && month >= 10 && everyDays > 7) return 7
  return everyDays
}

/**
 * AI-10: is a report of this type overdue? `last` = date of the latest report (null = none yet),
 * `since` = when the integration was set up (first token) — used while no report has arrived.
 */
export function staleDays(input: {
  type: AiReportType
  entry: AiScheduleEntry
  last: ISODate | null
  since: ISODate | null
  today: ISODate
  graceDays?: number
}): number | null {
  const { type, entry, today } = input
  if (!entry.enabled || entry.everyDays <= 0 || type === 'AD_HOC') return null
  const ref = input.last ?? input.since
  if (!ref) return null
  const period = effectivePeriodDays(type, entry.everyDays, today)
  const late = diffDays(ref, today) - period
  return late > (input.graceDays ?? AI_STALE_GRACE_DAYS) ? late : null
}

/* ───────────────────────────── drafts (AI-05) ───────────────────────────── */

/**
 * Units for an amount at a price. Thai stocks trade in whole shares; funds and US stocks keep
 * 4 decimals. Always rounds down so a draft never spends more than the amount.
 */
export function unitsFor(amount: Num, price: Num, market: Market | string): Decimal {
  const p = D(price)
  if (p.lte(0)) return D(0)
  const raw = D(amount).div(p)
  if (raw.lte(0)) return D(0)
  return market === 'SET' || market === 'MAI' ? raw.floor() : raw.toDecimalPlaces(4, Decimal.ROUND_DOWN)
}

/* ───────────────────────────── snapshot shape (AI-01) ───────────────────────────── */

export const SNAPSHOT_VERSION = 1

export type AiSnapshot = {
  version: typeof SNAPSHOT_VERSION
  as_of: ISODate
  generated_at: string
  base_currency: 'THB'
  usd_thb: number
  risk_level: number | null
  totals: { value_thb: number; cost_thb: number; unrealized_pct: number; ytd_pct: number }
  portfolios: SnapshotPortfolio[]
  tax: SnapshotTax | null
  buckets: SnapshotBucket[]
  goals: SnapshotGoal[]
  open_actions: { kind: string; severity: Severity; title: string; source: string }[]
  recent_reports: { report_id: string; type: AiReportType; received: ISODate }[]
  /** AI-14: active buy plans; conditions of type AI_CHECK are the ones Claude must evaluate */
  watchlist: SnapshotWatchPlan[]
  /** AI-15: open follow-ups (the ones due today are what this run should answer) */
  follow_ups: SnapshotFollowUp[]
  /** AI-15: look-through concentration computed by the app, level by level */
  exposures: SnapshotExposures | null
  /** AI-15: the user's framework for the multi-level portfolio review (editable in the app) */
  allocation_framework: string
  /** MKT-08 (proposed): US economic backdrop from FRED — facts; null until the first refresh */
  us_macro: MacroForAi | null
  notes: string[]
}

export type SnapshotFollowUp = {
  id: string
  key: string | null
  symbol: string | null
  due_date: ISODate
  due: boolean
  task: string
  reason: string | null
  check_depth: 'NEWS' | 'FULL'
}

export type SnapshotExposureLevel = {
  level: 'TOTAL' | 'PORTFOLIO'
  portfolio_ref: string | null
  value_thb: number
  effective_holdings: number
  top5_pct: number
  dimensions: Record<'ASSET_CLASS' | 'SECTOR' | 'COUNTRY' | 'CURRENCY' | 'SINGLE_NAME', { key: string; weight_pct: number; via_pct: number }[]>
  flags: { dimension: string; key: string; weight_pct: number; limit_pct: number }[]
}

export type SnapshotExposures = {
  thresholds: { max_single_name_pct: number; max_sector_pct: number; max_country_pct: number; max_currency_pct: number }
  levels: SnapshotExposureLevel[]
  look_through: { key: string; total_pct: number; direct_pct: number; via: { symbol: string; pct: number }[] }[]
  /** ETFs / funds whose composition is unknown (a FULL analysis with `composition` fills it) */
  unknown_composition: { symbol: string; weight_pct: number }[]
}

export type SnapshotWatchPlan = {
  symbol: string
  market: string
  name: string
  status: string
  match: 'ALL' | 'ANY'
  planned_amount_thb: number | null
  last_price: number | null
  price_date: ISODate | null
  reason: string | null
  conditions: { id: string; type: string; text: string; state: 'MET' | 'NOT_MET' | 'UNKNOWN'; current_value: string | null }[]
}

export type SnapshotPortfolio = {
  ref: string
  id: string
  type: string
  label: string | null
  currency: string
  value_thb: number
  cost_thb: number
  weight_of_total_pct: number
  unrealized_pct: number
  drawdown_pct: number
  ytd_pct: number
  cash: number
  price_as_of: ISODate | null
  ips: {
    objective: string | null
    horizon_months: number | null
    rebalance_band_pct: number | null
    drawdown_limit_pct: number | null
    max_holdings: number | null
    monthly_dca_thb: number | null
    targets: { label: string; symbol: string | null; target_pct: number; actual_pct: number | null; drift_pct: number | null }[]
  } | null
  drift: { out_of_band: boolean; max_abs_drift_pct: number } | null
  /**
   * GOAL-08: the goals this portfolio holds money for. A goal owns a share (%), so its slice moves
   * with the market and with every deposit / withdrawal. `unassigned_pct` has no goal yet (null
   * when goals could not be read).
   */
  goals: { goal_ref: string; label: string | null; share_pct: number; value_thb: number }[]
  unassigned_pct: number | null
  /**
   * WATCH-03 monthly hygiene flags (facts only: too small / overlap / stale thesis / over the IPS
   * limit). The app does not pick what to merge or cut — Claude does, as TRIM / REBALANCE / HOLD.
   */
  hygiene_flags: { type: string; overlap_kind: string | null; symbols: string[]; reason: string }[]
  holdings: SnapshotHolding[]
}

export type SnapshotHolding = {
  symbol: string
  market: string
  asset_class: string
  currency: string
  sector: string | null
  fund_type: string | null
  quantity: number
  avg_cost: number
  price: number
  price_date: ISODate | null
  weight_pct: number
  value_thb: number
  unrealized_pct: number
  drawdown_pct: number
  health_score: number | null
  thesis: {
    role: string
    reason: string | null
    target_price: number | null
    exit_condition: string | null
    next_review_date: ISODate | null
  } | null
}

export type SnapshotTax = {
  tax_year: number
  has_config: boolean
  marginal_rate_pct: number
  total_room_thb: number
  rooms: { fund_type: string; cap_thb: number | null; bought_thb: number; room_thb: number }[]
  cutoff_date: ISODate | null
  lots: { symbol: string; fund_type: string; units: number; value_thb: number; acquired: ISODate; eligible_sell_date: ISODate | null; status: string }[]
  funds: {
    symbol: string
    fund_type: string
    amc: string | null
    value_thb: number
    unrealized_pct: number
    drawdown_pct: number
    return_3m_pct: number | null
    return_6m_pct: number | null
    return_1y_pct: number | null
    switch_signal: boolean
    /** why the rule flagged it (DRAWDOWN / UNDERPERFORM) — the rule picks no destination; Claude does */
    switch_reasons: string[]
    peers: { symbol: string; same_type: boolean; return_3m_pct: number | null; return_6m_pct: number | null; return_1y_pct: number | null }[]
  }[]
}

export type SnapshotBucket = {
  ref: string
  id: string
  purpose: string
  label: string | null
  portfolio_ref: string | null
  target_thb: number
  balance_thb: number
  due_date: ISODate
  months_left: number
  monthly_contribution_thb: number
  projected_shortfall_thb: number
  safe_thb: number
  volatile_thb: number
  idle_cash_thb: number
  volatile_pct: number
  ladder: { min_months: number; max_months: number | null; max_risky_pct: number; allowed: string[] }
  glide_down: string
}

export type SnapshotGoal = {
  ref: string
  /** GOAL-10: the goal's id — what `goal_reviews[].goal_ref` should carry */
  id: string
  label: string | null
  category: string
  target_thb: number
  target_date: ISODate
  /** sum of `funding[].value_thb` */
  current_thb: number
  /**
   * GOAL-08: where the goal's money is. A portfolio counts by the share this goal owns (the rest
   * of that portfolio may belong to other goals); a sinking-fund bucket counts whole.
   */
  funding: { kind: 'PORTFOLIO' | 'BUCKET'; label: string | null; portfolio_ref: string | null; share_pct: number; value_thb: number }[]
  progress_pct: number
  verdict: string
  required_monthly_thb: number
  /** base contribution; `monthly_now_thb` adds the planned monthly events already in force */
  monthly_contribution_thb: number
  monthly_now_thb: number
  expected_return_pct: number
  /** the base contribution steps up by this % every January */
  contribution_growth_pct: number
  /** value expected on the target date, following the planned events month by month */
  projected_thb: number
  /** first month the plan runs out of money before the target date (null = never) */
  shortfall_date: ISODate | null
  /** GOAL-07: what the owner plans ahead (finished events are left out); amounts are signed — + into the goal, − out */
  planned_events: {
    label: string | null
    kind: string
    date: ISODate
    lump_sum_thb: number
    monthly_thb: number
    monthly_from: ISODate | null
    /** null = from then on */
    instalments_left: number | null
    status: string
  }[]
  /**
   * GOAL-09 (proposed): Monte Carlo of the saved plan with what the funding portfolios hold today
   * (null = nothing linked). `vol_pct` above `risk_cap_vol_pct` means riskier than suits the goal.
   */
  monte_carlo: SnapshotGoalChance | null
}

export type SnapshotGoalChance = {
  success_pct: number
  p10_thb: number
  p50_thb: number
  p90_thb: number
  /** base monthly contribution for a `confidence_pct` % chance (null = contributions alone cannot) */
  required_monthly_for_confidence_thb: number | null
  confidence_pct: number
  event_shortfall_pct: number
  expected_return_pct: number
  vol_pct: number
  risk_cap_vol_pct: number
  over_cap: boolean
  /** % of the goal's money per risk group */
  mix: { group: string; weight_pct: number }[]
}

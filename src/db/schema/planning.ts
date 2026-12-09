/**
 * Planning schema: tax config (TAX), sinking-fund buckets (SINK), alerts, action inbox,
 * notifications, AI integration, journal and reviews.
 */
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'
import type {
  ActionSource,
  ActionStatus,
  AiQuestionScope,
  AiQuestionStatus,
  AiQuestionUrgency,
  AiReportType,
  AlertRuleType,
  ApiScope,
  AssetAction,
  AssetClass,
  AssetResearchKind,
  FollowUpStatus,
  BucketPurpose,
  BucketRecurrence,
  NotificationChannel,
  ResearchDepth,
  ReviewKind,
  RiskLevel,
  Severity,
} from '@/domain/enums'
import { createdAt, goals, instruments, money, pct, pk, portfolios, updatedAt, userRef } from './core'

/* ───────────────────────────── tax (TAX-01 — never hard-code rules) ───────────────────────────── */

export type TaxBracket = { upTo: number | null; ratePct: number }

/** Per tax year: brackets and general allowances. BR-07: no row for a year → no calculation. */
export const taxYearConfigs = pgTable(
  'tax_year_configs',
  {
    id: pk(),
    userId: userRef(),
    taxYear: integer('tax_year').notNull(), // Gregorian year, e.g. 2026
    brackets: jsonb('brackets').$type<TaxBracket[]>().notNull(),
    expenseDeductionPct: pct('expense_deduction_pct').notNull().default('50'),
    expenseDeductionCap: money('expense_deduction_cap').notNull().default('100000'),
    personalAllowance: money('personal_allowance').notNull().default('60000'),
    /** group cap key → THB cap, e.g. { RETIREMENT: 500000 } */
    groupCaps: jsonb('group_caps').$type<Record<string, number>>().notNull().default({}),
    /** false until the user confirms the seeded defaults against the Revenue Department (D-11) */
    verified: boolean('verified').notNull().default(false),
    notes: text('notes'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('tax_year_configs_uq').on(t.userId, t.taxYear)],
)

export type HoldingRule =
  /** sellable N calendar years after purchase date (counted date-to-date) */
  | { type: 'YEARS_FROM_PURCHASE'; years: number }
  /** RMF-style: held ≥ `years` from first purchase AND holder age ≥ `minAge` */
  | { type: 'AGE_AND_YEARS'; minAge: number; years: number }
  | { type: 'NONE' }

export const taxFundRules = pgTable(
  'tax_fund_rules',
  {
    id: pk(),
    userId: userRef(),
    taxYear: integer('tax_year').notNull(),
    fundType: text('fund_type').notNull(), // RMF | THAIESG | … (free text key)
    label: text('label').notNull(),
    pctCap: pct('pct_cap'), // % of assessable income, null = no % cap
    thbCap: money('thb_cap'), // null = no baht cap
    groupCapKey: text('group_cap_key'), // shares taxYearConfigs.groupCaps[key]
    holdingRule: jsonb('holding_rule').$type<HoldingRule>().notNull().default({ type: 'NONE' }),
    /** must buy at least once every N years (RMF continuity) — informational */
    continuityNote: text('continuity_note'),
    enabled: boolean('enabled').notNull().default(true),
    notes: text('notes'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('tax_fund_rules_uq').on(t.userId, t.taxYear, t.fundType)],
)

export type OtherDeduction = {
  key: string // SOCIAL_SECURITY | LIFE_INSURANCE | HEALTH_INSURANCE | PVD | PENSION_INSURANCE | HOME_LOAN | OTHER…
  label: string
  amount: number
  /** counts toward this group cap (e.g. PVD → RETIREMENT) */
  groupCapKey?: string
}

/** ACC-04 */
export const taxProfiles = pgTable(
  'tax_profiles',
  {
    userId: userRef(),
    taxYear: integer('tax_year').notNull(),
    estIncome: money('est_income').notNull().default('0'),
    otherDeductions: jsonb('other_deductions').$type<OtherDeduction[]>().notNull().default([]),
    /** TAX-03 */
    plan: jsonb('plan')
      .$type<{
        method: 'DCA' | 'LUMP_SUM' | 'MIXED'
        targets: Record<string, number> // fundType → planned THB this year
        /** MIXED only: % of the target bought monthly (DCA); the rest is a year-end lump sum. Default 50. */
        dcaSharePct?: number
        bucketId?: string
        /** TAX-07 user-set AMC cut-off date */
        cutoffDate?: string
        certificatesCollected?: boolean
      }>()
      .notNull()
      .default({ method: 'LUMP_SUM', targets: {} }),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.taxYear] })],
)

/* ───────────────────────────── sinking funds (SINK) ───────────────────────────── */

export type InsurancePolicyInfo = {
  name: string
  premium: number
  dueDate: string // next due, YYYY-MM-DD
  kind?: 'LIFE' | 'HEALTH' | 'OTHER'
}

/**
 * A bucket owns exactly one SINKING_FUND portfolio (track_cash = true): contributions are
 * DEPOSIT transactions there, placements are BUYs of money-market funds / dividend stocks.
 * So the bucket's actual balance is simply that portfolio's valuation.
 */
export const buckets = pgTable(
  'buckets',
  {
    id: pk(),
    userId: userRef(),
    portfolioId: uuid('portfolio_id').references(() => portfolios.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    icon: text('icon'),
    purpose: text('purpose').$type<BucketPurpose>().notNull().default('OTHER'),
    targetAmount: money('target_amount').notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    recurrence: text('recurrence').$type<BucketRecurrence>().notNull().default('YEARLY'),
    monthlyContribution: money('monthly_contribution').notNull().default('0'),
    contributionDay: integer('contribution_day').notNull().default(25), // 1–28
    startDate: date('start_date', { mode: 'string' }), // start of the current cycle
    accountName: text('account_name'), // where the money sits (bank / account nickname)
    /** yield of "doing nothing" — baseline for SINK-07 (% p.a.) */
    baselineRatePct: pct('baseline_rate_pct').notNull().default('0.25'),
    linkedGoalId: uuid('linked_goal_id').references(() => goals.id, { onDelete: 'set null' }),
    linkedTaxYear: integer('linked_tax_year'), // SINK-08 ↔ TAX-03
    policies: jsonb('policies').$type<InsurancePolicyInfo[]>().notNull().default([]),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('buckets_user_idx').on(t.userId)],
)

/** SINK-03 time-to-need ladder. `maxMonths` null = no upper bound. */
export const bucketLadderRules = pgTable(
  'bucket_ladder_rules',
  {
    id: pk(),
    bucketId: uuid('bucket_id')
      .notNull()
      .references(() => buckets.id, { onDelete: 'cascade' }),
    minMonths: integer('min_months').notNull(),
    maxMonths: integer('max_months'),
    allowedAssetClasses: jsonb('allowed_asset_classes').$type<AssetClass[]>().notNull(),
    /** max % of the bucket allowed in volatile assets within this rung */
    maxRiskyPct: pct('max_risky_pct').notNull().default('0'),
    /** expected yields used by the yield plan (% p.a.) */
    expectedSafeYieldPct: pct('expected_safe_yield_pct').notNull().default('1.5'),
    expectedRiskyYieldPct: pct('expected_risky_yield_pct').notNull().default('5'),
    position: integer('position').notNull().default(0),
  },
  (t) => [index('ladder_bucket_idx').on(t.bucketId)],
)

/* ───────────────────────────── alerts / actions / notifications ───────────────────────────── */

export const alertRules = pgTable(
  'alert_rules',
  {
    id: pk(),
    userId: userRef(),
    type: text('type').$type<AlertRuleType>().notNull(),
    instrumentId: uuid('instrument_id').references(() => instruments.id, { onDelete: 'cascade' }),
    portfolioId: uuid('portfolio_id').references(() => portfolios.id, { onDelete: 'cascade' }),
    bucketId: uuid('bucket_id').references(() => buckets.id, { onDelete: 'cascade' }),
    /** e.g. { price: 150 } · { pct: 5 } · { daysBefore: 7 } */
    params: jsonb('params').$type<Record<string, number | string | boolean>>().notNull().default({}),
    channels: jsonb('channels').$type<NotificationChannel[]>().notNull().default(['IN_APP', 'PUSH']),
    enabled: boolean('enabled').notNull().default(true),
    /** ALERT-05: IPS_DEFAULT rules are generated from the IPS and kept in sync */
    origin: text('origin').$type<'USER' | 'IPS_DEFAULT'>().notNull().default('USER'),
    lastTriggeredAt: timestamp('last_triggered_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('alert_rules_user_idx').on(t.userId)],
)

export type ActionRef = {
  portfolioId?: string
  instrumentId?: string
  bucketId?: string
  goalId?: string
  aiReportId?: string
  recommendationId?: string
  notePageId?: string
  /** in-app deep link (ALERT-06), e.g. /portfolios/<id> */
  href?: string
}

/** DASH-03 Action Inbox. `dedupeKey` makes rule evaluation idempotent. */
export const actionItems = pgTable(
  'action_items',
  {
    id: pk(),
    userId: userRef(),
    source: text('source').$type<ActionSource>().notNull(),
    kind: text('kind').notNull(), // ActionKind vocabulary
    severity: text('severity').$type<Severity>().notNull().default('NORMAL'),
    title: text('title').notNull(),
    body: text('body'),
    ref: jsonb('ref').$type<ActionRef>().notNull().default({}),
    /** module-specific details (suggested trades, numbers shown in the detail drawer) */
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    dedupeKey: text('dedupe_key').notNull(),
    status: text('status').$type<ActionStatus>().notNull().default('OPEN'),
    snoozedUntil: date('snoozed_until', { mode: 'string' }),
    dueDate: date('due_date', { mode: 'string' }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decisionNote: text('decision_note'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('action_items_dedupe_uq').on(t.userId, t.dedupeKey),
    index('action_items_status_idx').on(t.userId, t.status),
  ],
)

export const notifications = pgTable(
  'notifications',
  {
    id: pk(),
    userId: userRef(),
    kind: text('kind').notNull(),
    severity: text('severity').$type<Severity>().notNull().default('NORMAL'),
    title: text('title').notNull(),
    body: text('body'),
    href: text('href'),
    readAt: timestamp('read_at', { withTimezone: true }),
    pushedAt: timestamp('pushed_at', { withTimezone: true }),
    /** included in a daily digest at this time (ALERT-03) */
    digestedAt: timestamp('digested_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('notifications_user_idx').on(t.userId, t.createdAt)],
)

export const pushSubscriptions = pgTable('push_subscriptions', {
  id: pk(),
  userId: userRef(),
  endpoint: text('endpoint').notNull().unique(),
  keys: jsonb('keys').$type<{ p256dh: string; auth: string }>().notNull(),
  userAgent: text('user_agent'),
  createdAt: createdAt(),
})

/* ───────────────────────────── AI integration ───────────────────────────── */

export const apiTokens = pgTable('api_tokens', {
  id: pk(),
  userId: userRef(),
  name: text('name').notNull(),
  /** first 10 chars, shown in the UI so the user can tell tokens apart */
  prefix: text('prefix').notNull(),
  /** SHA-256 hex of the full token (NFR-03) */
  tokenHash: text('token_hash').notNull().unique(),
  scopes: jsonb('scopes').$type<ApiScope[]>().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: createdAt(),
})

/** NFR-04 */
export const aiAuditLogs = pgTable(
  'ai_audit_logs',
  {
    id: pk(),
    userId: text('user_id'),
    tokenId: uuid('token_id'),
    method: text('method').notNull(),
    path: text('path').notNull(),
    status: integer('status').notNull(),
    payloadBytes: integer('payload_bytes').notNull().default(0),
    message: text('message'),
    createdAt: createdAt(),
  },
  (t) => [index('ai_audit_created_idx').on(t.createdAt)],
)

export const aiReports = pgTable(
  'ai_reports',
  {
    id: pk(),
    userId: userRef(),
    reportId: text('report_id').notNull(), // client-supplied idempotency key
    type: text('type').$type<AiReportType>().notNull(),
    periodStart: date('period_start', { mode: 'string' }),
    periodEnd: date('period_end', { mode: 'string' }),
    generatedAt: timestamp('generated_at', { withTimezone: true }),
    summary: jsonb('summary').$type<string[]>().notNull(),
    marketContext: text('market_context'),
    bodyMarkdown: text('body_markdown'),
    /** raw payload exactly as received (BR-N3) */
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    notePageId: uuid('note_page_id'),
    readAt: timestamp('read_at', { withTimezone: true }),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('ai_reports_uq').on(t.userId, t.reportId)],
)

export const aiRecommendations = pgTable(
  'ai_recommendations',
  {
    id: pk(),
    aiReportId: uuid('ai_report_id')
      .notNull()
      .references(() => aiReports.id, { onDelete: 'cascade' }),
    actionItemId: uuid('action_item_id').references(() => actionItems.id, { onDelete: 'set null' }),
    position: integer('position').notNull().default(0),
    kind: text('kind').notNull(),
    severity: text('severity').$type<Severity>().notNull().default('NORMAL'),
    target: jsonb('target').$type<Record<string, unknown>>().notNull().default({}),
    rationale: text('rationale'),
    risks: text('risks'),
    confidence: numeric('confidence', { precision: 4, scale: 3 }),
    sources: jsonb('sources').$type<string[]>().notNull().default([]),
    instrumentId: uuid('instrument_id').references(() => instruments.id, { onDelete: 'set null' }),
    /** price on the day of the recommendation — AI-06 track record */
    priceAtRec: numeric('price_at_rec', { precision: 20, scale: 6 }),
    createdAt: createdAt(),
  },
  (t) => [index('ai_recs_report_idx').on(t.aiReportId)],
)

/**
 * AI-15 (proposed): one row per instrument per day from DAILY_ASSET_RESEARCH (or any report with
 * `asset_analyses`). Positions are not stored here — only Claude's view of the instrument.
 */
export const aiAssetAnalyses = pgTable(
  'ai_asset_analyses',
  {
    id: pk(),
    userId: userRef(),
    instrumentId: uuid('instrument_id')
      .notNull()
      .references(() => instruments.id, { onDelete: 'cascade' }),
    aiReportId: uuid('ai_report_id')
      .notNull()
      .references(() => aiReports.id, { onDelete: 'cascade' }),
    asOf: date('as_of', { mode: 'string' }).notNull(),
    kind: text('kind').$type<AssetResearchKind>(),
    depth: text('depth').$type<ResearchDepth>().notNull().default('NEWS'),
    action: text('action').$type<AssetAction>().notNull(),
    /** previous action (for the "changed" badge and the inbox trigger) */
    prevAction: text('prev_action').$type<AssetAction>(),
    conviction: numeric('conviction', { precision: 3, scale: 1 }),
    headline: text('headline').notNull(),
    riskLevel: text('risk_level').$type<RiskLevel>(),
    /** the validated `asset_analyses` item (news, top_down, fund, composition, risks…) */
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    sources: jsonb('sources').$type<string[]>().notNull().default([]),
    /** recommendation created because the action changed */
    recommendationId: uuid('recommendation_id').references(() => aiRecommendations.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('ai_asset_analyses_uq').on(t.userId, t.instrumentId, t.asOf),
    index('ai_asset_analyses_user_date_idx').on(t.userId, t.asOf),
  ],
)

/** AI-15 (proposed): tasks Claude (or the user) schedules for a future research run. */
export const aiFollowUps = pgTable(
  'ai_follow_ups',
  {
    id: pk(),
    userId: userRef(),
    instrumentId: uuid('instrument_id').references(() => instruments.id, { onDelete: 'cascade' }),
    /** client key for idempotency (unique per user while set) */
    key: text('key'),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    task: text('task').notNull(),
    reason: text('reason'),
    checkDepth: text('check_depth').$type<ResearchDepth>().notNull().default('NEWS'),
    status: text('status').$type<FollowUpStatus>().notNull().default('OPEN'),
    createdBy: text('created_by').$type<'AI' | 'USER'>().notNull().default('AI'),
    createdReportId: uuid('created_report_id').references(() => aiReports.id, { onDelete: 'set null' }),
    resolvedReportId: uuid('resolved_report_id').references(() => aiReports.id, { onDelete: 'set null' }),
    result: text('result'),
    sources: jsonb('sources').$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('ai_follow_ups_key_uq').on(t.userId, t.key), index('ai_follow_ups_due_idx').on(t.userId, t.status, t.dueDate)],
)

/**
 * AI-18 (proposed): a question, opinion or request the owner leaves for the AI on any AI screen.
 * A later Claude run reads the open ones (GET /api/ai/questions) and answers in `question_answers`.
 */
export const aiQuestions = pgTable(
  'ai_questions',
  {
    id: pk(),
    userId: userRef(),
    /** where it was asked — decides the facts sent along */
    scopeType: text('scope_type').$type<AiQuestionScope>().notNull(),
    /** instrument / portfolio / goal / bucket / ai_report / action_item id; null for whole-screen scopes */
    scopeId: uuid('scope_id'),
    /** the first question of the thread this one continues ("ถามต่อ") */
    parentId: uuid('parent_id').references((): AnyPgColumn => aiQuestions.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    urgency: text('urgency').$type<AiQuestionUrgency>().notNull().default('NOW'),
    status: text('status').$type<AiQuestionStatus>().notNull().default('OPEN'),
    /** plain text, one point per line */
    answer: text('answer'),
    detailMarkdown: text('detail_markdown'),
    sources: jsonb('sources').$type<string[]>().notNull().default([]),
    answerReportId: uuid('answer_report_id').references(() => aiReports.id, { onDelete: 'set null' }),
    /** set by "เก็บเป็นโน้ต" */
    notePageId: uuid('note_page_id'),
    /** how many runs were handed this question (an urgent one stops waking the runner after 2) */
    servedCount: integer('served_count').notNull().default(0),
    createdAt: createdAt(),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    /** when the owner saw the answer */
    seenAt: timestamp('seen_at', { withTimezone: true }),
  },
  (t) => [index('ai_questions_status_idx').on(t.userId, t.status, t.createdAt), index('ai_questions_scope_idx').on(t.userId, t.scopeType, t.scopeId)],
)

/* ───────────────────────────── journal / reviews ───────────────────────────── */

/** REV-04 */
export const journalEntries = pgTable(
  'journal_entries',
  {
    id: pk(),
    userId: userRef(),
    kind: text('kind').notNull().default('NOTE'), // BUY | SELL | SWITCH | ACCEPT | REJECT | SNOOZE | IPS_CHANGE | GOAL_SPLIT | NOTE
    ref: jsonb('ref')
      .$type<{
        transactionId?: string
        actionItemId?: string
        instrumentId?: string
        portfolioId?: string
      }>()
      .notNull()
      .default({}),
    note: text('note').notNull(),
    mood: text('mood'), // CALM | CONFIDENT | ANXIOUS | FOMO | UNSURE
    notePageId: uuid('note_page_id'),
    createdAt: createdAt(),
  },
  (t) => [index('journal_user_idx').on(t.userId, t.createdAt)],
)

export const reviewSessions = pgTable(
  'review_sessions',
  {
    id: pk(),
    userId: userRef(),
    kind: text('kind').$type<ReviewKind>().notNull(),
    /** '2026-W49' | '2026-12' | '2026' */
    periodKey: text('period_key').notNull(),
    state: jsonb('state').$type<Record<string, unknown>>().notNull().default({}),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    notePageId: uuid('note_page_id'),
  },
  (t) => [uniqueIndex('review_sessions_uq').on(t.userId, t.kind, t.periodKey)],
)

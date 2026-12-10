/**
 * Core investment schema: settings, goals, portfolios, instruments, transactions, market data,
 * snapshots. Holdings are NOT a table — positions are always derived from transactions by
 * `@/domain/positions` so they can never drift out of sync.
 *
 * Conventions
 *  - money / quantity columns are `numeric` → Drizzle returns strings → wrap in `Decimal`.
 *  - calendar dates are `date` in string mode ('YYYY-MM-DD', Asia/Bangkok business date).
 *  - enum-like columns are TEXT typed with unions from `@/domain/enums`.
 */
import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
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
} from 'drizzle-orm/pg-core'
import type {
  AssetClass,
  CostMethod,
  Currency,
  Locale,
  Market,
  PortfolioType,
  ThesisRole,
  TransactionSource,
  TransactionStatus,
  TransactionType,
} from '@/domain/enums'
import type { EarningsInfo } from '@/domain/company-events'
import type { GoalPlan } from '@/domain/goal-plan'
import type { IdeaSettings } from '@/domain/stock-ideas'
import { user } from './auth'

export const pk = () => uuid('id').primaryKey().defaultRandom()
export const money = (name: string) => numeric(name, { precision: 20, scale: 4 })
export const qty = (name: string) => numeric(name, { precision: 28, scale: 8 })
export const pct = (name: string) => numeric(name, { precision: 9, scale: 4 })
export const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
export const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())
export const userRef = () =>
  text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' })

/* ───────────────────────────── settings / profile ───────────────────────────── */

export type Thresholds = {
  /** WATCH-03: flag holdings below this weight (% of portfolio). */
  minWeightPct: number
  /** WATCH-03: flag theses not reviewed for this many days. */
  thesisStaleDays: number
  /** Default drawdown alert when a portfolio has no IPS limit (%). */
  defaultDrawdownPct: number
  /** Default rebalance band when IPS has none (%). */
  defaultRebalanceBandPct: number
  /** GOAL-08: money leaving a portfolio shared by several goals, as % of it, that asks for a look at the split. */
  sharedOutflowReviewPct: number
  /** AI-10: days of grace after an expected report before warning. */
  aiStaleGraceDays: number
  /** TAX-06: fund underperformance streak (months) that triggers a switch suggestion. */
  fundUnderperformMonths: number
  /** TAX-06: tax-fund drawdown (%) that triggers a switch suggestion. */
  fundDrawdownPct: number
  /** WATCH-04 / AI-15: one company across all portfolios, incl. inside ETFs / funds (%). */
  maxSingleNamePct: number
  /** WATCH-04 / AI-15: one sector (%). */
  maxSectorPct: number
  /** AI-15: one country, all portfolios together (%). */
  maxCountryPct: number
  /** AI-15: one foreign currency, all portfolios together (%). */
  maxCurrencyPct: number
  /** GOAL-09: the chance of reaching a goal the plan aims for (%). */
  goalConfidencePct: number
  /** GOAL-09: a goal whose chance is below this gets an inbox item (%). */
  goalLowChancePct: number
}

export type NotificationPrefs = {
  /** per alert/notification kind → enabled channels. Missing key = default (IN_APP + PUSH). */
  channels: Record<string, ('IN_APP' | 'PUSH' | 'EMAIL')[]>
}

/** AI-15: daily asset research settings — see `ResearchSettings` in `@/domain/ai-research` (resolved there). */
export type AiResearchSettings = {
  enabled?: boolean
  frameworks?: Partial<Record<'STOCK' | 'ETF' | 'FUND' | 'PORTFOLIO', string>>
  perInstrument?: Record<string, string>
  fullRefreshDays?: number
  maxFullPerRun?: number
  includeWatchlist?: boolean
}

export type AiSchedule = Partial<
  Record<string, { enabled: boolean; everyDays: number }>
>

export const userSettings = pgTable('user_settings', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  locale: text('locale').$type<Locale>().notNull().default('th'),
  baseCurrency: text('base_currency').$type<Currency>().notNull().default('THB'),
  costMethod: text('cost_method').$type<CostMethod>().notNull().default('WAVG'),
  riskLevel: integer('risk_level'), // 1–5 from latest risk assessment (ACC-03)
  birthYear: integer('birth_year'), // needed by RMF-style age rules
  /** TAX-05: compare tax funds only with peers of the same asset manager (switching inside one AMC is simpler) */
  taxPeerSameAmcOnly: boolean('tax_peer_same_amc_only').notNull().default(false),
  digestTime: text('digest_time').notNull().default('07:30'), // HH:mm Asia/Bangkok
  quietStart: text('quiet_start').default('22:00'),
  quietEnd: text('quiet_end').default('07:00'),
  maxPushPerDay: integer('max_push_per_day').notNull().default(5),
  thresholds: jsonb('thresholds').$type<Partial<Thresholds>>().notNull().default({}),
  notificationPrefs: jsonb('notification_prefs')
    .$type<NotificationPrefs>()
    .notNull()
    .default({ channels: {} }),
  aiSchedule: jsonb('ai_schedule').$type<AiSchedule>().notNull().default({}),
  aiResearch: jsonb('ai_research').$type<AiResearchSettings>().notNull().default({}),
  /** IDEA-05: "สไตล์ของฉัน" + lens threshold overrides — resolved by `resolveIdeaSettings` */
  ideaSettings: jsonb('idea_settings').$type<IdeaSettings>().notNull().default({}),
  privacyMode: boolean('privacy_mode').notNull().default(false),
  onboardingDone: boolean('onboarding_done').notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const riskAssessments = pgTable('risk_assessments', {
  id: pk(),
  userId: userRef(),
  answers: jsonb('answers').$type<Record<string, number>>().notNull(),
  score: integer('score').notNull(),
  level: integer('level').notNull(), // 1–5
  createdAt: createdAt(),
})

/* ───────────────────────────── goals / portfolios ───────────────────────────── */

export const goals = pgTable('goals', {
  id: pk(),
  userId: userRef(),
  name: text('name').notNull(),
  category: text('category').notNull().default('OTHER'), // RETIREMENT | HOME | EMERGENCY | EDUCATION | OTHER
  icon: text('icon'),
  targetAmount: money('target_amount').notNull(),
  targetDate: date('target_date', { mode: 'string' }).notNull(),
  priority: integer('priority').notNull().default(2), // 1 high · 2 medium · 3 low
  expectedReturnPct: pct('expected_return_pct').notNull().default('5'), // GOAL-02 projection assumption
  monthlyContribution: money('monthly_contribution').notNull().default('0'),
  /** GOAL-07: dated events, yearly step-up and inflation assumption of the projection */
  plan: jsonb('plan').$type<GoalPlan>().notNull().default({}),
  note: text('note'),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const portfolios = pgTable(
  'portfolios',
  {
    id: pk(),
    userId: userRef(),
    /** Legacy (before GOAL-08): frozen, no longer read or written — the link lives in `goalAllocations`. */
    goalId: uuid('goal_id').references(() => goals.id, { onDelete: 'set null' }),
    type: text('type').$type<PortfolioType>().notNull(),
    name: text('name').notNull(),
    institution: text('institution'), // broker / AMC / bank name
    accountLast4: text('account_last4'), // SET-02: never the full account number
    currency: text('currency').$type<Currency>().notNull().default('THB'),
    /** D-09: when true DEPOSIT/WITHDRAW are the external flows and BUY/SELL move cash. */
    trackCash: boolean('track_cash').notNull().default(false),
    benchmarkSymbol: text('benchmark_symbol'), // e.g. ^GSPC, ^SET.BK — RPT-01
    color: text('color'),
    position: integer('position').notNull().default(0),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('portfolios_user_idx').on(t.userId)],
)

/**
 * GOAL-08: the share (%) of a portfolio that belongs to a goal. Shares of one portfolio add up to
 * at most 100 — the rest has no goal yet. A sinking-fund bucket's portfolio has no rows here: it
 * counts whole through `buckets.linkedGoalId`.
 */
export const goalAllocations = pgTable(
  'goal_allocations',
  {
    id: pk(),
    userId: userRef(),
    goalId: uuid('goal_id')
      .notNull()
      .references(() => goals.id, { onDelete: 'cascade' }),
    portfolioId: uuid('portfolio_id')
      .notNull()
      .references(() => portfolios.id, { onDelete: 'cascade' }),
    /** 8 decimals so a baht amount typed in the split editor reads back to the satang */
    sharePct: numeric('share_pct', { precision: 11, scale: 8 }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('goal_allocations_goal_portfolio_uq').on(t.goalId, t.portfolioId),
    index('goal_allocations_portfolio_idx').on(t.portfolioId),
    index('goal_allocations_user_idx').on(t.userId),
    check('goal_allocations_share_range', sql`${t.sharePct} > 0 AND ${t.sharePct} <= 100`),
  ],
)

export type TargetAllocationItem = {
  /** INSTRUMENT → key is instruments.id · ASSET_CLASS → key is an AssetClass */
  kind: 'INSTRUMENT' | 'ASSET_CLASS'
  key: string
  label?: string
  targetPct: number
}

/** GOAL-03 Investment Policy Statement. One row per version (GOAL-06); `isCurrent` marks the live one. */
export const investmentPolicies = pgTable(
  'investment_policies',
  {
    id: pk(),
    portfolioId: uuid('portfolio_id')
      .notNull()
      .references(() => portfolios.id, { onDelete: 'cascade' }),
    version: integer('version').notNull().default(1),
    isCurrent: boolean('is_current').notNull().default(true),
    templateKey: text('template_key'),
    objective: text('objective'),
    horizonMonths: integer('horizon_months'),
    rebalanceBandPct: pct('rebalance_band_pct'),
    maxHoldings: integer('max_holdings'),
    drawdownLimitPct: pct('drawdown_limit_pct'),
    monthlyDca: money('monthly_dca'),
    dcaDay: integer('dca_day'), // day of month 1–28
    /** GOAL-05 option: use new DCA money to top up underweights before selling. */
    dcaFirst: boolean('dca_first').notNull().default(true),
    targetAllocation: jsonb('target_allocation').$type<TargetAllocationItem[]>().notNull().default([]),
    changeReason: text('change_reason'),
    createdAt: createdAt(),
  },
  (t) => [index('ips_portfolio_idx').on(t.portfolioId, t.isCurrent)],
)

/* ───────────────────────────── instruments / market data ───────────────────────────── */

export type InstrumentMeta = {
  /** Thai fund details (MKT-04) */
  policy?: string
  feeFrontPct?: number
  feeBackPct?: number
  feeMgmtPct?: number
  dividendPolicy?: string
  /** next / latest earnings release of a listed company (MKT-05, from FMP) */
  earnings?: EarningsInfo
  /** FMP bookkeeping: last day it was asked, and whether the key's plan covers the symbol */
  fmp?: { checkedAt: string; unsupported?: boolean }
  /** anything a provider wants to remember */
  [k: string]: unknown
}

export type ProviderRef = {
  yahoo?: string // e.g. 'AAPL', 'PTT.BK', '^GSPC'
  finnomenaId?: string // e.g. 'F0000147OI'
  finnomenaCode?: string // short code, e.g. 'K-USA-A(A)'
  secProjId?: string // SEC Open Data project id, e.g. 'M0159_2555'
  secClass?: string // SEC share-class name, e.g. 'K-USA-A(A)' ('main' for a single-class fund)
}

/** Instruments are global (shared by all users). */
export const instruments = pgTable(
  'instruments',
  {
    id: pk(),
    symbol: text('symbol').notNull(), // display symbol: AAPL, PTT, K-USA-A(A), CASH-THB
    market: text('market').$type<Market>().notNull(),
    name: text('name').notNull(),
    currency: text('currency').$type<Currency>().notNull(),
    assetClass: text('asset_class').$type<AssetClass>().notNull().default('EQUITY'),
    sector: text('sector'),
    /** Tax-saving fund type key matching tax_fund_rules.fund_type (RMF, THAIESG, SSF …) */
    fundType: text('fund_type'),
    taxEligible: boolean('tax_eligible').notNull().default(false),
    riskLevel: integer('risk_level'), // Thai fund risk 1–8
    amc: text('amc'), // asset management company
    category: text('category'), // AIMC category — peer comparison (TAX-05)
    providerRef: jsonb('provider_ref').$type<ProviderRef>().notNull().default({}),
    meta: jsonb('meta').$type<InstrumentMeta>().notNull().default({}),
    /** true → no provider; user enters prices by hand */
    manualPrice: boolean('manual_price').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('instruments_symbol_market_uq').on(t.symbol, t.market)],
)

export const priceHistory = pgTable(
  'price_history',
  {
    instrumentId: uuid('instrument_id')
      .notNull()
      .references(() => instruments.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    close: numeric('close', { precision: 20, scale: 6 }).notNull(), // close price or NAV, instrument currency
    /** units traded that day — only where the provider reports it (listed stocks / ETFs) */
    volume: bigint('volume', { mode: 'number' }),
    source: text('source').notNull().default('manual'),
  },
  (t) => [primaryKey({ columns: [t.instrumentId, t.date] })],
)

export const fxRates = pgTable(
  'fx_rates',
  {
    pair: text('pair').notNull(), // 'USDTHB' = THB per 1 USD
    date: date('date', { mode: 'string' }).notNull(),
    rate: numeric('rate', { precision: 16, scale: 6 }).notNull(),
    source: text('source').notNull().default('manual'),
  },
  (t) => [primaryKey({ columns: [t.pair, t.date] })],
)

/**
 * US economic series from FRED (MKT-08 proposed): one row per series per observation date.
 * `value` is in the series' own unit (% for yields and rates, index points for CPI).
 */
export const macroObservations = pgTable(
  'macro_observations',
  {
    seriesId: text('series_id').notNull(), // FRED id: DGS10, T10Y2Y, CPIAUCSL …
    date: date('date', { mode: 'string' }).notNull(),
    value: numeric('value', { precision: 20, scale: 6 }).notNull(),
    source: text('source').notNull().default('fred'),
  },
  (t) => [primaryKey({ columns: [t.seriesId, t.date] })],
)

export const dividendEvents = pgTable(
  'dividend_events',
  {
    id: pk(),
    instrumentId: uuid('instrument_id')
      .notNull()
      .references(() => instruments.id, { onDelete: 'cascade' }),
    xdDate: date('xd_date', { mode: 'string' }).notNull(),
    payDate: date('pay_date', { mode: 'string' }),
    amountPerUnit: numeric('amount_per_unit', { precision: 20, scale: 6 }).notNull(),
    currency: text('currency').$type<Currency>().notNull(),
    source: text('source').notNull().default('manual'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('dividend_events_uq').on(t.instrumentId, t.xdDate)],
)

/* ───────────────────────────── transactions ───────────────────────────── */

export type TransactionMeta = {
  /** SPLIT: new shares per 1 old share (e.g. 4 for a 4-for-1 split). */
  splitRatio?: number
  /** FX_CONVERT: currency sold. */
  fromCurrency?: Currency
  /** AI draft bookkeeping */
  recommendationId?: string
  [k: string]: unknown
}

/**
 * Ledger. See `@/domain/positions` for the exact meaning of each type. Summary:
 *  BUY / SWITCH_IN    quantity>0, price per unit (instrument ccy), fee, tax
 *  SELL / SWITCH_OUT  quantity>0, price per unit, fee, tax
 *  DIVIDEND/INTEREST  amount = gross (instrument/portfolio ccy), tax = withholding
 *  DEPOSIT/WITHDRAW   amount in portfolio ccy
 *  FEE / TAX_WITHHOLDING  amount in portfolio ccy
 *  FX_CONVERT         amount = THB paid, quantity = foreign ccy received (portfolio ccy)
 *  SPLIT              meta.splitRatio
 *  ADJUSTMENT         quantity delta (±) at price — PORT-08 snapshot correction, no cash effect
 * `fxRate` = THB per 1 unit of the transaction currency on trade date (1 for THB).
 * Only CONFIRMED rows affect positions (BR-08).
 */
export const transactions = pgTable(
  'transactions',
  {
    id: pk(),
    userId: userRef(),
    portfolioId: uuid('portfolio_id')
      .notNull()
      .references(() => portfolios.id, { onDelete: 'cascade' }),
    instrumentId: uuid('instrument_id').references(() => instruments.id, { onDelete: 'restrict' }),
    type: text('type').$type<TransactionType>().notNull(),
    tradeDate: date('trade_date', { mode: 'string' }).notNull(),
    quantity: qty('quantity'),
    price: numeric('price', { precision: 20, scale: 6 }),
    amount: money('amount'),
    fee: money('fee').notNull().default('0'),
    tax: money('tax').notNull().default('0'),
    currency: text('currency').$type<Currency>().notNull().default('THB'),
    fxRate: numeric('fx_rate', { precision: 16, scale: 6 }).notNull().default('1'),
    status: text('status').$type<TransactionStatus>().notNull().default('CONFIRMED'),
    source: text('source').$type<TransactionSource>().notNull().default('MANUAL'),
    note: text('note'),
    /** pairs SWITCH_OUT with SWITCH_IN */
    linkGroupId: uuid('link_group_id'),
    actionItemId: uuid('action_item_id'),
    importBatchId: uuid('import_batch_id'),
    meta: jsonb('meta').$type<TransactionMeta>().notNull().default({}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('tx_user_date_idx').on(t.userId, t.tradeDate),
    index('tx_portfolio_idx').on(t.portfolioId, t.tradeDate),
    index('tx_instrument_idx').on(t.instrumentId),
  ],
)

export type CsvMapping = {
  /** our field → CSV column header */
  columns: Record<string, string>
  dateFormat?: string
  /** CSV type value → our TransactionType */
  typeMap?: Record<string, TransactionType>
  defaults?: { currency?: Currency; market?: Market }
}

export const importMappings = pgTable('import_mappings', {
  id: pk(),
  userId: userRef(),
  name: text('name').notNull(), // broker name
  mapping: jsonb('mapping').$type<CsvMapping>().notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const importBatches = pgTable('import_batches', {
  id: pk(),
  userId: userRef(),
  portfolioId: uuid('portfolio_id').references(() => portfolios.id, { onDelete: 'cascade' }),
  fileName: text('file_name'),
  rowCount: integer('row_count').notNull().default(0),
  createdAt: createdAt(),
})

/* ───────────────────────────── derived / pre-computed ───────────────────────────── */

/** NFR-01: one row per portfolio per day, written by the daily job and after ledger edits. */
export const portfolioSnapshots = pgTable(
  'portfolio_snapshots',
  {
    portfolioId: uuid('portfolio_id')
      .notNull()
      .references(() => portfolios.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    valueThb: money('value_thb').notNull(),
    costThb: money('cost_thb').notNull(),
    /** external money in (+) / out (−) on this date, THB */
    netFlowThb: money('net_flow_thb').notNull().default('0'),
    /** time-weighted return index, starts at 100 on the first snapshot (D-10) */
    twrIndex: numeric('twr_index', { precision: 20, scale: 8 }).notNull().default('100'),
  },
  (t) => [primaryKey({ columns: [t.portfolioId, t.date] })],
)

/* ───────────────────────────── watch / thesis ───────────────────────────── */

/** WATCH-01: one thesis per instrument per user (holdings are derived, so key on instrument). */
export const theses = pgTable(
  'theses',
  {
    id: pk(),
    userId: userRef(),
    instrumentId: uuid('instrument_id')
      .notNull()
      .references(() => instruments.id, { onDelete: 'cascade' }),
    role: text('role').$type<ThesisRole>().notNull().default('CORE'),
    reason: text('reason'),
    targetPrice: numeric('target_price', { precision: 20, scale: 6 }),
    exitCondition: text('exit_condition'),
    nextReviewDate: date('next_review_date', { mode: 'string' }),
    lastReviewedAt: timestamp('last_reviewed_at', { withTimezone: true }),
    /** NOTE-07: long-form thesis page */
    notePageId: uuid('note_page_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('theses_user_instrument_uq').on(t.userId, t.instrumentId)],
)

export type BuyPlanStatus = 'WATCHING' | 'READY' | 'BOUGHT' | 'PAUSED' | 'EXPIRED' | 'DROPPED'

export type BuyTranche = {
  id: string
  label: string
  /** share of the planned amount, % */
  pct: number
  /** conditions (ids in watchlist_conditions) that trigger this tranche; empty = the plan's conditions */
  conditionIds: string[]
  boughtAt?: string | null
  transactionId?: string | null
}

/**
 * WATCH-05 / WATCH-07: a watch-list entry is a conditional buy plan. Conditions live in
 * `watchlist_conditions`. `targetBuyPrice` is the legacy single-price trigger (kept for
 * old rows; new plans express it as a PRICE_AT_OR_BELOW condition).
 */
export const watchlistItems = pgTable(
  'watchlist_items',
  {
    id: pk(),
    userId: userRef(),
    instrumentId: uuid('instrument_id')
      .notNull()
      .references(() => instruments.id, { onDelete: 'cascade' }),
    targetBuyPrice: numeric('target_buy_price', { precision: 20, scale: 6 }),
    note: text('note'),
    alertedAt: timestamp('alerted_at', { withTimezone: true }),
    status: text('status').$type<BuyPlanStatus>().notNull().default('WATCHING'),
    matchMode: text('match_mode').$type<'ALL' | 'ANY'>().notNull().default('ALL'),
    /** destination portfolio of the buy */
    portfolioId: uuid('portfolio_id').references(() => portfolios.id, { onDelete: 'set null' }),
    /** planned amount in THB (alternative: plannedUnits) */
    plannedAmount: money('planned_amount'),
    plannedUnits: qty('planned_units'),
    expiresAt: date('expires_at', { mode: 'string' }),
    cooldownDays: integer('cooldown_days').notNull().default(7),
    tranches: jsonb('tranches').$type<BuyTranche[]>().notNull().default([]),
    /** IDEA note with the full reasoning (NOTE-06) */
    notePageId: uuid('note_page_id'),
    readyAt: timestamp('ready_at', { withTimezone: true }),
    boughtAt: timestamp('bought_at', { withTimezone: true }),
    lastEvaluatedAt: timestamp('last_evaluated_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('watchlist_user_instrument_uq').on(t.userId, t.instrumentId)],
)

/**
 * "หุ้นที่ติดตาม" — an instrument the user follows without holding it or planning a buy (yet).
 * Its prices are refreshed daily and the AI research covers it like a watch-list plan.
 */
export const watchFollows = pgTable(
  'watch_follows',
  {
    id: pk(),
    userId: userRef(),
    instrumentId: uuid('instrument_id')
      .notNull()
      .references(() => instruments.id, { onDelete: 'cascade' }),
    /** why it is interesting, in one line */
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('watch_follows_user_instrument_uq').on(t.userId, t.instrumentId)],
)

export const BUY_CONDITION_TYPES = [
  'PRICE_AT_OR_BELOW', // { price }
  'PRICE_AT_OR_ABOVE', // { price }
  'DROP_FROM_HIGH', // { pct, window: '52W' | 'SINCE_ADDED' }
  'CHANGE_OVER_DAYS', // { pct (negative = fall), days }
  'BELOW_SMA', // { days }
  'ABOVE_SMA', // { days }
  'RSI_BELOW', // { value, period? = 14 }
  'DIVIDEND_YIELD_AT_LEAST', // { pct }
  'XD_WITHIN_DAYS', // { days }
  'DATE_ON_OR_AFTER', // { date }
  'AI_CHECK', // { text } — evaluated by Claude research (WATCH-10)
  'MANUAL', // { text } — ticked by the user (WATCH-11)
] as const
export type BuyConditionType = (typeof BUY_CONDITION_TYPES)[number]
export type BuyConditionState = 'MET' | 'NOT_MET' | 'UNKNOWN'

/** WATCH-08…12 */
export const watchlistConditions = pgTable(
  'watchlist_conditions',
  {
    id: pk(),
    watchlistItemId: uuid('watchlist_item_id')
      .notNull()
      .references(() => watchlistItems.id, { onDelete: 'cascade' }),
    type: text('type').$type<BuyConditionType>().notNull(),
    params: jsonb('params').$type<Record<string, number | string | boolean | null>>().notNull().default({}),
    enabled: boolean('enabled').notNull().default(true),
    position: integer('position').notNull().default(0),
    /** latest evaluation */
    state: text('state').$type<BuyConditionState>().notNull().default('UNKNOWN'),
    /** human-readable current value, e.g. "RSI 34.2" / "$171.20" */
    currentValue: text('current_value'),
    /** signed distance to the threshold in % (≤ 0 = met), when meaningful */
    distancePct: numeric('distance_pct', { precision: 12, scale: 4 }),
    evaluatedAt: timestamp('evaluated_at', { withTimezone: true }),
    /** AI_CHECK: rationale + sources from the latest report; MANUAL: user's note */
    note: text('note'),
    sources: jsonb('sources').$type<string[]>().notNull().default([]),
    aiReportId: uuid('ai_report_id'),
    createdAt: createdAt(),
  },
  (t) => [index('watchlist_conditions_item_idx').on(t.watchlistItemId, t.position)],
)

/** TAX-05: funds the user wants to compare a held fund against (in addition to same-category peers). */
export const fundPeers = pgTable(
  'fund_peers',
  {
    id: pk(),
    userId: userRef(),
    instrumentId: uuid('instrument_id')
      .notNull()
      .references(() => instruments.id, { onDelete: 'cascade' }),
    peerInstrumentId: uuid('peer_instrument_id')
      .notNull()
      .references(() => instruments.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('fund_peers_uq').on(t.userId, t.instrumentId, t.peerInstrumentId)],
)

/** Job bookkeeping — powers "ข้อมูล ณ วันที่ …" (MKT-07) and the settings → system page. */
export const jobRuns = pgTable(
  'job_runs',
  {
    id: pk(),
    job: text('job').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    ok: boolean('ok'),
    message: text('message'),
    stats: jsonb('stats').$type<Record<string, unknown>>(),
  },
  (t) => [index('job_runs_job_idx').on(t.job, t.startedAt)],
)

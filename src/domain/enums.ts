/**
 * Shared enum-like unions. Stored as TEXT in Postgres (no pgEnum) so values can be added
 * without a migration. Import from client or server code freely — this file has no IO.
 */

export const PORTFOLIO_TYPES = [
  'US_STOCK',
  'TH_STOCK',
  'TAX_FUND',
  'MUTUAL_FUND',
  'SINKING_FUND',
  'CASH',
  'OTHER',
] as const
export type PortfolioType = (typeof PORTFOLIO_TYPES)[number]

export const CURRENCIES = ['THB', 'USD'] as const
export type Currency = (typeof CURRENCIES)[number]

export const MARKETS = ['US', 'SET', 'MAI', 'TH_FUND', 'CASH', 'INDEX'] as const
export type Market = (typeof MARKETS)[number]

/** Asset class drives the sinking-fund ladder (SINK-03) and allocation charts (DASH-06). */
export const ASSET_CLASSES = [
  'EQUITY', // single stocks
  'ETF',
  'FUND_EQUITY',
  'FUND_MIXED',
  'FUND_FIXED_INCOME', // bond funds (non short-term)
  'FUND_SHORT_BOND', // short-term fixed income
  'MONEY_MARKET',
  'DEPOSIT', // fixed / savings deposit
  'CASH',
  'OTHER',
] as const
export type AssetClass = (typeof ASSET_CLASSES)[number]

/** Asset classes whose price can fall materially — forbidden near a bucket's due date (BR-06). */
export const VOLATILE_ASSET_CLASSES: readonly AssetClass[] = [
  'EQUITY',
  'ETF',
  'FUND_EQUITY',
  'FUND_MIXED',
  'FUND_FIXED_INCOME',
  'OTHER',
]
export const SAFE_ASSET_CLASSES: readonly AssetClass[] = ['MONEY_MARKET', 'DEPOSIT', 'CASH']

export const TRANSACTION_TYPES = [
  'BUY',
  'SELL',
  'DIVIDEND',
  'INTEREST',
  'SWITCH_IN',
  'SWITCH_OUT',
  'DEPOSIT',
  'WITHDRAW',
  'FEE',
  'TAX_WITHHOLDING',
  'FX_CONVERT',
  'SPLIT',
  'ADJUSTMENT',
] as const
export type TransactionType = (typeof TRANSACTION_TYPES)[number]

export const TRANSACTION_STATUSES = ['CONFIRMED', 'PENDING_CONFIRM', 'CANCELLED'] as const
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number]

export const TRANSACTION_SOURCES = ['MANUAL', 'CSV', 'AI_DRAFT', 'SNAPSHOT', 'SYSTEM'] as const
export type TransactionSource = (typeof TRANSACTION_SOURCES)[number]

export const COST_METHODS = ['WAVG', 'FIFO'] as const
export type CostMethod = (typeof COST_METHODS)[number]

export const THESIS_ROLES = ['CORE', 'GROWTH', 'DIVIDEND', 'SPECULATIVE'] as const
export type ThesisRole = (typeof THESIS_ROLES)[number]

export const SEVERITIES = ['INFO', 'NORMAL', 'CRITICAL'] as const
export type Severity = (typeof SEVERITIES)[number]

export const ACTION_SOURCES = ['RULE', 'AI', 'SYSTEM'] as const
export type ActionSource = (typeof ACTION_SOURCES)[number]

export const ACTION_STATUSES = [
  'OPEN',
  'ACCEPTED',
  'REJECTED',
  'SNOOZED',
  'DONE',
  'EXPIRED',
] as const
export type ActionStatus = (typeof ACTION_STATUSES)[number]

/** Kinds of action items. Free-form text in DB; this is the known vocabulary. */
export const ACTION_KINDS = [
  'REBALANCE',
  'DRAWDOWN',
  'HYGIENE',
  'THESIS_REVIEW',
  'SWITCH_FUND',
  'GLIDE_DOWN',
  'BUCKET_SHORTFALL',
  'BUCKET_CONTRIBUTION',
  'BUCKET_DUE',
  'BUCKET_PLACEMENT',
  'DCA_DUE',
  'GOAL_EVENT',
  'GOAL_SPLIT_REVIEW',
  'GOAL_LOW_CHANCE',
  'TAX_ROOM',
  'TAX_CHECKLIST',
  'PRICE_ALERT',
  'WATCHLIST_HIT',
  'DIVIDEND',
  'AI_RECOMMENDATION',
  'AI_STALE',
  'STOCK_IDEAS',
  'CONCENTRATION',
  'REVIEW_DUE',
  'PENDING_TRANSACTION',
  'DATA_STALE',
] as const
export type ActionKind = (typeof ACTION_KINDS)[number]

export const PORTFOLIO_STATUSES = ['GREEN', 'YELLOW', 'RED'] as const
export type PortfolioStatus = (typeof PORTFOLIO_STATUSES)[number]

export const AI_REPORT_TYPES = [
  'WEEKLY_PORTFOLIO_REVIEW',
  'MONTHLY_STRATEGY_REVIEW',
  'TAX_FUND_SWITCH_REVIEW',
  'SINKING_FUND_PLAN',
  'EARNINGS_DIGEST',
  'AD_HOC',
  'DAILY_ASSET_RESEARCH',
  'STOCK_IDEAS',
  /** GOAL-10 (proposed): on demand — how to reach one goal without taking too much risk */
  'GOAL_PLAN_REVIEW',
  /** AI-18 (proposed): answers to the questions the owner left for the AI */
  'QUESTION_ANSWERS',
] as const
export type AiReportType = (typeof AI_REPORT_TYPES)[number]

/* ── questions left for the AI (AI-18 proposed) ── */

/** Where a question was asked — decides which facts Claude gets with it. */
export const AI_QUESTION_SCOPES = ['GENERAL', 'INSTRUMENT', 'ALLOCATION', 'PORTFOLIO', 'GOAL', 'TAX', 'BUCKET', 'IDEAS', 'REPORT', 'ACTION'] as const
export type AiQuestionScope = (typeof AI_QUESTION_SCOPES)[number]

export const AI_QUESTION_STATUSES = ['OPEN', 'ANSWERED', 'CANCELLED', 'EXPIRED'] as const
export type AiQuestionStatus = (typeof AI_QUESTION_STATUSES)[number]

/** NOW wakes the on-demand runner; NEXT_RUN waits for whichever run comes next. */
export const AI_QUESTION_URGENCIES = ['NOW', 'NEXT_RUN'] as const
export type AiQuestionUrgency = (typeof AI_QUESTION_URGENCIES)[number]

/* ── daily asset research (AI-15 proposed) ── */

/** Which analysis framework applies to an instrument. */
export const ASSET_RESEARCH_KINDS = ['STOCK', 'ETF', 'FUND'] as const
export type AssetResearchKind = (typeof ASSET_RESEARCH_KINDS)[number]

/** Editable prompt frameworks: one per asset kind + the multi-level portfolio review. */
export const RESEARCH_FRAMEWORK_KEYS = ['STOCK', 'ETF', 'FUND', 'PORTFOLIO'] as const
export type ResearchFrameworkKey = (typeof RESEARCH_FRAMEWORK_KEYS)[number]

export const RESEARCH_DEPTHS = ['NEWS', 'FULL'] as const
export type ResearchDepth = (typeof RESEARCH_DEPTHS)[number]

export const ASSET_ACTIONS = ['BUY', 'ADD', 'HOLD', 'TRIM', 'SELL', 'SWITCH', 'WATCH', 'AVOID'] as const
export type AssetAction = (typeof ASSET_ACTIONS)[number]

export const INDUSTRY_STAGES = ['EMERGING', 'GROWTH', 'MATURE', 'DECLINE'] as const
export type IndustryStage = (typeof INDUSTRY_STAGES)[number]

export const FUND_FLOWS = ['INFLOW', 'NEUTRAL', 'OUTFLOW'] as const
export type FundFlow = (typeof FUND_FLOWS)[number]

export const PEER_POSITIONS = ['LEADER', 'CHALLENGER', 'LAGGARD'] as const
export type PeerPosition = (typeof PEER_POSITIONS)[number]

export const VALUATION_VS_PEERS = ['CHEAP', 'FAIR', 'EXPENSIVE'] as const
export type ValuationVsPeers = (typeof VALUATION_VS_PEERS)[number]

export const RISK_LEVELS = ['LOW', 'MEDIUM', 'HIGH'] as const
export type RiskLevel = (typeof RISK_LEVELS)[number]

export const RISK_TYPES = ['BUSINESS', 'FINANCIAL', 'VALUATION', 'MACRO', 'REGULATORY', 'LIQUIDITY', 'CONCENTRATION', 'OTHER'] as const
export type RiskType = (typeof RISK_TYPES)[number]

export const FOLLOW_UP_STATUSES = ['OPEN', 'DONE', 'CANCELLED', 'EXPIRED'] as const
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number]

/** Dimensions of the multi-level exposure view. */
export const EXPOSURE_DIMENSIONS = ['ASSET_CLASS', 'SECTOR', 'COUNTRY', 'CURRENCY', 'SINGLE_NAME'] as const
export type ExposureDimension = (typeof EXPOSURE_DIMENSIONS)[number]

export const AI_RECOMMENDATION_KINDS = [
  'SWITCH_FUND',
  'REBALANCE',
  'TRIM',
  'ADD',
  'HOLD',
  'REVIEW_THESIS',
  'MOVE_BUCKET_TO_SAFE',
] as const
export type AiRecommendationKind = (typeof AI_RECOMMENDATION_KINDS)[number]

export const API_SCOPES = ['ai:read', 'ai:write', 'notes:read', 'notes:write'] as const
export type ApiScope = (typeof API_SCOPES)[number]

export const NOTE_TYPES = [
  'GENERAL',
  'IDEA',
  'THESIS',
  'RESEARCH',
  'JOURNAL',
  'REVIEW',
  'AI_RESEARCH',
] as const
export type NoteType = (typeof NOTE_TYPES)[number]

export const IDEA_STATUSES = ['NEW', 'RESEARCHING', 'READY', 'ACTED', 'DROPPED'] as const
export type IdeaStatus = (typeof IDEA_STATUSES)[number]

export const NOTE_LINK_ENTITIES = ['INSTRUMENT', 'PORTFOLIO', 'GOAL', 'BUCKET', 'AI_REPORT'] as const
export type NoteLinkEntity = (typeof NOTE_LINK_ENTITIES)[number]

export const BUCKET_PURPOSES = ['TAX_FUND', 'INSURANCE', 'OTHER'] as const
export type BucketPurpose = (typeof BUCKET_PURPOSES)[number]

export const BUCKET_RECURRENCES = ['NONE', 'YEARLY'] as const
export type BucketRecurrence = (typeof BUCKET_RECURRENCES)[number]

export const ALERT_RULE_TYPES = [
  'PRICE_ABOVE',
  'PRICE_BELOW',
  'DAILY_CHANGE_PCT',
  'DRAWDOWN_PCT',
  'DRIFT_BAND',
  'DIVIDEND_XD',
  'DCA_DUE',
  'BUCKET_DUE',
  'BUCKET_SHORTFALL',
  'TAX_ROOM_YEAR_END',
  'AI_REPORT_NEW',
  'THESIS_REVIEW_DUE',
] as const
export type AlertRuleType = (typeof ALERT_RULE_TYPES)[number]

export const NOTIFICATION_CHANNELS = ['IN_APP', 'PUSH', 'EMAIL'] as const
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number]

export const REVIEW_KINDS = ['WEEKLY', 'MONTHLY', 'ANNUAL'] as const
export type ReviewKind = (typeof REVIEW_KINDS)[number]

export const LOCALES = ['th', 'en'] as const
export type Locale = (typeof LOCALES)[number]

/**
 * GOAL-09 (proposed): broad risk groups for the goal Monte Carlo — each has a capital-market
 * assumption (expected return / volatility) and a correlation with the others.
 */
export const RISK_GROUPS = ['EQUITY_TH', 'EQUITY_INTL', 'MIXED', 'BOND', 'CASH_LIKE', 'OTHER'] as const
export type RiskGroup = (typeof RISK_GROUPS)[number]

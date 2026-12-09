import type {
  ActionStatus,
  AiRecommendationKind,
  AiReportType,
  AssetAction,
  FundFlow,
  IndustryStage,
  Locale,
  PeerPosition,
  RiskLevel,
  ValuationVsPeers,
} from '@/domain/enums'
import { REC_KIND_LABEL, REPORT_TYPE_LABEL } from '@/domain/ai-report'
import type { PastelName } from '@/theme/tokens'

export const TYPE_TONE: Record<AiReportType, PastelName> = {
  WEEKLY_PORTFOLIO_REVIEW: 'lavender',
  MONTHLY_STRATEGY_REVIEW: 'sky',
  TAX_FUND_SWITCH_REVIEW: 'mint',
  SINKING_FUND_PLAN: 'peach',
  EARNINGS_DIGEST: 'butter',
  AD_HOC: 'lilac',
  DAILY_ASSET_RESEARCH: 'pink',
  STOCK_IDEAS: 'coral',
  GOAL_PLAN_REVIEW: 'mint',
  QUESTION_ANSWERS: 'sky',
}

export const TYPE_ICON: Record<AiReportType, string> = {
  WEEKLY_PORTFOLIO_REVIEW: '🗓️',
  MONTHLY_STRATEGY_REVIEW: '🧭',
  TAX_FUND_SWITCH_REVIEW: '🧾',
  SINKING_FUND_PLAN: '🪣',
  EARNINGS_DIGEST: '📊',
  AD_HOC: '🔎',
  DAILY_ASSET_RESEARCH: '☀️',
  STOCK_IDEAS: '💡',
  GOAL_PLAN_REVIEW: '🎯',
  QUESTION_ANSWERS: '💬',
}

export const KIND_TONE: Record<AiRecommendationKind, PastelName> = {
  SWITCH_FUND: 'mint',
  REBALANCE: 'lavender',
  TRIM: 'coral',
  ADD: 'sky',
  HOLD: 'grey',
  REVIEW_THESIS: 'butter',
  MOVE_BUCKET_TO_SAFE: 'peach',
}

export const STATUS_TONE: Record<ActionStatus, PastelName> = {
  OPEN: 'butter',
  ACCEPTED: 'mint',
  REJECTED: 'grey',
  SNOOZED: 'sky',
  DONE: 'mint',
  EXPIRED: 'grey',
}

export const typeLabel = (t: AiReportType, l: Locale) => REPORT_TYPE_LABEL[t][l]
export const kindLabel = (k: AiRecommendationKind, l: Locale) => REC_KIND_LABEL[k]?.[l] ?? k

/* ── AI-15 daily asset research ── */

export const ACTION_TONE: Record<AssetAction, PastelName> = {
  BUY: 'mint',
  ADD: 'sky',
  HOLD: 'grey',
  TRIM: 'peach',
  SELL: 'coral',
  SWITCH: 'lilac',
  WATCH: 'butter',
  AVOID: 'pink',
}

export const STAGE_TONE: Record<IndustryStage, PastelName> = { EMERGING: 'lilac', GROWTH: 'mint', MATURE: 'sky', DECLINE: 'coral' }
export const FLOW_TONE: Record<FundFlow, PastelName> = { INFLOW: 'mint', NEUTRAL: 'grey', OUTFLOW: 'coral' }
export const POSITION_TONE: Record<PeerPosition, PastelName> = { LEADER: 'mint', CHALLENGER: 'sky', LAGGARD: 'peach' }
export const VALUATION_TONE: Record<ValuationVsPeers, PastelName> = { CHEAP: 'mint', FAIR: 'sky', EXPENSIVE: 'coral' }
export const RISK_TONE: Record<RiskLevel, PastelName> = { LOW: 'mint', MEDIUM: 'butter', HIGH: 'coral' }

import type { ActionStatus, AiRecommendationKind, AiReportType, Locale } from '@/domain/enums'
import { REC_KIND_LABEL, REPORT_TYPE_LABEL } from '@/domain/ai-report'
import type { PastelName } from '@/theme/tokens'

export const TYPE_TONE: Record<AiReportType, PastelName> = {
  WEEKLY_PORTFOLIO_REVIEW: 'lavender',
  MONTHLY_STRATEGY_REVIEW: 'sky',
  TAX_FUND_SWITCH_REVIEW: 'mint',
  SINKING_FUND_PLAN: 'peach',
  EARNINGS_DIGEST: 'butter',
  AD_HOC: 'lilac',
}

export const TYPE_ICON: Record<AiReportType, string> = {
  WEEKLY_PORTFOLIO_REVIEW: '🗓️',
  MONTHLY_STRATEGY_REVIEW: '🧭',
  TAX_FUND_SWITCH_REVIEW: '🧾',
  SINKING_FUND_PLAN: '🪣',
  EARNINGS_DIGEST: '📊',
  AD_HOC: '🔎',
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

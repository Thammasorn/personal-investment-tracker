import type { PortfolioType } from '@/domain/enums'
import type { PastelName } from '@/theme/tokens'
import type { DashboardMessages } from './messages'

/** Icon + pastel tone for each action / notification kind (free-form in the DB → falls back to OTHER). */
const KIND_META: Record<string, { icon: string; tone: PastelName }> = {
  REBALANCE: { icon: '⚖️', tone: 'lavender' },
  DRAWDOWN: { icon: '📉', tone: 'coral' },
  HYGIENE: { icon: '🧹', tone: 'grey' },
  THESIS_REVIEW: { icon: '🔍', tone: 'lilac' },
  SWITCH_FUND: { icon: '🔁', tone: 'butter' },
  GLIDE_DOWN: { icon: '🛬', tone: 'sky' },
  BUCKET_SHORTFALL: { icon: '🪣', tone: 'coral' },
  BUCKET_CONTRIBUTION: { icon: '🪣', tone: 'peach' },
  BUCKET_DUE: { icon: '📮', tone: 'peach' },
  BUCKET_PLACEMENT: { icon: '🪣', tone: 'peach' },
  DCA_DUE: { icon: '📅', tone: 'sky' },
  GOAL_EVENT: { icon: '⏳', tone: 'sky' },
  GOAL_SPLIT_REVIEW: { icon: '🎯', tone: 'sky' },
  GOAL_LOW_CHANCE: { icon: '🧭', tone: 'coral' },
  TAX_ROOM: { icon: '🧾', tone: 'butter' },
  TAX_CHECKLIST: { icon: '🧾', tone: 'butter' },
  PRICE_ALERT: { icon: '🔔', tone: 'pink' },
  WATCHLIST_HIT: { icon: '👀', tone: 'pink' },
  DIVIDEND: { icon: '💰', tone: 'mint' },
  AI_RECOMMENDATION: { icon: '✨', tone: 'lilac' },
  AI_STALE: { icon: '✨', tone: 'grey' },
  STOCK_IDEAS: { icon: '💡', tone: 'coral' },
  CONCENTRATION: { icon: '🎯', tone: 'peach' },
  REVIEW_DUE: { icon: '🗓️', tone: 'sky' },
  PENDING_TRANSACTION: { icon: '📝', tone: 'butter' },
  DATA_STALE: { icon: '⏱️', tone: 'grey' },
  DAILY_DIGEST: { icon: '☀️', tone: 'butter' },
  OTHER: { icon: '🔔', tone: 'lavender' },
}

export function kindMeta(kind: string) {
  return KIND_META[kind] ?? KIND_META.OTHER!
}

/**
 * Kinds that are a job to do somewhere else in the app (run the review, tick the checklist, fix
 * the connection) rather than a yes / no decision: the detail leads with "ไปจัดการ" + "ทำแล้ว"
 * instead of รับ / ปฏิเสธ.
 */
const TASK_KINDS = new Set(['REVIEW_DUE', 'TAX_CHECKLIST', 'DCA_DUE', 'GOAL_EVENT', 'GOAL_SPLIT_REVIEW', 'GOAL_LOW_CHANCE', 'DATA_STALE', 'AI_STALE', 'STOCK_IDEAS', 'THESIS_REVIEW', 'PENDING_TRANSACTION'])

export function isTaskKind(kind: string): boolean {
  return TASK_KINDS.has(kind)
}

export function kindLabel(t: DashboardMessages, kind: string): string {
  return (t.kind as Record<string, string>)[kind] ?? t.kind.OTHER
}

export const PORTFOLIO_TYPE_ICON: Record<PortfolioType, string> = {
  US_STOCK: '🇺🇸',
  TH_STOCK: '🇹🇭',
  TAX_FUND: '🧾',
  MUTUAL_FUND: '📊',
  SINKING_FUND: '🪣',
  CASH: '💵',
  OTHER: '📁',
}

/**
 * DASH-03 inbox order (pure): the most important things first, so a long list stays scannable.
 *
 *   urgent   — CRITICAL                                   all shown
 *   soon     — due within SOON_DAYS (or overdue)           top 5, rest folded
 *   consider — everything else that needs a decision      top 5 by money at stake, rest folded
 *   info     — INFO (FYI, not counted as a to-do)          top 3, rest folded
 * Within a group: overdue / nearest due date first, then the bigger amount, then the newest.
 */
import { addDays, type ISODate } from '@/domain/dates'
import type { Severity } from '@/domain/enums'

export const SOON_DAYS = 7
export const PRIORITY_GROUPS = ['urgent', 'soon', 'consider', 'info'] as const
export type PriorityGroup = (typeof PRIORITY_GROUPS)[number]
/** how many cards a group shows before "ดูอีก N รายการ" */
export const GROUP_VISIBLE: Record<PriorityGroup, number> = { urgent: 6, soon: 5, consider: 5, info: 3 }

export type Prioritisable = {
  severity: Severity
  dueDate: ISODate | null
  createdAt: string
  payload: Record<string, unknown>
}

/** payload fields that carry the amount of money (THB) a decision is about */
const MONEY_KEYS = ['amountThb', 'amountToMove', 'shortfall', 'amount', 'saving', 'depositThb', 'totalSaving'] as const

/** Money at stake (THB, ≥ 0) — only for ranking; 0 when the item names no amount. */
export function moneyImpact(payload: Record<string, unknown>): number {
  let best = 0
  for (const k of MONEY_KEYS) {
    const v = payload[k]
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
    if (Number.isFinite(n)) best = Math.max(best, Math.abs(n))
  }
  return best
}

export function groupOf(a: Prioritisable, today: ISODate): PriorityGroup {
  if (a.severity === 'CRITICAL') return 'urgent'
  if (a.severity === 'INFO') return 'info'
  if (a.dueDate && a.dueDate <= addDays(today, SOON_DAYS)) return 'soon'
  return 'consider'
}

function compare(group: PriorityGroup) {
  return (a: Prioritisable, b: Prioritisable): number => {
    const due = (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31')
    const money = moneyImpact(b.payload) - moneyImpact(a.payload)
    const recent = b.createdAt.localeCompare(a.createdAt)
    // "consider" has no deadline pressure: the bigger decision comes first
    if (group === 'consider') return money || due || recent
    return due || money || recent
  }
}

export function prioritise<T extends Prioritisable>(items: readonly T[], today: ISODate): { group: PriorityGroup; items: T[] }[] {
  const by = new Map<PriorityGroup, T[]>(PRIORITY_GROUPS.map((g) => [g, []]))
  for (const a of items) by.get(groupOf(a, today))!.push(a)
  return PRIORITY_GROUPS.map((group) => ({ group, items: [...by.get(group)!].sort(compare(group)) })).filter((g) => g.items.length > 0)
}

/** Headings the long bodies start with — skipped in the one-glance preview. */
const HEADINGS = new Set(['เหตุผล', 'ข้อควรระวัง', 'ก่อนสับเปลี่ยน', 'Why', 'Rationale', 'Risks'])

/** First meaningful line of a body for the list card (the detail shows all of it). */
export function bodyPreview(body: string | null, max = 160): string | null {
  if (!body) return null
  const line = body
    .split('\n')
    .map((l) => l.replace(/^[-•*\s]+/, '').trim())
    .find((l) => l.length > 0 && !HEADINGS.has(l.replace(/[:：]$/, '')))
  if (!line) return null
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
}

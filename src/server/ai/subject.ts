/**
 * What an AI recommendation is *about* (pure — no IO). Two reports that give the same advice on
 * the same thing share a subject, so the inbox keeps one card per subject (`ai:rec:<subject>`):
 * a newer report refreshes the open card instead of adding another one; the history stays in
 * the reports themselves.
 *
 *   SWITCH_FUND          switch:<FROM>><TO>         (symbols, upper case)
 *   TRIM / ADD           trade:<instrumentId>       (a newer TRIM replaces an older ADD and vice versa)
 *   REVIEW_THESIS        thesis:<instrumentId>
 *   HOLD                 hold:<instrumentId>        (never an inbox card — see `recNeedsCard`)
 *   REBALANCE            rebalance:<portfolioId>    (or rebalance:goal:<goalId>)
 *   MOVE_BUCKET_TO_SAFE  bucket:<bucketId>          (or bucket:portfolio:<portfolioId>)
 * Null when the recommendation names nothing the app could resolve — then it keeps its own card.
 */
import type { Severity } from '@/domain/enums'

export const AI_REC_PREFIX = 'ai:rec:'

export type RecSubjectInput = {
  kind: string
  instrumentId?: string | null
  /** raw target symbol (used when the instrument is unknown to the app) */
  symbol?: string | null
  fromSymbol?: string | null
  toSymbol?: string | null
  portfolioId?: string | null
  bucketId?: string | null
  goalId?: string | null
}

const up = (s: string | null | undefined) => (s && s.trim() ? s.trim().toUpperCase() : null)

export function recSubject(x: RecSubjectInput): string | null {
  const ins = x.instrumentId ?? (up(x.symbol) ? `sym:${up(x.symbol)}` : null)
  switch (x.kind) {
    case 'SWITCH_FUND': {
      const from = up(x.fromSymbol) ?? up(x.symbol)
      const to = up(x.toSymbol)
      return from && to ? `switch:${from}>${to}` : null
    }
    case 'TRIM':
    case 'ADD':
      return ins ? `trade:${ins}` : null
    case 'REVIEW_THESIS':
      return ins ? `thesis:${ins}` : null
    case 'HOLD':
      return ins ? `hold:${ins}` : null
    case 'REBALANCE':
      return x.portfolioId ? `rebalance:${x.portfolioId}` : x.goalId ? `rebalance:goal:${x.goalId}` : null
    case 'MOVE_BUCKET_TO_SAFE':
      return x.bucketId ? `bucket:${x.bucketId}` : x.portfolioId ? `bucket:portfolio:${x.portfolioId}` : null
    default:
      return null
  }
}

/** Inbox dedupe key of a recommendation; falls back to the recommendation itself when it has no subject. */
export function recDedupeKey(x: RecSubjectInput, recommendationId: string): string {
  const s = recSubject(x)
  return `${AI_REC_PREFIX}${s ?? recommendationId}`
}

/**
 * HOLD and other information-only advice (severity INFO) stays in the report and on the
 * instrument page — it never becomes a to-do card.
 */
export function recNeedsCard(kind: string, severity: Severity): boolean {
  return kind !== 'HOLD' && severity !== 'INFO'
}

/**
 * The rule card that already covers the same subject (so the AI's view is attached to it instead
 * of a second card): kind of the rule item and the `ref` field that must match.
 */
export function ruleTwinOf(x: RecSubjectInput): { kinds: string[]; field: 'bucketId' | 'instrumentId' | 'portfolioId'; value: string } | null {
  switch (x.kind) {
    case 'MOVE_BUCKET_TO_SAFE':
      return x.bucketId ? { kinds: ['GLIDE_DOWN', 'BUCKET_PLACEMENT'], field: 'bucketId', value: x.bucketId } : null
    case 'REVIEW_THESIS':
      return x.instrumentId ? { kinds: ['THESIS_REVIEW'], field: 'instrumentId', value: x.instrumentId } : null
    case 'REBALANCE':
      return x.portfolioId ? { kinds: ['REBALANCE'], field: 'portfolioId', value: x.portfolioId } : null
    case 'SWITCH_FUND':
      return x.instrumentId ? { kinds: ['SWITCH_FUND'], field: 'instrumentId', value: x.instrumentId } : null
    default:
      return null
  }
}

/** The AI's view as shown on a rule card ("AI เห็นด้วย: …"). Stored in the rule item's `payload.aiView`. */
export type AiView = {
  recommendationId: string
  reportId: string
  kind: string
  title: string
  /** first line of the rationale, ≤ 200 chars */
  summary: string | null
  href: string
  at: string
}

export function shortRationale(s: string | null | undefined, max = 200): string | null {
  if (!s) return null
  const line = s
    .split('\n')
    .map((l) => l.replace(/^[-•*\s]+/, '').trim())
    .find((l) => l.length > 0)
  if (!line) return null
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
}

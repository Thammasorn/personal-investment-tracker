/**
 * ACC-03 risk-profile questionnaire — structure and scoring. Pure (no IO, no React) so the
 * client form, the server action and the unit tests all share one definition.
 *
 * Ten questions, each with four choices worth 1–4 points (1 = most cautious). The total
 * (10–40) maps to a level 1–5 using the same bands as the Thai SEC suitability test, which is
 * the scale Thai investors already see at every broker / AMC. Wording lives in `riskMessages.ts`.
 */

export const RISK_QUESTION_IDS = [
  'age',
  'horizon',
  'income',
  'emergency',
  'share',
  'experience',
  'goal',
  'drop20',
  'maxLoss',
  'tradeoff',
] as const
export type RiskQuestionId = (typeof RISK_QUESTION_IDS)[number]

export type RiskQuestion = {
  id: RiskQuestionId
  /** points of each choice, in display order */
  points: readonly number[]
}

/** Every question currently has four choices scored 1–4; kept explicit so one can be re-weighted. */
export const RISK_QUESTIONS: readonly RiskQuestion[] = RISK_QUESTION_IDS.map((id) => ({ id, points: [1, 2, 3, 4] }))

export const RISK_MIN_SCORE = RISK_QUESTIONS.reduce((s, q) => s + Math.min(...q.points), 0)
export const RISK_MAX_SCORE = RISK_QUESTIONS.reduce((s, q) => s + Math.max(...q.points), 0)

export type RiskLevel = 1 | 2 | 3 | 4 | 5

/** Inclusive upper score bound of each level. */
export const RISK_LEVEL_BANDS: readonly { level: RiskLevel; min: number; max: number }[] = [
  { level: 1, min: RISK_MIN_SCORE, max: 14 },
  { level: 2, min: 15, max: 21 },
  { level: 3, min: 22, max: 29 },
  { level: 4, min: 30, max: 36 },
  { level: 5, min: 37, max: RISK_MAX_SCORE },
]

/**
 * What a level implies for allocation: an illustrative mix (sums to 100) and the range of
 * growth assets (equities / equity funds) that level is usually comfortable with. Starting
 * points for the IPS editor and context for the AI — not advice.
 */
export const RISK_ALLOCATION: Record<RiskLevel, { safePct: number; bondPct: number; equityPct: number; equityRange: [number, number] }> = {
  1: { safePct: 60, bondPct: 35, equityPct: 5, equityRange: [0, 10] },
  2: { safePct: 30, bondPct: 50, equityPct: 20, equityRange: [10, 30] },
  3: { safePct: 15, bondPct: 45, equityPct: 40, equityRange: [30, 50] },
  4: { safePct: 10, bondPct: 25, equityPct: 65, equityRange: [50, 75] },
  5: { safePct: 5, bondPct: 10, equityPct: 85, equityRange: [75, 100] },
}

/** question id → 1-based index of the chosen option */
export type RiskAnswers = Partial<Record<RiskQuestionId, number>>

export type RiskResult = { score: number; level: RiskLevel }

export function levelForScore(score: number): RiskLevel {
  if (!Number.isFinite(score)) throw new RangeError('risk score must be a number')
  const clamped = Math.min(RISK_MAX_SCORE, Math.max(RISK_MIN_SCORE, Math.round(score)))
  return RISK_LEVEL_BANDS.find((b) => clamped <= b.max)!.level
}

/** Ids of questions that have no (valid) answer yet, in display order. */
export function missingRiskAnswers(answers: Record<string, unknown>): RiskQuestionId[] {
  return RISK_QUESTIONS.filter((q) => {
    const a = answers[q.id]
    return typeof a !== 'number' || !Number.isInteger(a) || a < 1 || a > q.points.length
  }).map((q) => q.id)
}

/**
 * Total score and level for a complete answer sheet. Throws `RangeError` when any question is
 * unanswered or out of range — a partial quiz must never produce a level.
 */
export function scoreRisk(answers: Record<string, unknown>): RiskResult {
  const missing = missingRiskAnswers(answers)
  if (missing.length > 0) throw new RangeError(`unanswered risk questions: ${missing.join(', ')}`)
  const score = RISK_QUESTIONS.reduce((sum, q) => sum + q.points[(answers[q.id] as number) - 1]!, 0)
  return { score, level: levelForScore(score) }
}

/** Keeps only known question ids — what gets stored in `risk_assessments.answers`. */
export function cleanRiskAnswers(answers: Record<string, unknown>): Record<RiskQuestionId, number> {
  return Object.fromEntries(RISK_QUESTIONS.map((q) => [q.id, answers[q.id] as number])) as Record<RiskQuestionId, number>
}

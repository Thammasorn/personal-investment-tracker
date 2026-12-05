import { describe, expect, it } from 'vitest'
import {
  RISK_ALLOCATION,
  RISK_LEVEL_BANDS,
  RISK_MAX_SCORE,
  RISK_MIN_SCORE,
  RISK_QUESTIONS,
  cleanRiskAnswers,
  levelForScore,
  missingRiskAnswers,
  scoreRisk,
  type RiskAnswers,
} from '../riskProfile'
import { riskMessages } from '../riskMessages'

const all = (choice: number): RiskAnswers => Object.fromEntries(RISK_QUESTIONS.map((q) => [q.id, choice]))

describe('ACC-03 risk profile scoring', () => {
  it('ACC-03: the questionnaire has about ten questions with four choices each', () => {
    expect(RISK_QUESTIONS).toHaveLength(10)
    for (const q of RISK_QUESTIONS) expect(q.points).toEqual([1, 2, 3, 4])
    expect(RISK_MIN_SCORE).toBe(10)
    expect(RISK_MAX_SCORE).toBe(40)
  })

  it('ACC-03: most cautious answers → level 1, boldest answers → level 5', () => {
    expect(scoreRisk(all(1))).toEqual({ score: 10, level: 1 })
    expect(scoreRisk(all(4))).toEqual({ score: 40, level: 5 })
  })

  it('ACC-03: sums the points of the chosen options', () => {
    const answers = { ...all(2), drop20: 4, horizon: 3, age: 1 }
    // 7 × 2 + 4 + 3 + 1
    expect(scoreRisk(answers)).toEqual({ score: 22, level: 3 })
  })

  it('ACC-03: level bands cover 10–40 without gaps or overlaps', () => {
    expect(RISK_LEVEL_BANDS[0]!.min).toBe(RISK_MIN_SCORE)
    expect(RISK_LEVEL_BANDS.at(-1)!.max).toBe(RISK_MAX_SCORE)
    for (let i = 1; i < RISK_LEVEL_BANDS.length; i++) {
      expect(RISK_LEVEL_BANDS[i]!.min).toBe(RISK_LEVEL_BANDS[i - 1]!.max + 1)
    }
    for (let s = RISK_MIN_SCORE; s <= RISK_MAX_SCORE; s++) {
      const band = RISK_LEVEL_BANDS.find((b) => s >= b.min && s <= b.max)!
      expect(levelForScore(s)).toBe(band.level)
    }
  })

  it.each([
    [10, 1],
    [14, 1],
    [15, 2],
    [21, 2],
    [22, 3],
    [29, 3],
    [30, 4],
    [36, 4],
    [37, 5],
    [40, 5],
  ])('ACC-03: score %i → level %i (band edges)', (score, level) => {
    expect(levelForScore(score)).toBe(level)
  })

  it('ACC-03: out-of-range scores are clamped, non-numbers rejected', () => {
    expect(levelForScore(0)).toBe(1)
    expect(levelForScore(99)).toBe(5)
    expect(() => levelForScore(Number.NaN)).toThrow(RangeError)
  })

  it('ACC-03: a partial or invalid answer sheet never produces a level', () => {
    const partial: Record<string, unknown> = { ...all(3) }
    delete partial.goal
    expect(missingRiskAnswers(partial)).toEqual(['goal'])
    expect(() => scoreRisk(partial)).toThrow(/goal/)
    expect(() => scoreRisk({ ...all(3), age: 5 })).toThrow(RangeError)
    expect(() => scoreRisk({ ...all(3), age: 0 })).toThrow(RangeError)
    expect(() => scoreRisk({ ...all(3), age: 2.5 })).toThrow(RangeError)
    expect(() => scoreRisk({ ...all(3), age: '2' })).toThrow(RangeError)
    expect(missingRiskAnswers({})).toHaveLength(10)
  })

  it('ACC-03: unknown keys are ignored when scoring and dropped before storing', () => {
    const answers = { ...all(2), hacked: 4 }
    expect(scoreRisk(answers).score).toBe(20)
    expect(Object.keys(cleanRiskAnswers(answers))).toEqual(RISK_QUESTIONS.map((q) => q.id))
  })

  it('ACC-03: more risk appetite never means fewer growth assets; mixes sum to 100', () => {
    const levels = [1, 2, 3, 4, 5] as const
    for (const l of levels) {
      const a = RISK_ALLOCATION[l]
      expect(a.safePct + a.bondPct + a.equityPct).toBe(100)
      expect(a.equityPct).toBeGreaterThanOrEqual(a.equityRange[0])
      expect(a.equityPct).toBeLessThanOrEqual(a.equityRange[1])
    }
    for (let i = 1; i < levels.length; i++) {
      expect(RISK_ALLOCATION[levels[i]!].equityPct).toBeGreaterThan(RISK_ALLOCATION[levels[i - 1]!].equityPct)
    }
  })

  it('ACC-03 / D-12: every question and level has Thai and English wording', () => {
    for (const locale of ['th', 'en'] as const) {
      const m = riskMessages[locale]
      for (const q of RISK_QUESTIONS) {
        expect(m.questions[q.id].q.length).toBeGreaterThan(5)
        expect(m.questions[q.id].options).toHaveLength(q.points.length)
      }
      for (const l of [1, 2, 3, 4, 5] as const) {
        expect(m.levels[l].name.length).toBeGreaterThan(2)
        expect(m.levels[l].description.length).toBeGreaterThan(20)
        expect(m.levels[l].implication.length).toBeGreaterThan(20)
      }
    }
  })
})

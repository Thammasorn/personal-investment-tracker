import { describe, expect, it } from 'vitest'
import { parseAiReport } from '@/domain/ai-report'
import { buildPrompt, cronExample, dailySchemaExample } from '../prompts'

const vars = { appUrl: 'http://localhost:3210/', token: '$PORTRACKER_TOKEN' }

describe('Prompt Library (AI-07 / AI-15)', () => {
  it('AI-15: the daily prompt reads the research queue (frameworks live there, so edits apply without re-copying) and posts asset_analyses', () => {
    const p = buildPrompt('DAILY_ASSET_RESEARCH', vars)
    expect(p).toContain('GET http://localhost:3210/api/ai/research-queue')
    expect(p).toContain('frameworks.STOCK / frameworks.ETF / frameworks.FUND')
    expect(p).toContain('follow_up_results')
    expect(p).toContain('"type": "DAILY_ASSET_RESEARCH"')
    expect(p).not.toContain('<วาง_TOKEN_ที่นี่>')
  })

  it('AI-15: the schema example of the daily prompt is itself a valid report', () => {
    // fill the placeholders a real run replaces ("A | B" enum lists, YYYY-MM-DD dates)
    const filled = dailySchemaExample()
      .replace(/"([A-Z_]+)( \| [A-Z_]+)+"/g, '"$1"')
      .replace(/YYYY-MM-DD/g, '2026-12-08')
    const example = JSON.parse(filled) as Record<string, unknown>
    const r = parseAiReport({ ...example, report_id: 'x' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.data.asset_analyses?.map((a) => a.depth)).toEqual(['FULL', 'FULL', 'NEWS'])
  })

  it('AI-15: weekly / monthly prompts ask for the level-by-level allocation review; every prompt explains follow-ups', () => {
    for (const type of ['WEEKLY_PORTFOLIO_REVIEW', 'MONTHLY_STRATEGY_REVIEW'] as const) {
      const p = buildPrompt(type, vars)
      expect(p).toContain('snapshot.allocation_framework')
      expect(p).toContain('allocation_review')
    }
    expect(buildPrompt('TAX_FUND_SWITCH_REVIEW', vars)).toContain('snapshot.follow_ups')
    expect(cronExample('http://x')).toContain('DAILY_ASSET_RESEARCH')
  })
})

import { describe, expect, it } from 'vitest'
import { parseAiReport } from '@/domain/ai-report'
import { readableBlocks } from '@/domain/ai-text'
import { AI_REPORT_TYPES } from '@/domain/enums'
import { parseStockIdeas } from '@/domain/stock-ideas'
import { WRITING_RULES, buildPrompt, cronExample, dailySchemaExample, ideasSchemaExample, questionsSchemaExample, schemaExample } from '../prompts'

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

  it('IDEA-06: the stock-ideas prompt reads the ideas context, asks for ideas (not orders) and its example is a valid report', () => {
    const p = buildPrompt('STOCK_IDEAS', vars)
    expect(p).toContain('GET http://localhost:3210/api/ai/ideas-context')
    expect(p).toContain('GET http://localhost:3210/api/ai/snapshot')
    expect(p).toContain('exclude')
    expect(p).toContain('ไม่ใช่คำสั่งซื้อ')
    expect(p).toContain('"type": "STOCK_IDEAS"')
    expect(p).toContain('2026-W50-ideas')
    expect(cronExample('http://x')).toContain('claude-research.sh STOCK_IDEAS')
    // the daily run can cite the same lens facts
    expect(buildPrompt('DAILY_ASSET_RESEARCH', vars)).toContain('/api/ai/ideas-context')

    const filled = ideasSchemaExample()
      .replace(/"([A-Z_]+)( \| [A-Z_]+)+"/g, '"$1"')
      .replace(/YYYY-MM-DD/g, '2026-12-12')
    const example = JSON.parse(filled) as Record<string, unknown>
    const r = parseAiReport({ ...example, report_id: '2026-W50-ideas' })
    expect(r.ok).toBe(true)
    const { ideas, ignored } = parseStockIdeas(example)
    expect(ignored).toEqual([])
    expect(ideas).toHaveLength(1)
    expect(ideas[0]).toMatchObject({ symbol: 'XXXX', market: 'US', lenses: ['GROWTH', 'MOMENTUM'], conviction: 3, price: 123.45 })
    expect(ideas[0]!.why).toContain('\n- ')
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

  it('AI-07: every prompt tells Claude to write long text as short "- " points, never one long paragraph', () => {
    for (const type of AI_REPORT_TYPES) {
      const p = buildPrompt(type, vars)
      for (const rule of WRITING_RULES) expect(p).toContain(rule)
    }
  })

  it('AI-07: the example texts in the schema follow the writing rules — the app shows them as a list with a bold lead', () => {
    const daily = JSON.parse(dailySchemaExample()) as { asset_analyses: { rationale?: string; thesis_check?: string }[] }
    const weekly = JSON.parse(schemaExample('WEEKLY_PORTFOLIO_REVIEW')) as {
      market_context: string
      portfolio_findings: { finding: string }[]
      recommendations: { rationale: string; risks: string }[]
    }
    const texts = [
      daily.asset_analyses[0]!.rationale,
      daily.asset_analyses[0]!.thesis_check,
      weekly.market_context,
      weekly.portfolio_findings[0]!.finding,
      weekly.recommendations[0]!.rationale,
      weekly.recommendations[0]!.risks,
    ]
    for (const text of texts) {
      const blocks = readableBlocks(text)
      expect(blocks).toHaveLength(1)
      const list = blocks[0]!
      expect(list.type).toBe('list')
      if (list.type !== 'list') continue
      expect(list.items.length).toBeGreaterThanOrEqual(2)
      expect(list.items.length).toBeLessThanOrEqual(5)
      for (const item of list.items) expect(item.label).not.toBeNull()
    }
  })
})

describe('Questions left for the AI in the prompts (AI-18)', () => {
  it('AI-18: every run reads the questions the owner left and answers them in question_answers — a question that is not urgent costs no run of its own', () => {
    for (const type of AI_REPORT_TYPES) {
      const p = buildPrompt(type, vars)
      expect(p, type).toContain('GET http://localhost:3210/api/ai/questions')
      expect(p, type).toContain('question_answers')
    }
    expect(buildPrompt('DAILY_ASSET_RESEARCH', { ...vars, onDemand: true })).toContain('ไม่มีคำถามที่ผู้ใช้ฝากไว้')
  })

  it('AI-18: the answers-only prompt starts from the context sent with each question, searches only when needed, and posts a QUESTION_ANSWERS report', () => {
    const p = buildPrompt('QUESTION_ANSWERS', vars)
    expect(p).toContain('เริ่มจาก context')
    expect(p).toContain('read_more')
    expect(p).toContain('ค้นเว็บเฉพาะเมื่อ')
    expect(p).toContain('type = "QUESTION_ANSWERS"')
    expect(p).toContain('POST JSON ไปที่ http://localhost:3210/api/ai/reports')
    expect(p).not.toContain('asset_analyses: [')
    const example = JSON.parse(questionsSchemaExample().replace(/YYYY-MM-DD/g, '2026-12-09')) as Record<string, unknown>
    const r = parseAiReport(example)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.data.question_answers).toHaveLength(1)
  })
})

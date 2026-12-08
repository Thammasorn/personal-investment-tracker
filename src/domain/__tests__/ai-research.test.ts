import { describe, expect, it } from 'vitest'
import {
  DEFAULT_FRAMEWORKS,
  analysisToRecommendation,
  assetAnalysisSchema,
  frameworkText,
  isActionChange,
  parseAllocationReview,
  pickResearchQueue,
  researchKindOf,
  resolveResearchSettings,
  rotationToFollowUp,
  rotationToRecommendation,
  type AssetAnalysisInput,
  type RotationItem,
} from '../ai-research'
import { buildReportMarkdown, collectSources, parseAiReport } from '../ai-report'

const analysis = (over: Record<string, unknown> = {}): AssetAnalysisInput =>
  assetAnalysisSchema.parse({ symbol: 'NVDA', market: 'US', action: 'hold', headline: 'ถือต่อ', ...over })

describe('asset_analyses schema (AI-15)', () => {
  it('AI-02/AI-15: accepts aliases and spelled-out enums; drops unknown descriptive labels instead of rejecting', () => {
    const a = assetAnalysisSchema.parse({
      symbol: 'NVDA',
      kind: 'equity',
      depth: 'deep',
      action: 'Take profit',
      conviction: '4',
      headline: 'แพงไปแล้ว',
      pct: '25%',
      top_down: {
        stage: 'growth',
        flow: 'in',
        position: 'leader',
        valuation_vs_peers: 'overvalued',
        metrics: { pe: '45.2', fwd_pe: null, weird: 'n/a' },
        peers: [{ symbol: 'AMD', pe: 120 }],
      },
      risks: [{ type: 'something-new', level: 'med', text: 'ข่าวลบ' }],
      news: [{ date: 'yesterday', title: 'งบดี', impact: 'positive', url: 'https://x.example/n' }],
      risk_level: 'banana',
    })
    expect(a.kind).toBe('STOCK')
    expect(a.depth).toBe('FULL')
    expect(a.action).toBe('TRIM')
    expect(a.conviction).toBe(4)
    expect(a.pct).toBe(25)
    expect(a.top_down).toMatchObject({ stage: 'GROWTH', flow: 'INFLOW', position: 'LEADER', valuation_vs_peers: 'EXPENSIVE' })
    expect(a.top_down?.metrics).toMatchObject({ pe: 45.2 })
    expect(a.top_down?.metrics?.weird).toBeUndefined()
    expect(a.risks?.[0]).toMatchObject({ type: undefined, level: 'MEDIUM', text: 'ข่าวลบ' })
    expect(a.news?.[0]).toMatchObject({ date: undefined, impact: 'POS' })
    expect(a.risk_level).toBeUndefined()
  })

  it('AI-02: action and headline are required — the app acts on them', () => {
    expect(assetAnalysisSchema.safeParse({ symbol: 'X', headline: 'h' }).success).toBe(false)
    expect(assetAnalysisSchema.safeParse({ symbol: 'X', action: 'maybe', headline: 'h' }).success).toBe(false)
    expect(assetAnalysisSchema.safeParse({ symbol: 'X', action: 'HOLD' }).success).toBe(false)
  })

  it('AI-02/AI-15: a full DAILY_ASSET_RESEARCH report parses with follow-ups and results; sources include news links', () => {
    const r = parseAiReport({
      report_id: '2026-12-08-daily-assets',
      type: 'daily_asset_research',
      summary: ['วันนี้เงียบ'],
      asset_analyses: [{ symbol: 'NVDA', action: 'HOLD', headline: 'h', news: [{ title: 't', url: 'https://n.example/1' }], sources: ['https://s.example'] }],
      follow_ups: [{ key: 'nvda-q4', symbol: 'NVDA', due_date: '2027-01-15', task: 'เช็คงบ Q4', check_depth: 'full' }],
      follow_up_results: [{ id: 'nvda-q3', status: 'completed', result: 'ดีกว่าคาด' }],
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.follow_ups?.[0]?.check_depth).toBe('FULL')
    expect(r.data.follow_up_results?.[0]?.status).toBe('DONE')
    expect(collectSources(r.data)).toEqual(['https://s.example', 'https://n.example/1'])
  })
})

describe('research settings (AI-07 / AI-15)', () => {
  it('AI-07: defaults fill missing values; ranges are clamped; blank frameworks fall back to the default text', () => {
    const s = resolveResearchSettings({ fullRefreshDays: 500, maxFullPerRun: -3, frameworks: { STOCK: '   ', FUND: 'ดูค่าธรรมเนียมก่อน' }, perInstrument: { a: ' x ', b: '' } })
    expect(s).toMatchObject({ enabled: true, fullRefreshDays: 60, maxFullPerRun: 0, includeWatchlist: true, perInstrument: { a: 'x' } })
    expect(frameworkText(s, 'STOCK')).toBe(DEFAULT_FRAMEWORKS.STOCK)
    expect(frameworkText(s, 'FUND')).toBe('ดูค่าธรรมเนียมก่อน')
    expect(DEFAULT_FRAMEWORKS.STOCK).toMatch(/leader|laggard/i)
    expect(DEFAULT_FRAMEWORKS.PORTFOLIO).toMatch(/look-through/)
  })
})

describe('research queue (AI-15)', () => {
  it('AI-15: research kinds — stocks, ETFs and Thai funds are researched; cash-like assets are not', () => {
    expect(researchKindOf('EQUITY', 'US')).toBe('STOCK')
    expect(researchKindOf('ETF', 'SET')).toBe('ETF')
    expect(researchKindOf('FUND_EQUITY', 'TH_FUND')).toBe('FUND')
    expect(researchKindOf('FUND_FIXED_INCOME', 'TH_FUND')).toBe('FUND')
    expect(researchKindOf('MONEY_MARKET', 'TH_FUND')).toBeNull()
    expect(researchKindOf('CASH', 'CASH')).toBeNull()
  })

  it('AI-15: FULL for due follow-ups, never-analysed, then the oldest stale ones — capped at maxFullPerRun; others NEWS', () => {
    const today = '2026-12-08'
    const q = pickResearchQueue(
      [
        { key: 'fresh', lastFullDate: '2026-12-05', forceFull: false, weightPct: 30 },
        { key: 'old', lastFullDate: '2026-11-20', forceFull: false, weightPct: 5 },
        { key: 'older', lastFullDate: '2026-11-01', forceFull: false, weightPct: 1 },
        { key: 'never', lastFullDate: null, forceFull: false, weightPct: 2 },
        { key: 'followup', lastFullDate: '2026-12-07', forceFull: true, weightPct: 1 },
      ],
      today,
      { fullRefreshDays: 7, maxFullPerRun: 3 },
    )
    expect(Object.fromEntries(q)).toEqual({ fresh: 'NEWS', old: 'NEWS', older: 'FULL', never: 'FULL', followup: 'FULL' })
  })

  it('AI-15: forced FULL checks are never dropped even when they exceed the cap', () => {
    const q = pickResearchQueue(
      [
        { key: 'a', lastFullDate: null, forceFull: true, weightPct: 1 },
        { key: 'b', lastFullDate: null, forceFull: true, weightPct: 1 },
        { key: 'c', lastFullDate: null, forceFull: false, weightPct: 9 },
      ],
      '2026-12-08',
      { fullRefreshDays: 7, maxFullPerRun: 1 },
    )
    expect(Object.fromEntries(q)).toEqual({ a: 'FULL', b: 'FULL', c: 'NEWS' })
  })
})

describe('action changes → recommendations (AI-05 / AI-15)', () => {
  it('AI-15: only a change into something to do raises an item; repeating the same advice does not', () => {
    expect(isActionChange('HOLD', 'TRIM')).toBe(true)
    expect(isActionChange(null, 'SELL')).toBe(true)
    expect(isActionChange('TRIM', 'TRIM')).toBe(false)
    expect(isActionChange('TRIM', 'HOLD')).toBe(false)
    expect(isActionChange(null, 'WATCH')).toBe(false)
  })

  it('AI-05: TRIM / SELL / ADD / SWITCH map to draftable recommendation kinds', () => {
    expect(analysisToRecommendation(analysis({ action: 'TRIM', pct: 20, conviction: 4 }), 'HOLD')).toMatchObject({
      kind: 'TRIM',
      target: { symbol: 'NVDA', pct: 20 },
      confidence: 0.8,
    })
    expect(analysisToRecommendation(analysis({ action: 'SELL' }), 'HOLD')?.target).toMatchObject({ pct: 100 })
    expect(analysisToRecommendation(analysis({ action: 'BUY', amount_thb: 20000 }), null)).toMatchObject({ kind: 'ADD', target: { amount_thb: 20000 } })
    expect(analysisToRecommendation(analysis({ symbol: 'K-A', action: 'SWITCH', switch_to: 'K-B' }), 'HOLD')).toMatchObject({ kind: 'SWITCH_FUND', target: { from: 'K-A', to: 'K-B' } })
    expect(analysisToRecommendation(analysis({ action: 'SWITCH' }), 'HOLD')?.kind).toBe('REVIEW_THESIS')
    expect(analysisToRecommendation(analysis({ action: 'HOLD' }), 'TRIM')).toBeNull()
    expect(analysisToRecommendation(analysis({ action: 'TRIM' }), 'HOLD')?.rationale).toContain('เปลี่ยนจาก "ถือต่อ" เป็น "ลดน้ำหนัก"')
  })
})

describe('allocation review (AI-15)', () => {
  const rot = (over: Partial<RotationItem>): RotationItem => ({ reason: 'กระจุกตัว', ...over }) as RotationItem

  it('AI-15: a NOW rotation with both ends becomes a two-leg REBALANCE; without a destination a TRIM', () => {
    expect(rotationToRecommendation(rot({ from: { symbol: 'NVDA' }, to: { symbol: 'VOO' }, amount_thb: 50000 }))).toMatchObject({
      kind: 'REBALANCE',
      target: { trades: [{ symbol: 'NVDA', side: 'SELL', amount_thb: 50000 }, { symbol: 'VOO', side: 'BUY', amount_thb: 50000 }] },
    })
    expect(rotationToRecommendation(rot({ from: { symbol: 'NVDA' }, to: { category: 'ตราสารหนี้ระยะสั้น' }, pct: 30 }))).toMatchObject({ kind: 'TRIM', target: { symbol: 'NVDA', pct: 30 } })
    expect(rotationToRecommendation(rot({}))).toBeNull()
  })

  it('AI-15: a PREPARE rotation becomes a follow-up with the trigger, due in a week by default', () => {
    const f = rotationToFollowUp(rot({ from: { symbol: 'NVDA' }, to: { symbol: 'VOO' }, trigger: 'NVDA เกิน 20% ของพอร์ต' }), '2026-12-08')
    expect(f).toMatchObject({ key: 'rotation:NVDA:VOO', symbol: 'NVDA', due_date: '2026-12-15', check_depth: 'NEWS' })
    expect(f.task).toContain('NVDA เกิน 20% ของพอร์ต')
  })

  it('AI-15: parseAllocationReview reads a stored block and ignores empty ones; the note page lists levels and the plan', () => {
    expect(parseAllocationReview({})).toBeNull()
    expect(parseAllocationReview(null)).toBeNull()
    const review = parseAllocationReview({
      levels: [{ level: 'total', verdict: 'yellow', headline: 'เทคเยอะไป', concentrations: [{ key: 'NVDA', weight_pct: 18, verdict: 'high' }] }],
      rotation_plan: [{ from: { symbol: 'NVDA' }, to: { symbol: 'VOO' }, reason: 'ลดความเสี่ยง', priority: 'later', trigger: 'เกิน 20%' }],
    })
    expect(review?.levels?.[0]).toMatchObject({ level: 'TOTAL', verdict: 'YELLOW' })
    expect(review?.rotation_plan?.[0]?.priority).toBe('PREPARE')
    const parsed = parseAiReport({ report_id: 'w', type: 'WEEKLY_PORTFOLIO_REVIEW', summary: ['s'], allocation_review: review })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const md = buildReportMarkdown(parsed.data, { reportHref: '/ai/x' })
    expect(md).toContain('## ภาพรวมพอร์ตทีละชั้น')
    expect(md).toContain('**NVDA → VOO**')
    expect(md).toContain('เตรียมไว้ (เมื่อ เกิน 20%)')
  })
})

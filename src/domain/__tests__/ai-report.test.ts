import { describe, expect, it } from 'vitest'
import {
  DEFAULT_AI_SCHEDULE,
  actionKindFor,
  actionableCount,
  buildReportMarkdown,
  collectSources,
  effectivePeriodDays,
  normaliseConfidence,
  parseAiReport,
  parseUpcomingEvents,
  portfolioRefs,
  primarySymbol,
  recActionFor,
  recBody,
  recSymbols,
  recTitle,
  resolveSchedule,
  safeSources,
  scrubText,
  severityFor,
  staleDays,
  unitsFor,
  upcomingEventTitle,
  type AiReportInput,
} from '../ai-report'

const valid = {
  report_id: '2026-W49-weekly',
  type: 'weekly_portfolio_review',
  period: { start: '2026-11-30', end: '2026-12-06' },
  summary: ['a', 'b', 'c'],
  recommendations: [
    { kind: 'switch_fund', severity: 'high', target: { from: 'A', to: 'B', amount_thb: '20,000' }, rationale: 'r', risks: 'x', confidence: 0.6, sources: ['https://a.example', 'ftp://bad'] },
    { kind: 'HOLD', target: { symbol: 'KO' } },
  ],
}

describe('parseAiReport (AI-02 §11 schema)', () => {
  it('AI-02: accepts a valid report and normalises case, severities and numeric strings', () => {
    const r = parseAiReport(valid)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.type).toBe('WEEKLY_PORTFOLIO_REVIEW')
    expect(r.data.recommendations![0]!.kind).toBe('SWITCH_FUND')
    expect(r.data.recommendations![0]!.severity).toBe('CRITICAL')
    expect(r.data.recommendations![0]!.target!.amount_thb).toBe(20000)
  })

  it('AI-02: reports report_id / type / summary as missing', () => {
    const r = parseAiReport({ summary: [] })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.missing).toEqual(['report_id', 'type'])
    expect(r.issues.length).toBeGreaterThan(0)
    const empty = parseAiReport({ report_id: 'x', type: 'AD_HOC', summary: ['', ' '] })
    expect(empty.ok).toBe(false)
    expect(parseAiReport(null).ok).toBe(false)
  })

  it('AI-03: rejects unknown report types and recommendation kinds; accepts a summary string', () => {
    expect(parseAiReport({ ...valid, type: 'DAILY' }).ok).toBe(false)
    expect(parseAiReport({ ...valid, recommendations: [{ kind: 'SELL' }] }).ok).toBe(false)
    const s = parseAiReport({ report_id: 'x', type: 'AD_HOC', summary: 'one\ntwo' })
    expect(s.ok && s.data.summary).toEqual(['one', 'two'])
  })

  it('AI-12: keeps body_markdown and unknown fields', () => {
    const r = parseAiReport({ ...valid, body_markdown: '# x', extra: 1 })
    expect(r.ok && r.data.body_markdown).toBe('# x')
    expect(r.ok && (r.data as Record<string, unknown>).extra).toBe(1)
  })
})

describe('recommendation mapping (AI-05, TAX-06)', () => {
  const rec = parseAiReport(valid)
  const recs = rec.ok ? rec.data.recommendations! : []

  it('AI-05: maps kinds, severities, symbols and confidence', () => {
    expect(actionKindFor('SWITCH_FUND')).toBe('SWITCH_FUND')
    expect(actionKindFor('TRIM')).toBe('AI_RECOMMENDATION')
    expect(severityFor({ kind: 'HOLD' })).toBe('INFO')
    expect(severityFor({ kind: 'TRIM' })).toBe('NORMAL')
    expect(severityFor({ kind: 'TRIM', severity: 'CRITICAL' })).toBe('CRITICAL')
    expect(actionableCount(recs)).toBe(1)
    expect(actionableCount(undefined)).toBe(0)
    expect(recSymbols(recs[0]!)).toEqual(['A', 'B'])
    expect(recSymbols({})).toEqual([])
    expect(primarySymbol(recs[0]!)).toBe('A')
    expect(primarySymbol({ target: { trades: [{ symbol: 'Z' }] } })).toBe('Z')
    expect(normaliseConfidence(0.6)).toBe(0.6)
    expect(normaliseConfidence(72)).toBe(0.72)
    expect(normaliseConfidence(null)).toBeNull()
    expect(safeSources(['https://a', 'javascript:x', 'https://a', ' http://b '])).toEqual(['https://a', 'http://b'])
  })

  it('AI-05: writes Thai titles for every kind', () => {
    expect(recTitle(recs[0]!)).toBe('AI แนะนำ: พิจารณาสับเปลี่ยน A → B')
    expect(recTitle({ kind: 'REBALANCE' }, { portfolio: 'พอร์ต US' })).toContain('พอร์ต US')
    expect(recTitle({ kind: 'REBALANCE' })).toContain('พอร์ต')
    expect(recTitle({ kind: 'TRIM', target: { symbol: 'NVDA' } })).toContain('ลดน้ำหนัก NVDA')
    expect(recTitle({ kind: 'ADD', target: { symbol: 'VOO' } })).toContain('ซื้อเพิ่ม VOO')
    expect(recTitle({ kind: 'HOLD' })).toContain('ตามแผน')
    expect(recTitle({ kind: 'REVIEW_THESIS', target: { symbol: 'TSLA' } })).toContain('TSLA')
    expect(recTitle({ kind: 'MOVE_BUCKET_TO_SAFE' }, { bucket: 'ภาษี' })).toContain('"ภาษี"')
  })

  it('TAX-06: a switch body carries the cautions and warns when the fund types differ', () => {
    const body = recBody(recs[0]!, { sameFundType: false })
    expect(body).toContain('ประเภทเดียวกัน')
    expect(body).toContain('⚠️')
    expect(body).toContain('20,000 บาท')
    expect(body).toContain('60%')
    expect(body).toContain('กด "รับ"')
    expect(recBody(recs[1]!)).toContain('ผู้ตัดสินใจเอง')
    expect(recBody({ kind: 'MOVE_BUCKET_TO_SAFE' })).toContain('ราคาตก')
  })
})

describe('buildReportMarkdown (NOTE-08)', () => {
  it('NOTE-08: renders summary, findings, recommendations, full text, sources and a link back', () => {
    const r = parseAiReport({
      ...valid,
      market_context: 'ตลาดลง',
      body_markdown: '## เต็ม\n\nข้อความ',
      portfolio_findings: [{ portfolio_ref: 'us-stock-1', status: 'RED', finding: 'drift\nสูง' }, { finding: 'ไม่มี ref' }],
      holding_findings: [{ symbol: 'TSLA', signal: 'REVIEW_THESIS', finding: 'f', sources: ['https://t.example'] }, { symbol: 'KO', finding: 'ok' }],
      disclaimer: 'ข้อมูลประกอบ',
    })
    expect(r.ok).toBe(true)
    const data = (r as { data: AiReportInput }).data
    const md = buildReportMarkdown(data, { reportHref: '/ai/1', portfolioLabel: (ref) => (ref === 'us-stock-1' ? 'หุ้น US' : null) })
    expect(md).toContain('## สรุป\n- a')
    expect(md).toContain('## ภาพรวมตลาด')
    expect(md).toContain('**หุ้น US** 🔴 ต้องตัดสินใจ — drift สูง')
    expect(md).toContain('**พอร์ต**')
    expect(md).toContain('**TSLA** (REVIEW_THESIS) — f [1](https://t.example)')
    expect(md).toContain('### 1. AI แนะนำ: พิจารณาสับเปลี่ยน A → B')
    expect(md).toContain('## บทวิเคราะห์ฉบับเต็ม\n## เต็ม')
    expect(md).toContain('## แหล่งอ้างอิง\n- https://t.example\n- https://a.example')
    expect(md).toContain('[ดูรายงานต้นฉบับในแอป](/ai/1)')
    expect(md).not.toContain('ftp://')
    expect(collectSources(data)).toEqual(['https://t.example', 'https://a.example'])
    const minimal = buildReportMarkdown({ report_id: 'x', type: 'AD_HOC', summary: ['s'] } as AiReportInput, { reportHref: '/ai/2', recTitles: [] })
    expect(minimal).toContain('ไม่ใช่คำแนะนำการลงทุน')
  })
})

describe('anonymisation (AI-01)', () => {
  it('AI-01: scrubs e-mails, account numbers and personal names', () => {
    expect(scrubText('ติดต่อ a.b@x.co บัญชี 123-4-56789-0 ของ Somchai Jaidee', ['Somchai Jaidee', 'Somchai', 'x'])).toBe(
      'ติดต่อ [email] บัญชี [number] ของ [name]',
    )
    expect(scrubText('RMF 2025 ปี 3 กอง')).toBe('RMF 2025 ปี 3 กอง')
    expect(scrubText(null)).toBeNull()
  })

  it('AI-01: gives stable portfolio refs per type', () => {
    const refs = portfolioRefs([
      { id: 'a', type: 'US_STOCK' },
      { id: 'b', type: 'TAX_FUND' },
      { id: 'c', type: 'US_STOCK' },
    ])
    expect([...refs.values()]).toEqual(['us-stock-1', 'tax-fund-1', 'us-stock-2'])
  })
})

describe('schedule (AI-07, AI-10)', () => {
  it('AI-07: merges the stored schedule over the defaults', () => {
    const s = resolveSchedule({ WEEKLY_PORTFOLIO_REVIEW: { enabled: false }, SINKING_FUND_PLAN: { enabled: true, everyDays: 14 }, AD_HOC: { enabled: true, everyDays: 3 } })
    expect(s.WEEKLY_PORTFOLIO_REVIEW).toEqual({ enabled: false, everyDays: 7 })
    expect(s.SINKING_FUND_PLAN).toEqual({ enabled: true, everyDays: 14 })
    expect(s.AD_HOC.enabled).toBe(false)
    expect(resolveSchedule(null)).toEqual(DEFAULT_AI_SCHEDULE)
  })

  it('AI-10: the tax review is weekly in Oct–Dec', () => {
    expect(effectivePeriodDays('TAX_FUND_SWITCH_REVIEW', 31, '2026-11-02')).toBe(7)
    expect(effectivePeriodDays('TAX_FUND_SWITCH_REVIEW', 31, '2026-06-02')).toBe(31)
    expect(effectivePeriodDays('WEEKLY_PORTFOLIO_REVIEW', 7, '2026-11-02')).toBe(7)
  })

  it('AI-10: a report is stale after its period plus 2 grace days', () => {
    const entry = { enabled: true, everyDays: 7 }
    const base = { type: 'WEEKLY_PORTFOLIO_REVIEW' as const, entry, since: null, today: '2026-06-20' }
    expect(staleDays({ ...base, last: '2026-06-11' })).toBeNull() // 9 days = 7 + 2
    expect(staleDays({ ...base, last: '2026-06-10' })).toBe(3)
    expect(staleDays({ ...base, last: null, since: '2026-06-01' })).toBe(12)
    expect(staleDays({ ...base, last: null })).toBeNull()
    expect(staleDays({ ...base, entry: { enabled: false, everyDays: 7 }, last: '2026-01-01' })).toBeNull()
    expect(staleDays({ ...base, type: 'AD_HOC', last: '2026-01-01' })).toBeNull()
  })
})

describe('unitsFor (AI-05 drafts)', () => {
  it('AI-05: whole shares on SET/MAI, 4 decimals elsewhere, never above the amount', () => {
    expect(unitsFor(10000, 33, 'SET').toNumber()).toBe(303)
    expect(unitsFor(10000, 33, 'MAI').toNumber()).toBe(303)
    expect(unitsFor(10000, 12.3456, 'TH_FUND').toNumber()).toBe(810.0051)
    expect(unitsFor(1000, 0, 'US').toNumber()).toBe(0)
    expect(unitsFor(-5, 10, 'US').toNumber()).toBe(0)
  })
})

describe('upcoming_events (DASH-05 market calendar)', () => {
  const events = [
    { kind: 'macro', date: '2026-12-11', time: '20:30', title: 'CPI สหรัฐ', country: 'US', importance: 'critical', note: 'กระทบหุ้นเทค', sources: ['https://bls.example', 'ftp://bad'] },
    { kind: 'EARNINGS', date: '2026-12-09', symbol: 'TSLA', importance: 'MEDIUM' },
  ]

  it('DASH-05: a report accepts macro and earnings events and normalises case and importance', () => {
    const r = parseAiReport({ ...valid, upcoming_events: events })
    expect(r.ok).toBe(true)
    const data = (r as { data: AiReportInput }).data
    expect(data.upcoming_events).toMatchObject([
      { kind: 'MACRO', date: '2026-12-11', time: '20:30', importance: 'HIGH' },
      { kind: 'EARNINGS', symbol: 'TSLA', importance: 'MEDIUM' },
    ])
  })

  it('DASH-05: rejects a bad date or time, an unknown kind, and an event with neither title nor symbol', () => {
    for (const bad of [
      { kind: 'MACRO', date: '11/12/2026', title: 'x' },
      { kind: 'MACRO', date: '2026-12-11', time: '8.30pm', title: 'x' },
      { kind: 'IPO', date: '2026-12-11', title: 'x' },
      { kind: 'MACRO', date: '2026-12-11' },
    ]) {
      const r = parseAiReport({ ...valid, upcoming_events: [bad] })
      expect(r.ok, JSON.stringify(bad)).toBe(false)
    }
  })

  it('DASH-05: reading a stored payload skips invalid rows one by one', () => {
    expect(parseUpcomingEvents(undefined)).toEqual([])
    expect(parseUpcomingEvents({ kind: 'MACRO' })).toEqual([])
    const out = parseUpcomingEvents([...events, { kind: 'MACRO', date: 'soon', title: 'x' }, null])
    expect(out.map((e) => upcomingEventTitle(e))).toEqual(['CPI สหรัฐ', 'TSLA ประกาศงบ'])
  })

  it('NOTE-08: the note page lists the events by date with their sources', () => {
    const r = parseAiReport({ ...valid, upcoming_events: events })
    const data = (r as { data: AiReportInput }).data
    const md = buildReportMarkdown(data, { reportHref: '/ai/1' })
    expect(md).toContain('## เหตุการณ์ที่ต้องจับตา\n- **2026-12-09** TSLA ประกาศงบ\n- **2026-12-11 20:30** CPI สหรัฐ (US) — กระทบหุ้นเทค')
    expect(collectSources(data)).toContain('https://bls.example')
    expect(collectSources(data)).not.toContain('ftp://bad')
  })
})

describe('recActionFor (WATCH-03 / TAX-06 AI view of a flagged holding)', () => {
  it('WATCH-03: a two-leg REBALANCE is TRIM on the sell leg and ADD on the buy leg', () => {
    const rec = { kind: 'REBALANCE', target: { trades: [{ symbol: 'MSFT', side: 'SELL', amount_thb: 5000 }, { symbol: 'tsm', side: 'BUY' }] } }
    expect(recActionFor(rec, 'MSFT')).toEqual({ action: 'TRIM', counterpart: 'tsm' })
    expect(recActionFor(rec, 'TSM')).toEqual({ action: 'ADD', counterpart: 'MSFT' })
    expect(recActionFor(rec, 'CRWD')).toBeNull()
  })

  it('WATCH-03: TRIM of 100 % is SELL; HOLD / ADD / REVIEW_THESIS need the holding as subject', () => {
    expect(recActionFor({ kind: 'TRIM', target: { symbol: 'CRWD', pct: 100 } }, 'crwd')).toEqual({ action: 'SELL', counterpart: null })
    expect(recActionFor({ kind: 'TRIM', target: { symbol: 'CRWD', pct: 30 } }, 'CRWD')?.action).toBe('TRIM')
    expect(recActionFor({ kind: 'HOLD', target: {} }, 'KO')).toBeNull()
    expect(recActionFor({ kind: 'HOLD', target: {} }, 'KO', true)?.action).toBe('HOLD')
    expect(recActionFor({ kind: 'REVIEW_THESIS', target: { symbol: 'KO' } }, 'KO')?.action).toBe('REVIEW')
  })

  it('TAX-06: SWITCH_FUND is SWITCH on the fund it leaves and BUY on the one it enters', () => {
    const rec = { kind: 'SWITCH_FUND', target: { from: 'K-USA-RMF', to: 'SCBRMS&P500' } }
    expect(recActionFor(rec, 'K-USA-RMF')).toEqual({ action: 'SWITCH', counterpart: 'SCBRMS&P500' })
    expect(recActionFor(rec, 'SCBRMS&P500')).toEqual({ action: 'BUY', counterpart: 'K-USA-RMF' })
    expect(recActionFor({ kind: 'MOVE_BUCKET_TO_SAFE', target: { symbol: 'X' } }, 'X')).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import type { MonthlyReviewData, WeeklyReviewData } from '../data'
import { monthlyPeriod, weeklyPeriod } from '../periods'
import { monthlyMarkdown, reviewTitle, weeklyMarkdown } from '../summary'

const result = {
  from: '2026-11-29',
  to: '2026-12-06',
  valueThb: 1_000_000,
  pnlThb: 12_345,
  pct: 1.25,
  portfolios: [{ id: 'p1', name: 'หุ้นไทย', type: 'TH_STOCK' as const, valueThb: 1_000_000, pnlThb: 12_345, pct: 1.25 }],
}

const base = { timing: 'DUE' as const, session: null, today: '2026-12-06', priceAsOf: '2026-12-04' }

describe('NOTE-14: review summary markdown', () => {
  it('REV-01: weekly summary lists the result, decisions, open items, AI bullets and the note', () => {
    const data: WeeklyReviewData = {
      ...base,
      period: weeklyPeriod('2026-12-06'),
      result,
      inbox: [
        { id: 'a', status: 'OPEN' } as WeeklyReviewData['inbox'][number],
        { id: 'b', status: 'OPEN' } as WeeklyReviewData['inbox'][number],
      ],
      openCount: 2,
      ai: { id: 'r', type: 'WEEKLY_PORTFOLIO_REVIEW', periodEnd: null, receivedAt: '', summary: ['ตลาดผันผวน'], notePageId: null },
    }
    const md = weeklyMarkdown(data, { step: 4, note: 'ไม่ขายตามอารมณ์', decided: [{ id: 'a', title: 'Rebalance', decision: 'ACCEPT' }] })
    expect(md).toContain('## ผลสัปดาห์นี้')
    expect(md).toContain('+1.25%')
    expect(md).toContain('รับ: Rebalance')
    expect(md).toContain('ยังค้างอยู่ 1 รายการ')
    expect(md).toContain('- ตลาดผันผวน')
    expect(md).toContain('ไม่ขายตามอารมณ์')
    expect(reviewTitle(data.period)).toContain('ทบทวนประจำสัปดาห์')

    const empty = weeklyMarkdown({ ...data, result: null, ai: null, inbox: [] }, { step: 0 })
    expect(empty).toContain('ยังไม่มีข้อมูลมูลค่าพอร์ต')
    expect(empty).toContain('ยังไม่มีรายงาน AI')
    expect(empty).toContain('_ไม่ได้เขียนบันทึก_')
  })

  it('REV-02: monthly summary covers goals, drift, hygiene decisions, tax, buckets and IPS', () => {
    const data: MonthlyReviewData = {
      ...base,
      period: monthlyPeriod('2026-12-06'),
      result,
      resultMonth: '2026-11',
      goals: [
        { id: 'g', name: 'เกษียณ', icon: null, targetAmount: 10_000_000, targetDate: '2046-01-01', currentValueThb: 2_000_000, progressPct: 20, projectedPct: 95, verdict: 'AT_RISK', extraMonthlyNeeded: 3000 },
      ],
      drift: [
        { portfolioId: 'p', portfolioName: 'US', hasTargets: true, bandPct: 5, outOfBand: true, maxAbsDriftPct: 7, worst: { label: 'VOO', driftPct: 7 }, needsTrades: true, totalSellThb: 1000, totalBuyThb: 1000 },
        { portfolioId: 'q', portfolioName: 'TH', hasTargets: true, bandPct: 5, outOfBand: false, maxAbsDriftPct: 1, worst: null, needsTrades: false, totalSellThb: 0, totalBuyThb: 0 },
      ],
      hygiene: [],
      tooMany: [],
      tax: { taxYear: 2026, hasConfig: true, boughtTotal: 30000, totalRoom: 100000, totalSaving: 20000, savedSoFar: 6000, missingToGoal: 5000, rooms: [] },
      buckets: [
        { id: 'b', name: 'ลดหย่อน', icon: null, targetAmount: 100000, balance: 50000, progressPct: 50, dueDate: '2026-12-20', monthsLeft: 0, onTrack: false, projectedShortfall: 1000, contributionOverdue: false, monthlyContribution: 0, glide: 'NONE' },
      ],
      portfolios: [],
      ai: null,
    }
    const md = monthlyMarkdown(data, {
      step: 6,
      ipsChange: true,
      hygiene: [{ instrumentId: '00000000-0000-4000-8000-000000000001', portfolioId: '00000000-0000-4000-8000-000000000002', symbol: 'DIS', decision: 'TRIM', note: 'เล็กเกินไป' }],
    })
    expect(md).toContain('เกษียณ: 20%')
    expect(md).toContain('เสี่ยงไม่ถึงเป้า')
    expect(md).toContain('ต้องออมเพิ่ม')
    expect(md).toContain('US: หลุดกรอบ')
    expect(md).toContain('TH: อยู่ในกรอบ')
    expect(md).toContain('DIS: ลด / ขายรวม — เล็กเกินไป')
    expect(md).toContain('ปี 2026')
    expect(md).toContain('ยังขาดจากแผน')
    expect(md).toContain('อาจขาด')
    expect(md).toContain('ต้องปรับแนวทางการลงทุน')
    expect(reviewTitle(data.period)).toContain('ทบทวนประจำเดือน')

    const bare = monthlyMarkdown({ ...data, goals: [], drift: [], hygiene: null, tax: { ...data.tax!, hasConfig: false }, buckets: [] }, { step: 0 })
    expect(bare).toContain('ยังไม่มีเป้าหมาย')
    expect(bare).toContain('ยังไม่มีพอร์ตที่ตั้งสัดส่วน')
    expect(bare).toContain('ไม่มีตัวที่ถูกตั้งข้อสังเกต')
    expect(bare).toContain('ยังไม่มีกฎภาษี')
    expect(bare).toContain('ยังไม่ต้องปรับแนวทางการลงทุน')
  })
})

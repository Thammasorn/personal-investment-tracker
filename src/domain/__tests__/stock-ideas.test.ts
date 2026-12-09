import { describe, expect, it } from 'vitest'
import {
  MAX_IDEAS_PER_REPORT,
  ideaKey,
  ideaNoteMarkdown,
  normaliseConviction,
  normaliseSymbol,
  parseStockIdeas,
  resolveIdeaSettings,
} from '../stock-ideas'

describe('IDEA-06 ideas in a STOCK_IDEAS report', () => {
  it('reads ideas item by item and normalises symbol, market, lenses and conviction', () => {
    const { ideas, ignored } = parseStockIdeas({
      ideas: [
        {
          symbol: ' cost ',
          market: 'nasdaq',
          name: 'Costco',
          lenses: ['quality', 'momentum', 'momentum', 'nonsense'],
          headline: 'โตสม่ำเสมอ',
          why: 'สมาชิกต่ออายุสูง',
          risks: 'P/E สูง',
          what_to_check: 'ยอดขายสาขาเดิม',
          entry_note: 'รอย่อ',
          conviction: 0.8,
          price: '912.50',
          sources: ['https://example.com/a', ''],
        },
        { symbol: 'PTT.BK', headline: 'ปันผลสม่ำเสมอ', lenses: ['income'], conviction: 70 },
        { symbol: 'cost', market: 'US', headline: 'ซ้ำ' },
        { symbol: 'NOHEADLINE' },
        'garbage',
      ],
    })
    expect(ideas).toHaveLength(2)
    expect(ideas[0]).toEqual({
      symbol: 'COST',
      market: 'US',
      name: 'Costco',
      lenses: ['QUALITY', 'MOMENTUM'],
      headline: 'โตสม่ำเสมอ',
      why: 'สมาชิกต่ออายุสูง',
      risks: 'P/E สูง',
      whatToCheck: 'ยอดขายสาขาเดิม',
      entryNote: 'รอย่อ',
      conviction: 4,
      price: 912.5,
      sources: ['https://example.com/a'],
    })
    expect(ideas[1]).toMatchObject({ symbol: 'PTT', market: 'SET', lenses: ['DIVIDEND'], conviction: 4, name: null, price: null, sources: [] })
    expect(ignored).toEqual([
      { symbol: 'COST', reason: 'DUPLICATE' },
      { symbol: 'NOHEADLINE', reason: 'INVALID' },
      { symbol: '?', reason: 'INVALID' },
    ])
  })

  it('keeps at most the first few ideas and survives a body without ideas', () => {
    const many = Array.from({ length: MAX_IDEAS_PER_REPORT + 2 }, (_, i) => ({ symbol: `S${i}`, headline: 'x' }))
    const r = parseStockIdeas({ ideas: many })
    expect(r.ideas).toHaveLength(MAX_IDEAS_PER_REPORT)
    expect(r.ignored.map((i) => i.reason)).toEqual(['TOO_MANY', 'TOO_MANY'])
    expect(parseStockIdeas({})).toEqual({ ideas: [], ignored: [] })
    expect(parseStockIdeas(null)).toEqual({ ideas: [], ignored: [] })
    expect(parseStockIdeas({ ideas: 'nope' })).toEqual({ ideas: [], ignored: [] })
  })

  it('symbols and conviction scales', () => {
    expect(normaliseSymbol('$nvda', undefined)).toEqual({ symbol: 'NVDA', market: 'US' })
    expect(normaliseSymbol('xo.bk', 'MAI')).toEqual({ symbol: 'XO', market: 'MAI' })
    expect(normaliseSymbol('BRK-B', 'US')).toEqual({ symbol: 'BRK-B', market: 'US' })
    expect(ideaKey('PTT', 'SET')).toBe('SET:PTT')
    expect(normaliseConviction(3)).toBe(3)
    expect(normaliseConviction(0.5)).toBe(3)
    expect(normaliseConviction(8)).toBe(4)
    expect(normaliseConviction(90)).toBe(5)
    expect(normaliseConviction(0.01)).toBe(1)
    expect(normaliseConviction(0)).toBeNull()
    expect(normaliseConviction(undefined)).toBeNull()
    expect(normaliseConviction(Number.NaN)).toBeNull()
  })
})

describe('IDEA-05 idea settings', () => {
  it('keeps valid styles (max 3), numeric threshold overrides and a trimmed note', () => {
    expect(resolveIdeaSettings(null)).toEqual({ styles: [], thresholds: {}, note: null })
    expect(
      resolveIdeaSettings({
        styles: ['DIVIDEND', 'bogus', 'VALUE', 'DIVIDEND', 'GROWTH', 'MOMENTUM'],
        thresholds: { divYieldPct: 4, valuePeMax: 'x', unknownKey: 1, growthRoePct: -1 },
        note: '  ไม่เอาหุ้นจีน  ',
      }),
    ).toEqual({ styles: ['DIVIDEND', 'VALUE', 'GROWTH'], thresholds: { divYieldPct: 4 }, note: 'ไม่เอาหุ้นจีน' })
    expect(resolveIdeaSettings({ note: '   ' }).note).toBeNull()
  })
})

describe('IDEA-07 idea note', () => {
  it('writes the idea as a note the owner can keep thinking in', () => {
    const md = ideaNoteMarkdown(
      { symbol: 'COST', headline: 'โตสม่ำเสมอ', why: 'เหตุผล', risks: 'แพง', whatToCheck: 'ยอดขาย', entryNote: 'รอย่อ', lenses: ['GROWTH', 'DIVIDEND'], sources: ['https://a'] },
      '2026-06-10',
    )
    expect(md).toContain('ไม่ใช่คำแนะนำการลงทุน')
    expect(md).toContain('## ทำไมถึงน่าสนใจ: COST')
    expect(md).toContain('Growth · ปันผล')
    expect(md).toContain('- https://a')
    expect(md).toContain('## ความเห็นของฉัน')
    const bare = ideaNoteMarkdown({ symbol: 'X', headline: 'h', why: null, risks: null, whatToCheck: null, entryNote: null, lenses: [], sources: [] }, '2026-06-10')
    expect(bare).not.toContain('แหล่งข้อมูล')
    expect(bare).not.toContain('แนวที่เข้าข่าย')
  })
})

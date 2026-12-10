import { describe, expect, it } from 'vitest'
import { recDedupeKey, recNeedsCard, recSubject, ruleTwinOf, shortRationale } from '../subject'

describe('AI recommendation subject (AI-05)', () => {
  it('AI-05: same advice on the same thing shares a key; unresolved advice keeps its own', () => {
    expect(recSubject({ kind: 'SWITCH_FUND', fromSymbol: 'k-tnz', toSymbol: 'B-TOP' })).toBe('switch:K-TNZ>B-TOP')
    expect(recSubject({ kind: 'TRIM', instrumentId: 'i1' })).toBe(recSubject({ kind: 'ADD', instrumentId: 'i1' }))
    expect(recSubject({ kind: 'REVIEW_THESIS', symbol: 'tsla' })).toBe('thesis:sym:TSLA')
    expect(recSubject({ kind: 'REBALANCE', portfolioId: 'p1' })).toBe('rebalance:p1')
    expect(recSubject({ kind: 'REBALANCE', goalId: 'g1' })).toBe('rebalance:goal:g1')
    expect(recSubject({ kind: 'MOVE_BUCKET_TO_SAFE', bucketId: 'b1' })).toBe('bucket:b1')
    expect(recSubject({ kind: 'MOVE_BUCKET_TO_SAFE' })).toBeNull()
    expect(recDedupeKey({ kind: 'SWITCH_FUND' }, 'rec-1')).toBe('ai:rec:rec-1')
    expect(recDedupeKey({ kind: 'TRIM', instrumentId: 'i1' }, 'rec-1')).toBe('ai:rec:trade:i1')
  })

  it('AI-05: HOLD and info-only advice never become a card', () => {
    expect(recNeedsCard('HOLD', 'NORMAL')).toBe(false)
    expect(recNeedsCard('TRIM', 'INFO')).toBe(false)
    expect(recNeedsCard('TRIM', 'NORMAL')).toBe(true)
  })

  it('DASH-03: the rule card that covers the same subject', () => {
    expect(ruleTwinOf({ kind: 'MOVE_BUCKET_TO_SAFE', bucketId: 'b1' })).toEqual({ kinds: ['GLIDE_DOWN', 'BUCKET_PLACEMENT'], field: 'bucketId', value: 'b1' })
    expect(ruleTwinOf({ kind: 'REVIEW_THESIS', instrumentId: 'i1' })?.kinds).toEqual(['THESIS_REVIEW'])
    expect(ruleTwinOf({ kind: 'TRIM', instrumentId: 'i1' })).toBeNull()
  })

  it('shortRationale keeps the first line, without bullets, capped', () => {
    expect(shortRationale('- สรุป: ดี\n- อื่น ๆ')).toBe('สรุป: ดี')
    expect(shortRationale('ก'.repeat(300))!.length).toBe(200)
    expect(shortRationale(null)).toBeNull()
  })
})

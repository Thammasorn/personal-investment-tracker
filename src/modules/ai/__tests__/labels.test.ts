import { describe, expect, it } from 'vitest'
import { humaniseKey, marketLabel, metricText, signalLabel } from '../labels'

describe('report labels (AI-04: no raw codes on screen)', () => {
  it('AI-04: known metric keys read as Thai with units', () => {
    expect(metricText('drift_pct', 2.1, 'th')).toBe('ห่างจากเป้า 2.1%')
    expect(metricText('months_left', 1, 'th')).toBe('เหลือ 1 เดือน')
    expect(metricText('drawdown_pct', -14.2, 'th')).toBe('ลดลงจากจุดสูงสุด -14.2%')
    expect(metricText('fwd_pe', 32.1, 'th')).toBe('P/E ล่วงหน้า 32.1x')
  })

  it('AI-04: unknown keys are humanised, never snake_case', () => {
    expect(metricText('cash_buffer_pct', 3, 'th')).toBe('Cash buffer 3%')
    expect(metricText('foo_bar', 'x', 'th')).toBe('Foo bar x')
    expect(humaniseKey('someKey_name')).toBe('Some key name')
  })

  it('AI-04: signals and markets', () => {
    expect(signalLabel('REVIEW_THESIS', 'th')).toBe('ทบทวนเหตุผลที่ถือ')
    expect(signalLabel('SWITCH', 'th')).toBe('พิจารณาสับเปลี่ยน')
    expect(signalLabel('MOMENTUM_UP', 'th')).toBe('Momentum up')
    expect(marketLabel('TH_FUND', 'th')).toBe('กองทุนไทย')
  })
})

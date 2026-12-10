import { describe, expect, it } from 'vitest'
import { toCeTitle } from '../era'

describe('toCeTitle', () => {
  it('NOTE-14: Buddhist-era years after a Thai month become ค.ศ.', () => {
    expect(toCeTitle('ไอเดียหุ้นประจำสัปดาห์ 9 ธ.ค. 2569')).toBe('ไอเดียหุ้นประจำสัปดาห์ 9 ธ.ค. 2026')
    expect(toCeTitle('รายงานประจำสัปดาห์ 30 พ.ย. – 6 ธ.ค. 2569')).toBe('รายงานประจำสัปดาห์ 30 พ.ย. – 6 ธ.ค. 2026')
    expect(toCeTitle('ทบทวนประจำเดือน พ.ย. 2569')).toBe('ทบทวนประจำเดือน พ.ย. 2026')
    expect(toCeTitle('VOO — สรุปสั้น ณ 8 ธันวาคม พ.ศ. 2569')).toBe('VOO — สรุปสั้น ณ 8 ธันวาคม 2026')
  })

  it('NOTE-14: leaves CE dates, bare numbers and amounts alone (idempotent)', () => {
    expect(toCeTitle('ทบทวนประจำเดือน พ.ย. 2026')).toBe('ทบทวนประจำเดือน พ.ย. 2026')
    expect(toCeTitle('เป้าหมาย 2569 บาท')).toBe('เป้าหมาย 2569 บาท')
    expect(toCeTitle('ธ.ค. 25690')).toBe('ธ.ค. 25690')
    const once = toCeTitle('9 ธ.ค. 2569')
    expect(toCeTitle(once)).toBe(once)
  })
})

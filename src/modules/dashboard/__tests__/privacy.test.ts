import { describe, expect, it } from 'vitest'
import { maskAmounts } from '../privacy'

describe('privacy mode for free text', () => {
  it('DASH-08: hides money amounts but keeps percentages, dates, day counts and tickers', () => {
    expect(maskAmounts('ย้ายเงิน 37,800 บาทใน “ลดหย่อนปลายปี” ไปที่ปลอดภัย')).toBe('ย้ายเงิน •••• บาทใน “ลดหย่อนปลายปี” ไปที่ปลอดภัย')
    expect(maskAmounts('ถึงรอบ DCA พอร์ต "หุ้นไทย" — ฿5,000 (เดือนนี้)')).toBe('ถึงรอบ DCA พอร์ต "หุ้นไทย" — ฿•••• (เดือนนี้)')
    expect(maskAmounts('ปันผลประมาณ $14.55 ก่อนหักภาษี')).toBe('ปันผลประมาณ $•••• ก่อนหักภาษี')
    expect(maskAmounts('มีราว 204,066 จากที่ต้องใช้ 216,000')).toBe('มีราว •••• จากที่ต้องใช้ ••••')
    expect(maskAmounts('TSLA ลง 8.0% ในวันเดียว · อีก 14 วัน · 20 ธ.ค. 2569 · 1,234.5%')).toBe('TSLA ลง 8.0% ในวันเดียว · อีก 14 วัน · 20 ธ.ค. 2569 · 1,234.5%')
    expect(maskAmounts('Move 500 THB')).toBe('Move •••• THB')
  })
})

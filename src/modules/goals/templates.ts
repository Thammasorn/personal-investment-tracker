/**
 * GOAL-04: ready-made Investment Policy templates. Pure data — the user applies one and then
 * edits every field. Allocations are by asset class because the instruments are the user's choice.
 */
import type { AssetClass, PortfolioType } from '@/domain/enums'

type LText = { th: string; en: string }

export type IpsTemplate = {
  key: string
  icon: string
  name: LText
  summary: LText
  objective: LText
  horizonMonths: number
  rebalanceBandPct: number
  maxHoldings: number | null
  drawdownLimitPct: number | null
  dcaFirst: boolean
  targetAllocation: { kind: 'ASSET_CLASS'; key: AssetClass; targetPct: number }[]
  /** portfolio types this template is offered first for */
  fits: PortfolioType[]
}

export const IPS_TEMPLATES: IpsTemplate[] = [
  {
    key: 'CORE_SATELLITE_US',
    icon: '🇺🇸',
    name: { th: 'Core-Satellite US', en: 'Core-Satellite US' },
    summary: {
      th: 'แกนหลักเป็น ETF ดัชนี 60–70% เสริมด้วยหุ้นรายตัวไม่เกิน 10 ตัว',
      en: 'Index ETFs as a 60–70 % core plus up to 10 single stocks',
    },
    objective: {
      th: 'เติบโตระยะยาว — แกนหลักเป็น ETF ดัชนีสหรัฐ เสริมด้วยหุ้นรายตัวที่เข้าใจธุรกิจ',
      en: 'Long-term growth — US index ETFs as the core, a few well-understood single stocks around it',
    },
    horizonMonths: 120,
    rebalanceBandPct: 5,
    maxHoldings: 12,
    drawdownLimitPct: 25,
    dcaFirst: true,
    targetAllocation: [
      { kind: 'ASSET_CLASS', key: 'ETF', targetPct: 65 },
      { kind: 'ASSET_CLASS', key: 'EQUITY', targetPct: 35 },
    ],
    fits: ['US_STOCK'],
  },
  {
    key: 'TH_DIVIDEND',
    icon: '🇹🇭',
    name: { th: 'หุ้นไทยปันผล', en: 'Thai dividend stocks' },
    summary: {
      th: 'ถือหุ้นปันผลสม่ำเสมอ 5–8 ตัว รับกระแสเงินสด ไม่ซื้อขายบ่อย',
      en: '5–8 steady dividend payers held for income, low turnover',
    },
    objective: {
      th: 'กระแสเงินสดจากปันผล 4–5% ต่อปี ถือยาว ไม่ซื้อขายบ่อย',
      en: 'Dividend income of 4–5 % a year, long holding period',
    },
    horizonMonths: 60,
    rebalanceBandPct: 7,
    maxHoldings: 8,
    drawdownLimitPct: 20,
    dcaFirst: true,
    targetAllocation: [{ kind: 'ASSET_CLASS', key: 'EQUITY', targetPct: 100 }],
    fits: ['TH_STOCK'],
  },
  {
    key: 'TAX_LONG_TERM',
    icon: '🌿',
    name: { th: 'RMF/ThaiESG ระยะยาว', en: 'RMF / ThaiESG long-term' },
    summary: {
      th: 'ใช้สิทธิลดหย่อนทุกปี เน้นกองหุ้น ถือยาวตามเงื่อนไขภาษี',
      en: 'Use the tax allowance every year, equity funds, hold to the tax conditions',
    },
    objective: {
      th: 'ใช้สิทธิลดหย่อนเต็มทุกปี เน้นกองทุนหุ้นเพื่อเติบโตระยะยาว มีตราสารหนี้ไว้กันผันผวน',
      en: 'Max out the tax allowance every year — equity funds for growth, some bonds to dampen swings',
    },
    horizonMonths: 240,
    rebalanceBandPct: 10,
    maxHoldings: 6,
    drawdownLimitPct: 20,
    dcaFirst: true,
    targetAllocation: [
      { kind: 'ASSET_CLASS', key: 'FUND_EQUITY', targetPct: 80 },
      { kind: 'ASSET_CLASS', key: 'FUND_FIXED_INCOME', targetPct: 20 },
    ],
    fits: ['TAX_FUND', 'MUTUAL_FUND'],
  },
  {
    key: 'SINKING_SHORT',
    icon: '🐷',
    name: { th: 'Sinking fund ระยะสั้น', en: 'Short-term sinking fund' },
    summary: {
      th: 'เงินที่ต้องใช้ภายใน 1 ปี — รักษาเงินต้นก่อน ผลตอบแทนทีหลัง',
      en: 'Money needed within a year — protect the principal first',
    },
    objective: {
      th: 'รักษาเงินต้นให้ครบวันจ่าย ได้ดอกเบี้ยมากกว่าฝากออมทรัพย์เล็กน้อย ไม่ถือสินทรัพย์ผันผวน',
      en: 'Keep the principal intact for the due date while earning a little more than a savings account',
    },
    horizonMonths: 12,
    rebalanceBandPct: 10,
    maxHoldings: 3,
    drawdownLimitPct: 2,
    dcaFirst: true,
    targetAllocation: [
      { kind: 'ASSET_CLASS', key: 'MONEY_MARKET', targetPct: 70 },
      { kind: 'ASSET_CLASS', key: 'FUND_SHORT_BOND', targetPct: 30 },
    ],
    fits: ['SINKING_FUND', 'CASH'],
  },
]

export function findTemplate(key: string | null | undefined): IpsTemplate | undefined {
  return key ? IPS_TEMPLATES.find((t) => t.key === key) : undefined
}

/**
 * Thai mutual-fund classification from what the fund list tells us (code, Thai name, AIMC
 * category). Pure — unit tested against real codes.
 *
 * `fundType` keys match `tax_fund_rules.fund_type` (RMF, THAIESG, THAIESGX, SSF, LTF). Whether
 * a purchase is deductible in a given year, and how much, is NOT decided here — that is the
 * tax module reading `tax_fund_rules` (CLAUDE.md rule 3). `taxEligible` only says "this is a
 * tax-saving share class".
 */
import type { AssetClass } from '@/domain/enums'

export type TaxFundType = 'RMF' | 'THAIESG' | 'THAIESGX' | 'SSF' | 'LTF'

/**
 * Tax-saving fund type from the short code and (Thai) name, or null for an ordinary fund.
 * Order matters: former LTF classes that became Thai ESG Extra carry both words in the code
 * ("HIDIV-ESGXLTF", "SCBT70X(LTFA)" — named "…ไทยเพื่อความยั่งยืนแบบพิเศษ") and count as THAIESGX;
 * "ThaiESGX" must win over "ThaiESG".
 */
export function deriveFundType(code: string, name = ''): TaxFundType | null {
  const c = code.toUpperCase().replace(/[\s_]+/g, '')
  if (/ESGX/.test(c) || /ไทยเพื่อความยั่งยืนแบบพิเศษ/.test(name)) return 'THAIESGX'
  if (/THAIESG/.test(c) || /ไทยเพื่อความยั่งยืน/.test(name)) return 'THAIESG'
  if (/RMF/.test(c) || /เพื่อการเลี้ยงชีพ/.test(name)) return 'RMF'
  if (/SSF/.test(c) || /เพื่อการออม/.test(name)) return 'SSF'
  if (/LTF/.test(c) || /หุ้นระยะยาว/.test(name)) return 'LTF'
  return null
}

/** Finnomena's `fund_tax_type` (authoritative when present) → our key. */
export function fundTypeFromProvider(value: string | null | undefined): TaxFundType | null {
  switch ((value ?? '').trim().toUpperCase()) {
    case 'RMF':
      return 'RMF'
    case 'TESG':
    case 'THAIESG':
      return 'THAIESG'
    case 'TESGX':
    case 'THAIESGX':
      return 'THAIESGX'
    case 'SSF':
    case 'SSFX':
      return 'SSF'
    case 'LTF':
      return 'LTF'
    default:
      return null
  }
}

/** LTF stopped being a tax-saving product in 2020; holders only keep the old lock-up. */
export function isTaxEligibleType(fundType: string | null | undefined): boolean {
  return !!fundType && fundType !== 'LTF'
}

/**
 * Asset class from the AIMC category (English names as published by AIMC / Finnomena):
 * money market → MONEY_MARKET · short-term bond → FUND_SHORT_BOND · other fixed income →
 * FUND_FIXED_INCOME · mixed / allocation → FUND_MIXED · everything else → FUND_EQUITY
 * (equity, property, commodities, miscellaneous: all can fall materially — BR-06 treats them
 * as volatile, which is the safe side for sinking funds).
 */
export function assetClassFromAimc(category: string | null | undefined, broadCategory?: string | null): AssetClass {
  const c = (category ?? '').toLowerCase()
  const b = (broadCategory ?? '').toLowerCase()
  if (/money market|ตลาดเงิน/.test(c)) return 'MONEY_MARKET'
  if (/short term|ระยะสั้น/.test(c)) return 'FUND_SHORT_BOND'
  if (/fixed income|ตราสารหนี้/.test(b) || /\bbond\b|fixed income|ตราสารหนี้|พันธบัตร/.test(c)) return 'FUND_FIXED_INCOME'
  if (/allocation|ผสม/.test(b) || /allocation|mixed|ผสม/.test(c)) return 'FUND_MIXED'
  return 'FUND_EQUITY'
}

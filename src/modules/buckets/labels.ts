/** Plain-language names of asset classes as the bucket screens and bucket rules use them. Pure. */
import type { AssetClass, Locale } from '@/domain/enums'

export const ASSET_CLASS_LABEL: Record<Locale, Record<AssetClass, string>> = {
  th: {
    CASH: 'เงินสด/ออมทรัพย์',
    DEPOSIT: 'เงินฝากประจำ',
    MONEY_MARKET: 'กองทุนตลาดเงิน',
    FUND_SHORT_BOND: 'กองตราสารหนี้ระยะสั้น',
    FUND_FIXED_INCOME: 'กองตราสารหนี้',
    FUND_MIXED: 'กองทุนผสม',
    FUND_EQUITY: 'กองทุนหุ้น',
    ETF: 'ETF',
    EQUITY: 'หุ้น',
    OTHER: 'อื่น ๆ',
  },
  en: {
    CASH: 'Cash / savings',
    DEPOSIT: 'Fixed deposit',
    MONEY_MARKET: 'Money-market fund',
    FUND_SHORT_BOND: 'Short-term bond fund',
    FUND_FIXED_INCOME: 'Bond fund',
    FUND_MIXED: 'Mixed fund',
    FUND_EQUITY: 'Equity fund',
    ETF: 'ETF',
    EQUITY: 'Stocks',
    OTHER: 'Other',
  },
}

export function assetClassList(classes: AssetClass[], locale: Locale): string {
  return classes.map((c) => ASSET_CLASS_LABEL[locale][c]).join(locale === 'th' ? ' / ' : ' / ')
}

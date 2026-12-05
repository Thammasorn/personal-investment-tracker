/**
 * RPT-03 — year-end tax-saving summary (printable → "Save as PDF", §16): purchases per tax-fund
 * type, the estimated tax saving and the lots with their holding status. Built on the TAX
 * module's planner read model; when that module is unavailable the report says so.
 */
import type { ISODate } from '@/domain/dates'
import { sum, toNum } from '@/domain/money'
import type { TaxPurchase } from '@/server/tax'

export type TaxReportGroup = {
  fundType: string
  label: string
  total: number
  cap: number | null
  deductible: number
  room: number
  saving: number
  purchases: Pick<TaxPurchase, 'txId' | 'date' | 'symbol' | 'name' | 'amc' | 'portfolioName' | 'units' | 'amountThb'>[]
}

export type TaxReportLot = {
  id: string
  symbol: string
  fundType: string
  portfolioName: string
  originDate: ISODate
  taxYear: number
  units: number
  costThb: number
  valueThb: number
  status: string
  eligibleDate: ISODate | null
  daysLeft: number | null
}

export type TaxReport = {
  year: number
  years: number[]
  today: ISODate
  available: boolean
  hasConfig: boolean
  verified: boolean
  hasProfile: boolean
  income: number
  estimatedTax: number
  taxWithoutFunds: number
  savedSoFar: number
  marginalRatePct: number
  boughtTotal: number
  totalRoom: number
  totalSaving: number
  groups: TaxReportGroup[]
  lots: TaxReportLot[]
}

const empty = (year: number, today: ISODate): TaxReport => ({
  year,
  years: [year],
  today,
  available: false,
  hasConfig: false,
  verified: false,
  hasProfile: false,
  income: 0,
  estimatedTax: 0,
  taxWithoutFunds: 0,
  savedSoFar: 0,
  marginalRatePct: 0,
  boughtTotal: 0,
  totalRoom: 0,
  totalSaving: 0,
  groups: [],
  lots: [],
})

export async function getTaxReport(userId: string, year: number, today: ISODate): Promise<TaxReport> {
  let view
  try {
    view = await (await import('@/server/tax')).getTaxPlanner(userId, year)
  } catch (err) {
    console.warn('[reports] tax planner unavailable', err)
    return empty(year, today)
  }
  const purchases = view.purchases.filter((p) => p.taxYear === year).sort((a, b) => (a.date < b.date ? -1 : 1))
  const roomBy = new Map(view.rooms.map((r) => [r.fundType, r]))
  const types = [...new Set([...view.rooms.filter((r) => r.bought > 0).map((r) => r.fundType), ...purchases.map((p) => p.fundType)])]
  const groups: TaxReportGroup[] = types.map((fundType) => {
    const r = roomBy.get(fundType)
    const items = purchases.filter((p) => p.fundType === fundType)
    return {
      fundType,
      label: r?.label ?? fundType,
      total: toNum(sum(items.map((p) => p.amountThb)), 2),
      cap: r?.ownCap ?? null,
      deductible: r?.deductible ?? 0,
      room: r?.room ?? 0,
      saving: r?.saving ?? 0,
      purchases: items.map((p) => ({
        txId: p.txId,
        date: p.date,
        symbol: p.symbol,
        name: p.name,
        amc: p.amc,
        portfolioName: p.portfolioName,
        units: p.units,
        amountThb: p.amountThb,
      })),
    }
  })
  const pos = view.position
  return {
    year,
    years: [...new Set([...view.years.map((y) => y.taxYear), year, Number(today.slice(0, 4))])].sort((a, b) => b - a),
    today,
    available: true,
    hasConfig: view.hasConfig,
    verified: view.verified,
    hasProfile: view.profile.exists && view.profile.estIncome > 0,
    income: view.profile.estIncome,
    estimatedTax: pos?.tax ?? 0,
    taxWithoutFunds: pos?.taxWithoutFunds ?? 0,
    savedSoFar: pos?.savedSoFar ?? 0,
    marginalRatePct: pos?.marginalRatePct ?? 0,
    boughtTotal: pos?.boughtTotal ?? toNum(sum(purchases.map((p) => p.amountThb)), 2),
    totalRoom: pos?.totalRoom ?? 0,
    totalSaving: pos?.totalSaving ?? 0,
    groups,
    lots: view.lots
      .map((l) => ({
        id: l.id,
        symbol: l.symbol,
        fundType: l.fundType,
        portfolioName: l.portfolioName,
        originDate: l.originDate,
        taxYear: l.taxYear,
        units: l.units,
        costThb: l.costThb,
        valueThb: l.valueThb,
        status: l.status,
        eligibleDate: l.eligibleDate,
        daysLeft: l.daysLeft,
      }))
      .sort((a, b) => (a.originDate < b.originDate ? 1 : -1)),
  }
}

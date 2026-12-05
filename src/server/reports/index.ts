/** REPORTS — read models of the reports pages (RPT-01…03). */
export { getPerformanceReport, periodStart, PERIOD_KEYS, TOTAL_ID, type PerformanceReport, type PerformanceRow, type PeriodKey, type PeriodStats, type ChartSeries } from './performance'
export { getDividendReport, type DividendReport, type DividendHoldingRow, type DividendMonth } from './dividends'
export { getTaxReport, type TaxReport, type TaxReportGroup, type TaxReportLot } from './tax'

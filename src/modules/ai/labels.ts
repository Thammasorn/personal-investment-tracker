import type {
  ActionStatus,
  AiRecommendationKind,
  AiReportType,
  AssetAction,
  FundFlow,
  IndustryStage,
  Locale,
  PeerPosition,
  RiskLevel,
  ValuationVsPeers,
} from '@/domain/enums'
import { REC_KIND_LABEL, REPORT_TYPE_LABEL } from '@/domain/ai-report'
import type { PastelName } from '@/theme/tokens'

export const TYPE_TONE: Record<AiReportType, PastelName> = {
  WEEKLY_PORTFOLIO_REVIEW: 'lavender',
  MONTHLY_STRATEGY_REVIEW: 'sky',
  TAX_FUND_SWITCH_REVIEW: 'mint',
  SINKING_FUND_PLAN: 'peach',
  EARNINGS_DIGEST: 'butter',
  AD_HOC: 'lilac',
  DAILY_ASSET_RESEARCH: 'pink',
  STOCK_IDEAS: 'coral',
  GOAL_PLAN_REVIEW: 'mint',
  QUESTION_ANSWERS: 'sky',
}

export const TYPE_ICON: Record<AiReportType, string> = {
  WEEKLY_PORTFOLIO_REVIEW: '🗓️',
  MONTHLY_STRATEGY_REVIEW: '🧭',
  TAX_FUND_SWITCH_REVIEW: '🧾',
  SINKING_FUND_PLAN: '🪣',
  EARNINGS_DIGEST: '📊',
  AD_HOC: '🔎',
  DAILY_ASSET_RESEARCH: '☀️',
  STOCK_IDEAS: '💡',
  GOAL_PLAN_REVIEW: '🎯',
  QUESTION_ANSWERS: '💬',
}

export const KIND_TONE: Record<AiRecommendationKind, PastelName> = {
  SWITCH_FUND: 'mint',
  REBALANCE: 'lavender',
  TRIM: 'coral',
  ADD: 'sky',
  HOLD: 'grey',
  REVIEW_THESIS: 'butter',
  MOVE_BUCKET_TO_SAFE: 'peach',
}

export const STATUS_TONE: Record<ActionStatus, PastelName> = {
  OPEN: 'butter',
  ACCEPTED: 'mint',
  REJECTED: 'grey',
  SNOOZED: 'sky',
  DONE: 'mint',
  EXPIRED: 'grey',
}

export const typeLabel = (t: AiReportType, l: Locale) => REPORT_TYPE_LABEL[t][l]
export const kindLabel = (k: AiRecommendationKind, l: Locale) => REC_KIND_LABEL[k]?.[l] ?? k

/* ── AI-15 daily asset research ── */

export const ACTION_TONE: Record<AssetAction, PastelName> = {
  BUY: 'mint',
  ADD: 'sky',
  HOLD: 'grey',
  TRIM: 'peach',
  SELL: 'coral',
  SWITCH: 'lilac',
  WATCH: 'butter',
  AVOID: 'pink',
}

export const STAGE_TONE: Record<IndustryStage, PastelName> = { EMERGING: 'lilac', GROWTH: 'mint', MATURE: 'sky', DECLINE: 'coral' }
export const FLOW_TONE: Record<FundFlow, PastelName> = { INFLOW: 'mint', NEUTRAL: 'grey', OUTFLOW: 'coral' }
export const POSITION_TONE: Record<PeerPosition, PastelName> = { LEADER: 'mint', CHALLENGER: 'sky', LAGGARD: 'peach' }
export const VALUATION_TONE: Record<ValuationVsPeers, PastelName> = { CHEAP: 'mint', FAIR: 'sky', EXPENSIVE: 'coral' }
export const RISK_TONE: Record<RiskLevel, PastelName> = { LOW: 'mint', MEDIUM: 'butter', HIGH: 'coral' }

/* ── report findings: metric keys, signals, markets → readable Thai (never raw snake_case) ── */

type Unit = 'pct' | 'thb' | 'months' | 'days' | 'years' | 'count' | 'x' | 'num'
type MetricDef = { th: string; en: string; unit: Unit }

/** Metric keys Claude uses in `portfolio_findings[].metrics` (prompt examples + snapshot field names). */
const METRICS: Record<string, MetricDef> = {
  drift_pct: { th: 'ห่างจากเป้า', en: 'Off target', unit: 'pct' },
  max_drift_pct: { th: 'ห่างจากเป้ามากสุด', en: 'Max drift', unit: 'pct' },
  drawdown_pct: { th: 'ลดลงจากจุดสูงสุด', en: 'Drawdown', unit: 'pct' },
  max_drawdown_pct: { th: 'ลดลงหนักสุด', en: 'Max drawdown', unit: 'pct' },
  months_left: { th: 'เหลือ', en: 'Left', unit: 'months' },
  days_left: { th: 'เหลือ', en: 'Left', unit: 'days' },
  years_left: { th: 'เหลือ', en: 'Left', unit: 'years' },
  weight_pct: { th: 'สัดส่วน', en: 'Weight', unit: 'pct' },
  volatile_pct: { th: 'ส่วนที่ราคาผันผวน', en: 'Volatile share', unit: 'pct' },
  max_risky_pct: { th: 'ส่วนเสี่ยงที่รับได้', en: 'Max risky share', unit: 'pct' },
  cash_pct: { th: 'เงินสด', en: 'Cash', unit: 'pct' },
  progress_pct: { th: 'ความคืบหน้า', en: 'Progress', unit: 'pct' },
  return_pct: { th: 'ผลตอบแทน', en: 'Return', unit: 'pct' },
  return_1y_pct: { th: 'ผลตอบแทน 1 ปี', en: '1-year return', unit: 'pct' },
  return_3y_pct: { th: 'ผลตอบแทน 3 ปี (ต่อปี)', en: '3-year return (p.a.)', unit: 'pct' },
  ytd_pct: { th: 'ตั้งแต่ต้นปี', en: 'YTD', unit: 'pct' },
  fee_pct: { th: 'ค่าธรรมเนียม', en: 'Fee', unit: 'pct' },
  volatility_pct: { th: 'ความผันผวน', en: 'Volatility', unit: 'pct' },
  upside_pct: { th: 'ราคายังขึ้นได้อีก', en: 'Upside', unit: 'pct' },
  growth_pct: { th: 'การเติบโต', en: 'Growth', unit: 'pct' },
  div_yield: { th: 'ปันผล', en: 'Dividend yield', unit: 'pct' },
  dividend_yield_pct: { th: 'ปันผล', en: 'Dividend yield', unit: 'pct' },
  pe: { th: 'P/E', en: 'P/E', unit: 'x' },
  fwd_pe: { th: 'P/E ล่วงหน้า', en: 'Forward P/E', unit: 'x' },
  ps: { th: 'P/S', en: 'P/S', unit: 'x' },
  ev_ebitda: { th: 'EV/EBITDA', en: 'EV/EBITDA', unit: 'x' },
  peg: { th: 'PEG', en: 'PEG', unit: 'num' },
  sharpe: { th: 'Sharpe', en: 'Sharpe', unit: 'num' },
  holdings: { th: 'ถือ', en: 'Holdings', unit: 'count' },
  holding_count: { th: 'ถือ', en: 'Holdings', unit: 'count' },
  max_holdings: { th: 'ถือได้ไม่เกิน', en: 'Max holdings', unit: 'count' },
  amount_thb: { th: 'จำนวนเงิน', en: 'Amount', unit: 'thb' },
  shortfall_thb: { th: 'ยังขาด', en: 'Shortfall', unit: 'thb' },
  value_thb: { th: 'มูลค่า', en: 'Value', unit: 'thb' },
  required_monthly_thb: { th: 'ต้องออมต่อเดือน', en: 'Needed per month', unit: 'thb' },
}

const SUFFIX_UNIT: [RegExp, Unit][] = [
  [/_pct$/, 'pct'],
  [/_thb$/, 'thb'],
  [/_months?$/, 'months'],
  [/_days?$/, 'days'],
  [/_years?$/, 'years'],
  [/_count$/, 'count'],
]

/** `some_metric_key` → "Some metric key" — the last resort, never raw snake_case. */
export function humaniseKey(key: string): string {
  const words = key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .trim()
    .toLowerCase()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : key
}

function withUnit(v: string, unit: Unit, locale: Locale): string {
  const th = locale === 'th'
  switch (unit) {
    case 'pct':
      return `${v}%`
    case 'thb':
      return th ? `${v} บาท` : `${v} THB`
    case 'months':
      return th ? `${v} เดือน` : `${v} mo`
    case 'days':
      return th ? `${v} วัน` : `${v} days`
    case 'years':
      return th ? `${v} ปี` : `${v} yr`
    case 'count':
      return th ? `${v} ตัว` : v
    case 'x':
      return `${v}x`
    default:
      return v
  }
}

/** One finding metric as a readable chip: `drift_pct: 2.1` → "ห่างจากเป้า 2.1%", `months_left: 1` → "เหลือ 1 เดือน". */
export function metricText(key: string, value: unknown, locale: Locale): string {
  const def = METRICS[key.toLowerCase()]
  const unit: Unit = def?.unit ?? SUFFIX_UNIT.find(([re]) => re.test(key.toLowerCase()))?.[1] ?? 'num'
  const label = def ? def[locale] : humaniseKey(key.toLowerCase().replace(/_(pct|thb|months?|days?|years?|count)$/, ''))
  let v: string
  if (typeof value === 'number' && Number.isFinite(value)) {
    const dp = unit === 'thb' || unit === 'count' ? 0 : Math.abs(value) < 10 ? 2 : 1
    v = new Intl.NumberFormat('en-US', { maximumFractionDigits: dp }).format(value)
  } else if (typeof value === 'boolean') v = value ? (locale === 'th' ? 'ใช่' : 'yes') : locale === 'th' ? 'ไม่' : 'no'
  else v = String(value ?? '—')
  return `${label} ${typeof value === 'number' ? withUnit(v, unit, locale) : v}`.trim()
}

const SIGNALS: Record<string, { th: string; en: string }> = {
  REVIEW_THESIS: { th: 'ทบทวนเหตุผลที่ถือ', en: 'Review thesis' },
  REVIEW: { th: 'ควรทบทวน', en: 'Review' },
  HOLD: { th: 'ถือต่อ', en: 'Hold' },
  SWITCH: { th: 'พิจารณาสับเปลี่ยน', en: 'Consider switching' },
  SWITCH_FUND: { th: 'พิจารณาสับเปลี่ยน', en: 'Consider switching' },
  TRIM: { th: 'ลดน้ำหนัก', en: 'Trim' },
  ADD: { th: 'ซื้อเพิ่ม', en: 'Add' },
  BUY: { th: 'น่าซื้อ', en: 'Buy' },
  SELL: { th: 'ควรขาย', en: 'Sell' },
  WATCH: { th: 'เฝ้าดู', en: 'Watch' },
  AVOID: { th: 'หลีกเลี่ยง', en: 'Avoid' },
  POSITIVE: { th: 'ข่าวดี', en: 'Positive' },
  NEGATIVE: { th: 'ข่าวร้าย', en: 'Negative' },
  NEUTRAL: { th: 'ทรงตัว', en: 'Neutral' },
  WARNING: { th: 'ควรระวัง', en: 'Caution' },
  OK: { th: 'ปกติ', en: 'OK' },
}

/** A holding finding's `signal` (REVIEW_THESIS, HOLD, SWITCH …) in words. */
export function signalLabel(signal: string, locale: Locale): string {
  const s = SIGNALS[signal.trim().toUpperCase()]
  return s ? s[locale] : humaniseKey(signal)
}

const MARKETS: Record<string, { th: string; en: string }> = {
  US: { th: 'หุ้นสหรัฐ', en: 'US' },
  SET: { th: 'หุ้นไทย', en: 'SET' },
  TH_FUND: { th: 'กองทุนไทย', en: 'Thai fund' },
}

export function marketLabel(market: string, locale: Locale): string {
  const m = MARKETS[market.trim().toUpperCase()]
  return m ? m[locale] : humaniseKey(market)
}

/** Product defaults (all user-editable in Settings / Tax config — nothing here is a hard rule). */
import type { AssetClass, RiskGroup } from './enums'

export const DEFAULT_THRESHOLDS = {
  minWeightPct: 2,
  thesisStaleDays: 90,
  defaultDrawdownPct: 15,
  defaultRebalanceBandPct: 5,
  sharedOutflowReviewPct: 10,
  aiStaleGraceDays: 2,
  fundUnderperformMonths: 3,
  fundDrawdownPct: 10,
  maxSingleNamePct: 15,
  maxSectorPct: 35,
  maxCountryPct: 70,
  maxCurrencyPct: 70,
  /** GOAL-09: chance of reaching a goal the plan aims for (the "เติมเดือนละเท่าไร" figure) */
  goalConfidencePct: 80,
  /** GOAL-09: below this chance the goal gets an inbox item */
  goalLowChancePct: 50,
} as const

export type ThresholdValues = { -readonly [K in keyof typeof DEFAULT_THRESHOLDS]: number }

export function resolveThresholds(overrides: Partial<ThresholdValues> | null | undefined): ThresholdValues {
  return { ...DEFAULT_THRESHOLDS, ...(overrides ?? {}) }
}

/** GOAL-07: starting inflation assumption (% a year) for the "today's money" view of a goal. */
export const DEFAULT_INFLATION_PCT = 2

/** SINK-03 default time-to-need ladder (months before the due date). */
export const DEFAULT_LADDER: {
  minMonths: number
  maxMonths: number | null
  allowedAssetClasses: AssetClass[]
  maxRiskyPct: number
  expectedSafeYieldPct: number
  expectedRiskyYieldPct: number
}[] = [
  {
    minMonths: 0,
    maxMonths: 3,
    allowedAssetClasses: ['CASH', 'DEPOSIT', 'MONEY_MARKET'],
    maxRiskyPct: 0,
    expectedSafeYieldPct: 1.25,
    expectedRiskyYieldPct: 0,
  },
  {
    minMonths: 3,
    maxMonths: 6,
    allowedAssetClasses: ['CASH', 'DEPOSIT', 'MONEY_MARKET', 'FUND_SHORT_BOND'],
    maxRiskyPct: 0,
    expectedSafeYieldPct: 1.6,
    expectedRiskyYieldPct: 0,
  },
  {
    minMonths: 6,
    maxMonths: null,
    allowedAssetClasses: ['CASH', 'DEPOSIT', 'MONEY_MARKET', 'FUND_SHORT_BOND', 'EQUITY', 'ETF', 'FUND_EQUITY', 'FUND_MIXED'],
    maxRiskyPct: 25,
    expectedSafeYieldPct: 1.6,
    expectedRiskyYieldPct: 5,
  },
]

/**
 * D-11: seeded Thai personal-income-tax defaults. These are STARTING VALUES that the user
 * must verify against the Revenue Department's announcements — the app reads the stored
 * (editable) rows, never these constants, when calculating (TAX-01, BR-07).
 */
export const DEFAULT_TAX_BRACKETS = [
  { upTo: 150_000, ratePct: 0 },
  { upTo: 300_000, ratePct: 5 },
  { upTo: 500_000, ratePct: 10 },
  { upTo: 750_000, ratePct: 15 },
  { upTo: 1_000_000, ratePct: 20 },
  { upTo: 2_000_000, ratePct: 25 },
  { upTo: 5_000_000, ratePct: 30 },
  { upTo: null, ratePct: 35 },
]

export const DEFAULT_TAX_YEARS = [2025, 2026]

export const DEFAULT_TAX_FUND_RULES = [
  {
    fundType: 'RMF',
    label: 'RMF (กองทุนรวมเพื่อการเลี้ยงชีพ)',
    pctCap: 30,
    thbCap: 500_000,
    groupCapKey: 'RETIREMENT',
    holdingRule: { type: 'AGE_AND_YEARS' as const, minAge: 55, years: 5 },
    continuityNote: 'ต้องซื้อต่อเนื่องอย่างน้อยปีเว้นปี',
    notes: 'นับรวมกับ PVD / กบข. / ประกันบำนาญ ฯลฯ ไม่เกินเพดานกลุ่มเกษียณ',
  },
  {
    fundType: 'THAIESG',
    label: 'Thai ESG',
    pctCap: 30,
    thbCap: 300_000,
    groupCapKey: null,
    holdingRule: { type: 'YEARS_FROM_PURCHASE' as const, years: 5 },
    continuityNote: null,
    notes: 'เพดานและระยะถือครองเป็นค่าตามมาตรการปี 2567–2569 — โปรดตรวจสอบ',
  },
]

export const DEFAULT_TAX_GROUP_CAPS = { RETIREMENT: 500_000 }

export const TAX_SEED_NOTE =
  'ค่าเริ่มต้นที่ระบบใส่ให้ — โปรดตรวจสอบกับประกาศกรมสรรพากรของปีภาษีนี้ก่อนใช้ตัดสินใจ'

/**
 * Strategy-lens thresholds (IDEA-01 proposed) — starting points, see docs/research/stock-selection.md:
 * Graham's P/E 15 and P/B 1.5, O'Neil's CANSLIM figures, the payout bound, Lynch's PEG of 1 and the
 * 50 % growth ceiling come from the sources cited there; the rest are common practitioner
 * conventions (the factor research ranks stocks against each other and gives no absolute cut-off).
 * Piotroski's nine F-Score signals have no threshold to tune (only the share-count tolerance below).
 * The owner can override any of them
 * (`user_settings.idea_settings.thresholds`).
 */
export const DEFAULT_LENS_THRESHOLDS = {
  /** momentum: how far below the 52-week high still counts as "near" (%) */
  momNearHighPct: 15,
  momRsPercentile: 70,
  growthRevenuePct: 10,
  growthRevenueCagrPct: 10,
  growthEarningsPct: 15,
  growthRoePct: 15,
  valuePeMax: 15,
  valuePbMax: 1.5,
  valueFcfYieldPct: 5,
  valueDebtToEquityMax: 1,
  divYieldPct: 3,
  divYearsPaid: 5,
  divPayoutMaxPct: 60,
  divFcfCover: 1.2,
  canslimCurrentPct: 20,
  canslimAnnualPct: 25,
  canslimNearHighPct: 15,
  canslimUpDownVolume: 1.1,
  canslimRsPercentile: 80,
  /** quality: gross profit ÷ total assets (%) — Novy-Marx ranks stocks on it, the cut-off is a convention */
  qualityGrossProfitabilityPct: 25,
  qualityRoePct: 15,
  /** EBIT ÷ (total assets − current liabilities), % */
  qualityRocePct: 15,
  /** the worst yearly fall in net income that still reads as "stable" (%) */
  qualityWorstYearPct: 20,
  /** operating cash flow ÷ net income (×) */
  qualityCashConversion: 1,
  qualityDebtToEquityMax: 0.5,
  /** the share count may grow this much in a year and still count as "not diluting" (%) — also F-Score signal 7 */
  qualityShareGrowthMaxPct: 1,
  /** GARP: yearly earnings growth wanted (%) and the pace above which it rarely lasts (AAII's Lynch screen) */
  garpGrowthMinPct: 10,
  garpGrowthMaxPct: 50,
  /** P/E ÷ (growth + dividend yield) — Lynch: about 1 is a fair price */
  garpPegMax: 1,
  garpDebtToEquityMax: 1,
  /** dividend: consecutive yearly increases wanted */
  divGrowthYears: 3,
  /** low volatility: 1-year volatility as a multiple of the market index's */
  lowVolVsIndexMax: 1.25,
  lowVolBetaMax: 1,
  lowVolMaxDrawdownPct: 20,
  lowVolRankPercentile: 70,
  regimeDrawdownPct: 10,
  regimeVixCalm: 20,
  regimeBreadthPct: 50,
  /** fewer names than this → a rank inside the owner's own list says nothing */
  minUniverseForRank: 8,
  minUniverseForBreadth: 5,
} as const

export type LensThresholds = { -readonly [K in keyof typeof DEFAULT_LENS_THRESHOLDS]: number }

/**
 * What stands for "the market" of each region, and the US fear gauge. Thailand uses TDEX (the
 * ThaiDEX SET50 ETF): the price source has no history for the SET index itself.
 */
export const DEFAULT_REGIME_INDICES = { US: '^GSPC', TH: 'TDEX.BK', VIX: '^VIX' } as const

/**
 * GOAL-09 (proposed): capital-market assumptions per risk group — long-run expected return and
 * volatility, % a year, in THB (foreign assets include the currency swing). Seeds only: the
 * user can override them in Settings, and the goal simulation adjusts them toward the history
 * of the holdings actually owned.
 */
export const DEFAULT_CMA: Record<RiskGroup, { returnPct: number; volPct: number }> = {
  EQUITY_TH: { returnPct: 7, volPct: 18 },
  EQUITY_INTL: { returnPct: 8, volPct: 17 },
  MIXED: { returnPct: 5.5, volPct: 10 },
  BOND: { returnPct: 3, volPct: 4 },
  CASH_LIKE: { returnPct: 1.75, volPct: 0.5 },
  OTHER: { returnPct: 5, volPct: 15 },
}

/** GOAL-09: correlation between risk groups, in `RISK_GROUPS` order (symmetric, 1 on the diagonal). */
export const RISK_GROUP_CORRELATION: readonly (readonly number[])[] = [
  //  EQ_TH EQ_INTL MIXED BOND  CASH  OTHER
  [1, 0.55, 0.8, 0.1, 0, 0.4],
  [0.55, 1, 0.75, 0.1, 0, 0.4],
  [0.8, 0.75, 1, 0.4, 0, 0.4],
  [0.1, 0.1, 0.4, 1, 0.2, 0.2],
  [0, 0, 0, 0.2, 1, 0],
  [0.4, 0.4, 0.4, 0.2, 0, 1],
]

/**
 * GOAL-09: "not too risky" — the highest yearly volatility (%) a goal's money should carry, the
 * lower of what the risk profile allows (ACC-03 level 1…5; unknown = 3) and what the time left
 * to the goal allows (money needed soon cannot wait out a fall).
 */
export const GOAL_RISK_CAPS = {
  byProfile: { 1: 4, 2: 7, 3: 11, 4: 15, 5: 19 } as Record<number, number>,
  byMonthsLeft: [
    { maxMonths: 12, volPct: 3 },
    { maxMonths: 36, volPct: 7 },
    { maxMonths: 60, volPct: 11 },
  ],
}

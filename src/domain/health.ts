/**
 * Holding Health Score (WATCH-02, D-15), portfolio hygiene checks (WATCH-03) and the light
 * concentration view (WATCH-04). Pure — no IO. Works on ratios (weights, % returns), so plain
 * numbers are used here; money totals stay in Decimal elsewhere.
 *
 * D-15: start at 100 and subtract —
 *   performance vs the portfolio benchmark  up to −25
 *   drawdown from the peak since purchase   up to −25
 *   weight too small / too large            up to −15
 *   thesis missing or not reviewed          up to −20
 *   latest AI signal                        up to −15
 * Every deduction carries a plain-language reason so the user can see why a score is low.
 */
import type { AssetClass, Market, Severity } from './enums'

export type LText = { th: string; en: string }

export const HEALTH_MAX = { PERFORMANCE: 25, DRAWDOWN: 25, WEIGHT: 15, THESIS: 20, AI: 15 } as const
export type HealthFactor = keyof typeof HEALTH_MAX

/** drawdown smaller than this is normal market noise and costs nothing */
export const DRAWDOWN_FREE_PCT = 10
/** drawdown at which the full 25 points are gone */
export const DRAWDOWN_FULL_PCT = 40
/** single stocks above this share of a portfolio are "too large" when the IPS sets no target */
export const DEFAULT_MAX_SINGLE_WEIGHT_PCT = 20

export type HealthDeductionCode =
  | 'UNDERPERFORM'
  | 'NEGATIVE_RETURN'
  | 'DRAWDOWN'
  | 'WEIGHT_SMALL'
  | 'WEIGHT_LARGE'
  | 'THESIS_MISSING'
  | 'THESIS_NEVER_REVIEWED'
  | 'THESIS_STALE'
  | 'THESIS_REVIEW_OVERDUE'
  | 'AI_SIGNAL'

export type HealthDeduction = {
  factor: HealthFactor
  code: HealthDeductionCode
  points: number
  max: number
  reason: LText
}

export type AiSignal = {
  /** recommendation kind from the latest AI report: TRIM, SELL, REVIEW_THESIS, SWITCH_FUND, HOLD, ADD … */
  kind: string
  severity?: Severity
  /** short text from the report, shown with the deduction */
  note?: string | null
}

export type HealthInput = {
  /** % of the portfolio */
  weightPct: number
  /** ≤ 0, from the highest close since the first purchase (BR-04) */
  drawdownPct: number
  /** price return of the holding over the comparison window, %; null = not enough data */
  returnPct: number | null
  /** benchmark return over the same window, %; null = the portfolio has no benchmark */
  benchmarkReturnPct: number | null
  benchmarkLabel?: string | null
  minWeightPct: number
  /** null = no upper limit (e.g. a broad ETF that is meant to be the core) */
  maxWeightPct: number | null
  /** false for instruments that do not need a written thesis (cash, money-market funds) */
  needsThesis?: boolean
  thesis: {
    exists: boolean
    /** days since `lastReviewedAt`; null = never reviewed */
    daysSinceReview: number | null
    /** days past `nextReviewDate` (≤ 0 or null = not overdue) */
    reviewOverdueDays?: number | null
  }
  thesisStaleDays: number
  aiSignal?: AiSignal | null
}

export type HealthGrade = 'GOOD' | 'WATCH' | 'WEAK'

export type HealthResult = {
  score: number
  grade: HealthGrade
  deductions: HealthDeduction[]
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const f1 = (n: number) => (Math.round(Math.abs(n) * 10) / 10).toFixed(1)

export function gradeOf(score: number): HealthGrade {
  return score >= 80 ? 'GOOD' : score >= 60 ? 'WATCH' : 'WEAK'
}

/** WATCH-02 / D-15: 0–100 with the full list of deductions. */
export function healthScore(h: HealthInput): HealthResult {
  const out: HealthDeduction[] = []
  const push = (factor: HealthFactor, code: HealthDeductionCode, points: number, reason: LText) => {
    const p = clamp(Math.round(points), 0, HEALTH_MAX[factor])
    if (p > 0) out.push({ factor, code, points: p, max: HEALTH_MAX[factor], reason })
  }

  // 1 — performance vs benchmark: half a point per percentage point behind
  if (h.returnPct !== null) {
    if (h.benchmarkReturnPct !== null) {
      const gap = h.returnPct - h.benchmarkReturnPct
      if (gap < 0) {
        const bm = h.benchmarkLabel ?? 'benchmark'
        push('PERFORMANCE', 'UNDERPERFORM', -gap / 2, {
          th: `ผลตอบแทนแพ้ ${bm} อยู่ ${f1(gap)} จุด (ตัวนี้ ${fmtSigned(h.returnPct)} เทียบกับ ${fmtSigned(h.benchmarkReturnPct)})`,
          en: `Trails ${bm} by ${f1(gap)} pts (${fmtSigned(h.returnPct)} vs ${fmtSigned(h.benchmarkReturnPct)})`,
        })
      }
    } else if (h.returnPct < 0) {
      push('PERFORMANCE', 'NEGATIVE_RETURN', -h.returnPct / 2, {
        th: `ราคาลดลง ${f1(h.returnPct)}% ในช่วงที่เทียบ (พอร์ตนี้ยังไม่ได้ตั้ง benchmark)`,
        en: `Price is down ${f1(h.returnPct)}% over the window (no benchmark set for this portfolio)`,
      })
    }
  }

  // 2 — drawdown: free up to 10 %, everything gone at 40 %
  const dd = Math.abs(Math.min(0, h.drawdownPct))
  if (dd > DRAWDOWN_FREE_PCT) {
    push('DRAWDOWN', 'DRAWDOWN', ((dd - DRAWDOWN_FREE_PCT) * HEALTH_MAX.DRAWDOWN) / (DRAWDOWN_FULL_PCT - DRAWDOWN_FREE_PCT), {
      th: `ราคาตกจากจุดสูงสุดตั้งแต่ซื้อ ${f1(dd)}%`,
      en: `Down ${f1(dd)}% from its peak since you bought it`,
    })
  }

  // 3 — weight
  if (h.minWeightPct > 0 && h.weightPct < h.minWeightPct) {
    push('WEIGHT', 'WEIGHT_SMALL', 5 + 10 * (1 - h.weightPct / h.minWeightPct), {
      th: `น้ำหนักแค่ ${f1(h.weightPct)}% ของพอร์ต (ต่ำกว่าเกณฑ์ ${f1(h.minWeightPct)}%) — เล็กเกินไปจนแทบไม่มีผลต่อพอร์ต`,
      en: `Only ${f1(h.weightPct)}% of the portfolio (below ${f1(h.minWeightPct)}%) — too small to matter`,
    })
  } else if (h.maxWeightPct !== null && h.weightPct > h.maxWeightPct) {
    push('WEIGHT', 'WEIGHT_LARGE', 5 + (h.weightPct - h.maxWeightPct), {
      th: `น้ำหนัก ${f1(h.weightPct)}% ของพอร์ต สูงกว่าที่ตั้งใจไว้ (${f1(h.maxWeightPct)}%) — เสี่ยงกระจุกตัว`,
      en: `${f1(h.weightPct)}% of the portfolio, above the intended ${f1(h.maxWeightPct)}% — concentration risk`,
    })
  }

  // 4 — thesis
  if (h.needsThesis !== false) {
    const t = h.thesis
    if (!t.exists) {
      push('THESIS', 'THESIS_MISSING', HEALTH_MAX.THESIS, {
        th: 'ยังไม่ได้เขียนเหตุผลที่ถือ (thesis)',
        en: 'No thesis written — why do you hold this?',
      })
    } else if (t.daysSinceReview === null) {
      push('THESIS', 'THESIS_NEVER_REVIEWED', 10, {
        th: 'มี thesis แล้ว แต่ยังไม่เคยกดทบทวน',
        en: 'Thesis exists but has never been reviewed',
      })
    } else if (h.thesisStaleDays > 0 && t.daysSinceReview > h.thesisStaleDays) {
      push('THESIS', 'THESIS_STALE', 10 + (10 * (t.daysSinceReview - h.thesisStaleDays)) / h.thesisStaleDays, {
        th: `ไม่ได้ทบทวน thesis มา ${t.daysSinceReview} วัน (เกณฑ์ ${h.thesisStaleDays} วัน)`,
        en: `Thesis not reviewed for ${t.daysSinceReview} days (limit ${h.thesisStaleDays})`,
      })
    } else if (t.reviewOverdueDays && t.reviewOverdueDays > 0) {
      push('THESIS', 'THESIS_REVIEW_OVERDUE', 5, {
        th: `เลยวันนัดทบทวน thesis มา ${t.reviewOverdueDays} วัน`,
        en: `Thesis review is ${t.reviewOverdueDays} days overdue`,
      })
    }
  }

  // 5 — latest AI signal
  if (h.aiSignal) {
    const pts = aiSignalPoints(h.aiSignal)
    if (pts > 0) {
      const note = h.aiSignal.note ? ` — ${h.aiSignal.note}` : ''
      push('AI', 'AI_SIGNAL', pts, {
        th: `รายงาน AI ล่าสุดแนะนำ: ${AI_KIND_LABEL[h.aiSignal.kind]?.th ?? h.aiSignal.kind}${note}`,
        en: `Latest AI report suggests: ${AI_KIND_LABEL[h.aiSignal.kind]?.en ?? h.aiSignal.kind}${note}`,
      })
    }
  }

  const score = clamp(100 - out.reduce((a, d) => a + d.points, 0), 0, 100)
  return { score, grade: gradeOf(score), deductions: out }
}

const fmtSigned = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${f1(n)}%`

const AI_KIND_LABEL: Record<string, LText> = {
  TRIM: { th: 'ลดน้ำหนัก', en: 'trim' },
  SELL: { th: 'ขาย', en: 'sell' },
  SWITCH_FUND: { th: 'สับเปลี่ยนกองทุน', en: 'switch fund' },
  REVIEW_THESIS: { th: 'ทบทวน thesis', en: 'review the thesis' },
}

/** Points lost for the latest AI recommendation about this holding (0 for HOLD / ADD / unknown). */
export function aiSignalPoints(s: AiSignal): number {
  const critical = s.severity === 'CRITICAL'
  switch (s.kind) {
    case 'SELL':
    case 'TRIM':
      return critical ? 15 : 10
    case 'SWITCH_FUND':
      return critical ? 15 : 10
    case 'REVIEW_THESIS':
      return critical ? 10 : 6
    default:
      return 0
  }
}

/* ───────────────────────────── WATCH-03 hygiene ───────────────────────────── */

export type HygieneHolding = {
  instrumentId: string
  symbol: string
  market: Market
  assetClass: AssetClass
  sector: string | null
  weightPct: number
  /** a thesis row exists */
  hasThesis: boolean
  /** days since the thesis was last reviewed; null = never */
  daysSinceReview: number | null
  /** days since the first purchase; null = unknown */
  heldDays: number | null
}

export type HygieneFlagType = 'TOO_SMALL' | 'OVERLAP' | 'THESIS_STALE' | 'TOO_MANY'
/** รวม / ตัด / เก็บ */
export type HygieneSuggestion = 'MERGE' | 'CUT' | 'KEEP'

export type HygieneFlag = {
  type: HygieneFlagType
  /** OVERLAP only */
  overlapKind?: 'SECTOR' | 'ETF'
  symbols: string[]
  instrumentIds: string[]
  suggestion: HygieneSuggestion
  /** symbol to merge into, when the suggestion is MERGE */
  mergeInto?: string
  reason: LText
  advice: LText
}

export type HygieneOptions = {
  minWeightPct: number
  thesisStaleDays: number
  /** IPS limit; null / undefined = not set */
  maxHoldings?: number | null
  /** a sector is crowded when it has at least this many single stocks … */
  sectorCrowdMinCount?: number
  /** … that together weigh at least this much (%) */
  sectorCrowdMinWeightPct?: number
  /** broad funds must weigh at least this much (%) before small stocks count as duplicated by them */
  etfCoreMinWeightPct?: number
}

export type HygieneReport = {
  flags: HygieneFlag[]
  byType: Record<HygieneFlagType, HygieneFlag[]>
  /** distinct symbols with at least one flag */
  flaggedSymbols: string[]
  holdingCount: number
}

const isSingleStock = (h: HygieneHolding) => h.assetClass === 'EQUITY'
const isBroadFund = (h: HygieneHolding) => h.assetClass === 'ETF' || h.assetClass === 'FUND_EQUITY'
/** instruments that deserve a written thesis */
export const needsThesis = (assetClass: AssetClass) => assetClass === 'EQUITY' || assetClass === 'ETF'

/**
 * WATCH-03 monthly hygiene check for one portfolio. Heuristics only (no ETF look-through data):
 *  - TOO_SMALL    weight below the threshold
 *  - OVERLAP      a crowded sector, or small single stocks next to a broad ETF of the same market
 *  - THESIS_STALE thesis not reviewed for N days (or never written although held that long)
 *  - TOO_MANY     more holdings than the IPS allows
 */
export function hygieneCheck(holdings: HygieneHolding[], opts: HygieneOptions): HygieneReport {
  const flags: HygieneFlag[] = []
  const held = holdings.filter((h) => h.weightPct > 0)
  const byWeight = [...held].sort((a, b) => b.weightPct - a.weightPct)
  const crowdCount = opts.sectorCrowdMinCount ?? 3
  const crowdWeight = opts.sectorCrowdMinWeightPct ?? 20
  const etfCore = opts.etfCoreMinWeightPct ?? 20
  const pct = (n: number) => f1(n)

  const broadFunds = byWeight.filter(isBroadFund)
  const coreFundFor = (h: HygieneHolding) => {
    const sameMarket = broadFunds.filter((f) => f.market === h.market && f.instrumentId !== h.instrumentId)
    const weight = sameMarket.reduce((a, f) => a + f.weightPct, 0)
    return weight >= etfCore ? sameMarket[0] : undefined
  }
  const biggerInSector = (h: HygieneHolding) =>
    byWeight.find((x) => x.instrumentId !== h.instrumentId && isSingleStock(x) && !!h.sector && x.sector === h.sector && x.weightPct >= opts.minWeightPct)

  // 1 — too small to matter
  const small = new Set<string>()
  for (const h of byWeight) {
    if (opts.minWeightPct <= 0 || h.weightPct >= opts.minWeightPct) continue
    small.add(h.instrumentId)
    const into = (isSingleStock(h) ? (coreFundFor(h) ?? biggerInSector(h)) : undefined)?.symbol
    flags.push({
      type: 'TOO_SMALL',
      symbols: [h.symbol],
      instrumentIds: [h.instrumentId],
      suggestion: into ? 'MERGE' : 'CUT',
      mergeInto: into,
      reason: {
        th: `${h.symbol} หนักแค่ ${pct(h.weightPct)}% ของพอร์ต (เกณฑ์ ${pct(opts.minWeightPct)}%) — ขึ้นหรือลงแรงแค่ไหนก็แทบไม่มีผล`,
        en: `${h.symbol} is only ${pct(h.weightPct)}% of the portfolio (threshold ${pct(opts.minWeightPct)}%) — it barely moves the result`,
      },
      advice: into
        ? { th: `รวมเข้า ${into} หรือเพิ่มน้ำหนักถ้ายังเชื่อมั่นจริง`, en: `Fold it into ${into}, or add to it if conviction is high` }
        : { th: 'ตัดออก หรือเพิ่มน้ำหนักให้ถึงเกณฑ์ถ้ายังเชื่อมั่น', en: 'Cut it, or build it up to a meaningful size' },
    })
  }

  // 2a — crowded sector
  const sectors = new Map<string, HygieneHolding[]>()
  for (const h of byWeight) {
    if (!isSingleStock(h) || !h.sector) continue
    sectors.set(h.sector, [...(sectors.get(h.sector) ?? []), h])
  }
  for (const [sector, list] of sectors) {
    const weight = list.reduce((a, h) => a + h.weightPct, 0)
    if (list.length < crowdCount || weight < crowdWeight) continue
    const keep = list[0]!
    flags.push({
      type: 'OVERLAP',
      overlapKind: 'SECTOR',
      symbols: list.map((h) => h.symbol),
      instrumentIds: list.map((h) => h.instrumentId),
      suggestion: 'MERGE',
      mergeInto: keep.symbol,
      reason: {
        th: `กลุ่ม ${sector} มี ${list.length} ตัว รวม ${pct(weight)}% ของพอร์ต — มักขึ้นลงพร้อมกัน จึงกระจายความเสี่ยงได้น้อยกว่าที่คิด`,
        en: `${list.length} holdings in ${sector} add up to ${pct(weight)}% — they tend to move together`,
      },
      advice: {
        th: `เก็บตัวที่มั่นใจที่สุด แล้วรวมตัวเล็กเข้า ${keep.symbol}`,
        en: `Keep the ones you trust most and fold the small ones into ${keep.symbol}`,
      },
    })
  }

  // 2b — small single stocks sitting next to a broad ETF of the same market
  const dupLimit = opts.minWeightPct * 2
  const dup = byWeight.filter((h) => isSingleStock(h) && !small.has(h.instrumentId) && h.weightPct < dupLimit && coreFundFor(h))
  if (dup.length > 0) {
    const etf = coreFundFor(dup[0]!)!
    flags.push({
      type: 'OVERLAP',
      overlapKind: 'ETF',
      symbols: dup.map((h) => h.symbol),
      instrumentIds: dup.map((h) => h.instrumentId),
      suggestion: 'MERGE',
      mergeInto: etf.symbol,
      reason: {
        th: `${dup.map((h) => h.symbol).join(', ')} ถือน้อยกว่า ${pct(dupLimit)}% ทั้งที่มี ${etf.symbol} เป็นแกนอยู่แล้ว — หุ้นใหญ่ส่วนมากอยู่ใน ETF ตลาดเดียวกันอยู่แล้ว`,
        en: `${dup.map((h) => h.symbol).join(', ')} are each under ${pct(dupLimit)}% while ${etf.symbol} already covers the market`,
      },
      advice: {
        th: `รวมเข้า ${etf.symbol} หรือถือให้มากพอจนต่างจาก ETF จริง ๆ`,
        en: `Fold into ${etf.symbol}, or hold enough for it to differ from the ETF`,
      },
    })
  }

  // 3 — thesis not reviewed
  for (const h of byWeight) {
    if (!needsThesis(h.assetClass) || opts.thesisStaleDays <= 0) continue
    if (h.hasThesis && h.daysSinceReview !== null && h.daysSinceReview > opts.thesisStaleDays) {
      flags.push({
        type: 'THESIS_STALE',
        symbols: [h.symbol],
        instrumentIds: [h.instrumentId],
        suggestion: 'KEEP',
        reason: {
          th: `${h.symbol} ไม่ได้ทบทวน thesis มา ${h.daysSinceReview} วัน (เกณฑ์ ${opts.thesisStaleDays} วัน)`,
          en: `${h.symbol}: thesis not reviewed for ${h.daysSinceReview} days (limit ${opts.thesisStaleDays})`,
        },
        advice: {
          th: 'อ่านเหตุผลที่ซื้ออีกครั้ง ถ้ายังจริง → เก็บ ถ้าไม่จริงแล้ว → ตัด',
          en: 'Re-read why you bought it: still true → keep, no longer true → cut',
        },
      })
    } else if ((!h.hasThesis || h.daysSinceReview === null) && h.heldDays !== null && h.heldDays > opts.thesisStaleDays) {
      flags.push({
        type: 'THESIS_STALE',
        symbols: [h.symbol],
        instrumentIds: [h.instrumentId],
        suggestion: 'KEEP',
        reason: h.hasThesis
          ? {
              th: `${h.symbol} ถือมา ${h.heldDays} วัน มี thesis แต่ยังไม่เคยทบทวน`,
              en: `${h.symbol}: held for ${h.heldDays} days, thesis never reviewed`,
            }
          : {
              th: `${h.symbol} ถือมา ${h.heldDays} วัน แต่ยังไม่เคยเขียน thesis`,
              en: `${h.symbol}: held for ${h.heldDays} days with no thesis`,
            },
        advice: {
          th: 'เขียนเหตุผลที่ถือสั้น ๆ ถ้าเขียนไม่ออก อาจไม่ควรถือต่อ',
          en: "Write down why you hold it — if you can't, maybe you shouldn't",
        },
      })
    }
  }

  // 4 — more holdings than the IPS allows
  const max = opts.maxHoldings ?? null
  if (max !== null && max > 0 && held.length > max) {
    const extra = held.length - max
    const candidates = byWeight.slice(-extra)
    flags.push({
      type: 'TOO_MANY',
      symbols: candidates.map((h) => h.symbol),
      instrumentIds: candidates.map((h) => h.instrumentId),
      suggestion: 'CUT',
      reason: {
        th: `ถืออยู่ ${held.length} ตัว เกินที่กำหนดไว้ในแผน (ไม่เกิน ${max} ตัว) อยู่ ${extra} ตัว`,
        en: `${held.length} holdings — ${extra} more than the ${max} your policy allows`,
      },
      advice: {
        th: `ตัวที่เล็กที่สุดคือ ${candidates.map((h) => h.symbol).join(', ')} — พิจารณาตัดหรือรวมเข้าตัวหลัก`,
        en: `The smallest are ${candidates.map((h) => h.symbol).join(', ')} — consider cutting or merging them`,
      },
    })
  }

  const byType: Record<HygieneFlagType, HygieneFlag[]> = { TOO_SMALL: [], OVERLAP: [], THESIS_STALE: [], TOO_MANY: [] }
  for (const f of flags) byType[f.type].push(f)
  return {
    flags,
    byType,
    flaggedSymbols: [...new Set(flags.flatMap((f) => f.symbols))],
    holdingCount: held.length,
  }
}

/* ───────────────────────────── WATCH-04 concentration (light) ───────────────────────────── */

export type ConcentrationHolding = { symbol: string; sector: string | null; assetClass: AssetClass; valueThb: number }

export type ConcentrationSlice = { key: string; valueThb: number; weightPct: number; count: number }

export type ConcentrationReport = {
  totalThb: number
  /** one slice per symbol (the same symbol in several portfolios is merged), largest first */
  holdings: ConcentrationSlice[]
  /** one slice per sector, largest first; holdings without a sector fall under `unknownSector` */
  sectors: ConcentrationSlice[]
  top1Pct: number
  top5Pct: number
  top10Pct: number
  /** 1 ÷ Σ w² — "as diversified as N equally weighted holdings" */
  effectiveHoldings: number
}

const r2 = (n: number) => Math.round(n * 100) / 100

/** WATCH-04: weight per holding, per sector and the top-N share. */
export function concentration(holdings: ConcentrationHolding[], unknownSector = 'ไม่ระบุกลุ่ม'): ConcentrationReport {
  const total = holdings.reduce((a, h) => a + Math.max(0, h.valueThb), 0)
  const group = (keyOf: (h: ConcentrationHolding) => string): ConcentrationSlice[] => {
    const m = new Map<string, { valueThb: number; count: number }>()
    for (const h of holdings) {
      if (h.valueThb <= 0) continue
      const cur = m.get(keyOf(h)) ?? { valueThb: 0, count: 0 }
      cur.valueThb += h.valueThb
      cur.count += 1
      m.set(keyOf(h), cur)
    }
    return [...m]
      .map(([key, v]) => ({ key, valueThb: r2(v.valueThb), weightPct: total > 0 ? r2((v.valueThb / total) * 100) : 0, count: v.count }))
      .sort((a, b) => b.valueThb - a.valueThb)
  }
  const bySymbol = group((h) => h.symbol)
  const bySector = group((h) => (h.assetClass === 'ETF' ? 'ETF' : (h.sector ?? unknownSector)))
  const top = (n: number) => r2(bySymbol.slice(0, n).reduce((a, s) => a + s.weightPct, 0))
  const hhi = bySymbol.reduce((a, s) => a + (s.weightPct / 100) ** 2, 0)
  return {
    totalThb: r2(total),
    holdings: bySymbol,
    sectors: bySector,
    top1Pct: top(1),
    top5Pct: top(5),
    top10Pct: top(10),
    effectiveHoldings: hhi > 0 ? r2(1 / hhi) : 0,
  }
}

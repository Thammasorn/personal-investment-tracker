/**
 * Ideas ↔ AI contract (IDEA-08 proposed): the facts Claude gets before it proposes ideas or
 * researches a name — the owner's styles, the market regime, and every lens check of the names
 * already held or followed. Served by `GET /api/ai/ideas-context` and the MCP tool of the same
 * purpose. No names, e-mails or amounts (AI-01); weights are percentages.
 */
import { scrubText } from '@/domain/ai-report'
import type { ISODate } from '@/domain/dates'
import { LENSES, resolveLensThresholds, type Lens, type LensCheck, type LensFit } from '@/domain/lenses'
import type { LensThresholds } from '@/domain/defaults'
import type { MacroForAi } from '@/domain/macro'
import { MAX_IDEAS_PER_REPORT } from '@/domain/stock-ideas'
import { macroForAi } from '@/server/market/macro'
import { getIdeasBoard } from './lenses'
import { excludedIdeaKeys, listStockIdeas } from './store'

/** 2: lens checks of the universe carry only code · state · value; their text, threshold and unit moved to `check_guide`. */
export const IDEAS_CONTEXT_VERSION = 2

type CheckFact = { code: string; text: string; state: LensCheck['state']; value: number | null; threshold: number | null; unit: string; as_of: ISODate | null; proxy?: true; note?: string }
/** One lens check of one instrument — kept small: nine lenses × every name adds up. `check_guide[code]` says what it means. */
type LensCheckFact = { code: string; state: LensCheck['state']; value: number | null; as_of?: ISODate; proxy?: true; note?: string }

export type IdeasContext = {
  version: number
  as_of: ISODate
  /** lenses the owner picked ("สไตล์ของฉัน"); empty = no preference */
  styles: Lens[]
  style_note: string | null
  thresholds: LensThresholds
  lens_guide: Record<Lens, string>
  /** what each check code of `universe[].lenses` measures, and the threshold and unit it is held against */
  check_guide: Record<string, { text: string; threshold: number | null; unit: string }>
  market_regime: { market: 'US' | 'TH'; index: string; state: string; as_of: ISODate | null; checks: CheckFact[] }[]
  /** MKT-08 (proposed): US economic backdrop from FRED — facts; null until the first refresh */
  us_macro: MacroForAi | null
  universe: {
    symbol: string
    market: string
    name: string
    asset_class: string
    sector: string | null
    held: boolean
    followed: boolean
    weight_of_total_pct: number
    price_date: ISODate | null
    fundamentals_as_of: ISODate | null
    lenses: Partial<Record<Lens, { fit: LensFit; passed: number; known: number; total: number; checks: LensCheckFact[] }>>
  }[]
  /** "MARKET:SYMBOL" — held, followed, planned or recently dismissed: do not propose */
  exclude: string[]
  recent_ideas: { symbol: string; market: string; status: string; date: ISODate; headline: string }[]
  max_ideas: number
}

const LENS_GUIDE: Record<Lens, string> = {
  MOMENTUM: 'ราคาที่ขึ้นแรงใน 6–12 เดือนมักไปต่อ: ผลตอบแทน 12 เดือนไม่นับเดือนล่าสุด, ชนะดัชนี, อยู่เหนือเส้น 50/200 วัน, ใกล้จุดสูงสุด 1 ปี',
  GROWTH: 'กิจการที่โตจริงและทำกำไรได้ดี: รายได้และกำไรโต, ROE สูง, อัตรากำไรไม่ลด',
  GARP: 'โตดีในราคาที่สมเหตุสมผล (Peter Lynch): กำไรต่อหุ้นโต 10–50% ต่อปี, PEG = P/E ÷ (อัตราโต + อัตราปันผล) ไม่เกิน 1, ไตรมาสล่าสุดยังโต, หนี้ไม่มาก',
  VALUE: 'จ่ายถูกเทียบกับกำไร ทรัพย์สิน และเงินสดที่กิจการทำได้: P/E, P/B, กระแสเงินสดอิสระ, หนี้ไม่มาก',
  QUALITY: 'กิจการคุณภาพ: กำไรขั้นต้นเทียบสินทรัพย์สูง, ROE และ ROCE สูง, มีกำไรทุกปีและไม่แกว่งแรง, กำไรมาเป็นเงินสด, หนี้น้อย, ไม่ออกหุ้นเพิ่ม',
  FSCORE: 'F-Score 9 ข้อของ Piotroski จากงบสองปีติดกัน (8–9 แข็งแรง, 0–2 อ่อน): กำไร, กระแสเงินสด, หนี้ระยะยาว, สภาพคล่อง, การออกหุ้น, อัตรากำไรขั้นต้น, การใช้สินทรัพย์ — ไม่ใช้กับสถาบันการเงิน',
  DIVIDEND: 'ปันผลที่สม่ำเสมอและจ่ายไหว: อัตราปันผล, จ่ายครบทุกปี, ไม่ลดปันผล, เพิ่มปันผลต่อเนื่อง, จ่ายไม่เกินกำไรและมีเงินสดรองรับ',
  LOW_VOL: 'ราคาแกว่งน้อยกว่าตลาด: ความผันผวน 1 ปีเทียบดัชนี, beta ไม่เกิน 1, ช่วงที่ลงลึกที่สุดในรอบปี — ใช้เป็นสัญญาณเตือนหุ้นหวือหวามากกว่าเหตุผลซื้อ',
  CANSLIM: 'เกณฑ์ 7 ข้อของ William O\'Neil: กำไรไตรมาสล่าสุด (C), กำไรรายปี (A), ของใหม่/จุดสูงสุดใหม่ (N), แรงซื้อ (S), ตัวนำ (L), สถาบัน (I), ทิศทางตลาด (M)',
}

const factOf = (c: LensCheck): CheckFact => ({
  code: c.code,
  text: c.label.th,
  state: c.state,
  value: c.value,
  threshold: c.threshold,
  unit: c.unit,
  as_of: c.asOf,
  ...(c.proxy ? { proxy: true as const } : {}),
  ...(c.detail ? { note: c.detail.th } : {}),
})

const lensFactOf = (c: LensCheck): LensCheckFact => ({
  code: c.code,
  state: c.state,
  value: c.value,
  ...(c.asOf ? { as_of: c.asOf } : {}),
  ...(c.proxy ? { proxy: true as const } : {}),
  ...(c.detail ? { note: c.detail.th } : {}),
})

export async function buildIdeasContext(userId: string): Promise<IdeasContext> {
  const board = await getIdeasBoard(userId)
  const checkGuide: IdeasContext['check_guide'] = {}
  for (const r of board.rows) for (const l of r.lenses) for (const c of l.checks) checkGuide[c.code] ??= { text: c.label.th, threshold: c.threshold, unit: c.unit }
  const [exclude, recent, usMacro] = await Promise.all([
    excludedIdeaKeys(userId, board.today),
    listStockIdeas(userId, { limit: 30 }),
    macroForAi(board.today).catch(() => null),
  ])
  return {
    version: IDEAS_CONTEXT_VERSION,
    as_of: board.today,
    styles: board.settings.styles,
    style_note: scrubText(board.settings.note),
    thresholds: resolveLensThresholds(board.settings.thresholds),
    lens_guide: LENS_GUIDE,
    check_guide: checkGuide,
    market_regime: board.regimes.map((r) => ({ market: r.market, index: r.indexSymbol, state: r.state, as_of: r.asOf, checks: r.checks.map(factOf) })),
    us_macro: usMacro,
    universe: board.rows.map((r) => ({
      symbol: r.symbol,
      market: r.market,
      name: r.name,
      asset_class: r.assetClass,
      sector: r.sector,
      held: r.held,
      followed: r.followed,
      weight_of_total_pct: r.weightOfTotalPct,
      price_date: r.priceDate,
      fundamentals_as_of: r.fundamentals.asOf,
      lenses: Object.fromEntries(
        LENSES.flatMap((lens) => {
          const l = r.lenses.find((x) => x.lens === lens)
          return l ? [[lens, { fit: l.fit, passed: l.passed, known: l.known, total: l.total, checks: l.checks.map(lensFactOf) }]] : []
        }),
      ),
    })),
    exclude: [...exclude].sort(),
    recent_ideas: recent.map((i) => ({ symbol: i.symbol, market: i.market, status: i.status, date: i.asOf, headline: i.headline })),
    max_ideas: Math.min(5, MAX_IDEAS_PER_REPORT),
  }
}

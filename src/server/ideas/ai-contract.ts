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
import { MAX_IDEAS_PER_REPORT } from '@/domain/stock-ideas'
import { getIdeasBoard } from './lenses'
import { excludedIdeaKeys, listStockIdeas } from './store'

export const IDEAS_CONTEXT_VERSION = 1

type CheckFact = { code: string; text: string; state: LensCheck['state']; value: number | null; threshold: number | null; unit: string; as_of: ISODate | null; proxy?: true; note?: string }

export type IdeasContext = {
  version: number
  as_of: ISODate
  /** lenses the owner picked ("สไตล์ของฉัน"); empty = no preference */
  styles: Lens[]
  style_note: string | null
  thresholds: LensThresholds
  lens_guide: Record<Lens, string>
  market_regime: { market: 'US' | 'TH'; index: string; state: string; as_of: ISODate | null; checks: CheckFact[] }[]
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
    lenses: Partial<Record<Lens, { fit: LensFit; passed: number; known: number; total: number; checks: CheckFact[] }>>
  }[]
  /** "MARKET:SYMBOL" — held, followed, planned or recently dismissed: do not propose */
  exclude: string[]
  recent_ideas: { symbol: string; market: string; status: string; date: ISODate; headline: string }[]
  max_ideas: number
}

const LENS_GUIDE: Record<Lens, string> = {
  MOMENTUM: 'ราคาที่ขึ้นแรงใน 6–12 เดือนมักไปต่อ: ผลตอบแทน 12 เดือนไม่นับเดือนล่าสุด, ชนะดัชนี, อยู่เหนือเส้น 50/200 วัน, ใกล้จุดสูงสุด 1 ปี',
  GROWTH: 'กิจการที่โตจริงและทำกำไรได้ดี: รายได้และกำไรโต, ROE สูง, อัตรากำไรไม่ลด',
  VALUE: 'จ่ายถูกเทียบกับกำไร ทรัพย์สิน และเงินสดที่กิจการทำได้: P/E, P/B, กระแสเงินสดอิสระ, หนี้ไม่มาก',
  DIVIDEND: 'ปันผลที่สม่ำเสมอและจ่ายไหว: อัตราปันผล, จ่ายครบทุกปี, ไม่ลดปันผล, จ่ายไม่เกินกำไรและมีเงินสดรองรับ',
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

export async function buildIdeasContext(userId: string): Promise<IdeasContext> {
  const board = await getIdeasBoard(userId)
  const [exclude, recent] = await Promise.all([excludedIdeaKeys(userId, board.today), listStockIdeas(userId, { limit: 30 })])
  return {
    version: IDEAS_CONTEXT_VERSION,
    as_of: board.today,
    styles: board.settings.styles,
    style_note: scrubText(board.settings.note),
    thresholds: resolveLensThresholds(board.settings.thresholds),
    lens_guide: LENS_GUIDE,
    market_regime: board.regimes.map((r) => ({ market: r.market, index: r.indexSymbol, state: r.state, as_of: r.asOf, checks: r.checks.map(factOf) })),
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
          return l ? [[lens, { fit: l.fit, passed: l.passed, known: l.known, total: l.total, checks: l.checks.map(factOf) }]] : []
        }),
      ),
    })),
    exclude: [...exclude].sort(),
    recent_ideas: recent.map((i) => ({ symbol: i.symbol, market: i.market, status: i.status, date: i.asOf, headline: i.headline })),
    max_ideas: Math.min(5, MAX_IDEAS_PER_REPORT),
  }
}

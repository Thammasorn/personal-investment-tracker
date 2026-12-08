/**
 * WATCH-04 extended / AI-15 (proposed) — exposure level by level: all portfolios together, then
 * each portfolio. ETFs / funds are looked through with the compositions Claude reported in its
 * weekly FULL analyses (AI module). Thresholds come from settings (`maxSingleNamePct`,
 * `maxSectorPct`, `maxCountryPct`, `maxCurrencyPct`) — never hard-coded.
 *
 * Action items (`evaluateConcentration`, from the WATCH rules):
 *   CONCENTRATION  total level over a threshold   NORMAL  concentration:<dimension>:<key>
 * expire by themselves once the weight is back under the line.
 */
import type { Composition } from '@/domain/ai-research'
import type { ISODate } from '@/domain/dates'
import type { ExposureDimension, PortfolioType } from '@/domain/enums'
import { computeExposure, type ExposureHolding, type ExposureLevel, type ExposureThresholds } from '@/domain/exposure'
import { formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { resolveActions, upsertAction } from '@/server/core/inbox'
import type { RuleContext } from '@/server/core/rules'
import { getSettings } from '@/server/core/settings'
import { getValuation, type PortfolioView, type Valuation } from '@/server/core/valuation'

export type ExposureOverview = {
  total: ExposureLevel & { drawdownPct: number | null }
  portfolios: { id: string; name: string; type: PortfolioType; weightOfTotalPct: number; drawdownPct: number; level: ExposureLevel }[]
  thresholds: ExposureThresholds
  priceAsOf: ISODate | null
  /** instruments looked through */
  compositions: number
}

/** Portfolio-level views flag only what a single portfolio can fix (a US portfolio is 100 % USD by design). */
const PORTFOLIO_FLAGS: readonly ExposureDimension[] = ['SINGLE_NAME', 'SECTOR']

function holdingsOf(p: PortfolioView): ExposureHolding[] {
  const out: ExposureHolding[] = p.holdings
    .filter((h) => h.valueThb > 0)
    .map((h) => ({
      instrumentId: h.instrumentId,
      symbol: h.symbol,
      name: h.name,
      market: h.market,
      currency: h.currency,
      assetClass: h.assetClass,
      sector: h.sector,
      valueThb: h.valueThb,
    }))
  if (p.cashThb > 0) {
    out.push({ instrumentId: `cash:${p.currency}`, symbol: `เงินสด ${p.currency}`, name: 'เงินสด', market: 'CASH', currency: p.currency, assetClass: 'CASH', sector: null, valueThb: p.cashThb })
  }
  return out
}

async function compositionsFor(userId: string): Promise<Map<string, Composition>> {
  try {
    return await (await import('@/server/ai/research')).getLatestCompositions(userId)
  } catch (e) {
    console.warn('[watch/exposure] compositions unavailable', e)
    return new Map()
  }
}

export function exposureThresholds(t: { maxSingleNamePct: number; maxSectorPct: number; maxCountryPct: number; maxCurrencyPct: number }): ExposureThresholds {
  return { maxSingleNamePct: t.maxSingleNamePct, maxSectorPct: t.maxSectorPct, maxCountryPct: t.maxCountryPct, maxCurrencyPct: t.maxCurrencyPct }
}

export async function getExposure(
  userId: string,
  opts: { valuation?: Valuation; thresholds?: ExposureThresholds; compositions?: Map<string, Composition> } = {},
): Promise<ExposureOverview> {
  const v = opts.valuation ?? (await getValuation(userId))
  const thresholds = opts.thresholds ?? exposureThresholds((await getSettings(userId)).resolvedThresholds)
  const compositions = opts.compositions ?? (await compositionsFor(userId))
  const live = v.portfolios.filter((p) => p.valueThb > 0)
  const total = computeExposure(live.flatMap(holdingsOf), compositions, thresholds)
  return {
    total: { ...total, drawdownPct: null },
    portfolios: live
      .map((p) => ({
        id: p.id,
        name: p.name,
        type: p.type,
        weightOfTotalPct: p.weightOfTotalPct,
        drawdownPct: p.drawdownPct,
        level: computeExposure(holdingsOf(p), compositions, thresholds, { flagDimensions: PORTFOLIO_FLAGS }),
      }))
      .sort((a, b) => b.level.valueThb - a.level.valueThb),
    thresholds,
    priceAsOf: v.priceAsOf,
    compositions: compositions.size,
  }
}

const DIM_TH: Record<ExposureDimension, string> = {
  SINGLE_NAME: 'บริษัทเดียว',
  SECTOR: 'กลุ่มอุตสาหกรรม',
  COUNTRY: 'ประเทศ',
  CURRENCY: 'สกุลเงิน',
  ASSET_CLASS: 'ประเภทสินทรัพย์',
}

const WHY: Record<ExposureDimension, string> = {
  SINGLE_NAME: 'ถ้าบริษัทนี้มีข่าวร้าย พอร์ตทั้งก้อนจะลดลงแรงตามไปด้วย',
  SECTOR: 'หุ้นในกลุ่มเดียวกันมักขึ้นลงพร้อมกัน ข่าวร้ายของกลุ่มจะกระทบหลายตัวพร้อมกัน',
  COUNTRY: 'เศรษฐกิจหรือการเมืองของประเทศเดียวจะกำหนดผลตอบแทนเกือบทั้งพอร์ต',
  CURRENCY: 'ถ้าเงินบาทแข็งค่า มูลค่าในสกุลนี้จะลดลงพร้อมกันหมดเมื่อแปลงกลับเป็นบาท',
  ASSET_CLASS: '',
}

/** WATCH rules: a CONCENTRATION card per total-level flag. */
export async function evaluateConcentration(ctx: RuleContext): Promise<void> {
  const { userId, valuation, settings } = ctx
  const overview = await getExposure(userId, { valuation, thresholds: exposureThresholds(settings.resolvedThresholds) })
  const keep: string[] = []
  for (const f of overview.total.flags) {
    const key = `concentration:${f.dimension}:${f.key}`
    keep.push(key)
    const via = f.dimension === 'SINGLE_NAME' ? overview.total.lookThrough.find((r) => r.key === f.key) : undefined
    await upsertAction(userId, {
      source: 'RULE',
      kind: 'CONCENTRATION',
      severity: 'NORMAL',
      dedupeKey: key,
      title: `กระจุกตัว: ${f.key} คิดเป็น ${formatPct(f.weightPct, { dp: 1 })} ของทุกพอร์ต (เกณฑ์ ${formatPct(f.limitPct, { dp: 0 })})`,
      body: [
        `${DIM_TH[f.dimension]} "${f.key}" มีน้ำหนัก ${formatPct(f.weightPct, { dp: 1 })} เมื่อรวมทุกพอร์ต เกินเกณฑ์ที่ตั้งไว้ ${formatPct(f.limitPct, { dp: 0 })}`,
        via && via.viaPct > 0
          ? `ในจำนวนนี้ ${formatPct(via.directPct, { dp: 1 })} ถือเอง และ ${formatPct(via.viaPct, { dp: 1 })} อยู่ใน ${via.via.map((x) => x.symbol).join(', ')}`
          : null,
        WHY[f.dimension],
        'ดูภาพรวมทีละชั้นและแผนโยกย้ายที่ AI เสนอ แล้วตัดสินใจว่าจะลด หรือยอมรับความเสี่ยงนี้ (ปรับเกณฑ์ได้ในตั้งค่า)',
      ]
        .filter(Boolean)
        .join('\n'),
      ref: { href: routes.aiPortfolio() },
      payload: { dimension: f.dimension, key: f.key, weightPct: f.weightPct, limitPct: f.limitPct, via: via?.via ?? [] },
    })
  }
  await resolveActions(userId, 'concentration:', keep)
}

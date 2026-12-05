/**
 * WATCH rule evaluator (WATCH-01/03/05, Flow D).
 *
 *   HYGIENE        monthly check, one card per portfolio   NORMAL  hygiene:<portfolioId>:<YYYY-MM>
 *   THESIS_REVIEW  review date of a held stock passed       NORMAL  thesis:<instrumentId>:<reviewDate>
 *   WATCHLIST_HIT  price ≤ target buy price                 NORMAL  watchlist:<itemId>:<YYYY-MM>
 *
 * Everything that is no longer true is expired through `resolveActions`.
 */
import { and, eq, inArray, isNotNull, lte } from 'drizzle-orm'
import { db } from '@/db'
import { instruments, theses, watchlistItems } from '@/db/schema'
import { diffDays, monthKey } from '@/domain/dates'
import type { HygieneFlagType } from '@/domain/health'
import { formatDate, formatMoney, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { resolveActions, upsertAction } from '@/server/core/inbox'
import { getLatestPrices } from '@/server/core/prices'
import type { RuleContext } from '@/server/core/rules'
import { getHealthReport } from './health'
import { watchDistance } from './watchlist'

const FLAG_TITLE: Record<HygieneFlagType, string> = {
  TOO_SMALL: 'ตัวเล็กเกินไป',
  OVERLAP: 'ซ้ำซ้อนกัน',
  THESIS_STALE: 'ไม่ได้ทบทวน thesis',
  TOO_MANY: 'จำนวนหุ้นเกินแผน',
}

export async function evaluate(ctx: RuleContext): Promise<void> {
  const { userId, today, valuation, settings } = ctx
  const month = monthKey(today)
  const { minWeightPct, thesisStaleDays } = settings.resolvedThresholds

  /* ── HYGIENE (WATCH-03) ── */
  const report = await getHealthReport(userId, valuation)
  const hygieneKeys: string[] = []
  for (const h of report.hygiene) {
    if (h.flags.length === 0) continue
    const symbolsOf = (type: HygieneFlagType) => [...new Set(h.flags.filter((f) => f.type === type).flatMap((f) => f.symbols))]
    const small = symbolsOf('TOO_SMALL')
    const overlap = h.flags.filter((f) => f.type === 'OVERLAP')
    const stale = symbolsOf('THESIS_STALE')
    const tooMany = h.flags.find((f) => f.type === 'TOO_MANY')
    const lines: string[] = []
    if (small.length) lines.push(`• ${FLAG_TITLE.TOO_SMALL} (น้ำหนักต่ำกว่า ${formatPct(minWeightPct, { dp: 0 })}) ${small.length} ตัว: ${small.join(', ')}`)
    for (const f of overlap) lines.push(`• ${FLAG_TITLE.OVERLAP}: ${f.symbols.join(', ')}${f.mergeInto ? ` → พิจารณารวมเข้า ${f.mergeInto}` : ''}`)
    if (stale.length) lines.push(`• ${FLAG_TITLE.THESIS_STALE}เกิน ${thesisStaleDays} วัน (หรือยังไม่เคยเขียน) ${stale.length} ตัว: ${stale.join(', ')}`)
    if (tooMany) lines.push(`• ${FLAG_TITLE.TOO_MANY}: ถือ ${h.holdingCount} ตัว แผนกำหนดไม่เกิน ${h.maxHoldings} ตัว — ตัวเล็กสุดคือ ${tooMany.symbols.join(', ')}`)
    const key = `hygiene:${h.portfolioId}:${month}`
    hygieneKeys.push(key)
    await upsertAction(userId, {
      source: 'RULE',
      kind: 'HYGIENE',
      severity: 'NORMAL',
      dedupeKey: key,
      title: `ตรวจสุขภาพพอร์ต "${h.portfolioName}" ประจำเดือน — ${h.flaggedSymbols.length} ตัวควรพิจารณารวม/ตัด`,
      body: [
        ...lines,
        'หุ้นเยอะและเล็กเกินไปทำให้ตามไม่ไหวและไม่ช่วยผลตอบแทน — ไล่ดูทีละตัวแล้วเลือก เก็บ / รวม / ตัด (ใช้เวลาราว 10 นาที)',
      ].join('\n'),
      ref: { portfolioId: h.portfolioId, href: routes.watchTab('hygiene', h.portfolioId) },
      payload: {
        portfolioId: h.portfolioId,
        holdingCount: h.holdingCount,
        maxHoldings: h.maxHoldings,
        symbols: h.flaggedSymbols,
        tooSmall: small,
        thesisStale: stale,
        flags: h.flags.map((f) => ({ type: f.type, symbols: f.symbols, suggestion: f.suggestion, mergeInto: f.mergeInto ?? null, reason: f.reason.th })),
      },
    })
  }
  await resolveActions(userId, 'hygiene:', hygieneKeys)

  /* ── THESIS_REVIEW (WATCH-01) ── */
  const heldIds = [...new Set(valuation.portfolios.flatMap((p) => p.holdings.map((h) => h.instrumentId)))]
  const thesisKeys: string[] = []
  if (heldIds.length) {
    const due = await db
      .select({ thesis: theses, symbol: instruments.symbol })
      .from(theses)
      .innerJoin(instruments, eq(instruments.id, theses.instrumentId))
      .where(and(eq(theses.userId, userId), inArray(theses.instrumentId, heldIds), isNotNull(theses.nextReviewDate), lte(theses.nextReviewDate, today)))
    for (const { thesis: t, symbol } of due) {
      const late = diffDays(t.nextReviewDate!, today)
      const key = `thesis:${t.instrumentId}:${t.nextReviewDate}`
      thesisKeys.push(key)
      await upsertAction(userId, {
        source: 'RULE',
        kind: 'THESIS_REVIEW',
        severity: 'NORMAL',
        dedupeKey: key,
        dueDate: t.nextReviewDate!,
        title: `ถึงเวลาทบทวน thesis ของ ${symbol}${late > 0 ? ` (เลยมา ${late} วัน)` : ''}`,
        body: [
          t.reason ? `เหตุผลที่ถือ: ${t.reason}` : 'ยังไม่ได้เขียนเหตุผลที่ถือ',
          t.exitCondition ? `จะขายเมื่อ: ${t.exitCondition}` : null,
          `นัดทบทวนไว้วันที่ ${formatDate(t.nextReviewDate, 'th')} — อ่านแล้วถามตัวเองว่ายังจริงอยู่ไหม จากนั้นกด "ทบทวนแล้ว" เพื่อตั้งวันถัดไป`,
        ]
          .filter(Boolean)
          .join('\n'),
        ref: { instrumentId: t.instrumentId, href: routes.thesis() },
        payload: { instrumentId: t.instrumentId, symbol, nextReviewDate: t.nextReviewDate, overdueDays: late },
      })
    }
  }
  await resolveActions(userId, 'thesis:', thesisKeys)

  /* ── WATCHLIST_HIT (WATCH-05) ── */
  const items = await db
    .select({ item: watchlistItems, inst: instruments })
    .from(watchlistItems)
    .innerJoin(instruments, eq(instruments.id, watchlistItems.instrumentId))
    .where(and(eq(watchlistItems.userId, userId), isNotNull(watchlistItems.targetBuyPrice)))
  const prices = await getLatestPrices(
    items.map((i) => i.inst.id),
    today,
  )
  const watchKeys: string[] = []
  for (const { item, inst } of items) {
    const q = prices.get(inst.id)
    const target = Number(item.targetBuyPrice)
    const { hit, distancePct } = watchDistance(q ? q.close.toNumber() : null, target)
    if (!hit || !q) {
      if (item.alertedAt) await db.update(watchlistItems).set({ alertedAt: null }).where(eq(watchlistItems.id, item.id))
      continue
    }
    const money = (n: number) => formatMoney(n, { currency: inst.currency })
    const key = `watchlist:${item.id}:${month}`
    watchKeys.push(key)
    const res = await upsertAction(userId, {
      source: 'RULE',
      kind: 'WATCHLIST_HIT',
      severity: 'NORMAL',
      dedupeKey: key,
      notify: true,
      title: `${inst.symbol} ลงมาถึงราคาที่อยากซื้อแล้ว — ${money(q.close.toNumber())} (ตั้งไว้ ${money(target)})`,
      body: [
        `ราคาล่าสุด ณ ${formatDate(q.date, 'th')} ต่ำกว่าราคาเป้าซื้อ ${formatPct(Math.abs(distancePct ?? 0), { dp: 1 })}`,
        item.note ? `โน้ตที่เขียนไว้: ${item.note}` : null,
        'ก่อนซื้อ: เหตุผลยังเหมือนเดิมไหม และซื้อแล้วสัดส่วนพอร์ตยังอยู่ในแผนหรือเปล่า — ถ้าซื้อ ให้บันทึกรายการหลังทำที่โบรกเกอร์',
      ]
        .filter(Boolean)
        .join('\n'),
      ref: { instrumentId: inst.id, href: routes.watchlist() },
      payload: { watchlistItemId: item.id, instrumentId: inst.id, symbol: inst.symbol, price: q.close.toNumber(), targetBuyPrice: target, priceDate: q.date },
    })
    if (res.created || !item.alertedAt) await db.update(watchlistItems).set({ alertedAt: new Date() }).where(eq(watchlistItems.id, item.id))
  }
  await resolveActions(userId, 'watchlist:', watchKeys)
}

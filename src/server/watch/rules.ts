/**
 * WATCH rule evaluator (WATCH-01/03/13/14, Flow D).
 *
 *   HYGIENE        monthly check, one card per portfolio   NORMAL  hygiene:<portfolioId>:<YYYY-MM>
 *   THESIS_REVIEW  review date of a held stock passed       NORMAL  thesis:<instrumentId>:<reviewDate>
 *   WATCHLIST_HIT  buy-plan conditions met (READY)          NORMAL  watchlist:<itemId>:<trancheId|plan>:<YYYY-MM-DD>
 *                  re-raised no more often than the plan's cooldown (./buy-plans)
 *   CONCENTRATION  all portfolios over a threshold          NORMAL  concentration:<dimension>:<key>  (./exposure)
 *
 * Everything that is no longer true is expired through `resolveActions`.
 */
import { and, eq, inArray, isNotNull, lte } from 'drizzle-orm'
import { db } from '@/db'
import { instruments, theses } from '@/db/schema'
import { diffDays, monthKey } from '@/domain/dates'
import type { HygieneFlagType } from '@/domain/health'
import { formatDate, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { resolveActions, upsertAction } from '@/server/core/inbox'
import type { RuleContext } from '@/server/core/rules'
import { evaluateBuyPlans } from './buy-plans'
import { evaluateConcentration } from './exposure'
import { getHealthReport } from './health'

const FLAG_TITLE: Record<HygieneFlagType, string> = {
  TOO_SMALL: 'ตัวเล็กเกินไป',
  OVERLAP: 'ซ้ำซ้อนกัน',
  THESIS_STALE: 'ไม่ได้ทบทวน thesis',
  TOO_MANY: 'จำนวนหุ้นเกินแผน',
}

/**
 * Title counts holdings flagged as too small / overlapping / over the limit; a missing or stale
 * thesis is counted separately so a portfolio does not read as "13 to review". The rule only
 * states facts — what to keep, merge or cut is proposed by Claude (flags go out in the AI
 * snapshot as `hygiene_flags`) and decided by the user.
 */
export function hygieneTitle(
  portfolioName: string,
  flags: { type: HygieneFlagType; symbols: string[] }[],
  staleCount: number,
): string {
  const cut = new Set(flags.filter((f) => f.type !== 'THESIS_STALE').flatMap((f) => f.symbols))
  const parts: string[] = []
  if (cut.size) parts.push(`${cut.size} ตัวควรทบทวน`)
  if (staleCount) parts.push(`${staleCount} ตัวควรทบทวน thesis`)
  return `ตรวจสุขภาพพอร์ต "${portfolioName}" ประจำเดือน — ${parts.join(' · ')}`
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
    for (const f of overlap) lines.push(`• ${FLAG_TITLE.OVERLAP}: ${f.symbols.join(', ')} — ${f.reason.th}`)
    if (stale.length) lines.push(`• ${FLAG_TITLE.THESIS_STALE}เกิน ${thesisStaleDays} วัน (หรือยังไม่เคยเขียน) ${stale.length} ตัว: ${stale.join(', ')}`)
    if (tooMany) lines.push(`• ${FLAG_TITLE.TOO_MANY}: ถือ ${h.holdingCount} ตัว แผนกำหนดไม่เกิน ${h.maxHoldings} ตัว — ตัวเล็กสุดคือ ${tooMany.symbols.join(', ')}`)
    const key = `hygiene:${h.portfolioId}:${month}`
    hygieneKeys.push(key)
    await upsertAction(userId, {
      source: 'RULE',
      kind: 'HYGIENE',
      severity: 'NORMAL',
      dedupeKey: key,
      title: hygieneTitle(h.portfolioName, h.flags, stale.length),
      body: [
        ...lines,
        'หุ้นเยอะและเล็กเกินไปทำให้ตามไม่ไหวและไม่ช่วยผลตอบแทน — ไล่ดูทีละตัวแล้วเลือก เก็บ / เพิ่ม / รวม / ตัด (ใช้เวลาราว 10 นาที)',
        'ข้อนี้เป็นการตรวจอัตโนมัติจากตัวเลขในพอร์ต ไม่ได้เลือกแทนคุณ — Claude จะเสนอว่าตัวไหนควรรวมหรือตัดพร้อมจำนวนเงินในรายงานรอบถัดไป (ดูได้ที่แท็บจัดระเบียบพอร์ต)',
      ].join('\n'),
      ref: { portfolioId: h.portfolioId, href: routes.watchTab('hygiene', h.portfolioId) },
      payload: {
        portfolioId: h.portfolioId,
        holdingCount: h.holdingCount,
        maxHoldings: h.maxHoldings,
        symbols: h.flaggedSymbols,
        tooSmall: small,
        thesisStale: stale,
        flags: h.flags.map((f) => ({ flagType: FLAG_TITLE[f.type], symbols: f.symbols.join(', '), reason: f.reason.th })),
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

  /* ── WATCHLIST_HIT (WATCH-13/14): conditional buy plans, see ./buy-plans ── */
  await evaluateBuyPlans(ctx)

  /* ── CONCENTRATION (WATCH-04 / AI-15): look-through exposure of all portfolios ── */
  await evaluateConcentration(ctx)
}

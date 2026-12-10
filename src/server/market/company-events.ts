/**
 * Company calendar from FMP (MKT-03, MKT-05): the next earnings release of each tracked US stock
 * (→ `instruments.meta.earnings`) and dividend pay dates — including dividends already declared
 * but not yet past their ex-date — for tracked US stocks and ETFs (→ `dividend_events`).
 *
 * Budget: the free plan allows 250 requests a day and covers only a fixed list of large names.
 * Each symbol is asked at most once a Bangkok day (two requests); a symbol the plan does not
 * cover (HTTP 402) is marked `meta.fmp.unsupported` and asked again after a month (`force` asks
 * at once — e.g. from a script after upgrading the plan).
 */
import { and, asc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { dividendEvents, instruments, type InstrumentMeta } from '@/db/schema'
import { pickEarnings, planDividendDates, upcomingEarnings, type DividendDate, type EarningsInfo } from '@/domain/company-events'
import { addDays, diffDays, todayBkk, type ISODate } from '@/domain/dates'
import { storeDividends, trackedInstrumentIds, type InstrumentRow, type RefreshStats } from './index'
import { errorMessage, fmpEnabled, mapLimit } from './providers'
import { fmpDividends, fmpEarnings, fmpSymbolFor, isFmpPlanError } from './providers/fmp'

/** A symbol the plan did not cover is asked again after this many days. */
export const FMP_UNSUPPORTED_RETRY_DAYS = 30
/** Symbols per run (two requests each) — well inside the free plan's 250 a day. */
export const FMP_MAX_PER_RUN = 60
/** Dividend history read back from FMP (pay dates that still matter, and declared ones ahead). */
const DIVIDEND_LOOKBACK_DAYS = 400

export type CompanyEventStats = {
  checked: number
  earnings: number
  payDates: number
  announced: number
  /** symbols the key's plan does not cover */
  unsupported: string[]
  failed: RefreshStats['failed']
  skipped?: string
}

const EVENT_CLASSES = ['EQUITY', 'ETF'] as const

/** Due today: never asked, asked on an earlier day, or (unsupported) asked over a month ago. */
export function isDue(meta: InstrumentMeta, today: ISODate): boolean {
  const f = meta.fmp
  if (!f?.checkedAt) return true
  if (f.unsupported) return diffDays(f.checkedAt, today) >= FMP_UNSUPPORTED_RETRY_DAYS
  return f.checkedAt < today
}

async function patchMeta(id: string, patch: Partial<InstrumentMeta>) {
  await db
    .update(instruments)
    .set({ meta: sql`${instruments.meta} || ${JSON.stringify(patch)}::jsonb` })
    .where(eq(instruments.id, id))
}

/** Fills missing pay dates of stored events and adds declared ones the price source has not listed. */
async function applyDividendDates(row: InstrumentRow, incoming: DividendDate[], today: ISODate): Promise<{ payDates: number; announced: number }> {
  const from = addDays(today, -DIVIDEND_LOOKBACK_DAYS)
  const stored = await db
    .select({ id: dividendEvents.id, xdDate: dividendEvents.xdDate, payDate: dividendEvents.payDate })
    .from(dividendEvents)
    .where(and(eq(dividendEvents.instrumentId, row.id), gte(dividendEvents.xdDate, addDays(from, -7))))
  const plan = planDividendDates(
    stored,
    incoming.filter((d) => d.xdDate >= from),
    today,
  )
  for (const u of plan.payDates) {
    await db
      .update(dividendEvents)
      .set({ payDate: u.payDate })
      .where(and(eq(dividendEvents.id, u.id), isNull(dividendEvents.payDate)))
  }
  const announced = await storeDividends(row, plan.announced, 'fmp')
  return { payDates: plan.payDates.length, announced }
}

/**
 * Earnings dates and dividend pay dates for tracked US stocks / ETFs (or `instrumentIds`).
 * `force` asks every symbol again, unsupported ones included. Never throws for a source failure.
 */
export async function refreshCompanyEvents(opts: { instrumentIds?: string[]; force?: boolean } = {}): Promise<CompanyEventStats> {
  const stats: CompanyEventStats = { checked: 0, earnings: 0, payDates: 0, announced: 0, unsupported: [], failed: [] }
  if (!fmpEnabled()) return { ...stats, skipped: 'FMP_API_KEY not set (or mock mode)' }
  const today = todayBkk()
  const ids = opts.instrumentIds ?? (await trackedInstrumentIds())
  if (ids.length === 0) return stats
  const rows = await db
    .select()
    .from(instruments)
    .where(
      and(
        inArray(instruments.id, ids),
        eq(instruments.market, 'US'),
        inArray(instruments.assetClass, [...EVENT_CLASSES]),
        eq(instruments.manualPrice, false),
      ),
    )
    .orderBy(asc(instruments.symbol))
  const due = rows
    .filter((r) => opts.force || isDue(r.meta, today))
    // never asked first, then the longest ago
    .sort((a, b) => (a.meta.fmp?.checkedAt ?? '').localeCompare(b.meta.fmp?.checkedAt ?? ''))
    .slice(0, FMP_MAX_PER_RUN)

  await mapLimit(due, 2, async (row) => {
    const symbol = fmpSymbolFor(row)
    if (!symbol) return
    stats.checked += 1
    try {
      const [releases, dividends] = await Promise.all([row.assetClass === 'EQUITY' ? fmpEarnings(symbol) : Promise.resolve(null), fmpDividends(symbol)])
      const d = await applyDividendDates(row, dividends, today)
      stats.payDates += d.payDates
      stats.announced += d.announced
      const patch: Partial<InstrumentMeta> = { fmp: { checkedAt: today } }
      if (releases) {
        patch.earnings = { ...pickEarnings(releases, today), source: 'fmp', fetchedAt: today }
        if (patch.earnings.next) stats.earnings += 1
      }
      await patchMeta(row.id, patch)
    } catch (err) {
      if (isFmpPlanError(err)) {
        stats.unsupported.push(row.symbol)
        await patchMeta(row.id, { fmp: { checkedAt: today, unsupported: true } })
      } else {
        stats.failed.push({ instrumentId: row.id, symbol: row.symbol, error: errorMessage(err) })
      }
    }
  })
  return stats
}

/* ───────────────────────────── read ───────────────────────────── */

export type CompanyCalendar = {
  earnings: { next: EarningsInfo['next']; last: EarningsInfo['last']; fetchedAt: ISODate | null; source: string | null }
  /** the nearest dividend still ahead: ex-date or pay date today or later */
  nextDividend: { xdDate: ISODate; payDate: ISODate | null; amount: number; currency: string } | null
}

/** Earnings and the next dividend of one instrument, as stored (the instrument page). */
export async function getCompanyCalendar(inst: Pick<InstrumentRow, 'id' | 'meta'>, today: ISODate = todayBkk()): Promise<CompanyCalendar> {
  const [div] = await db
    .select({ xdDate: dividendEvents.xdDate, payDate: dividendEvents.payDate, amount: dividendEvents.amountPerUnit, currency: dividendEvents.currency })
    .from(dividendEvents)
    .where(and(eq(dividendEvents.instrumentId, inst.id), or(gte(dividendEvents.xdDate, today), gte(dividendEvents.payDate, today))))
    .orderBy(asc(dividendEvents.xdDate))
    .limit(1)
  const e = inst.meta.earnings
  return {
    earnings: { next: upcomingEarnings(e, today), last: e?.last ?? null, fetchedAt: e?.fetchedAt ?? null, source: e?.source ?? null },
    nextDividend: div ? { xdDate: div.xdDate, payDate: div.payDate, amount: Number(div.amount), currency: div.currency } : null,
  }
}

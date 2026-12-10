/**
 * Company calendar facts from a data source (MKT-03 pay dates, MKT-05 earnings dates). Pure — no IO.
 */
import { addDays, diffDays, type ISODate } from './dates'

/** One earnings release as the source reports it; actuals are null until the company reports. */
export type EarningsRelease = {
  date: ISODate
  epsActual: number | null
  epsEstimated: number | null
  revenueActual: number | null
  revenueEstimated: number | null
}

/** Stored on `instruments.meta.earnings`. */
export type EarningsInfo = {
  /** the next scheduled release (on or after the day it was read) */
  next: Pick<EarningsRelease, 'date' | 'epsEstimated' | 'revenueEstimated'> | null
  /** the latest reported release */
  last: EarningsRelease | null
  source: string
  /** Bangkok date the source was read */
  fetchedAt: ISODate
}

/** Next scheduled and latest reported release out of a source's list (any order). */
export function pickEarnings(releases: readonly EarningsRelease[], today: ISODate): Pick<EarningsInfo, 'next' | 'last'> {
  const sorted = [...releases].sort((a, b) => (a.date < b.date ? -1 : 1))
  const reported = sorted.filter((r) => r.epsActual !== null && r.date <= today)
  const upcoming = sorted.find((r) => r.date >= today && r.epsActual === null)
  return {
    next: upcoming ? { date: upcoming.date, epsEstimated: upcoming.epsEstimated, revenueEstimated: upcoming.revenueEstimated } : null,
    last: reported[reported.length - 1] ?? null,
  }
}

/** The next release still ahead of `today` (a stored `next` goes stale once its day passes). */
export function upcomingEarnings(info: EarningsInfo | null | undefined, today: ISODate): EarningsInfo['next'] {
  const next = info?.next
  return next && next.date >= today ? next : null
}

/** Surprise of a reported release, % of the estimate (null when either side is missing or the estimate is 0). */
export function epsSurprisePct(r: Pick<EarningsRelease, 'epsActual' | 'epsEstimated'>): number | null {
  if (r.epsActual === null || r.epsEstimated === null || r.epsEstimated === 0) return null
  return Math.round(((r.epsActual - r.epsEstimated) / Math.abs(r.epsEstimated)) * 10000) / 100
}

export type DividendDate = { xdDate: ISODate; payDate: ISODate | null; amount: number }
export type StoredDividendDate = { id: string; xdDate: ISODate; payDate: ISODate | null }

/** Two sources may stamp the same ex-date a day or two apart (time zones, holidays). */
export const SAME_DIVIDEND_DAYS = 3
/** Events this recent or later that the price source has not shown yet are added as announced. */
export const ANNOUNCED_FROM_DAYS = 30

/**
 * How a second source's dividend list completes what is stored:
 *  - an event that matches a stored one (ex-date within `SAME_DIVIDEND_DAYS`) only fills its
 *    missing pay date — a pay date already stored (by the user or another source) is kept;
 *  - an event with no stored match is added when its ex-date is recent or ahead (an announced
 *    dividend the price source does not list yet); older unmatched events are ignored.
 */
export function planDividendDates(
  stored: readonly StoredDividendDate[],
  incoming: readonly DividendDate[],
  today: ISODate,
): { payDates: { id: string; payDate: ISODate }[]; announced: DividendDate[] } {
  const payDates = new Map<string, ISODate>()
  const announced = new Map<ISODate, DividendDate>()
  const from = addDays(today, -ANNOUNCED_FROM_DAYS)
  for (const ev of incoming) {
    if (!(ev.amount > 0)) continue
    let match: StoredDividendDate | null = null
    for (const s of stored) {
      const gap = Math.abs(diffDays(s.xdDate, ev.xdDate))
      if (gap <= SAME_DIVIDEND_DAYS && (!match || gap < Math.abs(diffDays(match.xdDate, ev.xdDate)))) match = s
    }
    if (match) {
      if (!match.payDate && ev.payDate && !payDates.has(match.id)) payDates.set(match.id, ev.payDate)
    } else if (ev.xdDate >= from) {
      announced.set(ev.xdDate, ev)
    }
  }
  return { payDates: [...payDates].map(([id, payDate]) => ({ id, payDate })), announced: [...announced.values()] }
}

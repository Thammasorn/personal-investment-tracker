/**
 * STOCK WATCH & THESIS — public server contract of the WATCH module (WATCH-01…05, NOTE-07).
 *
 * For other modules (AI snapshot, dashboard, monthly review wizard):
 *
 *   getHealthReport(userId, valuation?) → HealthReport
 *       rows:    one per stock / ETF / fund held in a watched portfolio (US_STOCK, TH_STOCK,
 *                MUTUAL_FUND, OTHER), sorted worst → best, each with `score` 0–100 (D-15),
 *                `grade` and the list of `deductions` ({ factor, points, reason: { th, en } }).
 *       hygiene: WATCH-03 flags per portfolio (TOO_SMALL | OVERLAP | THESIS_STALE | TOO_MANY),
 *                each with symbols, a suggestion (MERGE | CUT | KEEP = รวม / ตัด / เก็บ) and reasons.
 *
 *   getConcentration(userId, portfolioId?, valuation?)   WATCH-04 light (holding / sector / top-10)
 *   listTheses / getThesisView / saveThesis / markThesisReviewed / ensureThesisNote   WATCH-01, NOTE-07
 *   listWatchlist / addWatchlistItem / updateWatchlistItem / removeWatchlistItem      WATCH-05
 *   listFollows / followInstrument / unfollowInstrument / getFollow    "หุ้นที่ติดตาม" (not held, no plan needed)
 *
 * `valuation` is optional: pages rely on the request-memoised `getValuation`, jobs / tests pass
 * their own. The latest AI recommendation per instrument (ai_recommendations, ≤ 45 days old) is
 * read as the optional "AI signal" of the health score.
 *
 * Action items raised by `./rules` (dedupe keys): `hygiene:<portfolioId>:<YYYY-MM>` (HYGIENE,
 * payload.symbols / payload.flags), `thesis:<instrumentId>:<reviewDate>` (THESIS_REVIEW),
 * `watchlist:<itemId>:<YYYY-MM>` (WATCHLIST_HIT).
 */
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import { evaluate } from './rules'

export * from './follows'
export * from './health'
export * from './thesis'
export * from './watchlist'
export { getExposure, type ExposureOverview } from './exposure'

/** Re-evaluates the WATCH rules right away (after a thesis review / watchlist change). */
export async function runWatchRules(userId: string): Promise<void> {
  const [valuation, settings] = await Promise.all([computeValuation(userId), getSettings(userId)])
  await evaluate({ userId, today: valuation.today, valuation, settings })
}

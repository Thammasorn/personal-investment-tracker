/**
 * The switchable market-data provider interface (MKT-01, D-05).
 *
 * A provider turns "this instrument, this date range" into daily closes. Today there are five:
 * `yahoo` (US / Thai stocks, indices, USD/THB, dividends), `finnomena` (Thai mutual-fund NAVs
 * and fund facts), `sec` (SEC Thailand Open Data — official fund facts, backup NAVs), `fmp`
 * (Financial Modeling Prep — backup index closes; company events in `./fmp`) and `mock`
 * (deterministic, offline). Another source only has to implement this interface and be
 * returned by `providerFor`. US economic series (FRED) are not instrument prices: `./fred`.
 *
 * Prices cross this boundary as plain JSON numbers exactly as the source sent them (already
 * cleaned of float noise); they become Decimals the moment they are stored — no money
 * arithmetic happens in the provider layer.
 */
import type { InstrumentMeta, ProviderRef } from '@/db/schema'
import type { ISODate } from '@/domain/dates'
import type { AssetClass, Currency, Market } from '@/domain/enums'
import type { Fundamentals } from '@/domain/fundamentals'
import type { InstrumentCandidate } from '../index'

export type ProviderId = 'yahoo' | 'finnomena' | 'sec' | 'fmp' | 'mock'

/** The part of an instrument row a provider needs to find it at the source. */
export type ProviderInstrument = {
  symbol: string
  market: Market
  currency: Currency
  providerRef: ProviderRef
}

/**
 * One daily close / NAV. `date` is the exchange-local calendar date. `volume` (units traded) comes
 * only from sources that report it; today's provisional bar never has one.
 */
export type ClosePoint = { date: ISODate; close: number; volume?: number | null }

export type DividendPoint = {
  xdDate: ISODate
  /** null when the source does not publish it (Yahoo) */
  payDate: ISODate | null
  /** per share / unit, instrument currency */
  amount: number
}

export type HistoryResult = {
  /** ascending by date, within the requested range; may end with today's provisional price */
  closes: ClosePoint[]
  /** dividends that came with the same response (empty when the source has a separate call) */
  dividends: DividendPoint[]
  /** facts the response happened to carry */
  info?: { name?: string; currency?: string }
  /** who actually answered, when a provider delegated to a backup source */
  source?: ProviderId
}

/** Facts about an instrument (MKT-04) — every field optional, only what the source knows. */
export type InstrumentDetails = {
  name?: string
  sector?: string | null
  amc?: string | null
  category?: string | null
  fundType?: string | null
  taxEligible?: boolean
  riskLevel?: number | null
  assetClass?: AssetClass
  providerRef?: ProviderRef
  meta?: InstrumentMeta
}

export interface MarketDataProvider {
  readonly id: ProviderId
  /** Daily closes (and dividends when they come for free) for [from, to]. */
  history(inst: ProviderInstrument, from: ISODate, to: ISODate): Promise<HistoryResult>
  /** Latest known price. */
  quote(inst: ProviderInstrument): Promise<ClosePoint | null>
  /** Dividend events with an XD date in [from, to]. */
  dividends(inst: ProviderInstrument, from: ISODate, to: ISODate): Promise<DividendPoint[]>
  /** Type-ahead search. Results never carry an `id` — the caller matches them to stored rows. */
  search(query: string, opts?: { market?: Market; limit?: number }): Promise<InstrumentCandidate[]>
  /** Fund / company facts, or null when the source has none. */
  details(inst: ProviderInstrument): Promise<InstrumentDetails | null>
}

/** Sources that also quote currencies (MKT-02). `closes` = THB per 1 USD. */
export interface FxProvider {
  readonly id: ProviderId
  usdThb(from: ISODate, to: ISODate): Promise<ClosePoint[]>
}

/** Sources of company statements and valuation ratios (IDEA-02 proposed). */
export interface FundamentalsProvider {
  readonly id: ProviderId
  /** Latest statements; an empty `Fundamentals` when the source knows the company but has no lines. */
  fundamentals(inst: ProviderInstrument): Promise<Fundamentals>
}

/** A provider-side failure. `retryable` = worth trying again (timeout, 429, 5xx). */
export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly opts: { status?: number; retryable?: boolean; provider?: ProviderId } = {},
  ) {
    super(message)
    this.name = 'ProviderError'
  }
  get retryable(): boolean {
    return this.opts.retryable ?? false
  }
  get status(): number | undefined {
    return this.opts.status
  }
}

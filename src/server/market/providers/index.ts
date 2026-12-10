/**
 * Provider registry: which source serves which instrument (MKT-01). Swap a source here.
 *
 *   MARKET_DATA_MODE=live   Yahoo (US / SET / mai / indices / FX) + Finnomena (Thai funds),
 *                           backed by SEC Open Data for Thai funds when SEC_API_KEY is set and
 *                           by FMP for indices when FMP_API_KEY is set
 *   MARKET_DATA_MODE=mock   deterministic offline data for everything
 * Under Vitest the default is `mock`, so no test can reach the network by accident.
 */
import type { AssetClass, Market } from '@/domain/enums'
import { finnomenaProvider } from './finnomena'
import { fmpApiKey, fmpProvider } from './fmp'
import { isTaxEligibleType } from './fund-classify'
import { mockFundamentalsProvider, mockProvider } from './mock'
import { secApiKey, secProvider } from './sec'
import { errorMessage } from './http'
import { ProviderError, type FundamentalsProvider, type FxProvider, type InstrumentDetails, type MarketDataProvider } from './types'
import { yahooProvider } from './yahoo'
import { yahooFundamentalsProvider } from './yahoo-fundamentals'

export type MarketDataMode = 'live' | 'mock'

export function marketDataMode(): MarketDataMode {
  const v = process.env.MARKET_DATA_MODE?.trim().toLowerCase()
  if (v === 'mock' || v === 'live') return v
  return process.env.VITEST ? 'mock' : 'live'
}

/** SEC Open Data is used only for live data and only with a subscription key. */
export function secEnabled(): boolean {
  return marketDataMode() === 'live' && secApiKey() !== null
}

/** FMP (backup index closes, company events) is used only for live data and only with a key. */
export function fmpEnabled(): boolean {
  return marketDataMode() === 'live' && fmpApiKey() !== null
}

type Priced = { market: Market; assetClass?: AssetClass | null; manualPrice?: boolean | null }

/** Manual instruments, cash and deposits have no market price to fetch. */
export function isMarketPriced(inst: Priced): boolean {
  if (inst.manualPrice) return false
  if (inst.market === 'CASH') return false
  return inst.assetClass !== 'DEPOSIT' && inst.assetClass !== 'CASH'
}

/**
 * Fund facts from both sources in one record. The official source (SEC) wins on what the
 * regulator publishes — tax-saving type (when it names one), risk level — and adds `meta.sec`; the primary source keeps
 * its AIMC category, short AMC name and asset class, which the SEC does not publish.
 */
export function mergeFundDetails(primary: InstrumentDetails | null, official: InstrumentDetails | null): InstrumentDetails | null {
  if (!primary) return official
  if (!official) return primary
  const fundType = official.fundType ?? primary.fundType
  return {
    ...official,
    ...primary,
    fundType,
    taxEligible: fundType === undefined ? primary.taxEligible : isTaxEligibleType(fundType),
    riskLevel: official.riskLevel ?? primary.riskLevel,
    providerRef: { ...official.providerRef, ...primary.providerRef },
    meta: { ...official.meta, ...primary.meta },
  }
}

/**
 * `primary` with `backup` behind it: prices, dividends and search fall over to the backup
 * when the primary fails (or finds nothing); details come from both, merged.
 * Closes served by the backup are tagged with its id (`HistoryResult.source`).
 */
export function withBackup(primary: MarketDataProvider, backup: MarketDataProvider): MarketDataProvider {
  const both = (a: unknown, b: unknown) =>
    new ProviderError(`${primary.id}: ${errorMessage(a)} · ${backup.id}: ${errorMessage(b)}`, { provider: primary.id })

  return {
    id: primary.id,

    async history(inst, from, to) {
      let first: unknown = new Error('no prices returned')
      try {
        const r = await primary.history(inst, from, to)
        if (r.closes.length > 0) return r
      } catch (err) {
        first = err
      }
      try {
        const r = await backup.history(inst, from, to)
        if (r.closes.length > 0) return { ...r, source: backup.id }
        throw new Error('no prices returned')
      } catch (err) {
        throw both(first, err)
      }
    },

    async quote(inst) {
      try {
        const q = await primary.quote(inst)
        if (q) return q
      } catch {
        /* fall through to the backup */
      }
      return backup.quote(inst)
    },

    async dividends(inst, from, to) {
      try {
        return await primary.dividends(inst, from, to)
      } catch (err) {
        return backup.dividends(inst, from, to).catch((err2) => {
          throw both(err, err2)
        })
      }
    },

    async search(query, opts) {
      try {
        const found = await primary.search(query, opts)
        if (found.length > 0) return found
      } catch {
        /* fall through to the backup */
      }
      return backup.search(query, opts)
    },

    async details(inst) {
      const [p, o] = await Promise.allSettled([primary.details(inst), backup.details(inst)])
      if (p.status === 'rejected' && o.status === 'rejected') throw both(p.reason, o.reason)
      return mergeFundDetails(p.status === 'fulfilled' ? p.value : null, o.status === 'fulfilled' ? o.value : null)
    },
  }
}

const thaiFundBacked = withBackup(finnomenaProvider, secProvider)

/** Thai mutual funds: Finnomena, with SEC Open Data behind it when a key is configured. */
function thaiFundProvider(): MarketDataProvider {
  return secEnabled() ? thaiFundBacked : finnomenaProvider
}

const indexBacked = withBackup(yahooProvider, fmpProvider)

/** Indices (benchmarks, the market-regime series): Yahoo, with FMP behind it when a key is configured. */
function indexProvider(): MarketDataProvider {
  return fmpEnabled() ? indexBacked : yahooProvider
}

/** The provider that prices `inst`, or null when it is priced by hand. */
export function providerFor(inst: Priced): MarketDataProvider | null {
  if (!isMarketPriced(inst)) return null
  if (marketDataMode() === 'mock') return mockProvider
  switch (inst.market) {
    case 'TH_FUND':
      return thaiFundProvider()
    case 'US':
    case 'SET':
    case 'MAI':
      return yahooProvider
    case 'INDEX':
      return indexProvider()
    default:
      return null
  }
}

export function fxProvider(): FxProvider {
  return marketDataMode() === 'mock' ? mockProvider : yahooProvider
}

/** Who publishes statements for `inst` — listed single stocks only (IDEA-02); null for everything else. */
export function fundamentalsProviderFor(inst: Priced): FundamentalsProvider | null {
  if (!isMarketPriced(inst) || inst.assetClass !== 'EQUITY') return null
  if (inst.market !== 'US' && inst.market !== 'SET' && inst.market !== 'MAI') return null
  return marketDataMode() === 'mock' ? mockFundamentalsProvider : yahooFundamentalsProvider
}

/** Providers to ask for a type-ahead search, optionally narrowed to one market. */
export function searchProviders(market?: Market): MarketDataProvider[] {
  if (market === 'CASH') return []
  if (marketDataMode() === 'mock') return [mockProvider]
  if (market === 'TH_FUND') return [thaiFundProvider()]
  if (market) return [yahooProvider]
  return [yahooProvider, thaiFundProvider()]
}

export * from './types'
export { MAX_PARALLEL, errorMessage, mapLimit, withTimeout } from './http'

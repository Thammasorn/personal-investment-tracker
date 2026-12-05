/**
 * Provider registry: which source serves which instrument (MKT-01). Swap a source here.
 *
 *   MARKET_DATA_MODE=live   Yahoo (US / SET / mai / indices / FX) + Finnomena (Thai funds)
 *   MARKET_DATA_MODE=mock   deterministic offline data for everything
 * Under Vitest the default is `mock`, so no test can reach the network by accident.
 */
import type { AssetClass, Market } from '@/domain/enums'
import { finnomenaProvider } from './finnomena'
import { mockProvider } from './mock'
import type { FxProvider, MarketDataProvider } from './types'
import { yahooProvider } from './yahoo'

export type MarketDataMode = 'live' | 'mock'

export function marketDataMode(): MarketDataMode {
  const v = process.env.MARKET_DATA_MODE?.trim().toLowerCase()
  if (v === 'mock' || v === 'live') return v
  return process.env.VITEST ? 'mock' : 'live'
}

type Priced = { market: Market; assetClass?: AssetClass | null; manualPrice?: boolean | null }

/** Manual instruments, cash and deposits have no market price to fetch. */
export function isMarketPriced(inst: Priced): boolean {
  if (inst.manualPrice) return false
  if (inst.market === 'CASH') return false
  return inst.assetClass !== 'DEPOSIT' && inst.assetClass !== 'CASH'
}

/** The provider that prices `inst`, or null when it is priced by hand. */
export function providerFor(inst: Priced): MarketDataProvider | null {
  if (!isMarketPriced(inst)) return null
  if (marketDataMode() === 'mock') return mockProvider
  switch (inst.market) {
    case 'TH_FUND':
      return finnomenaProvider
    case 'US':
    case 'SET':
    case 'MAI':
    case 'INDEX':
      return yahooProvider
    default:
      return null
  }
}

export function fxProvider(): FxProvider {
  return marketDataMode() === 'mock' ? mockProvider : yahooProvider
}

/** Providers to ask for a type-ahead search, optionally narrowed to one market. */
export function searchProviders(market?: Market): MarketDataProvider[] {
  if (market === 'CASH') return []
  if (marketDataMode() === 'mock') return [mockProvider]
  if (market === 'TH_FUND') return [finnomenaProvider]
  if (market) return [yahooProvider]
  return [yahooProvider, finnomenaProvider]
}

export * from './types'
export { MAX_PARALLEL, errorMessage, mapLimit, withTimeout } from './http'

/** Decimal helpers (NFR-06: money math never uses binary floats). */
import Decimal from 'decimal.js'

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP })

export { Decimal }
export type Num = Decimal | number | string

export const ZERO = new Decimal(0)
export const ONE = new Decimal(1)
export const HUNDRED = new Decimal(100)

/** Lenient constructor: null / undefined / '' → 0. */
export function D(v: Num | null | undefined): Decimal {
  if (v === null || v === undefined || v === '') return ZERO
  return v instanceof Decimal ? v : new Decimal(v)
}

export function sum(values: Iterable<Num | null | undefined>): Decimal {
  let acc = ZERO
  for (const v of values) acc = acc.plus(D(v))
  return acc
}

/** a / b, or `fallback` when b is 0. */
export function safeDiv(a: Num, b: Num, fallback: Num = 0): Decimal {
  const d = D(b)
  return d.isZero() ? D(fallback) : D(a).div(d)
}

/** Percentage a of b (0–100 scale); 0 when b is 0. */
export function pctOf(a: Num, b: Num): Decimal {
  return safeDiv(a, b).times(HUNDRED)
}

export function round(v: Num, dp = 2): Decimal {
  return D(v).toDecimalPlaces(dp, Decimal.ROUND_HALF_UP)
}

/** Plain number for display DTOs / charts. Never feed the result back into money math. */
export function toNum(v: Num | null | undefined, dp = 4): number {
  return D(v).toDecimalPlaces(dp, Decimal.ROUND_HALF_UP).toNumber()
}

/** Numeric string for Postgres `numeric` columns. */
export function toDb(v: Num | null | undefined, dp = 4): string {
  return D(v).toDecimalPlaces(dp, Decimal.ROUND_HALF_UP).toFixed()
}

export function max(a: Num, b: Num): Decimal {
  return Decimal.max(D(a), D(b))
}
export function min(a: Num, b: Num): Decimal {
  return Decimal.min(D(a), D(b))
}

// NOTE-17 database-in-page: canonical decimal numbers, link cells and limits (src/domain/note-db).
import { describe, expect, it } from 'vitest'
import {
  CANONICAL_DECIMAL_RE,
  DB_LIMITS,
  DbDomainError,
  OPTION_COLORS,
  asciiDigits,
  compareDecimal,
  formatNumberCell,
  isCanonicalDecimal,
  isDbUrl,
  parseNumberInput,
  roundDecimalString,
  toScaled,
} from '../note-db'

/** Hand-rendered canonical decimal of a value scaled by 10^6 (independent of the code under test). */
function render(scaled: bigint): string {
  const neg = scaled < 0n
  const mag = neg ? -scaled : scaled
  if (mag === 0n) return '0'
  const int = (mag / 1_000_000n).toString()
  const frac = (mag % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '')
  return (neg ? '-' : '') + int + (frac ? '.' + frac : '')
}
const SCALED_SAMPLES = [
  0n,
  1n,
  -1n,
  999_999n,
  1_000_000n,
  -1_500_000n,
  123_456_789n,
  -987_654_321_012n,
  10n ** 21n - 1n,
  -(10n ** 21n) + 1n,
]

describe('limits and errors', () => {
  it('NOTE-17: DB_LIMITS holds the database-in-page numbers', () => {
    expect(DB_LIMITS.rows).toBe(500)
    expect(DB_LIMITS.columns).toBe(30)
    expect(DB_LIMITS.multi).toBe(20)
    expect(DB_LIMITS.text).toBe(2000)
    expect(DB_LIMITS.optionsPerColumn).toBe(100)
  })
  it('NOTE-17: OPTION_COLORS are the pastel palette keys', () => {
    expect(OPTION_COLORS).toEqual([
      'grey',
      'lavender',
      'sky',
      'mint',
      'butter',
      'peach',
      'coral',
      'pink',
      'lilac',
    ])
  })
  it('NOTE-17: DbDomainError carries a code', () => {
    const e = new DbDomainError('LIVE')
    expect(e).toBeInstanceOf(Error)
    expect(e.code).toBe('LIVE')
    expect(e.name).toBe('DbDomainError')
    expect(e.message).toContain('LIVE')
  })
})

describe('isCanonicalDecimal', () => {
  it.each([
    ['0', true],
    ['12', true],
    ['-12', true],
    ['1234567.891234', true],
    ['999999999999999', true],
    ['0.000001', true],
    ['-0.5', true],
    ['-0', false],
    ['01', false],
    ['1.0', false],
    ['1.', false],
    ['.5', false],
    ['+1', false],
    ['1,000', false],
    ['1000000000000000', false],
    ['0.0000001', false],
    ['1e5', false],
    ['', false],
  ])('NOTE-17: %j → %s', (s, ok) => {
    expect(isCanonicalDecimal(s)).toBe(ok)
    if (s !== '-0') expect(CANONICAL_DECIMAL_RE.test(s)).toBe(ok)
  })
})

describe('parseNumberInput', () => {
  it.each([
    ['12', '12'],
    ['  12  ', '12'],
    ['1,500', '1500'],
    ['1 500 000', '1500000'],
    ['๑๒๓', '123'],
    ['๑,๐๐๐.๕', '1000.5'],
    ['+7', '7'],
    ['-0', '0'],
    ['-0.000', '0'],
    ['+0', '0'],
    ['007', '7'],
    ['1.500', '1.5'],
    ['1.', '1'],
    ['.5', '0.5'],
    ['-.5', '-0.5'],
    ['1234567.891234', '1234567.891234'],
    ['1.1234560', '1.123456'],
    ['999999999999999.999999', '999999999999999.999999'],
  ])('NOTE-17: %j → %j', (raw, value) => {
    expect(parseNumberInput(raw)).toEqual({ ok: true, value })
  })
  it.each([[''], ['   '], [' , ']])('NOTE-17: empty %j → null', (raw) => {
    expect(parseNumberInput(raw)).toEqual({ ok: true, value: null })
  })
  it.each([
    ['abc'],
    ['1.2.3'],
    ['--1'],
    ['+-1'],
    ['-'],
    ['.'],
    ['1e5'],
    ['1000000000000000'],
    ['0.1234567'],
    ['12a'],
    ['½'],
  ])('NOTE-17: %j → fail', (raw) => {
    expect(parseNumberInput(raw)).toEqual({ ok: false })
  })
  it('NOTE-17: canonical strings parse to themselves', () => {
    for (const s of SCALED_SAMPLES.map(render)) {
      expect(isCanonicalDecimal(s)).toBe(true)
      expect(parseNumberInput(s)).toEqual({ ok: true, value: s })
    }
  })
  it('NOTE-17: asciiDigits maps Thai digits only', () => {
    expect(asciiDigits('๐๑๒๓๔๕๖๗๘๙ a1')).toBe('0123456789 a1')
  })
})

describe('toScaled / compareDecimal', () => {
  it.each([
    ['0', 0n],
    ['1', 1_000_000n],
    ['-1.5', -1_500_000n],
    ['0.000001', 1n],
    ['1234567.891234', 1_234_567_891_234n],
  ])('NOTE-17: toScaled(%j) = %s', (s, v) => expect(toScaled(s)).toBe(v))
  it('NOTE-17: toScaled rejects non-canonical input', () => {
    expect(() => toScaled('1.0')).toThrow(RangeError)
    expect(() => toScaled('-0')).toThrow(RangeError)
  })
  it('NOTE-17: orders as numbers, not strings', () => {
    expect(compareDecimal('9', '10')).toBe(-1)
    expect(compareDecimal('-2', '-10')).toBe(1)
    expect(compareDecimal('1.5', '1.5')).toBe(0)
  })
  it('NOTE-17: compareDecimal agrees with BigInt on sample values', () => {
    for (const a of SCALED_SAMPLES)
      for (const b of SCALED_SAMPLES) {
        expect(compareDecimal(render(a), render(b))).toBe(a < b ? -1 : a > b ? 1 : 0)
        expect(toScaled(render(a))).toBe(a)
      }
  })
})

describe('roundDecimalString (half-up away from zero)', () => {
  it.each([
    ['0.1', 2, '0.10'],
    ['1234567.891234', 2, '1234567.89'],
    ['9.995', 2, '10.00'],
    ['9.994', 2, '9.99'],
    ['0.5', 0, '1'],
    ['1.5', 0, '2'],
    ['2.5', 0, '3'],
    ['-0.5', 0, '-1'],
    ['-1.25', 1, '-1.3'],
    ['-0.001', 2, '0.00'],
    ['12', 3, '12.000'],
    ['0.000001', 6, '0.000001'],
    ['999999999999999.999999', 0, '1000000000000000'],
  ])('NOTE-17: %j at %i decimals → %j', (v, d, out) => expect(roundDecimalString(v, d)).toBe(out))
  it('NOTE-17: rejects decimals outside 0..6', () => {
    expect(() => roundDecimalString('1', 7)).toThrow(RangeError)
    expect(() => roundDecimalString('1', -1)).toThrow(RangeError)
    expect(() => roundDecimalString('1', 1.5)).toThrow(RangeError)
  })
})

describe('formatNumberCell', () => {
  it.each([
    ['1234567.891234', null, true, '1,234,567.891234'],
    ['1234567.891234', null, false, '1234567.891234'],
    ['1234567.891234', 2, true, '1,234,567.89'],
    ['0.1', 2, true, '0.10'],
    ['-1234', 0, true, '-1,234'],
    ['999', 0, true, '999'],
    ['-999.5', 0, true, '-1,000'],
  ] as const)('NOTE-17: %j decimals=%j thousands=%j → %j', (v, decimals, thousands, out) => {
    expect(formatNumberCell(v, { decimals, thousands })).toBe(out)
  })
  it('NOTE-17: returns a non-canonical stored value unchanged', () => {
    expect(formatNumberCell('abc', { decimals: 2, thousands: true })).toBe('abc')
  })
  it('NOTE-17: parse ∘ format(decimals = null) = identity', () => {
    for (const s of SCALED_SAMPLES.map(render))
      for (const thousands of [true, false]) {
        expect(parseNumberInput(formatNumberCell(s, { decimals: null, thousands }))).toEqual({
          ok: true,
          value: s,
        })
      }
  })
})

describe('isDbUrl', () => {
  it.each([
    ['https://example.com', true],
    ['http://example.com/a?b=c#d', true],
    ['HTTPS://EXAMPLE.COM', true],
    ['mailto:owner@example.com', true],
    ['javascript:alert(1)', false],
    ['JavaScript:alert(1)', false],
    ['data:text/html,x', false],
    ['ftp://example.com', false],
    ['https://', false],
    ['mailto:', false],
    ['example.com', false],
    [' https://example.com', false],
    ['https://exa\nmple.com', false],
    ['https://exa\u0000mple.com', false],
    ['https://example.com/\u007f', false],
    ['', false],
  ])('NOTE-17: %j → %s', (s, ok) => expect(isDbUrl(s)).toBe(ok))
  it('NOTE-17: rejects links longer than the text limit', () => {
    expect(isDbUrl('https://e.com/' + 'a'.repeat(DB_LIMITS.text))).toBe(false)
  })
})

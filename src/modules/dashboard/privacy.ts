/**
 * Privacy mode for free text (DASH-08). Amounts rendered with `<Money>` mask themselves, but
 * action / notification titles are plain text written by other modules ("ย้ายเงิน 37,800 บาท…").
 * `maskAmounts` hides money-looking numbers in such text while keeping percentages, dates,
 * day counts and tickers readable.
 */
import { useCallback } from 'react'
import { usePrivacy } from '@/ui/PrivacyProvider'

const MASK = '••••'
const NUM = String.raw`\d[\d,]*(?:\.\d+)?`

const RULES: [RegExp, string][] = [
  // ฿1,234 · $14.55 · -฿62,090
  [new RegExp(String.raw`([฿$])\s?-?${NUM}`, 'g'), `$1${MASK}`],
  // 37,800 บาท · 500 THB · 1.5 ล้านบาท
  [new RegExp(String.raw`${NUM}\s?(ล้านบาท|บาท|ล้าน|THB|USD)`, 'g'), `${MASK} $1`],
  // any other number with thousands separators (but not followed by %)
  [new RegExp(String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\d.]|\s?%)`, 'g'), MASK],
]

/** Pure: replaces money amounts in `text` with ••••. */
export function maskAmounts(text: string): string {
  return RULES.reduce((s, [re, to]) => s.replace(re, to), text)
}

/** `(text) => text` normally, `maskAmounts` while privacy mode is on. */
export function useMaskAmounts(): (text: string) => string {
  const { hidden } = usePrivacy()
  return useCallback((text: string) => (hidden ? maskAmounts(text) : text), [hidden])
}

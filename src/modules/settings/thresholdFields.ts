/**
 * SET-04: the editable product thresholds — one entry per key of `DEFAULT_THRESHOLDS`, with the
 * unit and the accepted range. Shared by the form and by server-side validation. Pure.
 */
import { DEFAULT_THRESHOLDS, type ThresholdValues } from '@/domain/defaults'
import type { PastelName } from '@/theme/tokens'

export type ThresholdKey = keyof ThresholdValues
export type ThresholdUnit = 'pct' | 'days' | 'months'
export type ThresholdGroup = 'watch' | 'portfolio' | 'goal' | 'tax' | 'ai'

export type ThresholdField = {
  key: ThresholdKey
  group: ThresholdGroup
  unit: ThresholdUnit
  min: number
  max: number
  /** whole numbers only (days / months) */
  integer: boolean
}

export const THRESHOLD_FIELDS: readonly ThresholdField[] = [
  { key: 'minWeightPct', group: 'watch', unit: 'pct', min: 0, max: 20, integer: false },
  { key: 'thesisStaleDays', group: 'watch', unit: 'days', min: 7, max: 730, integer: true },
  { key: 'maxSingleNamePct', group: 'watch', unit: 'pct', min: 1, max: 100, integer: false },
  { key: 'maxSectorPct', group: 'watch', unit: 'pct', min: 5, max: 100, integer: false },
  { key: 'maxCountryPct', group: 'watch', unit: 'pct', min: 10, max: 100, integer: false },
  { key: 'maxCurrencyPct', group: 'watch', unit: 'pct', min: 10, max: 100, integer: false },
  { key: 'defaultDrawdownPct', group: 'portfolio', unit: 'pct', min: 1, max: 80, integer: false },
  { key: 'defaultRebalanceBandPct', group: 'portfolio', unit: 'pct', min: 1, max: 50, integer: false },
  { key: 'sharedOutflowReviewPct', group: 'portfolio', unit: 'pct', min: 1, max: 100, integer: false },
  { key: 'goalConfidencePct', group: 'goal', unit: 'pct', min: 50, max: 99, integer: true },
  { key: 'goalLowChancePct', group: 'goal', unit: 'pct', min: 5, max: 95, integer: true },
  { key: 'fundUnderperformMonths', group: 'tax', unit: 'months', min: 1, max: 36, integer: true },
  { key: 'fundDrawdownPct', group: 'tax', unit: 'pct', min: 1, max: 80, integer: false },
  { key: 'aiStaleGraceDays', group: 'ai', unit: 'days', min: 0, max: 30, integer: true },
]

export const THRESHOLD_GROUPS: readonly { key: ThresholdGroup; tone: PastelName }[] = [
  { key: 'watch', tone: 'pink' },
  { key: 'portfolio', tone: 'sky' },
  { key: 'goal', tone: 'mint' },
  { key: 'tax', tone: 'butter' },
  { key: 'ai', tone: 'lilac' },
]

export const THRESHOLD_KEYS = Object.keys(DEFAULT_THRESHOLDS) as ThresholdKey[]

export type ThresholdIssue = { key: ThresholdKey; reason: 'nan' | 'integer' | 'range'; min: number; max: number }

/** Validates a partial patch; unknown keys are ignored (returned patch only has known keys). */
export function checkThresholdPatch(patch: Record<string, unknown>): { clean: Partial<ThresholdValues>; issues: ThresholdIssue[] } {
  const clean: Partial<ThresholdValues> = {}
  const issues: ThresholdIssue[] = []
  for (const f of THRESHOLD_FIELDS) {
    if (!(f.key in patch) || patch[f.key] === undefined) continue
    const v = patch[f.key]
    const base = { key: f.key, min: f.min, max: f.max }
    if (typeof v !== 'number' || !Number.isFinite(v)) issues.push({ ...base, reason: 'nan' })
    else if (f.integer && !Number.isInteger(v)) issues.push({ ...base, reason: 'integer' })
    else if (v < f.min || v > f.max) issues.push({ ...base, reason: 'range' })
    else clean[f.key] = v
  }
  return { clean, issues }
}

/** Stored overrides = only the values that differ from the product default. */
export function toOverrides(values: Partial<ThresholdValues>): Partial<ThresholdValues> {
  const out: Partial<ThresholdValues> = {}
  for (const k of THRESHOLD_KEYS) {
    const v = values[k]
    if (v !== undefined && v !== DEFAULT_THRESHOLDS[k]) out[k] = v
  }
  return out
}

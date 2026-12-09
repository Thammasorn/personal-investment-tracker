/** GOAL-08 display helpers shared by server and client components (no 'use client' here). */
import { formatPct } from '@/lib/format'
import { CHART_COLORS, pastel } from '@/theme/tokens'

/** colour of the n-th goal in a split bar (slot 0 = accent) */
export const splitColor = (i: number) => CHART_COLORS[i % CHART_COLORS.length]!
export const SPLIT_FREE_COLOR = pastel.grey.main

/** up to 2 decimals, no trailing zeros — "70%", "33.33%" */
export const sharePctText = (pct: number) => formatPct(pct, { dp: Number.isInteger(pct) ? 0 : Number.isInteger(pct * 10) ? 1 : 2 })

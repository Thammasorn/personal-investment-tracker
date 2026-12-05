/** Pastel tokens as CSS variables (defined in app/globals.css, light + dark). */
export const PASTEL_NAMES = [
  'lavender',
  'mint',
  'peach',
  'butter',
  'pink',
  'sky',
  'coral',
  'lilac',
  'grey',
] as const
export type PastelName = (typeof PASTEL_NAMES)[number]

export type PastelTone = { bg: string; main: string; fg: string }

export const pastel = Object.fromEntries(
  PASTEL_NAMES.map((n) => [n, { bg: `var(--pt-${n}-bg)`, main: `var(--pt-${n})`, fg: `var(--pt-${n}-fg)` }]),
) as Record<PastelName, PastelTone>

/** Categorical chart palette (mid-tone pastels; readable in light and dark). */
export const CHART_COLORS = [
  '#8E9BF0',
  '#6FCFA8',
  '#F7B08F',
  '#F2CF63',
  '#F2A0BF',
  '#86C5F0',
  '#C3A6F0',
  '#A8DDA0',
  '#F09A9A',
  '#B4B7C9',
]

export const GAIN = 'var(--pt-gain)'
export const LOSS = 'var(--pt-loss)'

/** Stable pastel for any string key (portfolio colour, tag, sector …). */
export function pastelFor(key: string): PastelName {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0
  return PASTEL_NAMES[h % (PASTEL_NAMES.length - 1)]! // never grey
}

export const STATUS_TONE = {
  GREEN: pastel.mint,
  YELLOW: pastel.butter,
  RED: pastel.coral,
} as const

export const SEVERITY_TONE = {
  INFO: pastel.sky,
  NORMAL: pastel.butter,
  CRITICAL: pastel.coral,
} as const

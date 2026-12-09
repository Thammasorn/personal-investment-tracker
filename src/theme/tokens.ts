/** Colour tokens as CSS variables (defined in app/globals.css, light + dark). */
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
/** `accent` is the brand lime — the default tone of the UI kit. It is not a pickable / hashed colour. */
export type PickablePastel = (typeof PASTEL_NAMES)[number]
export type PastelName = PickablePastel | 'accent'

export type PastelTone = { bg: string; main: string; fg: string }

export const pastel = {
  ...Object.fromEntries(
    PASTEL_NAMES.map((n) => [n, { bg: `var(--pt-${n}-bg)`, main: `var(--pt-${n})`, fg: `var(--pt-${n}-fg)` }]),
  ),
  accent: { bg: 'var(--pt-accent-bg)', main: 'var(--pt-accent-main)', fg: 'var(--pt-accent-ink)' },
} as Record<PastelName, PastelTone>

/** Selected pill / primary fill (ink on light, lime on dark) and the text that sits on it. */
export const SOLID = { bg: 'var(--pt-solid)', fg: 'var(--pt-solid-fg)' } as const
/** The lime fill and the text that sits on it — one highlight per screen. */
export const ACCENT = { bg: 'var(--pt-accent)', fg: 'var(--pt-accent-fg)' } as const

/** Categorical chart palette. The first series is the accent (per colour scheme); the rest are mid-tones readable in light and dark. */
export const CHART_COLORS = [
  'var(--pt-chart-1)',
  '#8E9BF0',
  '#F7B08F',
  '#F2CF63',
  '#F2A0BF',
  '#86C5F0',
  '#C3A6F0',
  '#5FC9B4',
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

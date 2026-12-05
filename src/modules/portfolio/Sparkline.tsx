import { GAIN, LOSS } from '@/theme/tokens'

/** Tiny dependency-free trend line (SSR-safe). Scaled to its own min/max; no numbers are revealed. */
export function Sparkline({ data, width = 96, height = 40, label }: { data: number[]; width?: number; height?: number; label?: string }) {
  if (data.length < 2) return null
  const min = Math.min(...data)
  const max = Math.max(...data)
  const span = max - min || 1
  const pad = 3
  const x = (i: number) => pad + (i * (width - pad * 2)) / (data.length - 1)
  const y = (v: number) => pad + (1 - (v - min) / span) * (height - pad * 2)
  const line = data.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const area = `${line} L${x(data.length - 1).toFixed(1)},${height} L${x(0).toFixed(1)},${height} Z`
  const color = data[data.length - 1]! >= data[0]! ? GAIN : LOSS
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} style={{ display: 'block', flexShrink: 0 }}>
      {label && <title>{label}</title>}
      <path d={area} fill={color} opacity={0.12} />
      <path d={line} fill="none" stroke={color} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(data.length - 1)} cy={y(data[data.length - 1]!)} r={2.5} fill={color} />
    </svg>
  )
}

'use client'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useT } from '@/i18n/client'
import { pastel, type PastelName } from '@/theme/tokens'
import { riskMessages } from './riskMessages'
import { RISK_ALLOCATION, RISK_MAX_SCORE, type RiskLevel } from './riskProfile'

export const RISK_LEVEL_TONE: Record<RiskLevel, PastelName> = { 1: 'mint', 2: 'sky', 3: 'butter', 4: 'peach', 5: 'coral' }
const LEVELS: RiskLevel[] = [1, 2, 3, 4, 5]

/** Five-step scale with the user's level highlighted. */
export function RiskScale({ level }: { level: RiskLevel }) {
  const r = useT(riskMessages)
  return (
    <Stack direction="row" spacing={0.75} role="img" aria-label={r.levelOf(level)}>
      {LEVELS.map((l) => {
        const tone = pastel[RISK_LEVEL_TONE[l]]
        const on = l === level
        return (
          <Box
            key={l}
            sx={{
              flex: 1,
              height: 34,
              borderRadius: '12px',
              display: 'grid',
              placeItems: 'center',
              fontWeight: 700,
              fontSize: '0.9rem',
              bgcolor: on ? tone.main : tone.bg,
              color: on ? 'var(--pt-surface)' : tone.fg,
              opacity: on ? 1 : 0.75,
              outline: on ? `2px solid ${tone.main}` : 'none',
              outlineOffset: 2,
            }}
            className="tnum"
          >
            {l}
          </Box>
        )
      })}
    </Stack>
  )
}

/** ACC-03: level, what it means in plain language and what it implies for allocation. */
export function RiskResult({ level, score, compact }: { level: RiskLevel; score?: number; compact?: boolean }) {
  const r = useT(riskMessages)
  const tone = pastel[RISK_LEVEL_TONE[level]]
  const text = r.levels[level]
  const mix = RISK_ALLOCATION[level]
  const parts: { key: string; label: string; pct: number; tone: PastelName }[] = [
    { key: 'safe', label: r.mixSafe, pct: mix.safePct, tone: 'mint' },
    { key: 'bond', label: r.mixBond, pct: mix.bondPct, tone: 'sky' },
    { key: 'equity', label: r.mixEquity, pct: mix.equityPct, tone: 'lavender' },
  ]

  return (
    <Stack spacing={2.5} data-testid="risk-result">
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
        <Box
          sx={{ width: 64, height: 64, flexShrink: 0, borderRadius: '20px', display: 'grid', placeItems: 'center', bgcolor: tone.bg, color: tone.fg }}
        >
          <Typography component="span" className="tnum" sx={{ fontSize: '1.9rem', fontWeight: 700, lineHeight: 1 }} data-testid="risk-level">
            {level}
          </Typography>
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="caption" color="text.secondary" component="div">
            {r.yourLevel} · {r.levelOf(level)}
          </Typography>
          <Typography variant="h4" component="p" sx={{ color: tone.fg }}>
            {text.name}
          </Typography>
          {score !== undefined && (
            <Typography variant="caption" color="text.secondary" className="tnum" component="div">
              {r.score(score, RISK_MAX_SCORE)}
            </Typography>
          )}
        </Box>
      </Stack>

      <RiskScale level={level} />

      <Box>
        <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
          {r.whatItMeans}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {text.description}
        </Typography>
      </Box>
      <Box>
        <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
          {r.forAllocation}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {text.implication}
        </Typography>
      </Box>

      {!compact && (
        <Box>
          <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
            {r.sampleMix}
          </Typography>
          <Box sx={{ display: 'flex', height: 14, borderRadius: 999, overflow: 'hidden', gap: '2px' }} aria-hidden>
            {parts.map((p) => (
              <Box key={p.key} sx={{ width: `${p.pct}%`, bgcolor: pastel[p.tone].main }} />
            ))}
          </Box>
          <Stack direction="row" sx={{ mt: 1, flexWrap: 'wrap', columnGap: 2, rowGap: 0.5 }}>
            {parts.map((p) => (
              <Stack key={p.key} direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                <Box sx={{ width: 10, height: 10, borderRadius: '3px', bgcolor: pastel[p.tone].main }} />
                <Typography variant="caption" color="text.secondary">
                  {p.label}{' '}
                  <Box component="span" className="tnum" sx={{ fontWeight: 600, color: 'text.primary' }}>
                    {p.pct}%
                  </Box>
                </Typography>
              </Stack>
            ))}
          </Stack>
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1 }}>
            {r.equityRange(mix.equityRange[0], mix.equityRange[1])}
          </Typography>
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
            {r.notAdvice}
          </Typography>
        </Box>
      )}
    </Stack>
  )
}

'use client'
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded'
import NorthEastRoundedIcon from '@mui/icons-material/NorthEastRounded'
import Avatar from '@mui/material/Avatar'
import Box from '@mui/material/Box'
import ButtonBase from '@mui/material/ButtonBase'
import Grid from '@mui/material/Grid'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import type { CostMethod, Locale } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { pastel } from '@/theme/tokens'
import { PastelChip, PastelIcon } from '@/ui'
import { settingsMessages } from './messages'
import { riskMessages } from './riskMessages'
import type { RiskLevel } from './riskProfile'
import { SETTINGS_GROUPS, SETTINGS_SECTIONS } from './sections'

export type HubSummary = {
  name: string
  email: string
  locale: Locale
  costMethod: CostMethod
  riskLevel: number | null
}

/** /settings — who is signed in at a glance, then every section as a tappable card. */
export function SettingsHub({ summary }: { summary: HubSummary }) {
  const t = useT(settingsMessages)
  const r = useT(riskMessages)
  const level = summary.riskLevel && summary.riskLevel >= 1 && summary.riskLevel <= 5 ? (summary.riskLevel as RiskLevel) : null

  return (
    <Stack spacing={3}>
      <Paper variant="outlined" sx={{ p: 2.5 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          <Avatar sx={{ width: 52, height: 52, fontSize: 22, fontWeight: 600, bgcolor: pastel.lavender.bg, color: pastel.lavender.fg }}>
            {summary.name.trim().charAt(0).toUpperCase() || 'U'}
          </Avatar>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="h5" component="p" noWrap>
              {summary.name}
            </Typography>
            <Typography variant="body2" color="text.secondary" noWrap>
              {summary.email}
            </Typography>
          </Box>
        </Stack>
        <Stack direction="row" sx={{ mt: 2, flexWrap: 'wrap', gap: 1 }}>
          <PastelChip tone={level ? 'pink' : 'grey'}>{level ? `${t.hub.riskLevel(level)} · ${r.levels[level].name}` : t.hub.riskNone}</PastelChip>
          <PastelChip tone="sky">{t.hub.costMethod(summary.costMethod)}</PastelChip>
          <PastelChip tone="lavender">{summary.locale === 'th' ? t.profile.thai : t.profile.english}</PastelChip>
          <PastelChip tone="mint">THB</PastelChip>
        </Stack>
      </Paper>

      {SETTINGS_GROUPS.map((group) => (
        <Box key={group} component="section">
          <Typography variant="overline" component="h2" color="text.secondary" sx={{ display: 'block', px: 0.5, mb: 1 }}>
            {t.groups[group]}
          </Typography>
          <Grid container spacing={1.5}>
            {SETTINGS_SECTIONS.filter((s) => s.group === group).map((s) => (
              <Grid key={s.key} size={{ xs: 12, sm: 6 }}>
                <Paper variant="outlined" sx={{ height: '100%', overflow: 'hidden', transition: 'border-color .15s', '&:hover': { borderColor: pastel[s.tone].main } }}>
                  <ButtonBase
                    component={Link}
                    href={s.href}
                    data-testid={`settings-card-${s.key}`}
                    sx={{ display: 'flex', width: '100%', height: '100%', p: 2, gap: 1.5, alignItems: 'center', justifyContent: 'flex-start', textAlign: 'left' }}
                  >
                    <PastelIcon tone={s.tone}>{s.icon}</PastelIcon>
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography variant="h6" component="p">
                        {t.sections[s.key].title}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        {t.sections[s.key].description}
                      </Typography>
                    </Box>
                    {s.external ? (
                      <NorthEastRoundedIcon aria-label={t.hub.opensElsewhere} sx={{ fontSize: 18, color: 'text.disabled' }} />
                    ) : (
                      <ChevronRightRoundedIcon sx={{ color: 'text.disabled' }} />
                    )}
                  </ButtonBase>
                </Paper>
              </Grid>
            ))}
          </Grid>
        </Box>
      ))}
    </Stack>
  )
}

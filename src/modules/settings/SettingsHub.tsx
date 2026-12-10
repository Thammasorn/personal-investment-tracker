'use client'
import CheckOutlinedIcon from '@mui/icons-material/CheckOutlined'
import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined'
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined'
import MailOutlineOutlinedIcon from '@mui/icons-material/MailOutlineOutlined'
import NotificationsOffOutlinedIcon from '@mui/icons-material/NotificationsOffOutlined'
import ShowChartOutlinedIcon from '@mui/icons-material/ShowChartOutlined'
import SpeedOutlinedIcon from '@mui/icons-material/SpeedOutlined'
import NorthEastOutlinedIcon from '@mui/icons-material/NorthEastOutlined'
import Avatar from '@mui/material/Avatar'
import Box from '@mui/material/Box'
import ButtonBase from '@mui/material/ButtonBase'
import Grid from '@mui/material/Grid'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import type { ReactNode } from 'react'
import type { CostMethod, Locale } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import { pastel } from '@/theme/tokens'
import { LinkButton, PastelChip, PastelIcon, SectionCard } from '@/ui'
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

/** One setting that needs a look (computed on the server). */
export type HubAttention =
  | { key: 'risk' | 'pushOff' | 'emailOff'; href: string }
  | { key: 'tokenExpiring'; href: string; name: string; date: string }
  | { key: 'pricesStale'; href: string; count: number }

const ATTENTION_ICON: Record<HubAttention['key'], ReactNode> = {
  risk: <SpeedOutlinedIcon />,
  tokenExpiring: <KeyOutlinedIcon />,
  pricesStale: <ShowChartOutlinedIcon />,
  pushOff: <NotificationsOffOutlinedIcon />,
  emailOff: <MailOutlineOutlinedIcon />,
}

/** "ต้องดู": the few settings worth a look right now — the one attention card of the hub. */
function AttentionCard({ items }: { items: HubAttention[] }) {
  const t = useT(settingsMessages)
  const locale = useLocale()
  const a = t.hub.attention
  const text = (i: HubAttention): { title: string; body: string } => {
    switch (i.key) {
      case 'tokenExpiring':
        return a.tokenExpiring(i.name, formatDate(i.date, locale))
      case 'pricesStale':
        return a.pricesStale(i.count)
      default:
        return a[i.key]
    }
  }
  if (items.length === 0) {
    return (
      <SectionCard title={a.title}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <PastelIcon tone="mint" size={36}>
            <CheckOutlinedIcon />
          </PastelIcon>
          <Typography variant="body2">{a.allGood}</Typography>
        </Stack>
      </SectionCard>
    )
  }
  return (
    <SectionCard inverted title={a.title} subtitle={a.subtitle(items.length)} dense>
      <Stack sx={{ pb: 1 }} data-testid="settings-attention">
        {items.map((i) => {
          const { title, body } = text(i)
          return (
            <ButtonBase key={i.key} component={Link} href={i.href} sx={{ display: 'flex', gap: 1.5, px: 2.5, py: 1.25, alignItems: 'center', justifyContent: 'flex-start', textAlign: 'left', '&:hover': { bgcolor: 'var(--pt-hover)' } }}>
              <PastelIcon tone="grey" size={34}>
                {ATTENTION_ICON[i.key]}
              </PastelIcon>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {title}
                </Typography>
                <Typography variant="caption" sx={{ display: 'block', color: 'var(--pt-text-2)' }}>
                  {body}
                </Typography>
              </Box>
              <ChevronRightOutlinedIcon sx={{ color: 'var(--pt-text-2)' }} />
            </ButtonBase>
          )
        })}
      </Stack>
    </SectionCard>
  )
}

/**
 * /settings — who is signed in, what needs a look ("ต้องดู"), and on phones every section as a
 * tappable row. On desktop the sub-nav on the left already lists the sections, so the hub
 * shows only the profile summary and the attention card.
 */
export function SettingsHub({ summary, attention }: { summary: HubSummary; attention: HubAttention[] }) {
  const t = useT(settingsMessages)
  const r = useT(riskMessages)
  const level = summary.riskLevel && summary.riskLevel >= 1 && summary.riskLevel <= 5 ? (summary.riskLevel as RiskLevel) : null

  return (
    <Stack spacing={3}>
      <Box sx={{ display: { xs: attention.length ? 'block' : 'none', md: 'block' } }}>
        <AttentionCard items={attention} />
      </Box>
      <Paper variant="outlined" sx={{ p: 2.5 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          <Avatar sx={{ width: 52, height: 52, fontSize: 22, fontWeight: 600, bgcolor: pastel.accent.bg, color: pastel.accent.fg }}>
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
          <PastelChip tone="accent">{summary.locale === 'th' ? t.profile.thai : t.profile.english}</PastelChip>
          <PastelChip tone="mint">THB</PastelChip>
        </Stack>
        <Box sx={{ mt: 2, display: { xs: 'none', md: 'block' } }}>
          <LinkButton href={routes.settingsProfile()} variant="outlined" size="small">
            {t.hub.editProfile}
          </LinkButton>
        </Box>
      </Paper>

      {SETTINGS_GROUPS.map((group) => (
        <Box key={group} component="section" sx={{ display: { md: 'none' } }}>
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
                      <NorthEastOutlinedIcon aria-label={t.hub.opensElsewhere} sx={{ fontSize: 18, color: 'text.disabled' }} />
                    ) : (
                      <ChevronRightOutlinedIcon sx={{ color: 'text.disabled' }} />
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

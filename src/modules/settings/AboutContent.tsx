import NotificationsActiveOutlinedIcon from '@mui/icons-material/NotificationsActiveOutlined'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import pkg from '../../../package.json'
import { getT } from '@/i18n/server'
import { routes } from '@/lib/routes'
import { pastel } from '@/theme/tokens'
import { PastelChip, SectionCard } from '@/ui'
import { InstallGuide } from './InstallHint'
import { LinkButton } from './LinkButton'
import { settingsMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

/** /settings/about — version, Release 1 scope, install + notification how-to, disclaimer (§8). */
export async function AboutContent() {
  const t = await getT(settingsMessages)
  const a = t.about
  return (
    <Stack spacing={2}>
      <Paper variant="outlined" sx={{ p: 2.5 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- tiny static SVG, no optimisation needed */}
          <img src="/icons/icon.svg" alt="" width={56} height={56} style={{ borderRadius: 18, flexShrink: 0 }} />
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
              <Typography variant="h4" component="p">
                Portracker
              </Typography>
              <PastelChip tone="accent">
                <span className="tnum" data-testid="app-version">
                  {a.version(pkg.version)}
                </span>
              </PastelChip>
              <PastelChip tone="mint">Release 1</PastelChip>
            </Stack>
            <Typography variant="body2" color="text.secondary">
              {a.tagline}
            </Typography>
          </Box>
        </Stack>
      </Paper>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, lg: 6 }}>
          <InstallGuide />
        </Grid>
        <Grid size={{ xs: 12, lg: 6 }}>
          <SectionCard title={a.notifyTitle} sx={{ height: '100%' }}>
            <Stack component="ol" spacing={1.5} sx={{ listStyle: 'none', m: 0, p: 0 }}>
              {a.notifySteps.map((step, i) => (
                <Stack key={step} component="li" direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                  <Box
                    aria-hidden
                    className="tnum"
                    sx={{ width: 28, height: 28, flexShrink: 0, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: '0.8rem', fontWeight: 700, bgcolor: pastel.peach.bg, color: pastel.peach.fg }}
                  >
                    {i + 1}
                  </Box>
                  <Typography variant="body2">{step}</Typography>
                </Stack>
              ))}
            </Stack>
            <Stack direction="row" sx={{ mt: 2, flexWrap: 'wrap', gap: 1 }}>
              <LinkButton href={routes.alerts()} variant="outlined" size="small" startIcon={<NotificationsActiveOutlinedIcon />}>
                {a.notifyCta}
              </LinkButton>
              <LinkButton href={routes.onboarding()} variant="text" size="small" data-testid="about-tour">
                {a.tourCta}
              </LinkButton>
            </Stack>
          </SectionCard>
        </Grid>
      </Grid>

      <SectionCard title={a.releaseTitle} subtitle={a.releaseSubtitle}>
        <Grid container spacing={1.5}>
          {a.releaseItems.map((item) => (
            <Grid key={item.title} size={{ xs: 12, sm: 6 }}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
                <Box aria-hidden sx={{ fontSize: 22, lineHeight: 1.3, width: 28, textAlign: 'center', flexShrink: 0 }}>
                  <Glyph icon={item.icon} />
                </Box>
                <Box>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                    {item.title}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" component="div">
                    {item.body}
                  </Typography>
                </Box>
              </Stack>
            </Grid>
          ))}
        </Grid>
        <Box sx={{ mt: 2.5, pt: 2, borderTop: '1px solid var(--pt-border)' }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
            {a.laterTitle}
          </Typography>
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
            {a.laterItems.map((item) => (
              <PastelChip key={item} tone="grey" sx={{ whiteSpace: 'normal' }}>
                {item}
              </PastelChip>
            ))}
          </Stack>
        </Box>
      </SectionCard>

      <SectionCard title={a.disclaimerTitle} tone="butter" id="disclaimer">
        <Box component="ul" sx={{ m: 0, pl: 2.5, '& li': { mb: 0.75 }, '& li:last-of-type': { mb: 0 } }}>
          {a.disclaimerItems.map((item) => (
            <Typography key={item} component="li" variant="body2">
              {item}
            </Typography>
          ))}
        </Box>
      </SectionCard>

      <SectionCard title={a.privacyTitle}>
        <Typography variant="body2" color="text.secondary">
          {a.privacyBody}
        </Typography>
      </SectionCard>
    </Stack>
  )
}

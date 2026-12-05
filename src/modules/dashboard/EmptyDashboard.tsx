import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { getT } from '@/i18n/server'
import { routes } from '@/lib/routes'
import { PastelIcon } from '@/ui/Cards'
import { dashboardMessages } from './messages'

const TONES = ['sky', 'mint', 'lilac'] as const

/** First run: no portfolios yet → next steps instead of a wall of zeros. */
export async function EmptyDashboard() {
  const t = await getT(dashboardMessages)
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2.5, sm: 4 }, maxWidth: 720, mx: 'auto', mt: { xs: 1, sm: 3 } }} data-testid="dashboard-empty">
      <Typography variant="h3" component="h2">
        {t.empty.title}
      </Typography>
      <Typography color="text.secondary" sx={{ mt: 1 }}>
        {t.empty.body}
      </Typography>
      <Stack spacing={1.5} sx={{ mt: 3 }}>
        {t.empty.steps.map((s, i) => (
          <Stack key={s.title} direction="row" spacing={1.5} sx={{ alignItems: 'center', p: 1.5, borderRadius: 4, bgcolor: 'var(--pt-surface-2)', border: '1px solid var(--pt-border)' }}>
            <PastelIcon tone={TONES[i % TONES.length]!} size={44}>
              {s.icon}
            </PastelIcon>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 600 }}>
                {i + 1}. {s.title}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {s.body}
              </Typography>
            </Box>
          </Stack>
        ))}
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mt: 3 }}>
        <Button component={Link} href={routes.portfolios()} variant="contained" size="large">
          {t.empty.createPortfolio}
        </Button>
        <Button component={Link} href={routes.importCsv()} variant="outlined">
          {t.empty.importCsv}
        </Button>
        <Button component={Link} href={routes.goals()} color="inherit">
          {t.empty.setGoal}
        </Button>
      </Stack>
    </Paper>
  )
}

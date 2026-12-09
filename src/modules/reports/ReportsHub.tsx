import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined'
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined'
import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { getT } from '@/i18n/server'
import { formatMoney, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { PastelName } from '@/theme/tokens'
import { PageHeader, PastelIcon, SectionCard } from '@/ui'
import { reportsMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

export type ReportsHubData = {
  ytdTwrPct: number | null
  dividendsNetThisYear: number | null
  taxSaved: number | null
  year: number
}

function HubCard({
  href,
  emoji,
  tone,
  title,
  subtitle,
  line,
}: {
  href: string
  emoji: string
  tone: PastelName
  title: string
  subtitle: string
  line: ReactNode
}) {
  return (
    <Link
      href={href}
      style={{ color: 'inherit', textDecoration: 'none', display: 'block', height: '100%' }}
    >
      <SectionCard
        sx={{ height: '100%', transition: 'box-shadow .15s', '&:hover': { boxShadow: 4 } }}
      >
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          <PastelIcon tone={tone} size={48}>
            <span aria-hidden style={{ fontSize: 22 }}>
              <Glyph icon={emoji} />
            </span>
          </PastelIcon>
          <Stack sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              {title}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {subtitle}
            </Typography>
            <Typography
              variant="body2"
              sx={{ mt: 0.5, fontWeight: 600 }}
              className="tnum"
              data-private
            >
              {line}
            </Typography>
          </Stack>
          <ChevronRightOutlinedIcon color="action" />
        </Stack>
      </SectionCard>
    </Link>
  )
}

export async function ReportsHub({ data }: { data: ReportsHubData }) {
  const t = await getT(reportsMessages)
  return (
    <>
      <PageHeader title={t.hubTitle} subtitle={t.hubSubtitle} />
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 4 }}>
          <HubCard
            href={routes.reportPerformance()}
            emoji="📈"
            tone="accent"
            title={t.perfTitle}
            subtitle={t.perfSubtitle}
            line={t.perfHubLine(formatPct(data.ytdTwrPct, { sign: true }))}
          />
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <HubCard
            href={routes.reportDividends()}
            emoji="💸"
            tone="mint"
            title={t.divTitle}
            subtitle={t.divSubtitle(data.year)}
            line={t.divHubLine(formatMoney(data.dividendsNetThisYear, { dp: 0 }))}
          />
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <HubCard
            href={routes.reportTax(data.year)}
            emoji="🧾"
            tone="peach"
            title={t.taxTitle}
            subtitle={t.taxSubtitle(data.year)}
            line={t.taxHubLine(formatMoney(data.taxSaved, { dp: 0 }))}
          />
        </Grid>
        <Grid size={12}>
          <SectionCard title={t.exportTitle} subtitle={t.exportBody}>
            <Stack direction="row" spacing={1}>
              <Button
                href={routes.exportData('csv')}
                variant="outlined"
                startIcon={<DownloadOutlinedIcon />}
              >
                CSV
              </Button>
              <Button
                href={routes.exportData('json')}
                variant="outlined"
                startIcon={<DownloadOutlinedIcon />}
              >
                JSON
              </Button>
            </Stack>
          </SectionCard>
        </Grid>
      </Grid>
    </>
  )
}

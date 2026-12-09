'use client'
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined'
import ErrorOutlineOutlinedIcon from '@mui/icons-material/ErrorOutlineOutlined'
import LinkOutlinedIcon from '@mui/icons-material/LinkOutlined'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { AiReportType } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDateTime } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { AiStatus } from '@/server/ai/status'
import { pastel } from '@/theme/tokens'
import { LinkButton, PastelChip } from '@/ui'
import { AskAiButton } from './AskAiButton'
import { aiHubMessages } from './hub-messages'
import { typeLabel } from './labels'
import { Glyph } from '@/ui/Glyph'

const TABS = [
  { key: 'reports', href: routes.ai() },
  { key: 'assets', href: routes.aiAssets() },
  { key: 'portfolio', href: routes.aiPortfolio() },
  { key: 'setup', href: routes.aiPrompts() },
] as const

/**
 * Top of every AI page: the four sections as tabs and one line that answers "is Claude connected
 * and did the last run work?" (AI-10). A single report (`/ai/<id>`) keeps only its own header.
 */
export function AiSectionNav({ status }: { status: AiStatus }) {
  const t = useT(aiHubMessages)
  const locale = useLocale()
  const pathname = usePathname()
  const tab = TABS.find((x) => x.href === pathname)
  if (!tab) return null
  const onSetup = tab.key === 'setup'
  const runLabel = (type: string) => (type === 'ON_DEMAND' ? t.status.onDemand : typeLabel(type as AiReportType, locale))
  const connection = status.runnerSeen ? 'RUNNER' : status.hasToken ? 'TOKEN' : 'NONE'

  return (
    <Box sx={{ mb: 2.5 }}>
      <Tabs value={tab.key} variant="scrollable" scrollButtons={false}>
        {TABS.map((x) => (
          <Tab key={x.key} value={x.key} label={t.tabs[x.key]} component={Link} href={x.href} data-testid={`ai-tab-${x.key}`} />
        ))}
      </Tabs>

      <Box sx={{ mt: 1.5 }} data-testid="ai-status" data-stage={status.stage}>
        {status.stage === 'OK' ? (
          <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', columnGap: 1, rowGap: 0.75 }}>
            <PastelChip tone="mint">● {t.status.ok}</PastelChip>
            {status.running && <PastelChip tone="sky">{t.status.running(runLabel(status.running.type))}</PastelChip>}
            {status.pendingRequests.length > 0 && <PastelChip tone="butter"><Glyph icon="⏳" /> {t.status.pending(status.pendingRequests.length)}</PastelChip>}
            <Typography variant="caption" color="text.secondary">
              {status.lastReportAt ? t.status.lastReport(formatDateTime(status.lastReportAt, locale)) : ''}
            </Typography>
            <Box sx={{ ml: { sm: 'auto' } }}>
              <AskAiButton instrumentId={null} ask={{ state: 'IDLE', requestedAt: null, connection }} variant="text" />
            </Box>
          </Stack>
        ) : status.stage === 'FAILED' ? (
          <Banner tone="coral" icon={<ErrorOutlineOutlinedIcon />} cta={onSetup ? null : { label: t.status.failedCta, href: routes.aiPrompts() }}>
            <b>{t.status.failed(runLabel(status.lastRun!.type))}</b>
            {status.lastRun!.message ? ` — ${status.lastRun!.message}` : ''}
          </Banner>
        ) : status.stage === 'NO_TOKEN' ? (
          // on the setup tab the guide right below says the same thing
          !onSetup && (
            <Banner tone="accent" icon={<AutoAwesomeOutlinedIcon />} cta={{ label: t.status.noTokenCta, href: routes.aiPrompts() }}>
              {t.status.noToken}
            </Banner>
          )
        ) : (
          !onSetup && (
            <Banner tone="butter" icon={<LinkOutlinedIcon />} cta={{ label: t.status.seeSteps, href: routes.aiPrompts() }}>
              {status.stage === 'WAITING_CALL' ? t.status.waitingCall : t.status.waitingReport}
            </Banner>
          )
        )}
      </Box>
    </Box>
  )
}

function Banner({
  tone,
  icon,
  cta,
  children,
}: {
  tone: 'accent' | 'butter' | 'coral'
  icon: React.ReactNode
  cta: { label: string; href: string } | null
  children: React.ReactNode
}) {
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1.5}
      sx={{ p: 1.5, borderRadius: 3, bgcolor: pastel[tone].bg, color: pastel[tone].fg, alignItems: { sm: 'center' } }}
    >
      <Stack direction="row" spacing={1} sx={{ flex: 1, minWidth: 0, alignItems: 'flex-start', '& svg': { fontSize: 20, mt: '1px' } }}>
        {icon}
        <Typography variant="body2" sx={{ lineHeight: 1.5 }}>
          {children}
        </Typography>
      </Stack>
      {cta && (
        <LinkButton href={cta.href} size="small" variant="contained" sx={{ flexShrink: 0, alignSelf: { xs: 'flex-start', sm: 'center' } }}>
          {cta.label}
        </LinkButton>
      )}
    </Stack>
  )
}

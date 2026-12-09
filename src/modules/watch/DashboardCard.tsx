import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { getLocale, getT } from '@/i18n/server'
import { formatMoney, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { listBuyPlans } from '@/server/watch/buy-plans'
import { pastel } from '@/theme/tokens'
import { SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { LinkButton } from '@/ui/LinkButton'
import { BuyPlanLink } from './BuyPlanLink'
import { watchMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

const MAX_ROWS = 3

/** Dashboard slot (WATCH-12/13): how many buy plans are READY and the plans closest to triggering. Null without active plans. */
export default async function DashboardCard({ userId }: { userId: string }) {
  const [plans, t, locale] = await Promise.all([listBuyPlans(userId), getT(watchMessages), getLocale()])
  const active = plans.filter((p) => p.status === 'WATCHING' || p.status === 'READY')
  if (active.length === 0) return null
  const ready = active.filter((p) => p.status === 'READY')
  const rows = [...ready, ...active.filter((p) => p.status !== 'READY' && p.near), ...active.filter((p) => p.status !== 'READY' && !p.near)].slice(0, MAX_ROWS)
  return (
    <SectionCard
      title={`🛒 ${t.plan.dash.title}`}
      action={
        <LinkButton href={routes.watchlist()} size="small">
          {t.plan.dash.all}
        </LinkButton>
      }
      sx={{ height: '100%' }}
    >
      <Typography
        variant="body2"
        sx={{ fontWeight: 600, mb: 1.5, color: ready.length ? pastel.mint.fg : 'text.secondary' }}
        data-testid="buy-plans-ready"
      >
        {ready.length ? t.plan.dash.ready(ready.length) : `${t.plan.dash.none} · ${t.plan.dash.watching(active.length)}`}
      </Typography>
      <Stack spacing={1.25}>
        {rows.map((p) => (
          <BuyPlanLink
            key={p.id}
            href={routes.buyPlan(p.id)}
            sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'inherit', textDecoration: 'none', '&:hover .plan-sym': { textDecoration: 'underline' } }}
          >
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography className="plan-sym" variant="body2" sx={{ fontWeight: 600 }} noWrap>
                {p.symbol}
              </Typography>
              <Typography variant="caption" color="text.secondary" noWrap component="div">
                {p.sentence[locale]}
              </Typography>
            </Box>
            <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
              {p.status === 'READY' ? (
                <PastelChip tone="mint"><Glyph icon="🎯" /> {t.plan.status.READY}</PastelChip>
              ) : p.near ? (
                <PastelChip tone="butter"><Glyph icon="⏳" /> {t.plan.near}</PastelChip>
              ) : p.distancePct !== null ? (
                <Typography variant="caption" className="tnum" color="text.secondary">
                  {t.plan.toGo(formatPct(p.distancePct, { dp: 1 }))}
                </Typography>
              ) : null}
              {p.price !== null && (
                <Typography variant="caption" className="tnum" color="text.secondary" component="div">
                  {formatMoney(p.price, { currency: p.currency })}
                </Typography>
              )}
            </Box>
          </BuyPlanLink>
        ))}
      </Stack>
    </SectionCard>
  )
}

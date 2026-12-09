'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import MoreVertOutlinedIcon from '@mui/icons-material/MoreVertOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import Link from '@mui/material/Link'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { SparkLineChart } from '@mui/x-charts/SparkLineChart'
import NextLink from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { AiViewChip, type AiViewData } from '@/modules/ai/ResearchChips'
import { useLocale, useT } from '@/i18n/client'
import { formatMoney, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { unfollowInstrumentAction } from '@/server/watch/actions'
import type { FollowView } from '@/server/watch/follows'
import { GAIN, LOSS, pastel } from '@/theme/tokens'
import { EmptyState, SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { useConfirm } from '@/ui/ConfirmDialog'
import { LinkButton } from '@/ui/LinkButton'
import { DeltaChip, Pct } from '@/ui/Money'
import { DataAsOf } from '@/ui/Notices'
import { AddToBuyPlanButton } from './AddToBuyPlanButton'
import { FollowDialog } from './FollowDialog'
import { watchMessages, type WatchMessages } from './messages'
import { ROLE_TONE } from './ThesisSummary'
import { ThesisButtons } from './ThesisButtons'
import { Glyph } from '@/ui/Glyph'

type Sort = 'symbol' | 'day' | 'fromHigh'

const PLAN_TONE = { WATCHING: 'sky', READY: 'mint', PAUSED: 'grey' } as const

function Stat({ label, value, help }: { label: string; value: number | null; help?: string }) {
  const body = (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" component="div" noWrap>
        {label}
      </Typography>
      <Pct value={value} dp={1} sx={{ fontSize: '0.9rem', fontWeight: 600 }} />
    </Box>
  )
  return help ? <Tooltip title={help}>{body}</Tooltip> : body
}

function FollowCard({ f, aiView, t }: { f: FollowView; aiView: AiViewData | undefined; t: WatchMessages }) {
  const locale = useLocale()
  const router = useRouter()
  const confirm = useConfirm()
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [editing, setEditing] = useState(false)
  const up = (f.ret1y ?? 0) >= 0
  const price = (v: number) => formatMoney(v, { currency: f.currency })

  const unfollow = async () => {
    setMenu(null)
    if (!(await confirm({ title: t.follow.unfollowTitle(f.symbol), message: f.plan ? t.follow.unfollowPlanBody : t.follow.unfollowBody, confirmLabel: t.follow.unfollow })))
      return
    const res = await unfollowInstrumentAction({ instrumentId: f.instrumentId })
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.follow.unfollowed(f.symbol))
    router.refresh()
  }

  return (
    <Box
      data-testid="follow-card"
      sx={{ p: 2, borderRadius: 3, border: '1px solid', borderColor: f.plan?.status === 'READY' ? pastel.mint.main : 'var(--pt-border)', bgcolor: 'background.paper', minWidth: 0 }}
    >
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
            <Link component={NextLink} href={routes.instrument(f.instrumentId)} underline="hover" color="inherit" sx={{ fontWeight: 700, fontSize: '1.05rem' }}>
              {f.symbol}
            </Link>
            {f.thesis.thesis && <PastelChip tone={ROLE_TONE[f.thesis.thesis.role]}>{t.thesis.roleShort[f.thesis.thesis.role]}</PastelChip>}
            {f.plan && (
              <Box component={NextLink} href={routes.buyPlan(f.plan.id)} sx={{ textDecoration: 'none', display: 'inline-flex' }}>
                <PastelChip tone={PLAN_TONE[f.plan.status]}>
                  {f.plan.status === 'READY' ? '✅ ' : '🛒 '}
                  {t.follow.plan[f.plan.status]}
                </PastelChip>
              </Box>
            )}
            {f.plan?.near && f.plan.status === 'WATCHING' && <PastelChip tone="butter"><Glyph icon="⏳" /> {t.follow.near}</PastelChip>}
            {f.held && <PastelChip tone="grey">{t.follow.held}</PastelChip>}
          </Stack>
          <Typography variant="caption" color="text.secondary" noWrap component="div">
            {f.name}
          </Typography>
        </Box>
        <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
          <Typography className="tnum" sx={{ fontWeight: 700 }}>
            {f.price !== null ? price(f.price) : t.noPrice}
          </Typography>
          {f.dayChangePct !== null && <DeltaChip value={f.dayChangePct} />}
        </Box>
        {f.followed && (
          <>
            <IconButton size="small" aria-label={t.follow.more} onClick={(e) => setMenu(e.currentTarget)} sx={{ mt: -0.5, mr: -1 }}>
              <MoreVertOutlinedIcon fontSize="small" />
            </IconButton>
            <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
              <MenuItem
                onClick={() => {
                  setMenu(null)
                  setEditing(true)
                }}
              >
                {t.follow.editNote}
              </MenuItem>
              <MenuItem onClick={unfollow} sx={{ color: pastel.coral.fg }}>
                {t.follow.unfollow}
              </MenuItem>
            </Menu>
          </>
        )}
      </Stack>

      {f.spark.length > 1 ? (
        <Box sx={{ height: 56, mt: 1 }} aria-label={t.follow.spark(f.symbol)} role="img">
          <SparkLineChart
            data={f.spark}
            height={56}
            color={up ? GAIN : LOSS}
            area
            baseline="min"
            yAxis={{ min: Math.min(...f.spark), max: Math.max(...f.spark) }}
            curve="linear"
            showHighlight
            showTooltip
            valueFormatter={(v) => (v === null ? '' : price(v))}
            sx={{ '& [class*="MuiAreaPlot"] path': { fillOpacity: 0.15 } }}
          />
        </Box>
      ) : (
        <Typography variant="caption" color="text.secondary" component="div" sx={{ my: 1.5 }}>
          {t.follow.noHistory}
        </Typography>
      )}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(3, minmax(0, 1fr))', sm: 'repeat(5, minmax(0, 1fr))' }, gap: 1, mt: 1 }}>
        <Stat label={t.follow.ret1m} value={f.ret1m} />
        <Stat label={t.follow.ret3m} value={f.ret3m} />
        <Stat label={t.follow.retYtd} value={f.retYtd} />
        <Stat label={t.follow.ret1y} value={f.ret1y} />
        <Stat label={t.follow.fromHigh} value={f.fromHighPct} help={`${t.follow.fromHighHelp}${f.high1y !== null ? ` — ${t.follow.high(price(f.high1y))}` : ''}`} />
      </Box>

      {(f.benchmark || f.vol1y !== null || f.thesis.upsidePct !== null) && (
        <Stack direction="row" spacing={0.75} sx={{ mt: 1.25, flexWrap: 'wrap', rowGap: 0.5 }}>
          {f.benchmark && f.benchmark.ret1y !== null && (
            <PastelChip tone="grey">
              {t.follow.vsBench(f.benchmark.symbol)} {formatPct(f.benchmark.ret1y, { dp: 1, sign: true })}
            </PastelChip>
          )}
          {f.vol1y !== null && (
            <Tooltip title={t.follow.volHelp}>
              <span>
                <PastelChip tone="grey">{t.follow.vol(formatPct(f.vol1y, { dp: 0 }))}</PastelChip>
              </span>
            </Tooltip>
          )}
          {f.thesis.upsidePct !== null && <PastelChip tone={f.thesis.upsidePct > 0 ? 'mint' : 'coral'}><Glyph icon="🎯" /> {t.follow.upside(formatPct(f.thesis.upsidePct, { dp: 1, sign: true }))}</PastelChip>}
        </Stack>
      )}

      {(f.note || f.thesis.thesis?.reason) && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.25, overflowWrap: 'anywhere', whiteSpace: 'pre-line' }}>
          <Glyph icon="💬" /> {f.note ?? f.thesis.thesis?.reason}
        </Typography>
      )}

      {aiView && (
        <Box sx={{ mt: 1.25 }}>
          <AiViewChip view={aiView} />
        </Box>
      )}

      <Stack direction="row" spacing={0.75} sx={{ mt: 1.5, flexWrap: 'wrap', rowGap: 0.75, alignItems: 'center', justifyContent: 'space-between' }}>
        <ThesisButtons view={f.thesis} showDelete={false} addVariant="outlined" />
        {f.plan ? (
          <LinkButton href={routes.buyPlan(f.plan.id)} size="small" variant="text">
            {t.follow.openPlan}
          </LinkButton>
        ) : (
          <AddToBuyPlanButton instrumentId={f.instrumentId} label={t.follow.addPlan} variant="text" />
        )}
      </Stack>
      <Box sx={{ mt: 1 }}>
        <DataAsOf date={f.priceDate} locale={locale} />
      </Box>
      {editing && <FollowDialog target={{ instrumentId: f.instrumentId, symbol: f.symbol }} note={f.note} editing onClose={() => setEditing(false)} />}
    </Box>
  )
}

/** "หุ้นที่ติดตาม": stocks the user does not hold — explicit follows + open buy plans. */
export function FollowingTab({ items, aiViews }: { items: FollowView[]; aiViews: Record<string, AiViewData> }) {
  const t = useT(watchMessages)
  const [adding, setAdding] = useState(false)
  const [sort, setSort] = useState<Sort>('symbol')
  const sorted = [...items].sort((a, b) =>
    sort === 'day'
      ? (a.dayChangePct ?? Infinity) - (b.dayChangePct ?? Infinity)
      : sort === 'fromHigh'
        ? (a.fromHighPct ?? Infinity) - (b.fromHighPct ?? Infinity)
        : a.symbol.localeCompare(b.symbol),
  )

  const add = (
    <Button variant="contained" size="small" startIcon={<AddOutlinedIcon />} onClick={() => setAdding(true)} data-testid="follow-add">
      {t.follow.add}
    </Button>
  )

  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' } }}>
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 720 }}>
          {t.follow.intro}
        </Typography>
        {items.length > 0 && <Box sx={{ flexShrink: 0 }}>{add}</Box>}
      </Stack>
      {items.length === 0 ? (
        <SectionCard>
          <EmptyState icon="🔭" title={t.follow.emptyTitle} description={t.follow.emptyBody} action={add} />
        </SectionCard>
      ) : (
        <>
          {items.length > 1 && (
            <ToggleButtonGroup size="small" exclusive value={sort} onChange={(_e, v: Sort | null) => v && setSort(v)} aria-label={t.follow.sortLabel}>
              {(['symbol', 'day', 'fromHigh'] as const).map((k) => (
                <ToggleButton key={k} value={k}>
                  {t.follow.sort[k]}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          )}
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: 'repeat(2, minmax(0, 1fr))' }, alignItems: 'start' }}>
            {sorted.map((f) => (
              <FollowCard key={f.instrumentId} f={f} aiView={aiViews[f.instrumentId]} t={t} />
            ))}
          </Box>
        </>
      )}
      {adding && <FollowDialog target={null} onClose={() => setAdding(false)} />}
    </Stack>
  )
}

'use client'
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import HelpOutlineOutlinedIcon from '@mui/icons-material/HelpOutlineOutlined'
import LightbulbOutlinedIcon from '@mui/icons-material/LightbulbOutlined'
import MoreVertOutlinedIcon from '@mui/icons-material/MoreVertOutlined'
import RadioButtonUncheckedOutlinedIcon from '@mui/icons-material/RadioButtonUncheckedOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import IconButton from '@mui/material/IconButton'
import LinearProgress from '@mui/material/LinearProgress'
import Link from '@mui/material/Link'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import NextLink from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney, formatNumber, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { createIdeaNoteAction, deleteBuyPlanAction, setBuyPlanStatusAction, tickManualConditionAction } from '@/server/watch/buy-plan-actions'
import type { BuyConditionView, BuyPlanView } from '@/server/watch/buy-plans'
import { pastel } from '@/theme/tokens'
import { PastelChip } from '@/ui/Chips'
import { useConfirm } from '@/ui/ConfirmDialog'
import { DeltaChip, Money } from '@/ui/Money'
import { DataAsOf } from '@/ui/Notices'
import { PLAN_STATUS_TONE } from './BuyPlanTones'
import { watchMessages, type WatchMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

function StateIcon({ c }: { c: BuyConditionView }) {
  const sx = { fontSize: 20, flexShrink: 0, mt: '1px' }
  if (c.state === 'MET') return <CheckCircleOutlinedIcon sx={{ ...sx, color: pastel.mint.main }} />
  if (c.state === 'UNKNOWN') return <HelpOutlineOutlinedIcon sx={{ ...sx, color: pastel.butter.fg }} />
  return <RadioButtonUncheckedOutlinedIcon sx={{ ...sx, color: 'text.disabled' }} />
}

function ConditionRow({ c, plan, t, locale }: { c: BuyConditionView; plan: BuyPlanView; t: WatchMessages; locale: 'th' | 'en' }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const editable = plan.status === 'WATCHING' || plan.status === 'READY' || plan.status === 'PAUSED'
  const tick = async (met: boolean) => {
    setBusy(true)
    const res = await tickManualConditionAction({ conditionId: c.id, met })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    router.refresh()
  }
  // 0 % away → full bar, 30 % or more → empty
  const closeness =
    c.type === 'AI_CHECK' || c.type === 'MANUAL'
      ? null
      : c.state === 'MET'
        ? 100
        : c.distancePct === null
          ? null
          : Math.max(0, Math.min(100, 100 - (c.distancePct / 30) * 100))
  const near = c.state !== 'MET' && c.distancePct !== null && c.distancePct <= 3
  const helper =
    c.type === 'AI_CHECK'
      ? c.stale
        ? t.plan.stale
        : c.state === 'UNKNOWN'
          ? t.plan.aiWaiting
          : c.note
      : c.state === 'UNKNOWN'
        ? t.plan.unknown
        : null
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', opacity: c.enabled ? 1 : 0.5 }} data-testid="buy-condition" data-state={c.state}>
      {c.type === 'MANUAL' && editable ? (
        <Tooltip title={c.state === 'MET' ? t.plan.untick : t.plan.tick}>
          <Checkbox
            size="small"
            checked={c.state === 'MET'}
            disabled={busy}
            onChange={(e) => tick(e.target.checked)}
            sx={{ p: 0, mt: '1px', '&.Mui-checked': { color: pastel.mint.main } }}
            slotProps={{ input: { 'aria-label': c.sentence[locale] } }}
          />
        </Tooltip>
      ) : (
        <Tooltip title={t.plan.state[c.state]}>
          <Box sx={{ display: 'flex' }}>
            <StateIcon c={c} />
          </Box>
        </Tooltip>
      )}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.25 }}>
          <Typography variant="body2" sx={{ fontWeight: c.state === 'MET' ? 600 : 500, overflowWrap: 'anywhere' }}>
            {c.sentence[locale]}
          </Typography>
          {c.type === 'AI_CHECK' && <PastelChip tone="lilac">{t.plan.aiChip}</PastelChip>}
          {c.type === 'MANUAL' && <PastelChip tone="grey">{t.plan.manualChip}</PastelChip>}
          {c.tranche && <PastelChip tone="accent">{c.tranche}</PastelChip>}
        </Stack>
        {helper && (
          <Typography variant="caption" color="text.secondary" component="div" sx={{ overflowWrap: 'anywhere' }}>
            {helper}
          </Typography>
        )}
        {c.type === 'AI_CHECK' && c.sources.length > 0 && (
          <Typography variant="caption" color="text.secondary" component="div" sx={{ overflowWrap: 'anywhere' }}>
            {t.plan.sources}:{' '}
            {c.sources.slice(0, 3).map((s, i) => (
              <Link key={s} href={s} target="_blank" rel="noreferrer" sx={{ mr: 0.75 }}>
                [{i + 1}]
              </Link>
            ))}
          </Typography>
        )}
      </Box>
      <Box sx={{ textAlign: 'right', minWidth: { xs: 84, sm: 120 }, flexShrink: 0 }}>
        {c.currentValue && (
          <Typography variant="caption" className="tnum" component="div" color="text.secondary" sx={{ lineHeight: 1.4 }}>
            {c.currentValue}
          </Typography>
        )}
        {c.state === 'NOT_MET' && c.distancePct !== null && (
          <Typography variant="caption" className="tnum" component="div" sx={{ fontWeight: 600, color: near ? pastel.butter.fg : 'text.primary' }}>
            {t.plan.toGo(formatPct(c.distancePct, { dp: 1 }))}
          </Typography>
        )}
        {closeness !== null && (
          <LinearProgress
            variant="determinate"
            value={closeness}
            aria-hidden
            sx={{
              mt: 0.5,
              height: 4,
              borderRadius: 2,
              bgcolor: pastel.grey.bg,
              '& .MuiLinearProgress-bar': { bgcolor: c.state === 'MET' ? pastel.mint.main : near ? pastel.butter.main : pastel.sky.main },
            }}
          />
        )}
      </Box>
    </Stack>
  )
}

/**
 * One buy plan (WATCH-07…15): price + date, status, "ใกล้ถึง", the condition checklist ✓ / ✗ / ?
 * with the current value and a distance bar, planned amount and portfolio, tranches, expiry,
 * the IDEA note and the actions (edit · note · pause / resume · drop · delete).
 */
export function BuyPlanItem({ plan, onEdit, highlight, hideHeader }: { plan: BuyPlanView; onEdit: () => void; highlight?: boolean; hideHeader?: boolean }) {
  const t = useT(watchMessages)
  const locale = useLocale()
  const router = useRouter()
  const confirm = useConfirm()
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [busy, setBusy] = useState(false)
  const active = plan.status === 'WATCHING' || plan.status === 'READY'
  const bought = plan.tranches.filter((x) => x.bought).length

  const setStatus = async (status: 'WATCHING' | 'PAUSED' | 'DROPPED') => {
    setMenu(null)
    if (status === 'DROPPED' && !(await confirm({ title: t.plan.dropTitle, message: `${plan.symbol} — ${plan.name}`, confirmLabel: t.plan.drop }))) return
    const res = await setBuyPlanStatusAction({ id: plan.id, status })
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.saved)
    router.refresh()
  }
  const remove = async () => {
    setMenu(null)
    if (!(await confirm({ title: t.plan.removeTitle, message: `${plan.symbol} — ${plan.name}`, confirmLabel: t.delete, destructive: true }))) return
    const res = await deleteBuyPlanAction({ id: plan.id })
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.removed)
    router.refresh()
  }
  const note = async () => {
    if (plan.notePageId) return router.push(routes.note(plan.notePageId))
    setBusy(true)
    const res = await createIdeaNoteAction({ id: plan.id })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    router.push(res.data.href)
  }

  const amount = plan.plannedUnits ? (
    <span className="tnum">{t.plan.unitsValue(formatNumber(plan.plannedUnits, 4))}</span>
  ) : plan.plannedAmount ? (
    <Money value={plan.plannedAmount} dp={0} />
  ) : null

  return (
    <Box
      id={`plan-${plan.id}`}
      data-testid="buy-plan"
      data-status={plan.status}
      sx={{
        p: hideHeader ? 0 : { xs: 2, sm: 2.5 },
        borderRadius: 3,
        border: hideHeader ? 'none' : '1px solid',
        borderColor: highlight ? pastel.accent.main : plan.status === 'READY' ? pastel.mint.main : plan.near && active ? pastel.butter.main : 'var(--pt-border)',
        boxShadow: highlight ? `0 0 0 3px ${pastel.accent.bg}` : 'none',
        bgcolor: hideHeader ? 'transparent' : plan.status === 'READY' ? pastel.mint.bg : 'background.paper',
        opacity: active || plan.status === 'PAUSED' ? 1 : 0.85,
        transition: 'box-shadow .3s',
        scrollMarginTop: 96,
      }}
    >
      {!hideHeader && (
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start', mb: 1 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
              <Link component={NextLink} href={routes.instrument(plan.instrumentId)} underline="hover" color="inherit" sx={{ fontWeight: 700, fontSize: '1.05rem' }}>
                {plan.symbol}
              </Link>
              <PastelChip tone={PLAN_STATUS_TONE[plan.status]}>{t.plan.status[plan.status]}</PastelChip>
              {plan.near && active && plan.status !== 'READY' && <PastelChip tone="butter"><Glyph icon="⏳" /> {t.plan.near}</PastelChip>}
              {plan.held && <PastelChip tone="grey">{t.watchlist.held}</PastelChip>}
            </Stack>
            <Typography variant="caption" color="text.secondary" noWrap component="div">
              {plan.name}
            </Typography>
          </Box>
          <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
            <Typography className="tnum" sx={{ fontWeight: 700 }}>
              {plan.price !== null ? formatMoney(plan.price, { currency: plan.currency }) : t.noPrice}
            </Typography>
            <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end', alignItems: 'center' }}>
              {plan.dayChangePct !== null && <DeltaChip value={plan.dayChangePct} />}
            </Stack>
          </Box>
        </Stack>
      )}
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.25, gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
          {plan.sentence[locale]}
        </Typography>
        <DataAsOf date={plan.priceDate} locale={locale} />
      </Stack>

      {plan.status === 'READY' && (
        <Typography
          variant="body2"
          component={NextLink}
          href={routes.inbox()}
          sx={{ display: 'block', mb: 1.25, px: 1.25, py: 0.75, borderRadius: 2, bgcolor: 'background.paper', color: pastel.mint.fg, fontWeight: 600, textDecoration: 'none' }}
        >
          <Glyph icon="🎯" /> {t.plan.readyNow}
        </Typography>
      )}

      <Stack spacing={1.25} sx={{ mb: 1.5 }}>
        {plan.conditions.map((c) => (
          <ConditionRow key={c.id} c={c} plan={plan} t={t} locale={locale} />
        ))}
      </Stack>

      {plan.tranches.length > 0 && (
        <Box sx={{ mb: 1.5 }}>
          <Typography variant="caption" color="text.secondary">
            {t.plan.tranches(bought, plan.tranches.length)}
          </Typography>
          <Stack direction="row" spacing={0.5} sx={{ mt: 0.5 }}>
            {plan.tranches.map((x) => (
              <Tooltip key={x.id} title={`${x.label} · ${formatNumber(x.pct, 0)}%${x.bought && x.boughtAt ? ` · ${t.plan.trancheBought} ${formatDate(x.boughtAt, locale)}` : ''}`}>
                <Box
                  sx={{
                    flex: x.pct,
                    height: 22,
                    borderRadius: 1.5,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '0.7rem',
                    fontWeight: 600,
                    bgcolor: x.bought ? pastel.accent.main : x.ready ? pastel.mint.main : pastel.grey.bg,
                    color: x.bought || x.ready ? 'common.white' : 'text.secondary',
                    overflow: 'hidden',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {formatNumber(x.pct, 0)}%
                </Box>
              </Tooltip>
            ))}
          </Stack>
        </Box>
      )}

      <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 2, rowGap: 0.5, mb: plan.note ? 1 : 0 }}>
        <Typography variant="caption" color="text.secondary">
          {t.plan.amount}: <b>{amount ?? t.plan.noAmount}</b>
          {plan.plannedAmount && plan.estUnits !== null && !plan.plannedUnits && <> · {t.plan.approxUnits(formatNumber(plan.estUnits, 2))}</>}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {t.plan.portfolio}: <b>{plan.portfolioName ?? t.plan.noPortfolio}</b>
        </Typography>
        {plan.expiresAt && (
          <Typography variant="caption" color="text.secondary">
            {t.plan.expires(formatDate(plan.expiresAt, locale))}
          </Typography>
        )}
      </Stack>
      {plan.note && (
        <Typography variant="caption" color="text.secondary" component="div" sx={{ fontStyle: 'italic', overflowWrap: 'anywhere' }}>
          “{plan.note}”
        </Typography>
      )}

      <Stack direction="row" spacing={1} sx={{ mt: 1.5, alignItems: 'center' }}>
        <Button size="small" variant="outlined" startIcon={<EditOutlinedIcon />} onClick={onEdit} data-testid="buy-plan-edit">
          {t.edit}
        </Button>
        <Button size="small" startIcon={<LightbulbOutlinedIcon />} onClick={note} loading={busy}>
          {plan.notePageId ? t.plan.openNote : t.plan.createNote}
        </Button>
        <Box sx={{ flex: 1 }} />
        <Tooltip title={t.plan.more}>
          <IconButton size="small" aria-label={`${t.plan.more} ${plan.symbol}`} onClick={(e) => setMenu(e.currentTarget)}>
            <MoreVertOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
          {active && <MenuItem onClick={() => setStatus('PAUSED')}>{t.plan.pause}</MenuItem>}
          {!active && <MenuItem onClick={() => setStatus('WATCHING')}>{t.plan.resume}</MenuItem>}
          {plan.status !== 'DROPPED' && <MenuItem onClick={() => setStatus('DROPPED')}>{t.plan.drop}</MenuItem>}
          <MenuItem onClick={remove} sx={{ color: 'error.main' }}>
            {t.plan.remove}
          </MenuItem>
        </Menu>
      </Stack>
    </Box>
  )
}

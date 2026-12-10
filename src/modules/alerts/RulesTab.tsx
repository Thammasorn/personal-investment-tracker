'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import MoreHorizOutlinedIcon from '@mui/icons-material/MoreHorizOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import FormControlLabel from '@mui/material/FormControlLabel'
import IconButton from '@mui/material/IconButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import type { Locale } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDateTime, formatMoney, formatNumber, formatPct } from '@/lib/format'
import { deleteAlertRuleAction, saveAlertRuleAction, setAlertRuleEnabledAction } from '@/server/alerts/actions'
import type { AlertRuleView } from '@/server/alerts/service'
import type { PastelName } from '@/theme/tokens'
import { EmptyState, PastelIcon, SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { useConfirm } from '@/ui/ConfirmDialog'
import { FormDialog } from '@/ui/FormDialog'
import { InstrumentPicker, type InstrumentOption } from '@/ui/InstrumentPicker'
import { NumberField } from '@/ui/NumberField'
import { alertsMessages, type AlertsMessages } from './messages'

const USER_TYPES = ['PRICE_ABOVE', 'PRICE_BELOW', 'DAILY_CHANGE_PCT', 'DRAWDOWN_PCT', 'DIVIDEND_XD'] as const
type UserType = (typeof USER_TYPES)[number]
type Scope = 'INSTRUMENT' | 'PORTFOLIO' | 'ALL'

const TYPE_META: Record<string, { icon: string; tone: PastelName }> = {
  PRICE_ABOVE: { icon: '📈', tone: 'mint' },
  PRICE_BELOW: { icon: '📉', tone: 'coral' },
  DAILY_CHANGE_PCT: { icon: '⚡', tone: 'butter' },
  DRAWDOWN_PCT: { icon: '🪂', tone: 'peach' },
  DIVIDEND_XD: { icon: '💰', tone: 'mint' },
  DRIFT_BAND: { icon: '⚖️', tone: 'lavender' },
  DCA_DUE: { icon: '📅', tone: 'sky' },
}

/** Which scopes each rule type allows (first = default). */
const SCOPES: Record<UserType, Scope[]> = {
  PRICE_ABOVE: ['INSTRUMENT'],
  PRICE_BELOW: ['INSTRUMENT'],
  DAILY_CHANGE_PCT: ['ALL', 'INSTRUMENT', 'PORTFOLIO'],
  DRAWDOWN_PCT: ['INSTRUMENT', 'PORTFOLIO'],
  DIVIDEND_XD: ['ALL', 'INSTRUMENT'],
}

function describe(rule: AlertRuleView, t: AlertsMessages): string {
  const target = rule.instrument?.symbol ?? rule.portfolio?.name ?? t.rules.allHoldings
  const v = rule.value
  const type = rule.type as string
  const value =
    v === null
      ? ''
      : type.startsWith('PRICE_')
        ? formatMoney(v, { currency: rule.instrument?.currency ?? 'THB', dp: v < 10 ? 4 : 2 })
        : type === 'DIVIDEND_XD'
          ? formatNumber(v, 0)
          : formatPct(v, { dp: Number.isInteger(v) ? 0 : 1 })
  const fn = (t.rules.describe as unknown as Record<string, (target: string, value: string) => string>)[type]
  if (fn && (USER_TYPES as readonly string[]).includes(type)) return fn(target, value)
  const label = (t.rules.type as Record<string, string>)[type] ?? type
  return t.rules.describe.generic(label, rule.instrument?.symbol ?? rule.portfolio?.name ?? '', value)
}

function RuleRow({ rule, locale, onEdit, onDelete, onToggle }: { rule: AlertRuleView; locale: Locale; onEdit?: () => void; onDelete?: () => void; onToggle: (enabled: boolean) => void }) {
  const t = useT(alertsMessages)
  const meta = TYPE_META[rule.type] ?? { icon: '🔔', tone: 'lavender' as PastelName }
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', px: 2.5, py: 1.5, opacity: rule.enabled ? 1 : 0.6 }} data-testid="alert-rule" data-origin={rule.origin}>
      <PastelIcon tone={meta.tone} size={38}>
        {meta.icon}
      </PastelIcon>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography sx={{ fontWeight: 600, fontSize: '0.92rem', lineHeight: 1.4 }}>{describe(rule, t)}</Typography>
        <Stack direction="row" sx={{ mt: 0.5, alignItems: 'center', flexWrap: 'wrap', columnGap: 1, rowGap: 0.5 }}>
          {/* default = goes into the daily summary; only the exception is worth a chip */}
          {rule.urgent && <PastelChip tone="coral">{`⚡ ${t.rules.urgent}`}</PastelChip>}
          <Typography variant="caption" color="text.secondary">
            {rule.waitingToRearm ? t.rules.waiting : rule.lastTriggeredAt ? t.rules.lastTriggered(formatDateTime(rule.lastTriggeredAt, locale)) : t.rules.neverTriggered}
          </Typography>
        </Stack>
      </Box>
      <Stack direction="row" sx={{ alignItems: 'center', flexShrink: 0 }}>
        {(onEdit || onDelete) && (
          <>
            <IconButton size="small" onClick={(e) => setMenu(e.currentTarget)} aria-label={t.rules.more} aria-haspopup="menu" data-testid="rule-menu">
              <MoreHorizOutlinedIcon fontSize="small" />
            </IconButton>
            <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
              {onEdit && (
                <MenuItem
                  onClick={() => {
                    setMenu(null)
                    onEdit()
                  }}
                  data-testid="rule-edit"
                >
                  <ListItemIcon>
                    <EditOutlinedIcon fontSize="small" />
                  </ListItemIcon>
                  {t.rules.edit}
                </MenuItem>
              )}
              {onDelete && (
                <MenuItem
                  onClick={() => {
                    setMenu(null)
                    onDelete()
                  }}
                  data-testid="rule-delete"
                  sx={{ color: 'error.main' }}
                >
                  <ListItemIcon sx={{ color: 'inherit' }}>
                    <DeleteOutlineOutlinedIcon fontSize="small" />
                  </ListItemIcon>
                  {t.rules.delete}
                </MenuItem>
              )}
            </Menu>
          </>
        )}
        <Switch checked={rule.enabled} onChange={(e) => onToggle(e.target.checked)} slotProps={{ input: { 'aria-label': t.rules.enabled } }} data-testid="rule-toggle" />
      </Stack>
    </Stack>
  )
}

type FormState = {
  id?: string
  type: UserType
  scope: Scope
  instrument: InstrumentOption | null
  portfolioId: string
  value: string
  urgent: boolean
}

const emptyForm = (): FormState => ({ type: 'PRICE_BELOW', scope: 'INSTRUMENT', instrument: null, portfolioId: '', value: '', urgent: false })

/** ALERT-01: the user's own rules (CRUD) + read-only rules generated from the IPS (ALERT-05). */
export function RulesTab({ rules, portfolios }: { rules: AlertRuleView[]; portfolios: { id: string; name: string }[] }) {
  const t = useT(alertsMessages)
  const locale = useLocale()
  const router = useRouter()
  const confirm = useConfirm()
  const [form, setForm] = useState<FormState | null>(null)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  // optimistic switch state while the server catches up
  const [pending, setPending] = useState<Record<string, boolean>>({})

  const mine = rules.filter((r) => r.origin === 'USER')
  const ips = rules.filter((r) => r.origin !== 'USER')

  const openEdit = (r: AlertRuleView) => {
    setErrors({})
    setForm({
      id: r.id,
      type: (USER_TYPES as readonly string[]).includes(r.type) ? (r.type as UserType) : 'PRICE_BELOW',
      scope: r.instrument ? 'INSTRUMENT' : r.portfolio ? 'PORTFOLIO' : 'ALL',
      instrument: r.instrument,
      portfolioId: r.portfolio?.id ?? '',
      value: r.value === null ? '' : String(r.value),
      urgent: r.urgent,
    })
  }

  const toggle = async (r: AlertRuleView, enabled: boolean) => {
    setPending((p) => ({ ...p, [r.id]: enabled }))
    const res = await setAlertRuleEnabledAction({ id: r.id, enabled })
    if (!res.ok) toast.error(res.error)
    router.refresh()
    setPending((p) => {
      const { [r.id]: _done, ...rest } = p
      return rest
    })
  }

  const remove = async (r: AlertRuleView) => {
    if (!(await confirm({ title: t.rules.deleteConfirm, message: t.rules.deleteConfirmBody, destructive: true, confirmLabel: t.rules.delete }))) return
    const res = await deleteAlertRuleAction({ id: r.id })
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.rules.deleted)
    router.refresh()
  }

  const submit = async () => {
    if (!form) return
    const errs: Record<string, string> = {}
    const value = Number(form.value)
    if (form.value === '' || !Number.isFinite(value) || (form.type !== 'DIVIDEND_XD' && value <= 0)) errs.value = t.rules.form.needValue
    if (form.scope === 'INSTRUMENT' && !form.instrument) errs.instrument = t.rules.form.needInstrument
    if (form.scope === 'PORTFOLIO' && !form.portfolioId) errs.portfolio = t.rules.form.needPortfolio
    setErrors(errs)
    if (Object.keys(errs).length) return
    setBusy(true)
    const res = await saveAlertRuleAction({
      id: form.id,
      type: form.type,
      instrumentId: form.scope === 'INSTRUMENT' ? form.instrument!.id : null,
      portfolioId: form.scope === 'PORTFOLIO' ? form.portfolioId : null,
      value,
      urgent: form.urgent,
    })
    setBusy(false)
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {})
      return void toast.error(res.error)
    }
    toast.success(t.rules.saved)
    setForm(null)
    router.refresh()
  }

  const scopes = form ? SCOPES[form.type] : []
  const isPrice = form?.type === 'PRICE_ABOVE' || form?.type === 'PRICE_BELOW'
  const isDays = form?.type === 'DIVIDEND_XD'

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 820 }}>
      <SectionCard
        dense
        title={t.rules.mine}
        subtitle={t.rules.mineHint}
        action={
          <Button variant="contained" size="small" startIcon={<AddOutlinedIcon />} onClick={() => (setErrors({}), setForm(emptyForm()))} data-testid="rule-add">
            {t.rules.add}
          </Button>
        }
      >
        {mine.length === 0 ? (
          <EmptyState
            compact
            icon="🔔"
            title={t.rules.empty}
            description={t.rules.emptyHint}
            action={
              <Button variant="outlined" startIcon={<AddOutlinedIcon />} onClick={() => (setErrors({}), setForm(emptyForm()))}>
                {t.rules.add}
              </Button>
            }
          />
        ) : (
          <Stack divider={<Box sx={{ borderTop: '1px solid var(--pt-border)', mx: 2.5 }} />} sx={{ pb: 1 }}>
            {mine.map((r) => (
              <RuleRow
                key={r.id}
                rule={{ ...r, enabled: pending[r.id] ?? r.enabled }}
                locale={locale}
                onEdit={() => openEdit(r)}
                onDelete={() => remove(r)}
                onToggle={(v) => toggle(r, v)}
              />
            ))}
          </Stack>
        )}
      </SectionCard>

      <SectionCard dense title={t.rules.fromIps} subtitle={t.rules.fromIpsHint}>
        {ips.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ px: 2.5, pb: 2.5, pt: 0.5 }}>
            {t.rules.ipsEmpty}
          </Typography>
        ) : (
          <Stack divider={<Box sx={{ borderTop: '1px solid var(--pt-border)', mx: 2.5 }} />} sx={{ pb: 1 }}>
            {ips.map((r) => (
              <RuleRow key={r.id} rule={{ ...r, enabled: pending[r.id] ?? r.enabled }} locale={locale} onToggle={(v) => toggle(r, v)} />
            ))}
          </Stack>
        )}
      </SectionCard>

      <FormDialog
        open={!!form}
        onClose={() => setForm(null)}
        title={form?.id ? t.rules.form.editTitle : t.rules.form.createTitle}
        onSubmit={submit}
        busy={busy}
      >
        {form && (
          <>
            <TextField
              select
              label={t.rules.form.type}
              value={form.type}
              onChange={(e) => {
                const type = e.target.value as UserType
                const allowed = SCOPES[type]
                setForm({ ...form, type, scope: allowed.includes(form.scope) ? form.scope : allowed[0]!, value: '' })
              }}
              helperText={t.rules.typeHint[form.type]}
              slotProps={{ htmlInput: { 'data-testid': 'rule-type' } }}
            >
              {USER_TYPES.map((k) => (
                <MenuItem key={k} value={k}>
                  {TYPE_META[k]!.icon} {t.rules.type[k]}
                </MenuItem>
              ))}
            </TextField>

            {scopes.length > 1 && (
              <Box>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
                  {t.rules.form.scope}
                </Typography>
                <ToggleButtonGroup exclusive size="small" fullWidth value={form.scope} onChange={(_e, v: Scope | null) => v && setForm({ ...form, scope: v })}>
                  {scopes.map((s) => (
                    <ToggleButton key={s} value={s} data-testid={`rule-scope-${s}`}>
                      {s === 'INSTRUMENT' ? t.rules.form.scopeInstrument : s === 'PORTFOLIO' ? t.rules.form.scopePortfolio : t.rules.form.scopeAll}
                    </ToggleButton>
                  ))}
                </ToggleButtonGroup>
              </Box>
            )}

            {form.scope === 'INSTRUMENT' && (
              <InstrumentPicker
                value={form.instrument}
                onChange={(instrument) => setForm({ ...form, instrument })}
                error={!!(errors.instrument ?? errors.instrumentId)}
                helperText={errors.instrument ?? errors.instrumentId}
              />
            )}
            {form.scope === 'PORTFOLIO' && (
              <TextField
                select
                label={t.rules.form.portfolio}
                value={form.portfolioId}
                onChange={(e) => setForm({ ...form, portfolioId: e.target.value })}
                error={!!errors.portfolio}
                helperText={errors.portfolio}
              >
                {portfolios.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.name}
                  </MenuItem>
                ))}
              </TextField>
            )}

            <NumberField
              label={isPrice ? t.rules.form.price : isDays ? t.rules.form.days : t.rules.form.pct}
              value={form.value}
              onValueChange={(value) => setForm({ ...form, value })}
              unit={isPrice ? (form.instrument?.currency === 'USD' ? '$' : '฿') : isDays ? t.rules.form.daysUnit : '%'}
              unitPosition={isPrice ? 'start' : 'end'}
              error={!!errors.value}
              helperText={errors.value}
              slotProps={{ htmlInput: { 'data-testid': 'rule-value' } }}
            />

            <Box sx={{ px: 1.5, py: 1, borderRadius: '14px', bgcolor: 'var(--pt-surface-2)', border: '1px solid var(--pt-border)' }}>
              <FormControlLabel
                control={<Switch checked={form.urgent} onChange={(e) => setForm({ ...form, urgent: e.target.checked })} />}
                label={<Typography sx={{ fontSize: '0.9rem', fontWeight: 500 }}>{t.rules.form.urgent}</Typography>}
              />
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', pl: 6 }}>
                {t.rules.form.urgentHint}
              </Typography>
            </Box>
          </>
        )}
      </FormDialog>
    </Stack>
  )
}

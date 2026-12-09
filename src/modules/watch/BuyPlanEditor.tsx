'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import CircularProgress from '@mui/material/CircularProgress'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  BUY_TEMPLATES,
  CONDITION_TYPES,
  DEFAULT_COOLDOWN_DAYS,
  defaultParams,
  describeCondition,
  describePlan,
  fmtPrice,
  type BuyConditionType,
  type ConditionParams,
  type MatchMode,
} from '@/domain/buy-conditions'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { loadBuyPlanEditorAction, saveBuyPlanAction } from '@/server/watch/buy-plan-actions'
import type { BuyPlanEditorData } from '@/server/watch/buy-plans'
import { pastel } from '@/theme/tokens'
import { FormDialog } from '@/ui/FormDialog'
import { InstrumentPicker, type InstrumentOption } from '@/ui/InstrumentPicker'
import { NumberField } from '@/ui/NumberField'
import { watchMessages, type WatchMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

export type BuyPlanQuery = { planId?: string | null; instrumentId?: string | null; notePageId?: string | null }

type CondDraft = { key: string; type: BuyConditionType; params: Record<string, string>; enabled: boolean; note: string | null }
type TrancheDraft = { id: string | null; label: string; pct: string; conditionKeys: string[]; bought: boolean }

let seq = 0
const tempKey = () => `new-${Date.now().toString(36)}-${++seq}`
const STRING_PARAMS = new Set(['window', 'date', 'text'])

const toStrings = (p: ConditionParams): Record<string, string> =>
  Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v === null || v === undefined ? '' : String(v)]))
const toParams = (p: Record<string, string>): ConditionParams =>
  Object.fromEntries(
    Object.entries(p).map(([k, v]) => [k, STRING_PARAMS.has(k) ? v : v.trim() === '' ? null : Number(v.replace(/,/g, ''))]),
  )

/** one-line plain-language explanation of the indicator behind a condition type (WATCH-16) */
const explainFor = (type: BuyConditionType) =>
  BUY_TEMPLATES.find((x) => x.type === type && x.key !== 'TARGET') ?? (type === 'ABOVE_SMA' ? BUY_TEMPLATES.find((x) => x.type === 'BELOW_SMA') : undefined)

function ParamsForm({ c, set, currency, t }: { c: CondDraft; set: (k: string, v: string) => void; currency: string; t: WatchMessages }) {
  const num = (k: string, label: string, unit?: string, opts: { allowNegative?: boolean } = {}) => (
    <NumberField key={k} label={label} value={c.params[k] ?? ''} onValueChange={(v) => set(k, v)} unit={unit} allowNegative={opts.allowNegative} size="small" fullWidth />
  )
  switch (c.type) {
    case 'PRICE_AT_OR_BELOW':
    case 'PRICE_AT_OR_ABOVE':
      return num('price', t.plan.pPrice, currency)
    case 'DROP_FROM_HIGH':
      return (
        <Stack direction="row" spacing={1}>
          {num('pct', t.plan.pDrop, '%')}
          <TextField select size="small" label={t.plan.pWindow} value={c.params.window || '52W'} onChange={(e) => set('window', e.target.value)} fullWidth>
            <MenuItem value="52W">{t.plan.w52}</MenuItem>
            <MenuItem value="SINCE_ADDED">{t.plan.wSince}</MenuItem>
          </TextField>
        </Stack>
      )
    case 'CHANGE_OVER_DAYS':
      return (
        <Stack direction="row" spacing={1}>
          {num('pct', t.plan.pChange, '%', { allowNegative: true })}
          {num('days', t.plan.pDays)}
        </Stack>
      )
    case 'BELOW_SMA':
    case 'ABOVE_SMA':
      return (
        <TextField select size="small" label={t.plan.pSma} value={c.params.days || '200'} onChange={(e) => set('days', e.target.value)} fullWidth>
          {['20', '50', '100', '200'].map((d) => (
            <MenuItem key={d} value={d}>
              {d}
            </MenuItem>
          ))}
        </TextField>
      )
    case 'RSI_BELOW':
      return (
        <Stack direction="row" spacing={1}>
          {num('value', t.plan.pRsi)}
          {num('period', t.plan.pPeriod)}
        </Stack>
      )
    case 'DIVIDEND_YIELD_AT_LEAST':
      return num('pct', t.plan.pYield, '%')
    case 'XD_WITHIN_DAYS':
      return num('days', t.plan.pDays)
    case 'DATE_ON_OR_AFTER':
      return (
        <TextField
          size="small"
          type="date"
          label={t.plan.pDate}
          value={c.params.date ?? ''}
          onChange={(e) => set('date', e.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
          fullWidth
        />
      )
    case 'AI_CHECK':
    case 'MANUAL':
      return (
        <TextField
          size="small"
          label={t.plan.pText}
          placeholder={c.type === 'AI_CHECK' ? t.plan.aiPh : t.plan.manualPh}
          value={c.params.text ?? ''}
          onChange={(e) => set('text', e.target.value)}
          helperText={c.type === 'AI_CHECK' ? t.plan.aiHelp : t.plan.manualHelp}
          slotProps={{ htmlInput: { maxLength: 300 } }}
          fullWidth
        />
      )
  }
}

/**
 * Buy-plan editor (WATCH-07/08/15/16): instrument, reason, destination portfolio, amount or units,
 * ALL / ANY, the condition builder with a live sentence and templates, tranches, expiry, cooldown.
 * Loads its data itself (existing plan for the id / instrument / IDEA note, portfolios, last price).
 */
export function BuyPlanEditor({ query, onClose, onSaved }: { query: BuyPlanQuery; onClose: () => void; onSaved?: (id: string) => void }) {
  const t = useT(watchMessages)
  const locale = useLocale()
  const router = useRouter()
  const [data, setData] = useState<BuyPlanEditorData | null>(null)
  const [instrument, setInstrument] = useState<InstrumentOption | null>(null)
  const [reason, setReason] = useState('')
  const [portfolioId, setPortfolioId] = useState('')
  const [buyBy, setBuyBy] = useState<'amount' | 'units'>('amount')
  const [amount, setAmount] = useState('')
  const [units, setUnits] = useState('')
  const [match, setMatch] = useState<MatchMode>('ALL')
  const [conds, setConds] = useState<CondDraft[]>([])
  const [tranches, setTranches] = useState<TrancheDraft[]>([])
  const [expiresAt, setExpiresAt] = useState('')
  const [cooldown, setCooldown] = useState(String(DEFAULT_COOLDOWN_DAYS))
  const [busy, setBusy] = useState(false)
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  useEffect(() => {
    let alive = true
    loadBuyPlanEditorAction({ planId: query.planId ?? null, instrumentId: query.instrumentId ?? null, notePageId: query.notePageId ?? null }).then((res) => {
      if (!alive) return
      if (!res.ok) {
        toast.error(res.error)
        return closeRef.current()
      }
      const d = res.data
      setData(d)
      setInstrument(d.instrument)
      const p = d.plan
      if (p) {
        setReason(p.note ?? '')
        setPortfolioId(p.portfolioId ?? '')
        setBuyBy(p.plannedUnits ? 'units' : 'amount')
        setAmount(p.plannedAmount ? String(p.plannedAmount) : '')
        setUnits(p.plannedUnits ? String(p.plannedUnits) : '')
        setMatch(p.matchMode)
        setConds(p.conditions.map((c) => ({ key: c.id, type: c.type, params: toStrings(c.params), enabled: c.enabled, note: c.type === 'MANUAL' ? c.note : null })))
        setTranches(p.tranches.map((x) => ({ id: x.id, label: x.label, pct: String(x.pct), conditionKeys: x.conditionIds, bought: x.bought })))
        setExpiresAt(p.expiresAt ?? '')
        setCooldown(String(p.cooldownDays))
      }
    })
    return () => {
      alive = false
    }
  }, [query.planId, query.instrumentId, query.notePageId])

  const currency = instrument?.currency ?? 'THB'
  const lastPrice = instrument && data?.instrument?.id === instrument.id ? data.lastPrice : null
  const today = data?.today ?? new Date().toISOString().slice(0, 10)
  const portfolios = (data?.portfolios ?? []).filter((p) => !instrument || p.currency === instrument.currency)
  const editing = !!data?.plan

  const planConds = useMemo(() => {
    const owned = new Set(tranches.flatMap((x) => x.conditionKeys))
    return conds.filter((c) => c.enabled && !owned.has(c.key))
  }, [conds, tranches])
  const preview = describePlan(
    planConds.map((c) => ({ type: c.type, params: toParams(c.params) })),
    match,
    currency,
    locale,
  )
  const trancheSum = tranches.reduce((a, x) => a + (Number(x.pct) || 0), 0)

  const addCondition = (type: BuyConditionType, params?: ConditionParams) =>
    setConds((cur) => [...cur, { key: tempKey(), type, params: toStrings(params ?? defaultParams(type, lastPrice, today)), enabled: true, note: null }])
  const patchCond = (key: string, patch: Partial<CondDraft>) => setConds((cur) => cur.map((c) => (c.key === key ? { ...c, ...patch } : c)))
  const removeCond = (key: string) => {
    setConds((cur) => cur.filter((c) => c.key !== key))
    setTranches((cur) => cur.map((x) => ({ ...x, conditionKeys: x.conditionKeys.filter((k) => k !== key) })))
  }
  const patchTranche = (i: number, patch: Partial<TrancheDraft>) => setTranches((cur) => cur.map((x, j) => (j === i ? { ...x, ...patch } : x)))

  const submit = async () => {
    if (!instrument) return void toast.error(t.watchlist.pickFirst)
    if (conds.length === 0) return void toast.error(t.plan.noConditions)
    setBusy(true)
    const res = await saveBuyPlanAction({
      id: data?.plan?.id ?? null,
      instrumentId: instrument.id,
      note: reason.trim() || null,
      portfolioId: portfolioId || null,
      plannedAmount: buyBy === 'amount' && amount ? Number(amount) : null,
      plannedUnits: buyBy === 'units' && units ? Number(units) : null,
      matchMode: match,
      expiresAt: expiresAt || null,
      cooldownDays: Math.max(0, Math.round(Number(cooldown) || 0)),
      notePageId: data?.notePageId ?? null,
      conditions: conds.map((c) => ({ key: c.key, type: c.type, params: toParams(c.params), enabled: c.enabled, note: c.note })),
      tranches: tranches.map((x, i) => ({ id: x.id, label: x.label.trim() || `${locale === 'th' ? 'ไม้ที่' : 'Tranche'} ${i + 1}`, pct: Number(x.pct) || 0, conditionKeys: x.conditionKeys })),
    })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.saved)
    onSaved?.(res.data.id)
    onClose()
    router.refresh()
  }

  const title = editing ? t.plan.editTitle(data!.plan!.symbol) : instrument ? t.plan.editTitle(instrument.symbol) : t.plan.newTitle
  return (
    <FormDialog open onClose={onClose} title={title} onSubmit={submit} busy={busy} disabled={!data} submitLabel={t.save} cancelLabel={t.cancel} maxWidth="md">
      {!data ? (
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', py: 4, justifyContent: 'center' }}>
          <CircularProgress size={20} />
          <Typography color="text.secondary">{t.plan.loading}</Typography>
        </Stack>
      ) : (
        <Stack spacing={3} data-testid="buy-plan-editor">
          {(!editing || (instrument && lastPrice !== null && data.priceDate)) && (
            <Stack spacing={0.75}>
              {editing ? null : (
                <InstrumentPicker
                  value={instrument}
                  onChange={(v) => {
                    setInstrument(v)
                    setPortfolioId('')
                    // refresh the last price / existing plan for the newly picked instrument
                    if (v) loadBuyPlanEditorAction({ instrumentId: v.id }).then((res) => res.ok && setData((d) => (d ? { ...res.data, plan: d.plan } : res.data)))
                  }}
                  label={t.plan.fInstrument}
                  autoFocus={!instrument}
                />
              )}
              {instrument && lastPrice !== null && data.priceDate && (
                <Typography variant="caption" color="text.secondary" className="tnum" sx={{ px: 1.75 }}>
                  {instrument.symbol} · {t.plan.lastPrice(fmtPrice(lastPrice, currency), formatDate(data.priceDate, locale))}
                </Typography>
              )}
            </Stack>
          )}
          <TextField label={t.plan.fReason} placeholder={t.plan.fReasonPh} value={reason} onChange={(e) => setReason(e.target.value)} multiline minRows={2} fullWidth />

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
            <TextField select label={t.plan.fPortfolio} value={portfolioId} onChange={(e) => setPortfolioId(e.target.value)} fullWidth>
              <MenuItem value="">{t.plan.fNoPortfolio}</MenuItem>
              {portfolios.map((p) => (
                <MenuItem key={p.id} value={p.id}>
                  {p.name}
                </MenuItem>
              ))}
            </TextField>
            <Stack direction="row" spacing={1} sx={{ width: '100%', alignItems: 'flex-start' }}>
              <ToggleButtonGroup size="small" exclusive value={buyBy} onChange={(_e, v) => v && setBuyBy(v)} sx={{ flexShrink: 0, height: 40 }} aria-label={t.plan.fBuyBy}>
                <ToggleButton value="amount">฿</ToggleButton>
                <ToggleButton value="units">{locale === 'th' ? 'หน่วย' : 'Units'}</ToggleButton>
              </ToggleButtonGroup>
              {buyBy === 'amount' ? (
                <NumberField label={t.plan.fAmount} value={amount} onValueChange={setAmount} unit="THB" fullWidth />
              ) : (
                <NumberField label={t.plan.fUnits} value={units} onValueChange={setUnits} fullWidth />
              )}
            </Stack>
          </Stack>

          <Divider />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
            <Typography variant="subtitle2">{t.plan.conditions}</Typography>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Typography variant="body2" color="text.secondary">
                {t.plan.fMatch}
              </Typography>
              <ToggleButtonGroup size="small" exclusive value={match} onChange={(_e, v) => v && setMatch(v)}>
                <ToggleButton value="ALL">{t.plan.matchAll}</ToggleButton>
                <ToggleButton value="ANY">{t.plan.matchAny}</ToggleButton>
              </ToggleButtonGroup>
            </Stack>
          </Stack>

          <Box>
            <Typography variant="caption" color="text.secondary">
              {t.plan.templates}
            </Typography>
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, mt: 0.5 }}>
              {BUY_TEMPLATES.map((tpl) => (
                <Tooltip key={tpl.key} title={tpl.explain[locale]} enterTouchDelay={0}>
                  <Chip
                    size="small"
                    variant="outlined"
                    icon={<AddOutlinedIcon />}
                    label={tpl.label[locale]}
                    onClick={() => addCondition(tpl.type, tpl.params(lastPrice))}
                    data-testid={`buy-template-${tpl.key}`}
                  />
                </Tooltip>
              ))}
            </Stack>
          </Box>

          <Stack spacing={1.5}>
            {conds.length === 0 && (
              <Typography variant="body2" color="text.secondary">
                {t.plan.noConditions}
              </Typography>
            )}
            {conds.map((c, i) => {
              const explain = explainFor(c.type)
              return (
                <Box key={c.key} sx={{ p: 2, borderRadius: 2, bgcolor: pastel.grey.bg }} data-testid="buy-condition-draft">
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                    <Typography variant="caption" className="tnum" sx={{ fontWeight: 700, mt: 1.5, minWidth: 16 }}>
                      {i + 1}.
                    </Typography>
                    <Stack spacing={1.25} sx={{ flex: 1, minWidth: 0 }}>
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 2.5, sm: 1.5 }}>
                        <TextField
                          select
                          size="small"
                          label={t.plan.fType}
                          value={c.type}
                          onChange={(e) => {
                            const type = e.target.value as BuyConditionType
                            patchCond(c.key, { type, params: toStrings(defaultParams(type, lastPrice, today)) })
                          }}
                          sx={{ width: { xs: '100%', sm: 240 }, flexShrink: 0 }}
                        >
                          {CONDITION_TYPES.map((type) => (
                            <MenuItem key={type} value={type}>
                              {t.plan.types[type]}
                            </MenuItem>
                          ))}
                        </TextField>
                        <Box sx={{ flex: '1 1 auto', minWidth: 0, width: '100%' }}>
                          <ParamsForm c={c} set={(k, v) => patchCond(c.key, { params: { ...c.params, [k]: v } })} currency={currency} t={t} />
                        </Box>
                      </Stack>
                      <Typography variant="caption" sx={{ color: pastel.accent.fg, fontWeight: 600 }}>
                        → {describeCondition({ type: c.type, params: toParams(c.params) }, currency, locale)}
                      </Typography>
                      {explain && (
                        <Typography variant="caption" color="text.secondary">
                          <Glyph icon="💡" /> {explain.explain[locale]}
                        </Typography>
                      )}
                    </Stack>
                    <Tooltip title={t.plan.removeCondition}>
                      <IconButton size="small" aria-label={t.plan.removeCondition} onClick={() => removeCond(c.key)}>
                        <CloseOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </Stack>
                </Box>
              )
            })}
            <Box>
              <Button size="small" startIcon={<AddOutlinedIcon />} onClick={() => addCondition('PRICE_AT_OR_BELOW')} data-testid="buy-add-condition">
                {t.plan.addCondition}
              </Button>
            </Box>
          </Stack>

          <Box sx={{ px: 1.5, py: 1, borderRadius: 2, bgcolor: pastel.accent.bg }}>
            <Typography variant="caption" sx={{ color: pastel.accent.fg }}>
              {t.plan.preview}
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 600, color: pastel.accent.fg }} data-testid="buy-plan-preview">
              {preview}
            </Typography>
          </Box>

          <Divider />
          <Box>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <Typography variant="subtitle2">{t.plan.fTranches}</Typography>
              <Button
                size="small"
                startIcon={<AddOutlinedIcon />}
                onClick={() =>
                  setTranches((cur) => [...cur, { id: null, label: '', pct: String(Math.max(0, 100 - cur.reduce((a, x) => a + (Number(x.pct) || 0), 0)) || ''), conditionKeys: [], bought: false }])
                }
              >
                {t.plan.addTranche}
              </Button>
            </Stack>
            <Typography variant="caption" color="text.secondary">
              {t.plan.tranchesHelp}
            </Typography>
            <Stack spacing={{ xs: 3, sm: 2 }} sx={{ mt: tranches.length ? 2 : 0 }}>
              {tranches.map((x, i) => (
                <Stack key={x.id ?? i} direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 2.5, sm: 1.5 }} sx={{ alignItems: { sm: 'center' } }}>
                  <Stack direction="row" spacing={1} sx={{ flex: { sm: '0 0 280px' } }}>
                    <TextField
                      size="small"
                      label={t.plan.trancheLabel}
                      placeholder={`${locale === 'th' ? 'ไม้ที่' : 'Tranche'} ${i + 1}`}
                      value={x.label}
                      onChange={(e) => patchTranche(i, { label: e.target.value })}
                      disabled={x.bought}
                      fullWidth
                    />
                    <NumberField size="small" label={t.plan.tranchePct} value={x.pct} onValueChange={(v) => patchTranche(i, { pct: v })} unit="%" disabled={x.bought} sx={{ width: 110, flexShrink: 0 }} />
                  </Stack>
                  <TextField
                    select
                    size="small"
                    label={t.plan.trancheConds}
                    value={x.conditionKeys}
                    onChange={(e) => patchTranche(i, { conditionKeys: (typeof e.target.value === 'string' ? e.target.value.split(',') : (e.target.value as string[])).filter(Boolean) })}
                    slotProps={{
                      select: {
                        multiple: true,
                        displayEmpty: true,
                        renderValue: (v) => {
                          const keys = v as string[]
                          if (keys.length === 0) return t.plan.tranchePlanOnly
                          return keys.map((k) => `${conds.findIndex((c) => c.key === k) + 1}`).join(', ')
                        },
                      },
                      inputLabel: { shrink: true },
                    }}
                    disabled={x.bought}
                    fullWidth
                  >
                    {conds.map((c, j) => (
                      <MenuItem key={c.key} value={c.key}>
                        {j + 1}. {describeCondition({ type: c.type, params: toParams(c.params) }, currency, locale)}
                      </MenuItem>
                    ))}
                  </TextField>
                  {x.bought ? (
                    <Typography variant="caption" sx={{ color: pastel.accent.fg, fontWeight: 600, flexShrink: 0 }}>
                      ✓ {t.plan.trancheBought}
                    </Typography>
                  ) : (
                    <IconButton size="small" aria-label={t.delete} onClick={() => setTranches((cur) => cur.filter((_y, j) => j !== i))}>
                      <CloseOutlinedIcon fontSize="small" />
                    </IconButton>
                  )}
                </Stack>
              ))}
              {tranches.length > 0 && (
                <Typography variant="caption" className="tnum" sx={{ color: Math.abs(trancheSum - 100) < 0.01 ? pastel.mint.fg : pastel.coral.fg, fontWeight: 600 }}>
                  {t.plan.trancheSum(String(Math.round(trancheSum * 100) / 100))}
                </Typography>
              )}
            </Stack>
          </Box>

          <Divider />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
            <TextField
              type="date"
              label={t.plan.fExpiry}
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: today } }}
              fullWidth
            />
            <NumberField label={t.plan.fCooldown} value={cooldown} onValueChange={setCooldown} unit={t.plan.fCooldownUnit} helperText={t.plan.fCooldownHelp} fullWidth />
          </Stack>
        </Stack>
      )}
    </FormDialog>
  )
}

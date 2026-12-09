'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import Divider from '@mui/material/Divider'
import FormControlLabel from '@mui/material/FormControlLabel'
import IconButton from '@mui/material/IconButton'
import LinearProgress from '@mui/material/LinearProgress'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { ASSET_CLASSES, type AssetClass } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatPct } from '@/lib/format'
import { savePolicyAction } from '@/server/goals/actions'
import type { PolicyView } from '@/server/goals/policy'
import { pastel } from '@/theme/tokens'
import { PastelChip } from '@/ui/Chips'
import { FormDialog } from '@/ui/FormDialog'
import { InstrumentPicker } from '@/ui/InstrumentPicker'
import { NumberField } from '@/ui/NumberField'
import { goalsMessages } from './messages'
import { IPS_TEMPLATES, findTemplate, type IpsTemplate } from './templates'
import { Glyph } from '@/ui/Glyph'

export type PolicyHolding = { instrumentId: string; symbol: string; name: string; assetClass: AssetClass; weightPct: number }

type Row = { kind: 'INSTRUMENT' | 'ASSET_CLASS'; key: string; label: string; pct: string }
type Draft = {
  templateKey: string | null
  objective: string
  horizonYears: string
  band: string
  maxHoldings: string
  drawdown: string
  dca: string
  dcaDay: string
  dcaFirst: boolean
  rows: Row[]
  reason: string
}

const str = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n))
const numOrNull = (s: string) => (s.trim() === '' ? null : Number(s))

function fromPolicy(p: PolicyView | null, defaultBandPct: number): Draft {
  return {
    templateKey: p?.templateKey ?? null,
    objective: p?.objective ?? '',
    horizonYears: p?.horizonMonths ? String(Math.round((p.horizonMonths / 12) * 10) / 10) : '',
    band: str(p?.rebalanceBandPct ?? defaultBandPct),
    maxHoldings: str(p?.maxHoldings),
    drawdown: str(p?.drawdownLimitPct),
    dca: str(p?.monthlyDca),
    dcaDay: str(p?.dcaDay ?? 5),
    dcaFirst: p?.dcaFirst ?? true,
    rows: (p?.targetAllocation ?? []).map((t) => ({ kind: t.kind, key: t.key, label: t.label ?? t.key, pct: String(t.targetPct) })),
    reason: '',
  }
}

function applyTemplate(d: Draft, tpl: IpsTemplate, locale: 'th' | 'en', classLabel: (k: string) => string): Draft {
  return {
    ...d,
    templateKey: tpl.key,
    objective: tpl.objective[locale],
    horizonYears: String(tpl.horizonMonths / 12),
    band: String(tpl.rebalanceBandPct),
    maxHoldings: str(tpl.maxHoldings),
    drawdown: str(tpl.drawdownLimitPct),
    dcaFirst: tpl.dcaFirst,
    rows: tpl.targetAllocation.map((a) => ({ kind: a.kind, key: a.key, label: classLabel(a.key), pct: String(a.targetPct) })),
  }
}

/** GOAL-03/04/06: the IPS form — templates, limits, DCA, target allocation editor (Σ ≤ 100 %), change reason. */
export function PolicyFormDialog({
  open,
  onClose,
  portfolioId,
  policy,
  holdings,
  initialTemplateKey,
  defaultBandPct = 5,
}: {
  open: boolean
  onClose: () => void
  portfolioId: string
  policy: PolicyView | null
  holdings: PolicyHolding[]
  /** apply this template when the dialog is first shown (empty-state shortcut) */
  initialTemplateKey?: string | null
  /** the user's own default band (Settings → thresholds) for a first plan */
  defaultBandPct?: number
}) {
  const t = useT(goalsMessages)
  const f = t.form2
  const locale = useLocale()
  const router = useRouter()
  const classLabel = (k: string) => t.assetClass[k] ?? k
  const [d, setD] = useState<Draft>(() => {
    const base = fromPolicy(policy, defaultBandPct)
    const tpl = findTemplate(initialTemplateKey)
    return tpl ? applyTemplate(base, tpl, locale, classLabel) : base
  })
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [menu, setMenu] = useState<{ el: HTMLElement; kind: 'INSTRUMENT' | 'ASSET_CLASS' } | null>(null)
  const [searching, setSearching] = useState(false)
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((cur) => ({ ...cur, [k]: v }))

  const sum = d.rows.reduce((a, r) => a + Number(r.pct || 0), 0)
  const over = sum > 100.0001
  const used = new Set(d.rows.map((r) => `${r.kind}:${r.key}`))
  const freeHoldings = holdings.filter((h) => !used.has(`INSTRUMENT:${h.instrumentId}`))
  const freeClasses = ASSET_CLASSES.filter((c) => !used.has(`ASSET_CLASS:${c}`))
  const addRow = (row: Row) => set('rows', [...d.rows, row])
  const labelOf = (r: Row) => (r.kind === 'ASSET_CLASS' ? classLabel(r.key) : r.label)

  const submit = async () => {
    if (over) return void toast.error(f.sumOver)
    setBusy(true)
    const years = numOrNull(d.horizonYears)
    const res = await savePolicyAction({
      portfolioId,
      templateKey: d.templateKey,
      objective: d.objective || null,
      horizonMonths: years === null ? null : Math.round(years * 12),
      rebalanceBandPct: numOrNull(d.band),
      maxHoldings: numOrNull(d.maxHoldings),
      drawdownLimitPct: numOrNull(d.drawdown),
      monthlyDca: numOrNull(d.dca),
      dcaDay: numOrNull(d.dcaDay),
      dcaFirst: d.dcaFirst,
      targetAllocation: d.rows
        .filter((r) => Number(r.pct || 0) > 0)
        .map((r) => ({ kind: r.kind, key: r.key, label: r.kind === 'ASSET_CLASS' ? goalsMessages.th.assetClass[r.key] : r.label, targetPct: Number(r.pct) })),
      changeReason: d.reason || null,
    })
    setBusy(false)
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {})
      return void toast.error(res.error)
    }
    toast.success(f.savedVersion(res.data.version))
    setErrors({})
    onClose()
    router.refresh()
  }

  return (
    <FormDialog open={open} onClose={onClose} title={f.title} onSubmit={submit} busy={busy} disabled={over} maxWidth="md" submitLabel={policy ? f.save : f.saveFirst}>
      {/* GOAL-04 templates */}
      <Box>
        <Typography variant="caption" color="text.secondary">
          {f.templates}
        </Typography>
        <Stack useFlexGap direction="row" spacing={1} sx={{ mt: 0.75, flexWrap: 'wrap', rowGap: 1 }}>
          {IPS_TEMPLATES.map((tpl) => {
            const active = d.templateKey === tpl.key
            return (
              <ButtonBase
                key={tpl.key}
                data-testid={`template-${tpl.key}`}
                aria-pressed={active}
                onClick={() => {
                  setD((cur) => applyTemplate(cur, tpl, locale, classLabel))
                  toast.message(f.templateApplied(tpl.name[locale]))
                }}
                sx={{ px: 1.5, py: 0.75, borderRadius: 999, fontSize: '0.82rem', fontWeight: 600, border: '1px solid', borderColor: active ? pastel.accent.main : 'divider', bgcolor: active ? pastel.accent.bg : 'transparent', color: active ? pastel.accent.fg : 'text.primary' }}
              >
                <Glyph icon={tpl.icon} /> {tpl.name[locale]}
              </ButtonBase>
            )
          })}
        </Stack>
      </Box>

      <TextField label={f.objective} placeholder={f.objectivePlaceholder} value={d.objective} onChange={(e) => set('objective', e.target.value)} multiline minRows={2} fullWidth />

      <Box sx={{ display: 'grid', columnGap: 2, rowGap: 3, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' } }}>
        <NumberField label={f.horizonYears} value={d.horizonYears} onValueChange={(v) => set('horizonYears', v)} unit={f.years} size="small" />
        <NumberField label={f.band} value={d.band} onValueChange={(v) => set('band', v)} unit="± %" size="small" error={!!errors.rebalanceBandPct} helperText={errors.rebalanceBandPct} />
        <NumberField label={f.maxHoldings} value={d.maxHoldings} onValueChange={(v) => set('maxHoldings', v)} unit={f.holdingsUnit} size="small" />
        <NumberField label={f.drawdown} value={d.drawdown} onValueChange={(v) => set('drawdown', v)} unit="%" size="small" error={!!errors.drawdownLimitPct} helperText={errors.drawdownLimitPct} />
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ mt: '8px !important', display: 'block' }}>
        {f.bandHelp} · {f.drawdownHelp}
      </Typography>

      <Box sx={{ display: 'grid', columnGap: 2, rowGap: 3, gridTemplateColumns: { xs: '1fr 1fr', md: '2fr 1fr' } }}>
        <NumberField label={f.dca} value={d.dca} onValueChange={(v) => set('dca', v)} unit={f.dcaUnit} size="small" />
        <NumberField label={f.dcaDay} value={d.dcaDay} onValueChange={(v) => set('dcaDay', v.replace(/\D/g, ''))} size="small" error={!!errors.dcaDay} helperText={errors.dcaDay ?? '1–28'} />
      </Box>
      <FormControlLabel
        control={<Switch checked={d.dcaFirst} onChange={(e) => set('dcaFirst', e.target.checked)} />}
        label={
          <Box>
            <Typography variant="body2">{f.dcaFirst}</Typography>
            <Typography variant="caption" color="text.secondary">
              {f.dcaFirstHelp}
            </Typography>
          </Box>
        }
        sx={{ alignItems: 'flex-start', mx: 0, '& .MuiSwitch-root': { mt: -0.5 } }}
      />

      <Divider />

      {/* target allocation editor */}
      <Box>
        <Stack useFlexGap direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 1 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
            {f.allocation}
          </Typography>
          <Typography className="tnum" variant="body2" sx={{ fontWeight: 700, color: over ? 'error.main' : 'text.primary' }} data-testid="allocation-sum">
            {f.sum} {formatPct(sum, { dp: sum % 1 ? 1 : 0 })}
          </Typography>
        </Stack>
        <Typography variant="caption" color="text.secondary">
          {f.allocationHelp}
        </Typography>
        <LinearProgress variant="determinate" value={Math.min(100, sum)} color={over ? 'error' : sum >= 99.999 ? 'success' : 'primary'} sx={{ mt: 1, height: 8, borderRadius: 999 }} />
        <Typography variant="caption" sx={{ display: 'block', mt: 0.5, color: over ? 'error.main' : 'text.secondary' }}>
          {over ? f.sumOver : sum >= 99.999 ? f.sumFull : f.sumLeft(formatPct(100 - sum, { dp: sum % 1 ? 1 : 0 }))}
        </Typography>

        <Stack spacing={1} sx={{ mt: 1.5 }}>
          {d.rows.length === 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
              {f.empty}
            </Typography>
          )}
          {d.rows.map((r, i) => (
            <Stack key={`${r.kind}:${r.key}`} direction="row" spacing={1} sx={{ alignItems: 'center' }} data-testid="allocation-row">
              <PastelChip tone={r.kind === 'ASSET_CLASS' ? 'lilac' : 'sky'} sx={{ flexShrink: 0 }}>
                {r.kind === 'ASSET_CLASS' ? '▦' : '●'}
              </PastelChip>
              <Typography variant="body2" sx={{ flex: 1, minWidth: 0, fontWeight: 600 }} noWrap>
                {labelOf(r)}
              </Typography>
              <NumberField
                value={r.pct}
                onValueChange={(v) => set('rows', d.rows.map((x, j) => (j === i ? { ...x, pct: v } : x)))}
                unit="%"
                size="small"
                sx={{ width: 104 }}
                slotProps={{ htmlInput: { 'aria-label': `${labelOf(r)} %`, style: { textAlign: 'right' } } }}
              />
              <IconButton size="small" aria-label={`${f.remove} ${labelOf(r)}`} onClick={() => set('rows', d.rows.filter((_x, j) => j !== i))}>
                <DeleteOutlineOutlinedIcon fontSize="small" />
              </IconButton>
            </Stack>
          ))}
        </Stack>

        <Stack useFlexGap direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: 'wrap', rowGap: 1 }}>
          <Button size="small" variant="outlined" startIcon={<AddOutlinedIcon />} onClick={(e) => setMenu({ el: e.currentTarget, kind: 'INSTRUMENT' })}>
            {f.addInstrument}
          </Button>
          <Button size="small" variant="outlined" startIcon={<AddOutlinedIcon />} onClick={(e) => setMenu({ el: e.currentTarget, kind: 'ASSET_CLASS' })} disabled={freeClasses.length === 0}>
            {f.addClass}
          </Button>
          {holdings.length > 0 && (
            <Button
              size="small"
              onClick={() =>
                set(
                  'rows',
                  holdings.filter((h) => h.weightPct >= 0.5).map((h) => ({ kind: 'INSTRUMENT' as const, key: h.instrumentId, label: h.symbol, pct: String(Math.round(h.weightPct)) })),
                )
              }
            >
              {f.fromHoldings}
            </Button>
          )}
        </Stack>
        {searching && (
          <Box sx={{ mt: 2.5 }}>
            <InstrumentPicker
              value={null}
              autoFocus
              onChange={(inst) => {
                if (!inst) return
                if (!used.has(`INSTRUMENT:${inst.id}`)) addRow({ kind: 'INSTRUMENT', key: inst.id, label: inst.symbol, pct: '' })
                setSearching(false)
              }}
            />
          </Box>
        )}
        <Menu open={!!menu} anchorEl={menu?.el} onClose={() => setMenu(null)} slotProps={{ paper: { sx: { maxHeight: 360 } } }}>
          {menu?.kind === 'INSTRUMENT'
            ? [
                ...freeHoldings.map((h) => (
                  <MenuItem
                    key={h.instrumentId}
                    onClick={() => {
                      addRow({ kind: 'INSTRUMENT', key: h.instrumentId, label: h.symbol, pct: '' })
                      setMenu(null)
                    }}
                  >
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {h.symbol} <Typography component="span" variant="caption" color="text.secondary">· {formatPct(h.weightPct, { dp: 1 })}</Typography>
                      </Typography>
                      <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', maxWidth: 260 }}>
                        {h.name}
                      </Typography>
                    </Box>
                  </MenuItem>
                )),
                <MenuItem
                  key="__search"
                  onClick={() => {
                    setSearching(true)
                    setMenu(null)
                  }}
                >
                  <Glyph icon="🔎" /> {f.searchOther}
                </MenuItem>,
              ]
            : freeClasses.map((c) => (
                <MenuItem
                  key={c}
                  onClick={() => {
                    addRow({ kind: 'ASSET_CLASS', key: c, label: classLabel(c), pct: '' })
                    setMenu(null)
                  }}
                >
                  {classLabel(c)}
                </MenuItem>
              ))}
        </Menu>
      </Box>

      {policy && (
        <>
          <Divider />
          <TextField label={f.reason} placeholder={f.reasonPlaceholder} helperText={f.reasonHelp} value={d.reason} onChange={(e) => set('reason', e.target.value)} fullWidth />
        </>
      )}
    </FormDialog>
  )
}

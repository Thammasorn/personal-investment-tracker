'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Divider from '@mui/material/Divider'
import FormControlLabel from '@mui/material/FormControlLabel'
import Grid from '@mui/material/Grid'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { Fragment, useState, useTransition } from 'react'
import { toast } from 'sonner'
import type { HoldingRule } from '@/domain/tax'
import { useT } from '@/i18n/client'
import { formatNumber } from '@/lib/format'
import type { TaxConfigView } from '@/server/tax/config'
import { deleteFundRuleAction, upsertFundRuleAction } from '@/server/tax/actions'
import { EmptyState, FormDialog, NumberField, PastelChip, SectionCard, useConfirm } from '@/ui'
import { fundTypeTone, groupLabel, holdingRuleText, withCommas } from './labels'
import { taxMessages, type TaxMessages } from './messages'

type Rule = TaxConfigView['rules'][number]

type Form = {
  fundType: string
  label: string
  pctCap: string
  thbCap: string
  groupCapKey: string
  holdType: HoldingRule['type']
  years: string
  minAge: string
  continuityNote: string
  notes: string
  enabled: boolean
}

const str = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v))
const num = (v: string) => (v.trim() === '' ? null : Number(v))

function toForm(r: Rule | null): Form {
  const h = r?.holdingRule
  return {
    fundType: r?.fundType ?? '',
    label: r?.label ?? '',
    pctCap: str(r?.pctCap),
    thbCap: str(r?.thbCap),
    groupCapKey: r?.groupCapKey ?? '',
    holdType: h?.type ?? 'YEARS_FROM_PURCHASE',
    years: h && h.type !== 'NONE' ? String(h.years) : '5',
    minAge: h?.type === 'AGE_AND_YEARS' ? String(h.minAge) : '55',
    continuityNote: r?.continuityNote ?? '',
    notes: r?.notes ?? '',
    enabled: r?.enabled ?? true,
  }
}

function toHolding(f: Form): HoldingRule {
  if (f.holdType === 'YEARS_FROM_PURCHASE') return { type: 'YEARS_FROM_PURCHASE', years: Number(f.years || 0) }
  if (f.holdType === 'AGE_AND_YEARS') return { type: 'AGE_AND_YEARS', minAge: Number(f.minAge || 0), years: Number(f.years || 0) }
  return { type: 'NONE' }
}

function capSummary(r: Rule, t: TaxMessages): string {
  const parts: string[] = []
  if (r.pctCap !== null) parts.push(t.cfgCapSummaryPct(r.pctCap))
  if (r.thbCap !== null) parts.push(`${t.cfgCapSummaryThb} ฿${formatNumber(r.thbCap, 0)}`)
  return parts.length ? parts.join(' · ') : t.cfgCapNone
}

/** TAX-01: deductible fund types of the year — caps, group, holding rule, continuity condition. */
export function FundRulesEditor({ view }: { view: TaxConfigView }) {
  const t = useT(taxMessages)
  const router = useRouter()
  const confirm = useConfirm()
  const [editing, setEditing] = useState<{ rule: Rule | null } | null>(null)
  const [form, setForm] = useState<Form>(toForm(null))
  const [pending, start] = useTransition()
  const groups = Object.keys(view.groupCaps)
  const order = view.rules.map((r) => r.fundType)

  const open = (rule: Rule | null) => {
    setForm(toForm(rule))
    setEditing({ rule })
  }
  const patch = (p: Partial<Form>) => setForm((f) => ({ ...f, ...p }))

  const save = () =>
    start(async () => {
      const res = await upsertFundRuleAction({
        taxYear: view.taxYear,
        fundType: form.fundType,
        label: form.label || form.fundType,
        pctCap: num(form.pctCap),
        thbCap: num(form.thbCap),
        groupCapKey: form.groupCapKey || null,
        holdingRule: toHolding(form),
        continuityNote: form.continuityNote.trim() || null,
        notes: form.notes.trim() || null,
        enabled: form.enabled,
      })
      if (!res.ok) return void toast.error(res.error)
      toast.success(t.saved)
      setEditing(null)
      router.refresh()
    })

  const remove = async (rule: Rule) => {
    const ok = await confirm({ title: t.cfgRuleDeleteConfirm(rule.label), message: t.cfgRuleDeleteBody, destructive: true, confirmLabel: t.remove, cancelLabel: t.cancel })
    if (!ok) return
    start(async () => {
      const res = await deleteFundRuleAction({ taxYear: view.taxYear, fundType: rule.fundType })
      if (!res.ok) return void toast.error(res.error)
      toast.success(t.saved)
      setEditing(null)
      router.refresh()
    })
  }

  const isNew = editing?.rule === null
  return (
    <SectionCard
      title={t.cfgRulesTitle}
      subtitle={t.cfgRulesHelp}
      action={
        <Button size="small" startIcon={<AddOutlinedIcon />} onClick={() => open(null)} sx={{ whiteSpace: 'nowrap' }}>
          {t.cfgRuleAdd}
        </Button>
      }
    >
      {view.rules.length === 0 ? (
        <EmptyState compact icon="🗂️" title={t.roomsEmpty} />
      ) : (
        <Stack divider={<Divider flexItem />} spacing={1.5}>
          {view.rules.map((r) => (
            <Stack key={r.fundType} direction="row" spacing={1.5} sx={{ alignItems: 'flex-start', opacity: r.enabled ? 1 : 0.6 }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 0.5 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                    {r.label}
                  </Typography>
                  <PastelChip tone={fundTypeTone(r.fundType, order)}>{r.fundType}</PastelChip>
                  {r.groupCapKey && <PastelChip tone="lilac">{groupLabel(r.groupCapKey, t)}</PastelChip>}
                  {!r.enabled && <PastelChip tone="grey">{t.cfgRuleDisabled}</PastelChip>}
                </Stack>
                <Typography variant="body2" className="tnum">
                  {t.roomCap}: {capSummary(r, t)}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {holdingRuleText(r.holdingRule, t)}
                </Typography>
                {(r.continuityNote || r.notes) && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                    {[r.continuityNote, r.notes].filter(Boolean).map((s, i) => (
                      <Fragment key={i}>
                        {i > 0 && ' · '}
                        {s}
                      </Fragment>
                    ))}
                  </Typography>
                )}
              </Box>
              <Button size="small" startIcon={<EditOutlinedIcon />} onClick={() => open(r)} sx={{ flexShrink: 0 }}>
                {t.edit}
              </Button>
            </Stack>
          ))}
        </Stack>
      )}

      <FormDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={isNew ? t.cfgRuleNew : t.cfgRuleEdit(editing?.rule?.label ?? '')}
        onSubmit={save}
        submitLabel={t.save}
        cancelLabel={t.cancel}
        busy={pending}
        disabled={!form.fundType.trim()}
        extraActions={
          editing?.rule ? (
            <Button color="error" startIcon={<DeleteOutlineOutlinedIcon />} onClick={() => editing.rule && remove(editing.rule)}>
              {t.cfgRuleDelete}
            </Button>
          ) : undefined
        }
      >
        <Grid container rowSpacing={3} columnSpacing={2}>
          <Grid size={{ xs: 12, sm: 5 }}>
            <TextField
              fullWidth
              label={t.cfgRuleKey}
              value={form.fundType}
              disabled={!isNew}
              onChange={(e) => patch({ fundType: e.target.value.toUpperCase() })}
              helperText={isNew ? t.cfgRuleKeyHelp : undefined}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 7 }}>
            <TextField fullWidth label={t.cfgRuleLabel} value={form.label} onChange={(e) => patch({ label: e.target.value })} />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <NumberField fullWidth label={t.cfgRulePct} unit="%" value={form.pctCap} onValueChange={(v) => patch({ pctCap: v })} helperText={t.cfgRuleEmptyNoCap} />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <NumberField fullWidth label={t.cfgRuleThb} unit="฿" unitPosition="start" value={withCommas(form.thbCap)} onValueChange={(v) => patch({ thbCap: v })} helperText={t.cfgRuleEmptyNoCap} />
          </Grid>
          <Grid size={12}>
            <TextField select fullWidth label={t.cfgRuleGroup} value={form.groupCapKey} onChange={(e) => patch({ groupCapKey: e.target.value })}>
              <MenuItem value="">{t.cfgRuleGroupNone}</MenuItem>
              {groups.map((g) => (
                <MenuItem key={g} value={g}>
                  {groupLabel(g, t)} · ฿{formatNumber(view.groupCaps[g] ?? 0, 0)}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid size={12}>
            <TextField select fullWidth label={t.cfgRuleHolding} value={form.holdType} onChange={(e) => patch({ holdType: e.target.value as HoldingRule['type'] })}>
              <MenuItem value="NONE">{t.cfgHoldNONE}</MenuItem>
              <MenuItem value="YEARS_FROM_PURCHASE">{t.cfgHoldYEARS}</MenuItem>
              <MenuItem value="AGE_AND_YEARS">{t.cfgHoldAGE}</MenuItem>
            </TextField>
          </Grid>
          {form.holdType !== 'NONE' && (
            <Grid size={{ xs: 6 }}>
              <NumberField fullWidth label={t.cfgHoldYears} unit={t.years} value={form.years} onValueChange={(v) => patch({ years: v })} />
            </Grid>
          )}
          {form.holdType === 'AGE_AND_YEARS' && (
            <Grid size={{ xs: 6 }}>
              <NumberField fullWidth label={t.cfgHoldMinAge} unit={t.years} value={form.minAge} onValueChange={(v) => patch({ minAge: v })} />
            </Grid>
          )}
          <Grid size={12}>
            <TextField fullWidth label={t.cfgRuleContinuity} value={form.continuityNote} onChange={(e) => patch({ continuityNote: e.target.value })} />
          </Grid>
          <Grid size={12}>
            <TextField fullWidth multiline minRows={2} label={t.cfgRuleNotes} value={form.notes} onChange={(e) => patch({ notes: e.target.value })} />
          </Grid>
          <Grid size={12}>
            <FormControlLabel control={<Switch checked={form.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />} label={t.cfgRuleEnabled} />
          </Grid>
        </Grid>
      </FormDialog>
    </SectionCard>
  )
}

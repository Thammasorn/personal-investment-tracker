'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { useLocale, useT } from '@/i18n/client'
import { formatPct } from '@/lib/format'
import type { TaxPlannerView } from '@/server/tax'
import { saveTaxProfileAction } from '@/server/tax/actions'
import { EmptyState, FormDialog, KeyValue, Money, NumberField, PastelChip, SectionCard } from '@/ui'
import { DEDUCTION_PRESETS, fromDisplayYear, groupLabel, presetLabel, toDisplayYear } from './labels'
import { taxMessages } from './messages'

type Row = { id: number; key: string; label: string; amount: string; groupCapKey: string }
let rowSeq = 0
const nextId = () => ++rowSeq

type Props = Pick<TaxPlannerView, 'taxYear' | 'profile' | 'position' | 'groupCapKeys'>

/** ACC-04: income + other deductions, and a plain-language breakdown of the estimated tax. */
export function ProfileCard({ taxYear, profile, position, groupCapKeys }: Props) {
  const t = useT(taxMessages)
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  const hasIncome = profile.exists && profile.estIncome > 0

  return (
    <SectionCard
      id="profile"
      title={t.profileTitle}
      subtitle={t.profileSubtitle}
      sx={{ height: '100%' }}
      action={
        <Button size="small" startIcon={<EditOutlinedIcon />} onClick={() => setOpen(true)}>
          {t.edit}
        </Button>
      }
    >
      {!hasIncome ? (
        <EmptyState
          compact
          icon="🧾"
          title={t.needIncomeTitle}
          description={t.needIncomeBody}
          action={
            <Button variant="contained" onClick={() => setOpen(true)}>
              {t.needIncomeCta}
            </Button>
          }
        />
      ) : (
        <>
          <KeyValue label={t.income} value={<Money value={profile.estIncome} dp={0} />} />
          <KeyValue
            label={t.birthYear}
            value={profile.birthYear ? toDisplayYear(profile.birthYear, locale) : <PastelChip tone="butter">{t.birthYearMissing}</PastelChip>}
          />
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5, mb: 0.5 }}>
            {t.otherDeductions}
          </Typography>
          {profile.otherDeductions.length === 0 && (
            <Typography variant="body2" color="text.secondary">
              {t.noDeductions}
            </Typography>
          )}
          {profile.otherDeductions.map((d, i) => (
            <KeyValue
              key={`${d.key}-${i}`}
              label={
                <>
                  {d.label}{' '}
                  {d.groupCapKey && (
                    <PastelChip tone="lilac" sx={{ ml: 0.5 }}>
                      {groupLabel(d.groupCapKey, t)}
                    </PastelChip>
                  )}
                </>
              }
              value={<Money value={d.amount} dp={0} />}
            />
          ))}

          {position && (
            <Box sx={{ mt: 2, p: 1.75, borderRadius: 3, bgcolor: 'var(--pt-surface-2)' }}>
              <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                {t.breakdownTitle}
              </Typography>
              <KeyValue label={t.bdIncome} value={<Money value={position.income} dp={0} />} />
              <KeyValue
                label={
                  <>
                    − {t.bdExpense(position.expenseRule.pct)} <Money value={position.expenseRule.cap} dp={0} private={false} />)
                  </>
                }
                value={<Money value={position.expense} dp={0} />}
              />
              <KeyValue label={`− ${t.bdPersonal}`} value={<Money value={position.personalAllowance} dp={0} />} />
              <KeyValue label={`− ${t.bdOther}`} value={<Money value={position.otherDeductions} dp={0} />} />
              <KeyValue label={`− ${t.bdFunds}`} value={<Money value={position.fundDeductions} dp={0} />} />
              <Divider sx={{ my: 0.5 }} />
              <KeyValue label={`= ${t.bdNet}`} value={<Money value={position.netIncome} dp={0} />} />
              <KeyValue
                label={t.bdTax}
                value={
                  <>
                    <Money value={position.tax} dp={0} sx={{ fontWeight: 700 }} />
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      {t.bdEffective(formatPct(position.effectiveRatePct, { dp: 1 }))}
                    </Typography>
                  </>
                }
              />
              {position.otherDeductionsOverCap > 0 && (
                <Typography variant="caption" sx={{ color: 'var(--pt-butter-fg)' }}>
                  {t.bdOverCap}: <Money value={position.otherDeductionsOverCap} dp={0} />
                </Typography>
              )}
            </Box>
          )}
        </>
      )}
      {open && <ProfileDialog taxYear={taxYear} profile={profile} groupCapKeys={groupCapKeys} onClose={() => setOpen(false)} />}
    </SectionCard>
  )
}

function ProfileDialog({
  taxYear,
  profile,
  groupCapKeys,
  onClose,
}: {
  taxYear: number
  profile: TaxPlannerView['profile']
  groupCapKeys: string[]
  onClose: () => void
}) {
  const t = useT(taxMessages)
  const locale = useLocale()
  const router = useRouter()
  const seed = profile.exists ? profile : (profile.suggestedFrom ?? profile)
  const [income, setIncome] = useState(seed.estIncome > 0 ? String(seed.estIncome) : '')
  const [birthYear, setBirthYear] = useState(profile.birthYear ? String(toDisplayYear(profile.birthYear, locale)) : '')
  const [rows, setRows] = useState<Row[]>(() =>
    seed.otherDeductions.map((d) => ({ id: nextId(), key: d.key, label: d.label, amount: String(d.amount), groupCapKey: d.groupCapKey ?? '' })),
  )
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const used = new Set(rows.map((r) => r.key))
  const patch = (id: number, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)))
  const addPreset = (p: (typeof DEDUCTION_PRESETS)[number]) =>
    setRows((rs) => [
      ...rs,
      { id: nextId(), key: p.key, label: presetLabel(p, locale), amount: '', groupCapKey: p.group && groupCapKeys.includes(p.group) ? p.group : '' },
    ])

  const submit = async () => {
    const by = birthYear.trim() === '' ? null : fromDisplayYear(Number(birthYear))
    setBusy(true)
    const res = await saveTaxProfileAction({
      taxYear,
      estIncome: Number(income || 0),
      birthYear: by,
      otherDeductions: rows
        .filter((r) => r.label.trim() && Number(r.amount) > 0)
        .map((r) => ({ key: r.key, label: r.label.trim(), amount: Number(r.amount), groupCapKey: r.groupCapKey || null })),
    })
    setBusy(false)
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {})
      return void toast.error(res.error)
    }
    toast.success(t.saved)
    onClose()
    router.refresh()
  }

  return (
    <FormDialog open onClose={onClose} title={t.profileDialogTitle(taxYear)} onSubmit={submit} busy={busy} submitLabel={t.save} cancelLabel={t.cancel} maxWidth="md">
      {!profile.exists && profile.suggestedFrom && (
        <Typography variant="body2" sx={{ p: 1.25, borderRadius: 3, bgcolor: 'var(--pt-sky-bg)', color: 'var(--pt-sky-fg)' }}>
          {t.prefilledFrom(profile.suggestedFrom.taxYear)}
        </Typography>
      )}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
        <NumberField
          label={t.income}
          value={income}
          onValueChange={setIncome}
          unit="฿"
          unitPosition="start"
          helperText={errors.estIncome ?? t.incomeHelp}
          error={!!errors.estIncome}
          fullWidth
          autoFocus
          size="small"
        />
        <NumberField
          label={t.birthYear}
          value={birthYear}
          onValueChange={setBirthYear}
          helperText={errors.birthYear ?? t.birthYearHelp}
          error={!!errors.birthYear}
          size="small"
          sx={{ minWidth: { sm: 220 } }}
        />
      </Stack>

      <Box>
        <Typography variant="subtitle2">{t.otherDeductions}</Typography>
        <Typography variant="caption" color="text.secondary">
          {t.otherDeductionsHelp}
        </Typography>
      </Box>

      {rows.map((r) => (
        <Stack key={r.id} direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 2.5, sm: 1.5 }} sx={{ alignItems: { sm: 'center' } }}>
          <TextField label={t.deductionLabel} value={r.label} onChange={(e) => patch(r.id, { label: e.target.value })} size="small" sx={{ flex: 2 }} />
          <Stack direction="row" spacing={1} sx={{ flex: 3, alignItems: 'center' }}>
            <NumberField label={t.deductionAmount} value={r.amount} onValueChange={(v) => patch(r.id, { amount: v })} unit="฿" unitPosition="start" size="small" sx={{ flex: 1 }} />
            {groupCapKeys.length > 0 && (
              <TextField
                select
                label={t.deductionGroup}
                value={r.groupCapKey}
                onChange={(e) => patch(r.id, { groupCapKey: e.target.value })}
                size="small"
                sx={{ flex: 1, minWidth: 130 }}
              >
                <MenuItem value="">{t.deductionGroupNone}</MenuItem>
                {groupCapKeys.map((k) => (
                  <MenuItem key={k} value={k}>
                    {groupLabel(k, t)}
                  </MenuItem>
                ))}
              </TextField>
            )}
            <IconButton aria-label={t.remove} onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))} size="small">
              <DeleteOutlineOutlinedIcon fontSize="small" />
            </IconButton>
          </Stack>
        </Stack>
      ))}

      <Box>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>
          {t.addPreset}
        </Typography>
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
          {DEDUCTION_PRESETS.filter((p) => !used.has(p.key)).map((p) => (
            <Chip key={p.key} icon={<AddOutlinedIcon />} label={presetLabel(p, locale)} onClick={() => addPreset(p)} size="small" variant="outlined" />
          ))}
          <Chip
            icon={<AddOutlinedIcon />}
            label={t.addCustom}
            onClick={() => setRows((rs) => [...rs, { id: nextId(), key: `OTHER_${Date.now()}`, label: '', amount: '', groupCapKey: '' }])}
            size="small"
            color="primary"
            variant="outlined"
          />
        </Stack>
      </Box>
    </FormDialog>
  )
}

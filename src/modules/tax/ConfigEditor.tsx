'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import FormControlLabel from '@mui/material/FormControlLabel'
import Grid from '@mui/material/Grid'
import IconButton from '@mui/material/IconButton'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import type { TaxConfigView } from '@/server/tax/config'
import { createTaxYearAction, setConfigVerifiedAction, updateYearConfigAction } from '@/server/tax/actions'
import { FormDialog, NumberField, SectionCard } from '@/ui'
import { groupLabel } from './labels'
import { taxMessages } from './messages'

let seq = 0
const nextId = () => ++seq
const str = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v))
const num = (v: string) => (v.trim() === '' ? null : Number(v))

/** D-11: the "ตรวจสอบแล้ว" toggle. Takes effect immediately. */
export function VerifyCard({ view }: { view: TaxConfigView }) {
  const t = useT(taxMessages)
  const router = useRouter()
  const [pending, start] = useTransition()
  const toggle = (verified: boolean) =>
    start(async () => {
      const res = await setConfigVerifiedAction({ taxYear: view.taxYear, verified })
      if (!res.ok) return void toast.error(res.error)
      toast.success(t.saved)
      router.refresh()
    })
  return (
    <SectionCard title={t.cfgVerifyTitle} tone={view.verified ? 'mint' : 'butter'} sx={{ height: '100%' }}>
      <FormControlLabel
        control={<Switch checked={view.verified} disabled={pending} onChange={(e) => toggle(e.target.checked)} />}
        label={t.cfgVerifyToggle}
      />
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        {view.verified ? t.cfgVerifiedOn : t.cfgUnverifiedHelp}
      </Typography>
    </SectionCard>
  )
}

type BracketRow = { id: number; upTo: string; ratePct: string }
type GroupRow = { id: number; key: string; cap: string }

/** TAX-01: brackets, basic allowances, group caps and notes of one tax year. */
export function GeneralRulesCard({ view }: { view: TaxConfigView }) {
  const t = useT(taxMessages)
  const router = useRouter()
  const [pending, start] = useTransition()
  const init = () => ({
    brackets: view.brackets.map((b) => ({ id: nextId(), upTo: str(b.upTo), ratePct: str(b.ratePct) })),
    groups: Object.entries(view.groupCaps).map(([key, cap]) => ({ id: nextId(), key, cap: str(cap) })),
    expensePct: str(view.expenseDeductionPct),
    expenseCap: str(view.expenseDeductionCap),
    personal: str(view.personalAllowance),
    notes: view.notes ?? '',
  })
  const [form, setForm] = useState(init)
  const [dirty, setDirty] = useState(false)
  const patch = (p: Partial<ReturnType<typeof init>>) => {
    setForm((f) => ({ ...f, ...p }))
    setDirty(true)
  }
  const setBracket = (id: number, p: Partial<BracketRow>) => patch({ brackets: form.brackets.map((b) => (b.id === id ? { ...b, ...p } : b)) })
  const setGroup = (id: number, p: Partial<GroupRow>) => patch({ groups: form.groups.map((g) => (g.id === id ? { ...g, ...p } : g)) })

  const save = () =>
    start(async () => {
      const groupCaps: Record<string, number> = {}
      for (const g of form.groups) {
        const key = g.key.trim().toUpperCase()
        if (key) groupCaps[key] = Number(g.cap || 0)
      }
      const res = await updateYearConfigAction({
        taxYear: view.taxYear,
        brackets: form.brackets.map((b) => ({ upTo: num(b.upTo), ratePct: Number(b.ratePct || 0) })),
        expenseDeductionPct: Number(form.expensePct || 0),
        expenseDeductionCap: Number(form.expenseCap || 0),
        personalAllowance: Number(form.personal || 0),
        groupCaps,
        notes: form.notes.trim() || null,
      })
      if (!res.ok) return void toast.error(res.error)
      toast.success(t.saved)
      setDirty(false)
      router.refresh()
    })

  return (
    <SectionCard title={t.cfgGeneralTitle}>
      <Stack spacing={3}>
        <Box>
          <Typography variant="subtitle2">{t.cfgBracketsTitle}</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2.25 }}>
            {t.cfgBracketsHelp}
          </Typography>
          <Stack spacing={2.5}>
            {form.brackets.map((b) => (
              <Stack key={b.id} direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                <NumberField
                  size="small"
                  label={t.cfgBracketUpTo}
                  value={b.upTo}
                  onValueChange={(v) => setBracket(b.id, { upTo: v })}
                  placeholder={t.cfgBracketRest}
                  helperText={b.upTo === '' ? t.cfgBracketRest : undefined}
                  sx={{ flex: 2, minWidth: 0 }}
                />
                <NumberField
                  size="small"
                  label={t.cfgBracketRate}
                  value={b.ratePct}
                  unit="%"
                  onValueChange={(v) => setBracket(b.id, { ratePct: v })}
                  sx={{ flex: 1, minWidth: 90 }}
                />
                <IconButton
                  aria-label={t.remove}
                  size="small"
                  sx={{ mt: 0.75 }}
                  disabled={form.brackets.length <= 1}
                  onClick={() => patch({ brackets: form.brackets.filter((x) => x.id !== b.id) })}
                >
                  <DeleteOutlineOutlinedIcon fontSize="small" />
                </IconButton>
              </Stack>
            ))}
          </Stack>
          <Button
            size="small"
            startIcon={<AddOutlinedIcon />}
            sx={{ mt: 1 }}
            onClick={() => patch({ brackets: [...form.brackets, { id: nextId(), upTo: '', ratePct: '' }] })}
          >
            {t.cfgBracketAdd}
          </Button>
        </Box>

        <Grid container rowSpacing={3} columnSpacing={2}>
          <Grid size={{ xs: 12, sm: 4 }}>
            <NumberField fullWidth size="small" label={t.cfgExpensePct} unit="%" value={form.expensePct} onValueChange={(v) => patch({ expensePct: v })} />
          </Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            <NumberField fullWidth size="small" label={t.cfgExpenseCap} unit="฿" unitPosition="start" value={form.expenseCap} onValueChange={(v) => patch({ expenseCap: v })} />
          </Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            <NumberField fullWidth size="small" label={t.cfgPersonal} unit="฿" unitPosition="start" value={form.personal} onValueChange={(v) => patch({ personal: v })} />
          </Grid>
        </Grid>

        <Box>
          <Typography variant="subtitle2">{t.cfgGroupsTitle}</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2.25 }}>
            {t.cfgGroupsHelp}
          </Typography>
          <Stack spacing={2.5}>
            {form.groups.map((g) => (
              <Stack key={g.id} direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                <TextField
                  size="small"
                  label={t.cfgGroupKey}
                  value={g.key}
                  onChange={(e) => setGroup(g.id, { key: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })}
                  helperText={g.key ? groupLabel(g.key, t) : undefined}
                  sx={{ flex: 1, minWidth: 0 }}
                />
                <NumberField size="small" label={t.cfgGroupCap} unit="฿" unitPosition="start" value={g.cap} onValueChange={(v) => setGroup(g.id, { cap: v })} sx={{ flex: 1, minWidth: 0 }} />
                <IconButton aria-label={t.remove} size="small" sx={{ mt: 0.75 }} onClick={() => patch({ groups: form.groups.filter((x) => x.id !== g.id) })}>
                  <DeleteOutlineOutlinedIcon fontSize="small" />
                </IconButton>
              </Stack>
            ))}
          </Stack>
          <Button size="small" startIcon={<AddOutlinedIcon />} sx={{ mt: 1 }} onClick={() => patch({ groups: [...form.groups, { id: nextId(), key: '', cap: '' }] })}>
            {t.cfgGroupAdd}
          </Button>
        </Box>

        <TextField label={t.cfgNotes} value={form.notes} onChange={(e) => patch({ notes: e.target.value })} multiline minRows={2} fullWidth size="small" />

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { xs: 'stretch', sm: 'center' }, justifyContent: 'flex-end' }}>
          {dirty && (
            <Typography variant="caption" color="warning.main">
              {t.cfgUnsaved}
            </Typography>
          )}
          <Button variant="contained" onClick={save} loading={pending} disabled={!dirty}>
            {t.cfgSaveGeneral}
          </Button>
        </Stack>
      </Stack>
    </SectionCard>
  )
}

/** "เพิ่มปีภาษี": copies the closest earlier year (or the starting values) and opens it. */
export function AddYearButton({ suggested }: { suggested: number }) {
  const t = useT(taxMessages)
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState(String(suggested))
  const [pending, start] = useTransition()
  const y = Number(year)
  const valid = Number.isInteger(y) && y >= 2000 && y <= 2100
  const create = () =>
    start(async () => {
      const res = await createTaxYearAction({ taxYear: y })
      if (!res.ok) return void toast.error(res.error)
      toast.success(res.data.source === 'PREVIOUS' && res.data.copiedFrom ? t.createdFromPrevious(res.data.copiedFrom) : t.createdFromDefault)
      setOpen(false)
      router.push(routes.taxConfig(y))
    })
  return (
    <>
      <Button variant="outlined" startIcon={<AddOutlinedIcon />} onClick={() => setOpen(true)} sx={{ whiteSpace: 'nowrap' }}>
        {t.cfgAddYear}
      </Button>
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title={t.cfgAddYearTitle}
        onSubmit={create}
        submitLabel={t.cfgAddYearCreate}
        cancelLabel={t.cancel}
        busy={pending}
        disabled={!valid}
        maxWidth="xs"
      >
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {t.cfgAddYearBody}
        </Typography>
        <NumberField
          fullWidth
          autoFocus
          label={t.cfgAddYearField}
          value={year}
          onValueChange={setYear}
          helperText={valid ? t.cfgAddYearBe(y) : ' '}
          error={!valid && year !== ''}
        />
      </FormDialog>
    </>
  )
}

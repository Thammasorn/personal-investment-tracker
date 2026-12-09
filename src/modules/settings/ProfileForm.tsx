'use client'
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined'
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import SettingsBrightnessOutlinedIcon from '@mui/icons-material/SettingsBrightnessOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import Grid from '@mui/material/Grid'
import Radio from '@mui/material/Radio'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import { useColorScheme } from '@mui/material/styles'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type ReactNode } from 'react'
import { toast } from 'sonner'
import type { CostMethod, Locale } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { updateProfileAction } from '@/server/settings/actions'
import { setThemeAction } from '@/shell/actions'
import { pastel } from '@/theme/tokens'
import { NumberField, PastelChip, SectionCard, useConfirm } from '@/ui'
import { settingsMessages } from './messages'

const MIN_BIRTH_YEAR = 1900
const BE_OFFSET = 543

export type ProfileFormValues = {
  name: string
  email: string
  locale: Locale
  costMethod: CostMethod
  birthYear: number | null
}

function FieldRow({ label, helper, children }: { label: string; helper?: ReactNode; children: ReactNode }) {
  return (
    <Grid container spacing={{ xs: 1, sm: 2 }} sx={{ alignItems: 'flex-start' }}>
      <Grid size={{ xs: 12, sm: 4 }}>
        <Typography variant="subtitle2" component="div" sx={{ pt: { sm: 1 } }}>
          {label}
        </Typography>
      </Grid>
      <Grid size={{ xs: 12, sm: 8 }}>
        {children}
        {helper && (
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.75 }}>
            {helper}
          </Typography>
        )}
      </Grid>
    </Grid>
  )
}

/** ACC-05 / SET-04 / D-12 / D-13 / BR-02 — profile, display and calculation preferences. */
export function ProfileForm({ initial, currentYear }: { initial: ProfileFormValues; currentYear: number }) {
  const t = useT(settingsMessages)
  const p = t.profile
  const router = useRouter()
  const confirm = useConfirm()
  const { mode, setMode } = useColorScheme()
  const [pending, startTransition] = useTransition()

  const [name, setName] = useState(initial.name)
  const [birthYear, setBirthYear] = useState(initial.birthYear ? String(initial.birthYear) : '')
  const [savingAccount, setSavingAccount] = useState(false)
  const [locale, setLocale] = useState<Locale>(initial.locale)
  const [costMethod, setCostMethod] = useState<CostMethod>(initial.costMethod)
  const [savingCost, setSavingCost] = useState(false)

  const year = birthYear === '' ? null : Number(birthYear)
  const nameError = name.trim().length < 1 || name.trim().length > 60
  const yearError = year !== null && (!Number.isInteger(year) || year < MIN_BIRTH_YEAR || year > currentYear)
  const accountDirty = name.trim() !== initial.name || year !== initial.birthYear

  /** Thai users often think in พ.ศ. — a Buddhist-era year is converted instead of rejected. */
  function normaliseYear() {
    if (year !== null && Number.isInteger(year) && year > currentYear && year - BE_OFFSET >= MIN_BIRTH_YEAR && year - BE_OFFSET <= currentYear) {
      setBirthYear(String(year - BE_OFFSET))
    }
  }

  async function saveAccount() {
    if (nameError || yearError) return
    setSavingAccount(true)
    const res = await updateProfileAction({ name: name.trim(), birthYear: year })
    setSavingAccount(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.saved)
    router.refresh()
  }

  function changeLocale(next: Locale | null) {
    if (!next || next === locale) return
    setLocale(next)
    startTransition(async () => {
      const res = await updateProfileAction({ locale: next })
      if (!res.ok) {
        setLocale(locale)
        toast.error(res.error)
        return
      }
      router.refresh()
    })
  }

  function changeTheme(next: 'light' | 'dark' | 'system' | null) {
    if (!next) return
    setMode(next)
    startTransition(() => void setThemeAction(next))
  }

  async function changeCostMethod(next: CostMethod) {
    if (next === costMethod || savingCost) return
    const ok = await confirm({ title: p.costMethodConfirmTitle, message: p.costMethodConfirmBody, confirmLabel: p.costMethodConfirm, cancelLabel: t.cancel })
    if (!ok) return
    setSavingCost(true)
    const res = await updateProfileAction({ costMethod: next })
    setSavingCost(false)
    if (!res.ok) return void toast.error(res.error)
    setCostMethod(next)
    toast.success(p.costMethodChanged)
    router.refresh()
  }

  const methods: { value: CostMethod; label: string; helper: string }[] = [
    { value: 'WAVG', label: p.wavg, helper: p.wavgHelper },
    { value: 'FIFO', label: p.fifo, helper: p.fifoHelper },
  ]

  return (
    <Stack spacing={2}>
      <SectionCard title={p.accountTitle}>
        <Stack
          spacing={2.5}
          component="form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            void saveAccount()
          }}
        >
          <FieldRow label={p.name}>
            <TextField
              fullWidth
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={nameError}
              helperText={nameError ? p.nameError : p.nameHelper}
              autoComplete="name"
              slotProps={{ htmlInput: { maxLength: 60, 'aria-label': p.name, 'data-testid': 'profile-name' } }}
            />
          </FieldRow>
          <FieldRow label={p.email}>
            <TextField
              fullWidth
              value={initial.email}
              helperText={p.emailHelper}
              sx={{ '& input': { color: 'text.secondary' } }}
              slotProps={{
                htmlInput: { 'aria-label': p.email, readOnly: true, tabIndex: -1 },
                input: { endAdornment: <LockOutlinedIcon fontSize="small" sx={{ color: 'text.disabled' }} /> },
              }}
            />
          </FieldRow>
          <FieldRow label={p.birthYear}>
            <NumberField
              value={birthYear}
              onValueChange={(v) => setBirthYear(v.replace(/\D/g, '').slice(0, 4))}
              onBlur={normaliseYear}
              error={yearError}
              placeholder="1995"
              sx={{ width: { xs: '100%', sm: 180 } }}
              helperText={yearError ? p.birthYearError(MIN_BIRTH_YEAR, currentYear) : undefined}
              slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': p.birthYear, 'data-testid': 'profile-birth-year' } }}
            />
            {year !== null && !yearError && (
              <Typography variant="caption" component="div" className="tnum" sx={{ mt: 0.75, fontWeight: 500 }} data-testid="profile-birth-year-info">
                {p.yearBE(year + BE_OFFSET)} · {p.age(currentYear - year)}
              </Typography>
            )}
            <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
              {p.birthYearHelper}
            </Typography>
          </FieldRow>
          <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button type="submit" variant="contained" loading={savingAccount} disabled={!accountDirty || nameError || yearError} data-testid="profile-save">
              {t.save}
            </Button>
          </Box>
        </Stack>
      </SectionCard>

      <SectionCard title={p.displayTitle}>
        <Stack spacing={2.5}>
          <FieldRow label={p.language} helper={p.languageHelper}>
            <ToggleButtonGroup exclusive size="small" color="primary" value={locale} onChange={(_e, v: Locale | null) => changeLocale(v)} disabled={pending} aria-label={p.language}>
              <ToggleButton value="th" sx={{ px: 2.5 }} data-testid="locale-th">
                {p.thai}
              </ToggleButton>
              <ToggleButton value="en" sx={{ px: 2.5 }} data-testid="locale-en">
                {p.english}
              </ToggleButton>
            </ToggleButtonGroup>
          </FieldRow>
          <FieldRow label={p.theme} helper={p.themeHelper}>
            <ToggleButtonGroup
              exclusive
              size="small"
              color="primary"
              value={mode ?? 'system'}
              onChange={(_e, v: 'light' | 'dark' | 'system' | null) => changeTheme(v)}
              aria-label={p.theme}
              sx={{ flexWrap: 'wrap' }}
            >
              <ToggleButton value="light" sx={{ px: 2, gap: 0.75 }} data-testid="theme-light">
                <LightModeOutlinedIcon fontSize="small" />
                {p.themeLight}
              </ToggleButton>
              <ToggleButton value="dark" sx={{ px: 2, gap: 0.75 }} data-testid="theme-dark">
                <DarkModeOutlinedIcon fontSize="small" />
                {p.themeDark}
              </ToggleButton>
              <ToggleButton value="system" sx={{ px: 2, gap: 0.75 }} data-testid="theme-system">
                <SettingsBrightnessOutlinedIcon fontSize="small" />
                {p.themeSystem}
              </ToggleButton>
            </ToggleButtonGroup>
          </FieldRow>
          <FieldRow label={p.currency} helper={p.currencyHelper}>
            <PastelChip tone="mint" size="medium" icon={<LockOutlinedIcon />}>
              {p.currencyFixed}
            </PastelChip>
          </FieldRow>
        </Stack>
      </SectionCard>

      <SectionCard title={p.calcTitle}>
        <FieldRow label={p.costMethod} helper={p.costMethodNote}>
          <Stack spacing={1} role="radiogroup" aria-label={p.costMethod}>
            {methods.map((m) => {
              const selected = costMethod === m.value
              return (
                <ButtonBase
                  key={m.value}
                  role="radio"
                  aria-checked={selected}
                  disabled={savingCost}
                  onClick={() => void changeCostMethod(m.value)}
                  data-testid={`cost-${m.value}`}
                  sx={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'flex-start',
                    textAlign: 'left',
                    gap: 0.5,
                    p: 1.25,
                    pr: 2,
                    borderRadius: '16px',
                    border: '1px solid',
                    borderColor: selected ? pastel.accent.main : 'var(--pt-border)',
                    bgcolor: selected ? pastel.accent.bg : 'transparent',
                    opacity: savingCost ? 0.6 : 1,
                  }}
                >
                  <Radio checked={selected} tabIndex={-1} size="small" sx={{ p: 0.5, pointerEvents: 'none' }} />
                  <Box sx={{ pt: 0.25 }}>
                    <Typography variant="subtitle2" component="div" sx={{ fontWeight: 600 }}>
                      {m.label}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" component="div">
                      {m.helper}
                    </Typography>
                  </Box>
                </ButtonBase>
              )
            })}
          </Stack>
        </FieldRow>
      </SectionCard>
    </Stack>
  )
}

'use client'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import FormControlLabel from '@mui/material/FormControlLabel'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CURRENCIES, PORTFOLIO_TYPES, type Currency, type PortfolioType } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import {
  archivePortfolioAction,
  createPortfolioAction,
  deletePortfolioAction,
  updatePortfolioAction,
} from '@/server/portfolio/actions'
import { PASTEL_NAMES, pastel, type PickablePastel } from '@/theme/tokens'
import { FormDialog, useConfirm } from '@/ui'
import { iconize } from '@/ui/Glyph'
import { portfolioMessages } from './messages'
import { PORTFOLIO_EMOJI, PORTFOLIO_TONE } from './meta'

export type PortfolioFormValue = {
  id: string
  type: PortfolioType
  name: string
  institution: string | null
  accountLast4: string | null
  currency: Currency
  trackCash: boolean
  /** GOAL-08: the goals this portfolio holds money for, as one line — changed through the split card, not here */
  goalLabel: string | null
  benchmarkSymbol: string | null
  color: string | null
  hasTransactions: boolean
}

const trackCashDefault = (type: PortfolioType) => type === 'SINKING_FUND' || type === 'CASH'
const currencyDefault = (type: PortfolioType): Currency => (type === 'US_STOCK' ? 'USD' : 'THB')

/** Thai-first: a new portfolio starts as a Thai-baht one (the user changes the type for US stocks). */
const DEFAULT_TYPE: PortfolioType = 'TH_STOCK'
/** Benchmarks a non-expert can pick by name; any other ticker can still be typed. */
const BENCHMARKS = [
  { key: 'sp500', symbol: 'VOO' },
  { key: 'nasdaq', symbol: 'QQQ' },
  { key: 'set', symbol: '^SET.BK' },
  { key: 'world', symbol: 'VT' },
] as const

/** Create / edit / archive a portfolio (PORT-01). `initial` = edit mode. */
export function PortfolioFormDialog({
  open,
  onClose,
  initial,
  goals,
  /** after archiving / deleting from a detail page there is nothing left to show */
  leaveOnRemove,
}: {
  open: boolean
  onClose: () => void
  initial?: PortfolioFormValue | null
  goals: { id: string; name: string; icon: string | null }[]
  leaveOnRemove?: boolean
}) {
  const t = useT(portfolioMessages)
  const router = useRouter()
  const confirm = useConfirm()
  const [type, setType] = useState<PortfolioType>(DEFAULT_TYPE)
  const [name, setName] = useState('')
  const [institution, setInstitution] = useState('')
  const [last4, setLast4] = useState('')
  const [currency, setCurrency] = useState<Currency>(currencyDefault(DEFAULT_TYPE))
  const [trackCash, setTrackCash] = useState(false)
  const [goalId, setGoalId] = useState('')
  const [benchmark, setBenchmark] = useState('')
  const [color, setColor] = useState<PickablePastel | null>(null)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!open) return
    setErrors({})
    setType(initial?.type ?? DEFAULT_TYPE)
    setName(initial?.name ?? '')
    setInstitution(initial?.institution ?? '')
    setLast4(initial?.accountLast4 ?? '')
    setCurrency(initial?.currency ?? currencyDefault(DEFAULT_TYPE))
    setTrackCash(initial?.trackCash ?? false)
    setGoalId('')
    setBenchmark(initial?.benchmarkSymbol ?? '')
    setColor(initial?.color && (PASTEL_NAMES as readonly string[]).includes(initial.color) ? (initial.color as PickablePastel) : null)
  }, [open, initial])

  const changeType = (next: PortfolioType) => {
    setType(next)
    if (!initial) {
      // D-09 defaults follow the type until the user saves
      setTrackCash(trackCashDefault(next))
      setCurrency(currencyDefault(next))
    }
  }

  const submit = async () => {
    setBusy(true)
    const payload = {
      type,
      name,
      institution,
      accountLast4: last4,
      currency,
      trackCash,
      benchmarkSymbol: benchmark,
      color,
    }
    const res = initial ? await updatePortfolioAction({ id: initial.id, ...payload }) : await createPortfolioAction({ ...payload, goalId: goalId || null })
    setBusy(false)
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {})
      toast.error(res.error)
      return
    }
    toast.success(initial ? t.saved : t.created)
    onClose()
    if (!initial) router.push(routes.portfolio(res.data.id))
  }

  const archive = async () => {
    if (!initial) return
    if (!(await confirm({ title: t.archiveConfirmTitle, message: t.archiveConfirmBody, confirmLabel: t.archive }))) return
    setBusy(true)
    const res = await archivePortfolioAction({ id: initial.id, archived: true })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.archived)
    onClose()
    if (leaveOnRemove) router.push(routes.portfolios())
  }

  const remove = async () => {
    if (!initial) return
    if (!(await confirm({ title: t.deletePortfolioTitle, message: t.deletePortfolioBody, confirmLabel: t.deletePortfolio, destructive: true }))) return
    setBusy(true)
    const res = await deletePortfolioAction({ id: initial.id })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.deleted)
    onClose()
    if (leaveOnRemove) router.push(routes.portfolios())
  }

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={initial ? t.formEditTitle : t.formCreateTitle}
      onSubmit={submit}
      submitLabel={t.save}
      cancelLabel={t.cancel}
      busy={busy}
      disabled={!name.trim()}
      extraActions={
        initial ? (
          <Stack direction="row" spacing={0.5}>
            <Button color="inherit" onClick={archive} disabled={busy}>
              {t.archive}
            </Button>
            {!initial.hasTransactions && (
              <Button color="error" onClick={remove} disabled={busy}>
                {t.deletePortfolio}
              </Button>
            )}
          </Stack>
        ) : undefined
      }
    >
      <TextField select label={t.fType} value={type} onChange={(e) => changeType(e.target.value as PortfolioType)}>
        {PORTFOLIO_TYPES.map((p) => (
          <MenuItem key={p} value={p}>
            {PORTFOLIO_EMOJI[p]}&nbsp;&nbsp;{t.portfolioType[p]}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        label={t.fName}
        placeholder={t.fNamePh}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={!!errors.name}
        helperText={errors.name}
        autoFocus={!initial}
        required
        slotProps={{ htmlInput: { maxLength: 80 } }}
      />
      <Stack spacing={0.75}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 3, sm: 2 }}>
          <TextField
            label={t.fInstitution}
            placeholder={t.fInstitutionPh}
            value={institution}
            onChange={(e) => setInstitution(e.target.value)}
            sx={{ flex: 1 }}
            slotProps={{ htmlInput: { maxLength: 80 } }}
          />
          <TextField
            label={t.fLast4}
            value={last4}
            onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
            error={!!errors.accountLast4}
            helperText={errors.accountLast4}
            sx={{ width: { sm: 190 }, flexShrink: 0 }}
            slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 4, autoComplete: 'off' } }}
          />
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ px: 1.75 }}>
          {t.fLast4Help}
        </Typography>
      </Stack>
      <TextField
        select
        label={t.fCurrency}
        value={currency}
        onChange={(e) => setCurrency(e.target.value as Currency)}
        disabled={!!initial?.hasTransactions}
        error={!!errors.currency}
        helperText={initial?.hasTransactions ? t.fCurrencyLocked : errors.currency}
      >
        {CURRENCIES.map((c) => (
          <MenuItem key={c} value={c}>
            {c}
          </MenuItem>
        ))}
      </TextField>
      <Box sx={{ p: 1.5, borderRadius: 3, bgcolor: 'var(--pt-surface-2)', border: '1px solid var(--pt-border)' }}>
        <FormControlLabel
          control={<Switch checked={trackCash} onChange={(e) => setTrackCash(e.target.checked)} />}
          label={<Typography sx={{ fontWeight: 500 }}>{t.fTrackCash}</Typography>}
        />
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
          {trackCash ? t.fTrackCashOn : t.fTrackCashOff}
        </Typography>
      </Box>
      {initial ? (
        // a rename must never change who owns the money: the split has its own editor (GOAL-08)
        <Box sx={{ p: 1.5, borderRadius: 3, bgcolor: 'var(--pt-surface-2)', border: '1px solid var(--pt-border)' }}>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            {t.fGoal}
          </Typography>
          <Typography sx={{ fontWeight: 500 }}>{iconize(initial.goalLabel ?? t.fGoalNone)}</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
            {t.fGoalEditHelp}
          </Typography>
        </Box>
      ) : (
        <TextField select label={t.fGoal} value={goalId} onChange={(e) => setGoalId(e.target.value)} helperText={t.fGoalCreateHelp}>
          <MenuItem value="">{t.fGoalNone}</MenuItem>
          {goals.map((g) => (
            <MenuItem key={g.id} value={g.id}>
              {g.icon ? `${g.icon} ` : ''}
              {g.name}
            </MenuItem>
          ))}
        </TextField>
      )}
      <TextField
        label={t.fBenchmark}
        placeholder={t.fBenchmarkPh}
        helperText={t.fBenchmarkHelp}
        value={benchmark}
        onChange={(e) => setBenchmark(e.target.value)}
        slotProps={{ htmlInput: { maxLength: 30 } }}
      />
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, mt: -2 }}>
        {BENCHMARKS.map((b) => (
          <Chip
            key={b.symbol}
            size="small"
            label={t.benchmarkPick[b.key]}
            onClick={() => setBenchmark(b.symbol)}
            color={benchmark === b.symbol ? 'primary' : 'default'}
            variant={benchmark === b.symbol ? 'filled' : 'outlined'}
          />
        ))}
      </Stack>
      <Box>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>
          {t.fColor}
        </Typography>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
          {PASTEL_NAMES.filter((n) => n !== 'grey').map((n) => {
            const selected = (color ?? PORTFOLIO_TONE[type]) === n
            return (
              <Box
                key={n}
                component="button"
                type="button"
                aria-label={n}
                aria-pressed={selected}
                onClick={() => setColor(n)}
                sx={{
                  width: 32,
                  height: 32,
                  borderRadius: '50%',
                  cursor: 'pointer',
                  bgcolor: pastel[n].main,
                  border: '3px solid',
                  borderColor: selected ? 'text.primary' : 'transparent',
                  outline: '1px solid var(--pt-border)',
                  p: 0,
                }}
              />
            )
          })}
        </Stack>
      </Box>
    </FormDialog>
  )
}

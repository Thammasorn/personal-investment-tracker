'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined'
import Box from '@mui/material/Box'
import Button, { type ButtonProps } from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { amountOfShare, equalSplit, normalizeShare, sharesFromAmounts } from '@/domain/goal-split'
import { D, Decimal, HUNDRED, ZERO, sum } from '@/domain/money'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { setPortfolioSplitAction } from '@/server/goals/actions'
import { EmptyState } from '@/ui/Cards'
import { FormDialog } from '@/ui/FormDialog'
import { Glyph } from '@/ui/Glyph'
import { LinkButton } from '@/ui/LinkButton'
import { Money } from '@/ui/Money'
import { NumberField } from '@/ui/NumberField'
import { goalsMessages } from './messages'
import { SPLIT_FREE_COLOR, sharePctText, splitColor } from './split-bits'

export type SplitPortfolio = { id: string; name: string; valueThb: number; shares: { goalId: string; sharePct: number }[] }
export type SplitGoal = { id: string; name: string; icon: string | null }

/** GOAL-08: one bar for a portfolio — a segment per goal, grey for the money without a goal. */
export function SplitBar({ shares, height = 12 }: { shares: number[]; height?: number }) {
  const total = shares.reduce((a, s) => a + Math.max(0, s), 0)
  const scale = total > 100 ? 100 / total : 1
  return (
    <Box sx={{ display: 'flex', height, borderRadius: 999, overflow: 'hidden', bgcolor: SPLIT_FREE_COLOR }} aria-hidden>
      {shares.map((s, i) => (
        <Box key={i} sx={{ width: `${Math.max(0, s) * scale}%`, bgcolor: splitColor(i), transition: 'width .2s' }} />
      ))}
    </Box>
  )
}

type Row = {
  goalId: string
  pct: string
  amount: string
  /** which field the user typed last — the other one is derived from it */
  source: 'pct' | 'amount'
  /** the share as stored / computed, kept until the row is edited so nothing is lost to display rounding */
  exact: string | null
}

/** what the user has typed so far as a number ("" and "." count as 0) */
function num(v: string): Decimal {
  try {
    return v === '' || v === '.' ? ZERO : D(v)
  } catch {
    return ZERO
  }
}
const plain = (d: Decimal, dp: number) => d.toDecimalPlaces(dp).toFixed()

function rowFromShare(goalId: string, share: Decimal, value: Decimal): Row {
  return { goalId, pct: plain(share, 4), amount: value.gt(0) ? plain(amountOfShare(value, share), 2) : '', source: 'pct', exact: share.toFixed() }
}

function shareOf(row: Row, value: Decimal): Decimal {
  if (row.exact !== null) return D(row.exact)
  if (row.source === 'amount' && value.gt(0)) return normalizeShare(num(row.amount).div(value).times(HUNDRED))
  return normalizeShare(num(row.pct))
}

/**
 * GOAL-08 split editor: which goal owns which share of one portfolio. Every goal has a % field and
 * a baht field that follow each other; only the share is saved.
 */
export function PortfolioSplitDialog({
  open,
  onClose,
  portfolio,
  goals,
  focusGoalId,
}: {
  open: boolean
  onClose: () => void
  portfolio: SplitPortfolio
  goals: SplitGoal[]
  /** opened from this goal's page: it gets a row even when it has no share yet */
  focusGoalId?: string
}) {
  const t = useT(goalsMessages)
  const router = useRouter()
  const value = D(portfolio.valueThb)
  const hasValue = value.gt(0)
  const [rows, setRows] = useState<Row[]>([])
  const [busy, setBusy] = useState(false)

  // the rows start from what is saved each time the dialog opens; a primitive seed keeps a parent
  // re-render (new object, same content) from wiping what the user is typing
  const seed = JSON.stringify({ value: portfolio.valueThb, shares: portfolio.shares.map((s) => [s.goalId, s.sharePct]), focus: focusGoalId ?? null })
  useEffect(() => {
    if (!open) return
    const init = JSON.parse(seed) as { value: number; shares: [string, number][]; focus: string | null }
    const v = D(init.value)
    const next = init.shares.map(([goalId, share]) => rowFromShare(goalId, D(share), v))
    if (init.focus && !next.some((r) => r.goalId === init.focus)) {
      const free = Decimal.max(HUNDRED.minus(sum(init.shares.map(([, share]) => share))), ZERO)
      next.push(free.gt(0) ? rowFromShare(init.focus, free, v) : { goalId: init.focus, pct: '', amount: '', source: 'pct', exact: null })
    }
    setRows(next)
  }, [open, seed])

  const shares = rows.map((r) => shareOf(r, value))
  const total = sum(shares)
  const free = HUNDRED.minus(total)
  const over = free.lt(0)
  const missing = shares.some((s) => s.lte(0))
  const remaining = goals.filter((g) => !rows.some((r) => r.goalId === g.id))
  const goalOf = (id: string) => goals.find((g) => g.id === id)

  const patch = (goalId: string, next: Partial<Row>) => setRows((list) => list.map((r) => (r.goalId === goalId ? { ...r, ...next } : r)))
  const setPct = (goalId: string, v: string) => patch(goalId, { pct: v, amount: hasValue && v !== '' ? plain(amountOfShare(value, num(v)), 2) : '', source: 'pct', exact: null })
  const setAmount = (goalId: string, v: string) => patch(goalId, { amount: v, pct: v === '' ? '' : plain(num(v).div(value).times(HUNDRED), 4), source: 'amount', exact: null })
  const takeRest = (goalId: string) => setRows((list) => list.map((r) => (r.goalId === goalId ? rowFromShare(goalId, shareOf(r, value).plus(free), value) : r)))
  const splitEqually = () => setRows(equalSplit(rows.map((r) => r.goalId)).map((s) => rowFromShare(s.goalId, s.sharePct, value)))
  const add = (goalId: string) => setRows((list) => [...list, free.gt(0) ? rowFromShare(goalId, free, value) : { goalId, pct: '', amount: '', source: 'pct', exact: null }])

  const submit = async () => {
    // amounts that cover the whole portfolio must give exactly 100 %, whatever the rounding
    const typedAmounts = hasValue && rows.length > 0 && rows.every((r) => r.exact === null && r.source === 'amount')
    const final = typedAmounts ? sharesFromAmounts(value, rows.map((r) => ({ goalId: r.goalId, amount: num(r.amount) })))!.map((s) => s.sharePct) : shares
    setBusy(true)
    const res = await setPortfolioSplitAction({ portfolioId: portfolio.id, shares: rows.map((r, i) => ({ goalId: r.goalId, sharePct: final[i]!.toNumber() })) })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.split.saved)
    onClose()
    router.refresh()
  }

  return (
    <FormDialog open={open} onClose={onClose} title={t.split.dialogTitle(portfolio.name)} onSubmit={goals.length ? submit : undefined} busy={busy} disabled={over || missing}>
      {goals.length === 0 ? (
        <EmptyState compact icon="🎯" title={t.split.noGoals} action={<LinkButton href={routes.goals()} variant="contained" size="small">{t.split.createGoal}</LinkButton>} />
      ) : (
        <>
          <Stack spacing={1}>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 1 }}>
              <Typography variant="body2" color="text.secondary">
                {t.split.portfolioValue}
              </Typography>
              <Money value={portfolio.valueThb} dp={0} sx={{ fontWeight: 700, fontSize: '1.1rem' }} />
            </Stack>
            <SplitBar shares={shares.map((s) => s.toNumber())} />
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1, minHeight: 30 }}>
              <Typography variant="body2" sx={{ color: over ? 'error.main' : 'text.secondary' }} data-testid="split-left">
                {over ? (
                  t.split.over(sharePctText(free.abs().toDecimalPlaces(2).toNumber()))
                ) : free.gt('0.005') ? (
                  <>
                    {t.split.left(sharePctText(free.toDecimalPlaces(2).toNumber()))}
                    {hasValue && (
                      <>
                        {' · '}
                        <Money value={amountOfShare(value, free).toNumber()} dp={0} />
                      </>
                    )}
                  </>
                ) : (
                  t.split.allAssigned
                )}
              </Typography>
              {rows.length > 1 && (
                <Button size="small" onClick={splitEqually} sx={{ flexShrink: 0 }}>
                  {t.split.equal}
                </Button>
              )}
            </Stack>
          </Stack>

          <Stack spacing={2}>
            {rows.map((r, i) => {
              const g = goalOf(r.goalId)
              const name = g?.name ?? '–'
              return (
                <Box
                  key={r.goalId}
                  data-testid="split-row"
                  sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1.3fr auto', sm: 'minmax(0, 1fr) 112px 160px auto' }, columnGap: 1, rowGap: 1, alignItems: 'center' }}
                >
                  <Stack direction="row" spacing={1} sx={{ gridColumn: { xs: '1 / -1', sm: 'auto' }, alignItems: 'center', minWidth: 0 }}>
                    <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: splitColor(i), flexShrink: 0 }} />
                    <Typography variant="body2" noWrap sx={{ fontWeight: 600, minWidth: 0, flex: 1 }}>
                      <Glyph icon={g?.icon ?? '🎯'} /> {name}
                    </Typography>
                    {free.gt('0.005') && (
                      <Button size="small" onClick={() => takeRest(r.goalId)} sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
                        {t.split.takeRest}
                      </Button>
                    )}
                  </Stack>
                  <NumberField size="small" label={t.split.pct} unit="%" value={r.pct} onValueChange={(v) => setPct(r.goalId, v)} slotProps={{ htmlInput: { 'aria-label': `${t.split.pct} ${name}` } }} />
                  <NumberField
                    size="small"
                    label={t.split.amount}
                    unit="฿"
                    unitPosition="start"
                    value={r.amount}
                    disabled={!hasValue}
                    onValueChange={(v) => setAmount(r.goalId, v)}
                    slotProps={{ htmlInput: { 'aria-label': `${t.split.amount} ${name}` } }}
                  />
                  <Tooltip title={t.split.remove(name)}>
                    <IconButton size="small" aria-label={t.split.remove(name)} onClick={() => setRows((list) => list.filter((x) => x.goalId !== r.goalId))}>
                      <CloseOutlinedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Box>
              )
            })}
            {remaining.length > 0 && (
              <TextField select size="small" label={t.split.addGoal} value="" onChange={(e) => add(e.target.value)} slotProps={{ select: { IconComponent: AddOutlinedIcon } }} data-testid="split-add">
                {remaining.map((g) => (
                  <MenuItem key={g.id} value={g.id}>
                    <Glyph icon={g.icon ?? '🎯'} sx={{ mr: 1 }} />
                    {g.name}
                  </MenuItem>
                ))}
              </TextField>
            )}
          </Stack>

          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            {missing && rows.length > 0 ? `${t.split.needShare} ` : ''}
            {t.split.help}
            {hasValue ? '' : ` ${t.split.noValueHelp}`}
          </Typography>
        </>
      )}
    </FormDialog>
  )
}

/** Button that opens the split editor of one portfolio. */
export function SplitEditButton({
  portfolio,
  goals,
  focusGoalId,
  label,
  iconOnly,
  ...button
}: {
  portfolio: SplitPortfolio
  goals: SplitGoal[]
  focusGoalId?: string
  label: string
  /** a small icon button with the label as tooltip (rows of a list) */
  iconOnly?: boolean
} & Omit<ButtonProps, 'onClick' | 'children'>) {
  const [open, setOpen] = useState(false)
  return (
    <>
      {iconOnly ? (
        <Tooltip title={label}>
          <IconButton size="small" aria-label={`${label} ${portfolio.name}`} onClick={() => setOpen(true)}>
            <TuneOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      ) : (
        <Button size="small" variant="outlined" startIcon={<TuneOutlinedIcon />} {...button} onClick={() => setOpen(true)} data-testid="split-edit">
          {label}
        </Button>
      )}
      <PortfolioSplitDialog open={open} onClose={() => setOpen(false)} portfolio={portfolio} goals={goals} focusGoalId={focusGoalId} />
    </>
  )
}

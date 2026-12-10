'use client'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import LinearProgress from '@mui/material/LinearProgress'
import MenuItem from '@mui/material/MenuItem'
import Slider from '@mui/material/Slider'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import type { PlanMethod } from '@/domain/tax'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatMoney } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { PlanView, RoomView } from '@/server/tax'
import { saveTaxPlanAction, syncTaxBucketAction } from '@/server/tax/actions'
import { EmptyState, FormDialog, KeyValue, Money, NumberField, PastelChip, SectionCard } from '@/ui'
import { withCommas } from './labels'
import { taxMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

const METHODS: PlanMethod[] = ['DCA', 'LUMP_SUM', 'MIXED']

/** TAX-03: yearly targets, how to buy, and whether the linked sinking-fund bucket covers it. */
export function PlanCard({ taxYear, plan, rooms, canEdit }: { taxYear: number; plan: PlanView; rooms: RoomView[]; canEdit: boolean }) {
  const t = useT(taxMessages)
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  const pct = plan.totalTarget > 0 ? Math.min(100, (plan.boughtTowardTarget / plan.totalTarget) * 100) : 0
  const bucket = plan.bucket
  const bucketPct = bucket && plan.remaining > 0 ? Math.min(100, (bucket.projectedAtDue / plan.remaining) * 100) : 100
  const enough = plan.bucketGap !== null && plan.bucketGap >= 0
  const router = useRouter()
  const [syncing, setSyncing] = useState(false)
  const baht = (v: number) => formatMoney(v, { dp: 0 })
  const sync = async () => {
    if (!bucket) return
    setSyncing(true)
    const res = await syncTaxBucketAction({ taxYear, bucketId: bucket.id })
    setSyncing(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.planBucketSynced)
    router.refresh()
  }

  return (
    <SectionCard
      id="plan"
      title={t.planTitle}
      subtitle={t.planSubtitle}
      sx={{ height: '100%' }}
      action={
        plan.hasTargets && canEdit ? (
          <Button size="small" startIcon={<EditOutlinedIcon />} onClick={() => setOpen(true)}>
            {t.planEdit}
          </Button>
        ) : undefined
      }
    >
      {!plan.hasTargets ? (
        <EmptyState
          compact
          icon="🗓️"
          title={t.planEmptyTitle}
          description={t.planEmptyBody}
          action={
            canEdit ? (
              <Button variant="contained" onClick={() => setOpen(true)}>
                {t.planSet}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Stack spacing={2}>
          <Box>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', mb: 0.75, gap: 1, flexWrap: 'wrap' }}>
              <Typography variant="body2">
                {t.planProgress}{' '}
                <Box component="span" sx={{ fontWeight: 700 }}>
                  <Money value={plan.boughtTowardTarget} dp={0} />
                </Box>{' '}
                {t.planOfTarget} <Money value={plan.totalTarget} dp={0} />
              </Typography>
              <PastelChip tone="accent">{t[`method${plan.method}`]}</PastelChip>
            </Stack>
            <LinearProgress variant="determinate" value={pct} sx={{ height: 10, borderRadius: 999 }} />
          </Box>

          <Box>
            {rooms
              .filter((r) => r.planTarget > 0)
              .map((r) => (
                <KeyValue
                  key={r.fundType}
                  label={r.label}
                  value={
                    <>
                      <Money value={Math.min(r.bought, r.planTarget)} dp={0} /> / <Money value={r.planTarget} dp={0} />
                    </>
                  }
                />
              ))}
          </Box>

          {plan.remaining <= 0 ? (
            <Typography variant="body2" sx={{ p: 1.5, borderRadius: 3, bgcolor: 'var(--pt-mint-bg)', color: 'var(--pt-mint-fg)', fontWeight: 600 }}>
              {t.planDone}
            </Typography>
          ) : (
            <Box sx={{ p: 1.75, borderRadius: 3, bgcolor: 'var(--pt-accent-bg)' }}>
              <Typography variant="caption" sx={{ color: 'var(--pt-accent-ink)', fontWeight: 700 }}>
                {t.planNextStep}
              </Typography>
              <KeyValue label={t.planRemaining} value={<Money value={plan.remaining} dp={0} sx={{ fontWeight: 700 }} />} />
              {plan.monthsLeft === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  {t.planTooLate}
                </Typography>
              ) : (
                <>
                  {plan.monthly > 0 && <KeyValue label={t.planStepMonthly(plan.monthsLeft)} value={<Money value={plan.monthly} dp={0} />} />}
                  {plan.lumpSum > 0 && (
                    <KeyValue label={plan.monthly > 0 ? t.planStepLumpAfter : t.planStepLump} value={<Money value={plan.lumpSum} dp={0} />} />
                  )}
                  <KeyValue label={t.planUntil} value={formatDate(plan.endDate, locale)} />
                </>
              )}
              <Typography variant="body2" sx={{ color: 'var(--pt-gain)', fontWeight: 600, mt: 0.5 }}>
                {t.planRemainingSaving} <Money value={plan.remainingSaving} dp={0} />
              </Typography>
            </Box>
          )}

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 0.75 }}>
              {t.planBucket}
            </Typography>
            {bucket ? (
              <Box>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 0.5 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    <Glyph icon={bucket.icon ?? '💰'} /> {bucket.name}
                  </Typography>
                  {plan.remaining > 0 &&
                    (enough ? (
                      <PastelChip tone="mint">{t.planBucketEnough}</PastelChip>
                    ) : (
                      <PastelChip tone="butter">
                        {t.planBucketShort} <Money value={Math.abs(plan.bucketGap ?? 0)} dp={0} />
                      </PastelChip>
                    ))}
                </Stack>
                <LinearProgress variant="determinate" color={enough ? 'success' : 'warning'} value={bucketPct} sx={{ height: 8, borderRadius: 999, my: 1 }} />
                {plan.remaining > 0 && (
                  <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 0.5 }} data-private>
                    {t.planBucketProjection(baht(bucket.projectedAtDue), formatDate(bucket.dueDate, locale), baht(plan.remaining))}
                  </Typography>
                )}
                {!bucket.inSync && canEdit && (
                  <Box sx={{ p: 1.25, borderRadius: 3, bgcolor: 'var(--pt-grey-bg)', my: 1 }}>
                    <Typography variant="caption" component="p" sx={{ mb: 1 }} data-private>
                      {t.planBucketOutOfSync(baht(bucket.targetAmount))}
                    </Typography>
                    <Button size="small" variant="contained" onClick={sync} loading={syncing}>
                      {t.planBucketSync}
                    </Button>
                  </Box>
                )}
                <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                  <Typography variant="caption" color="text.secondary">
                    {t.planBucketBalance} <Money value={bucket.balance} dp={0} />
                    {bucket.monthlyContribution > 0 && (
                      <>
                        {' · '}
                        {t.planBucketMonthly} <Money value={bucket.monthlyContribution} dp={0} />
                      </>
                    )}
                  </Typography>
                  <Button component={Link} href={routes.bucket(bucket.id)} size="small">
                    {t.planBucketOpen}
                  </Button>
                </Stack>
              </Box>
            ) : (
              <Box sx={{ p: 1.5, borderRadius: 3, bgcolor: 'var(--pt-grey-bg)' }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {t.planBucketNone}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                  {t.planBucketNoneBody}
                </Typography>
                <Button component={Link} href={routes.buckets()} size="small" variant="outlined">
                  {t.planBucketCreate}
                </Button>
              </Box>
            )}
          </Box>
        </Stack>
      )}
      {open && <PlanDialog taxYear={taxYear} plan={plan} rooms={rooms} onClose={() => setOpen(false)} />}
    </SectionCard>
  )
}

function PlanDialog({ taxYear, plan, rooms, onClose }: { taxYear: number; plan: PlanView; rooms: RoomView[]; onClose: () => void }) {
  const t = useT(taxMessages)
  const router = useRouter()
  const [method, setMethod] = useState<PlanMethod>(plan.method)
  const [share, setShare] = useState(plan.dcaSharePct)
  const [targets, setTargets] = useState<Record<string, string>>(() =>
    Object.fromEntries(rooms.map((r) => [r.fundType, r.planTarget > 0 ? String(r.planTarget) : ''])),
  )
  const [bucketId, setBucketId] = useState(plan.bucketOptions.length > 1 ? (plan.bucket?.id ?? '') : '')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setBusy(true)
    const res = await saveTaxPlanAction({
      taxYear,
      method,
      dcaSharePct: share,
      targets: Object.fromEntries(Object.entries(targets).map(([k, v]) => [k, Number(v || 0)])),
      ...(plan.bucketOptions.length > 1 ? { bucketId: bucketId || null } : {}),
    })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.saved)
    onClose()
    router.refresh()
  }

  return (
    <FormDialog open onClose={onClose} title={t.planTitle} onSubmit={submit} busy={busy} submitLabel={t.save} cancelLabel={t.cancel}>
      <Box>
        <Typography variant="subtitle2" sx={{ mb: 0.75 }}>
          {t.planMethod}
        </Typography>
        <ToggleButtonGroup exclusive fullWidth size="small" value={method} onChange={(_e, v: PlanMethod | null) => v && setMethod(v)} color="primary">
          {METHODS.map((m) => (
            <ToggleButton key={m} value={m} sx={{ textTransform: 'none' }}>
              {t[`method${m}`]}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
          {t[`method${method}Help`]}
        </Typography>
      </Box>
      {method === 'MIXED' && (
        <Box sx={{ px: 1 }}>
          <Typography variant="caption" color="text.secondary">
            {t.planDcaShare}: {share}%
          </Typography>
          <Slider value={share} onChange={(_e, v) => setShare(v as number)} step={5} min={0} max={100} valueLabelDisplay="auto" aria-label={t.planDcaShare} />
        </Box>
      )}

      <Typography variant="subtitle2">{t.planTargets}</Typography>
      {rooms.map((r) => {
        const max = r.bought + r.room
        return (
          <Stack key={r.fundType} direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
            <NumberField
              label={r.label}
              value={withCommas(targets[r.fundType] ?? '')}
              onValueChange={(v) => setTargets((s) => ({ ...s, [r.fundType]: v }))}
              unit="฿"
              unitPosition="start"
              size="small"
              fullWidth
              helperText={
                <>
                  {t.planTargetHelp} <Money value={max} dp={0} /> · {t.roomBoughtOf} <Money value={r.bought} dp={0} />
                </>
              }
            />
            <Button size="small" onClick={() => setTargets((s) => ({ ...s, [r.fundType]: String(Math.floor(max)) }))} sx={{ mt: 0.75, flexShrink: 0 }}>
              {t.planFillMax}
            </Button>
          </Stack>
        )
      })}

      {plan.bucketOptions.length > 1 && (
        <TextField select size="small" label={t.planBucketSelect} value={bucketId} onChange={(e) => setBucketId(e.target.value)}>
          <MenuItem value="">{t.planBucketAuto}</MenuItem>
          {plan.bucketOptions.map((b) => (
            <MenuItem key={b.id} value={b.id}>
              {b.name}
            </MenuItem>
          ))}
        </TextField>
      )}
    </FormDialog>
  )
}

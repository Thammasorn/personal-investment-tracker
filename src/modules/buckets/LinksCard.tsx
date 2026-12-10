'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import FormControlLabel from '@mui/material/FormControlLabel'
import IconButton from '@mui/material/IconButton'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import type { InsurancePolicyInfo } from '@/db/schema'
import { sum, toNum } from '@/domain/money'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import { savePoliciesAction } from '@/server/buckets/actions'
import type { BucketDetail } from '@/server/buckets/types'
import { pastel } from '@/theme/tokens'
import { DateField, FormDialog, KeyValue, Money, NumberField, PastelChip, SectionCard } from '@/ui'
import { baht0 } from './helpers'
import { bucketMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

type Row = { name: string; premium: string; dueDate: string; kind: NonNullable<InsurancePolicyInfo['kind']> }

function PoliciesDialog({ open, onClose, bucketId, policies, dueDate, target }: { open: boolean; onClose: () => void; bucketId: string; policies: InsurancePolicyInfo[]; dueDate: string; target: number }) {
  const t = useT(bucketMessages)
  const router = useRouter()
  const blank = (): Row => ({ name: '', premium: '', dueDate, kind: 'LIFE' })
  const [rows, setRows] = useState<Row[]>(
    policies.length ? policies.map((p) => ({ name: p.name, premium: String(p.premium), dueDate: p.dueDate, kind: p.kind ?? 'OTHER' })) : [blank()],
  )
  const [sync, setSync] = useState(false)
  const [busy, setBusy] = useState(false)
  const patch = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)))
  const total = toNum(sum(rows.map((r) => (Number.isFinite(Number(r.premium)) ? r.premium : 0))), 2)

  const submit = async () => {
    setBusy(true)
    const res = await savePoliciesAction({
      id: bucketId,
      policies: rows.filter((r) => r.name.trim() || r.premium).map((r) => ({ name: r.name, premium: Number(r.premium) || 0, dueDate: r.dueDate, kind: r.kind })),
      syncTarget: sync,
    })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.policiesSaved)
    onClose()
    router.refresh()
  }

  return (
    <FormDialog open={open} onClose={onClose} title={t.policiesEdit} onSubmit={submit} busy={busy} submitLabel={t.save} cancelLabel={t.cancel} maxWidth="md">
      {rows.map((r, i) => (
        <Box key={i} sx={{ p: 2, borderRadius: 3, bgcolor: pastel.grey.bg }}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={{ xs: 3, md: 2 }} sx={{ alignItems: { md: 'center' } }}>
            <TextField label={t.policyName} value={r.name} onChange={(e) => patch(i, { name: e.target.value })} size="small" sx={{ flex: 2 }} />
            <TextField select label={t.policyKind} value={r.kind} onChange={(e) => patch(i, { kind: e.target.value as Row['kind'] })} size="small" sx={{ flex: 1, minWidth: 110 }}>
              {(['LIFE', 'HEALTH', 'OTHER'] as const).map((k) => (
                <MenuItem key={k} value={k}>
                  {t[`kind${k}`]}
                </MenuItem>
              ))}
            </TextField>
            <NumberField label={t.policyPremium} value={r.premium} onValueChange={(x) => patch(i, { premium: x })} unit="฿" size="small" sx={{ flex: 1 }} />
            <DateField label={t.policyDue} value={r.dueDate} onChange={(v) => patch(i, { dueDate: v })} size="small" sx={{ flex: 1 }} />
            <IconButton aria-label={t.remove} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} sx={{ alignSelf: { xs: 'flex-end', md: 'center' } }}>
              <DeleteOutlineOutlinedIcon fontSize="small" />
            </IconButton>
          </Stack>
        </Box>
      ))}
      <Button startIcon={<AddOutlinedIcon />} onClick={() => setRows((rs) => [...rs, blank()])} sx={{ alignSelf: 'flex-start' }}>
        {t.policiesAdd}
      </Button>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Typography variant="body2" color="text.secondary">
          {t.policiesTotal}
        </Typography>
        <Money value={total} dp={0} sx={{ fontWeight: 700, fontSize: '1.1rem' }} />
      </Stack>
      {total > 0 && Math.abs(total - target) >= 1 && (
        <FormControlLabel control={<Checkbox checked={sync} onChange={(e) => setSync(e.target.checked)} />} label={<Typography variant="body2">{t.policiesSync}</Typography>} />
      )}
    </FormDialog>
  )
}

/** SINK-08: what the bucket pays for — insurance policies, the linked tax-saving plan (TAX-03) and goal. */
export function LinksCard({ detail, onEditLinks }: { detail: BucketDetail; onEditLinks: () => void }) {
  const t = useT(bucketMessages)
  const locale = useLocale()
  const [editing, setEditing] = useState(false)
  const b = detail.summary
  const total = toNum(sum(b.policies.map((p) => p.premium)), 2)
  const showPolicies = b.purpose === 'INSURANCE' || b.policies.length > 0
  const diff = total - b.targetAmount
  const tp = detail.taxPlan?.plan ?? null
  return (
    <SectionCard
      title={t.linksTitle}
      sx={{ height: '100%' }}
      action={
        <Button size="small" startIcon={<EditOutlinedIcon />} onClick={onEditLinks}>
          {t.linkEdit}
        </Button>
      }
    >
      <Stack spacing={2}>
        {detail.taxPlan && (
          <Box sx={{ p: 1.5, borderRadius: 3, bgcolor: pastel.mint.bg }}>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
              <Typography variant="subtitle2" sx={{ color: pastel.mint.fg }}>
                {t.taxLinkTitle(detail.taxPlan.year)}
              </Typography>
              <Button size="small" component={Link} href={routes.tax(detail.taxPlan.year)}>
                {t.taxLinkOpen}
              </Button>
            </Stack>
            {tp ? (
              <>
                <KeyValue label={t.taxLinkPlanned} value={<Money value={tp.totalTarget} dp={0} />} />
                <KeyValue label={t.taxLinkBought} value={<Money value={tp.bought} dp={0} />} />
                <KeyValue label={t.taxLinkRemaining} value={<Money value={tp.remaining} dp={0} sx={{ fontWeight: 700 }} />} />
                <KeyValue label={t.taxLinkBucketTarget} value={<Money value={b.targetAmount} dp={0} />} />
                {!tp.linkedHere && (
                  <Typography variant="caption" color="text.secondary">
                    {t.taxLinkOther}
                  </Typography>
                )}
              </>
            ) : (
              <Typography variant="body2" color="text.secondary">
                {t.taxLinkNoPlan}
              </Typography>
            )}
          </Box>
        )}

        {showPolicies && (
          <Box>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
              <Typography variant="subtitle2">{t.policiesTitle}</Typography>
              <Button size="small" onClick={() => setEditing(true)}>
                {b.policies.length ? t.edit : t.policiesAdd}
              </Button>
            </Stack>
            {b.policies.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                {t.policiesEmpty}
              </Typography>
            ) : (
              <Stack spacing={1}>
                {b.policies.map((p, i) => (
                  <Stack key={i} direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                        <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                          {p.name}
                        </Typography>
                        <PastelChip tone={p.kind === 'HEALTH' ? 'sky' : p.kind === 'LIFE' ? 'pink' : 'grey'}>{t[`kind${p.kind ?? 'OTHER'}`]}</PastelChip>
                      </Stack>
                      <Typography variant="caption" color="text.secondary">
                        {t.policyDue} {formatDate(p.dueDate, locale)}
                      </Typography>
                    </Box>
                    <Money value={p.premium} dp={0} sx={{ fontWeight: 600 }} />
                  </Stack>
                ))}
                <Box sx={{ borderTop: '1px solid', borderColor: 'divider', pt: 0.5 }}>
                  <KeyValue label={t.policiesTotal} value={<Money value={total} dp={0} />} />
                  {Math.abs(diff) >= 1 && (
                    <Typography variant="caption" color="text.secondary" data-private>
                      {t.policiesVsTarget(baht0(Math.abs(diff)), diff > 0)}
                    </Typography>
                  )}
                </Box>
              </Stack>
            )}
          </Box>
        )}

        {detail.goal && (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography variant="body2" color="text.secondary">
              {t.goalLinkTitle}
            </Typography>
            <Button size="small" component={Link} href={routes.goal(detail.goal.id)} color="inherit" sx={{ fontWeight: 600 }}>
              {detail.goal.icon ? <Glyph icon={detail.goal.icon} sx={{ mr: 0.5 }} /> : null}
              {detail.goal.name}
            </Button>
          </Stack>
        )}

        {!detail.taxPlan && !showPolicies && !detail.goal && (
          <Stack spacing={1} sx={{ alignItems: 'flex-start' }}>
            <Typography variant="body2" color="text.secondary">
              {t.linkNone}
            </Typography>
            <Button size="small" variant="outlined" onClick={() => setEditing(true)}>
              {t.policiesAdd}
            </Button>
          </Stack>
        )}
      </Stack>
      {editing && <PoliciesDialog open onClose={() => setEditing(false)} bucketId={b.id} policies={b.policies} dueDate={b.dueDate} target={b.targetAmount} />}
    </SectionCard>
  )
}

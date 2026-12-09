'use client'
import RestartAltOutlinedIcon from '@mui/icons-material/RestartAltOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid'
import IconButton from '@mui/material/IconButton'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { DEFAULT_THRESHOLDS, type ThresholdValues } from '@/domain/defaults'
import { useT } from '@/i18n/client'
import { resetThresholdsAction, updateThresholdsAction } from '@/server/settings/actions'
import { NumberField, PastelChip, SectionCard, useConfirm } from '@/ui'
import { settingsMessages } from './messages'
import { THRESHOLD_FIELDS, THRESHOLD_GROUPS, THRESHOLD_KEYS, type ThresholdField, type ThresholdKey } from './thresholdFields'

type Draft = Record<ThresholdKey, string>

const toDraft = (v: ThresholdValues): Draft => Object.fromEntries(THRESHOLD_KEYS.map((k) => [k, String(v[k])])) as Draft

/** SET-04: edit the product thresholds; "ค่าเริ่มต้น" restores the built-in values. */
export function ThresholdsForm({ initial }: { initial: ThresholdValues }) {
  const t = useT(settingsMessages)
  const m = t.thresholds
  const router = useRouter()
  const confirm = useConfirm()
  const [saved, setSaved] = useState<ThresholdValues>(initial)
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial))
  const [busy, setBusy] = useState<'save' | 'reset' | null>(null)

  const errorOf = (f: ThresholdField): string | null => {
    const raw = draft[f.key]
    const n = Number(raw)
    if (raw === '' || !Number.isFinite(n)) return m.rangeError(f.min, f.max)
    if (f.integer && !Number.isInteger(n)) return m.integerError
    if (n < f.min || n > f.max) return m.rangeError(f.min, f.max)
    return null
  }
  const errors = Object.fromEntries(THRESHOLD_FIELDS.map((f) => [f.key, errorOf(f)])) as Record<ThresholdKey, string | null>
  const hasErrors = THRESHOLD_FIELDS.some((f) => errors[f.key])
  const dirty = THRESHOLD_KEYS.some((k) => Number(draft[k]) !== saved[k] || draft[k] === '')
  const allDefault = THRESHOLD_KEYS.every((k) => saved[k] === DEFAULT_THRESHOLDS[k]) && !dirty

  async function save() {
    if (hasErrors) return void toast.error(m.fixErrors)
    setBusy('save')
    const res = await updateThresholdsAction(Object.fromEntries(THRESHOLD_KEYS.map((k) => [k, Number(draft[k])])) as ThresholdValues)
    setBusy(null)
    if (!res.ok) return void toast.error(res.error)
    setSaved(res.data)
    setDraft(toDraft(res.data))
    toast.success(t.saved)
    router.refresh()
  }

  async function resetAll() {
    if (!(await confirm({ title: m.resetConfirmTitle, message: m.resetConfirmBody, confirmLabel: m.resetAll, cancelLabel: t.cancel }))) return
    setBusy('reset')
    const res = await resetThresholdsAction()
    setBusy(null)
    if (!res.ok) return void toast.error(res.error)
    setSaved(res.data)
    setDraft(toDraft(res.data))
    toast.success(m.resetDone)
    router.refresh()
  }

  return (
    <Stack
      spacing={2}
      component="form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <Typography variant="body2" color="text.secondary">
        {m.intro}
      </Typography>

      {THRESHOLD_GROUPS.map((group) => (
        <SectionCard key={group.key} title={m.groups[group.key].title} subtitle={m.groups[group.key].description}>
          <Stack spacing={2.5} divider={<Box sx={{ borderTop: '1px solid var(--pt-border)' }} />}>
            {THRESHOLD_FIELDS.filter((f) => f.group === group.key).map((f) => {
              const text = m.fields[f.key]
              const def = DEFAULT_THRESHOLDS[f.key]
              const custom = draft[f.key] !== '' && Number(draft[f.key]) !== def
              const unit = m.units[f.unit]
              return (
                <Grid container key={f.key} spacing={{ xs: 1.25, sm: 2 }} sx={{ alignItems: 'flex-start' }}>
                  <Grid size={{ xs: 12, sm: 7 }}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
                      <Typography variant="subtitle2" component="label" htmlFor={`th-${f.key}`} sx={{ fontWeight: 600 }}>
                        {text.label}
                      </Typography>
                      {custom && <PastelChip tone={group.tone}>{m.changed}</PastelChip>}
                    </Stack>
                    <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.25 }}>
                      {text.helper}
                    </Typography>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 5 }}>
                    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'flex-start', justifyContent: { sm: 'flex-end' } }}>
                      <NumberField
                        id={`th-${f.key}`}
                        value={draft[f.key]}
                        onValueChange={(v) => setDraft((d) => ({ ...d, [f.key]: v }))}
                        unit={unit}
                        error={!!errors[f.key]}
                        helperText={errors[f.key] ?? m.defaultValue(`${def} ${unit}`)}
                        sx={{ width: { xs: '100%', sm: 168 } }}
                        slotProps={{
                          htmlInput: { inputMode: f.integer ? 'numeric' : 'decimal', 'data-testid': `threshold-${f.key}`, style: { textAlign: 'right' } },
                          formHelperText: { sx: { textAlign: 'right', mx: 0.5 } },
                        }}
                        className="tnum"
                      />
                      <Tooltip title={m.resetOne}>
                        <span>
                          <IconButton
                            aria-label={`${m.resetOne}: ${text.label}`}
                            size="small"
                            disabled={!custom}
                            onClick={() => setDraft((d) => ({ ...d, [f.key]: String(def) }))}
                            sx={{ mt: 0.5, visibility: custom ? 'visible' : 'hidden', display: custom ? 'inline-flex' : { xs: 'none', sm: 'inline-flex' } }}
                          >
                            <RestartAltOutlinedIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                    </Stack>
                  </Grid>
                </Grid>
              )
            })}
          </Stack>
          {group.key === 'portfolio' && (
            <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 2 }}>
              {m.perPortfolioNote}
            </Typography>
          )}
        </SectionCard>
      ))}

      <Paper
        variant="outlined"
        className="no-print"
        sx={{
          position: 'sticky',
          bottom: { xs: 'calc(68px + env(safe-area-inset-bottom))', md: 16 },
          zIndex: 5,
          p: 1.25,
          pl: 2,
          pr: { xs: 9, md: 1.25 }, // clear the floating quick-add button on phones
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
          boxShadow: 'var(--pt-shadow)',
        }}
      >
        <Button
          type="button"
          color="inherit"
          startIcon={<RestartAltOutlinedIcon />}
          onClick={() => void resetAll()}
          loading={busy === 'reset'}
          disabled={allDefault || busy === 'save'}
          data-testid="thresholds-reset"
        >
          {m.resetAll}
        </Button>
        <Button type="submit" variant="contained" loading={busy === 'save'} disabled={!dirty || busy === 'reset'} data-testid="thresholds-save">
          {t.save}
        </Button>
      </Paper>
    </Stack>
  )
}

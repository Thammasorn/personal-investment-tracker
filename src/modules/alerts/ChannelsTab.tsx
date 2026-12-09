'use client'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import FormControlLabel from '@mui/material/FormControlLabel'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { saveDeliverySettingsAction } from '@/server/alerts/actions'
import type { DeliverySettings } from '@/server/alerts/service'
import { SectionCard } from '@/ui/Cards'
import { NumberField } from '@/ui/NumberField'
import { alertsMessages } from './messages'
import { PushToggle } from './PushToggle'
import { Glyph } from '@/ui/Glyph'

/** ALERT-02 / 03 / 04: this device, the daily digest time, quiet hours + cap, channels per type. */
export function ChannelsTab({ settings }: { settings: DeliverySettings }) {
  const t = useT(alertsMessages)
  const c = t.channels
  const router = useRouter()
  const [groups, setGroups] = useState(settings.groups)
  const [digestTime, setDigestTime] = useState(settings.digestTime)
  const [quietOn, setQuietOn] = useState(!!settings.quietStart && !!settings.quietEnd)
  const [quietStart, setQuietStart] = useState(settings.quietStart ?? '22:00')
  const [quietEnd, setQuietEnd] = useState(settings.quietEnd ?? '07:00')
  const [maxPush, setMaxPush] = useState(String(settings.maxPushPerDay))
  const [busy, setBusy] = useState(false)

  const setGroup = (group: string, patch: { push?: boolean; email?: boolean }) =>
    setGroups((list) => list.map((g) => (g.group === group ? { ...g, ...patch } : g)))

  const save = async () => {
    setBusy(true)
    const res = await saveDeliverySettingsAction({
      groups,
      digestTime,
      quietStart: quietOn ? quietStart : null,
      quietEnd: quietOn ? quietEnd : null,
      maxPushPerDay: Math.max(0, Math.min(50, Math.round(Number(maxPush) || 0))),
    })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(c.saved)
    router.refresh()
  }

  const timeField = (label: string, value: string, onChange: (v: string) => void, testId: string, disabled = false) => (
    <TextField
      type="time"
      label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      fullWidth={false}
      sx={{ width: 150 }}
      slotProps={{ inputLabel: { shrink: true }, htmlInput: { step: 300, 'data-testid': testId } }}
    />
  )

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 820 }}>
      <SectionCard title={c.device.title}>
        <PushToggle configured={settings.pushConfigured} publicKey={settings.vapidPublicKey} devices={settings.devices} />
      </SectionCard>

      <SectionCard title={c.digest.title} subtitle={c.digest.hint}>
        <Stack spacing={1.5}>
          {timeField(c.digest.time, digestTime, setDigestTime, 'digest-time')}
          {!settings.emailConfigured && (
            <Alert severity="info" sx={{ py: 0.25 }}>
              {c.digest.emailOff}
            </Alert>
          )}
        </Stack>
      </SectionCard>

      <SectionCard title={c.quiet.title} subtitle={c.quiet.hint}>
        <Stack spacing={3}>
          <FormControlLabel
            control={<Switch checked={quietOn} onChange={(e) => setQuietOn(e.target.checked)} slotProps={{ input: { 'data-testid': 'quiet-toggle' } as object }} />}
            label={c.quiet.enable}
          />
          <Stack direction="row" spacing={2} sx={{ flexWrap: 'wrap', rowGap: 3 }}>
            {timeField(c.quiet.from, quietStart, setQuietStart, 'quiet-start', !quietOn)}
            {timeField(c.quiet.to, quietEnd, setQuietEnd, 'quiet-end', !quietOn)}
          </Stack>
          <NumberField
            label={c.quiet.max}
            value={maxPush}
            onValueChange={(v) => setMaxPush(v.replace(/\..*$/, ''))}
            unit={c.quiet.maxUnit}
            helperText={c.quiet.maxHint}
            fullWidth={false}
            sx={{ maxWidth: 320 }}
            slotProps={{ htmlInput: { 'data-testid': 'max-push' } }}
          />
        </Stack>
      </SectionCard>

      <SectionCard dense title={c.matrix.title} subtitle={c.matrix.hint}>
        <Box sx={{ pb: 1 }}>
          <Stack direction="row" sx={{ px: 2.5, py: 0.75, alignItems: 'center', color: 'text.secondary', fontSize: '0.75rem', fontWeight: 600 }}>
            <Box sx={{ flex: 1 }} />
            <Box sx={{ width: 58, textAlign: 'center', display: { xs: 'none', sm: 'block' } }}>{c.matrix.inApp}</Box>
            <Box sx={{ width: 64, textAlign: 'center' }}>{c.matrix.push}</Box>
            <Box sx={{ width: 64, textAlign: 'center' }}>{c.matrix.email}</Box>
          </Stack>
          {groups.map((g) => (
            <Stack key={g.group} direction="row" sx={{ px: 2.5, py: 1, alignItems: 'center', borderTop: '1px solid var(--pt-border)' }} data-testid={`channel-row-${g.group}`}>
              <Box sx={{ flex: 1, minWidth: 0, pr: 1 }}>
                <Typography sx={{ fontWeight: 600, fontSize: '0.9rem' }}>{c.group[g.group].label}</Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  {c.group[g.group].hint}
                </Typography>
              </Box>
              <Box sx={{ width: 58, textAlign: 'center', display: { xs: 'none', sm: 'block' } }}>
                <Typography variant="caption" color="text.secondary">
                  ✓ {c.matrix.always}
                </Typography>
              </Box>
              <Box sx={{ width: 64, textAlign: 'center' }}>
                <Switch
                  size="small"
                  checked={g.push}
                  onChange={(e) => setGroup(g.group, { push: e.target.checked })}
                  slotProps={{ input: { 'aria-label': `${c.group[g.group].label} · ${c.matrix.push}` } }}
                />
              </Box>
              <Box sx={{ width: 64, textAlign: 'center' }}>
                <Switch
                  size="small"
                  checked={g.email}
                  onChange={(e) => setGroup(g.group, { email: e.target.checked })}
                  slotProps={{ input: { 'aria-label': `${c.group[g.group].label} · ${c.matrix.email}` } }}
                />
              </Box>
            </Stack>
          ))}
        </Box>
      </SectionCard>

      <Box sx={{ position: 'sticky', bottom: { xs: 'calc(76px + env(safe-area-inset-bottom))', md: 16 }, zIndex: 2, display: 'flex', justifyContent: 'flex-end', pr: { xs: 9, md: 0 } }}>
        <Button variant="contained" size="large" onClick={save} loading={busy} data-testid="channels-save" sx={{ boxShadow: 'var(--pt-shadow)' }}>
          {c.save}
        </Button>
      </Box>
    </Stack>
  )
}

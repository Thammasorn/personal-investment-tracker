'use client'
import Box from '@mui/material/Box'
import FormControlLabel from '@mui/material/FormControlLabel'
import MenuItem from '@mui/material/MenuItem'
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

/** 'HH:mm' every 15 minutes — a 24-hour picker that looks the same in every browser. */
const TIMES = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`)

type Draft = {
  groups: DeliverySettings['groups']
  digestTime: string
  quietOn: boolean
  quietStart: string
  quietEnd: string
  maxPush: string
}

/**
 * ALERT-02 / 03 / 04: this device, the daily digest time, quiet hours + cap, channels per type.
 * Every control saves itself (toast), like the rule switches — no save button to forget.
 */
export function ChannelsTab({ settings }: { settings: DeliverySettings }) {
  const t = useT(alertsMessages)
  const c = t.channels
  const router = useRouter()
  const [draft, setDraft] = useState<Draft>({
    groups: settings.groups,
    digestTime: settings.digestTime,
    quietOn: !!settings.quietStart && !!settings.quietEnd,
    quietStart: settings.quietStart ?? '22:00',
    quietEnd: settings.quietEnd ?? '07:00',
    maxPush: String(settings.maxPushPerDay),
  })
  /** the last state the server accepted — failed saves roll back to it */
  const [saved, setSaved] = useState(draft)

  /** Applies a change and saves it right away; rolls back on failure. */
  const commit = async (patch: Partial<Draft>) => {
    const next = { ...draft, ...patch }
    setDraft(next)
    const res = await saveDeliverySettingsAction({
      groups: next.groups,
      digestTime: next.digestTime,
      quietStart: next.quietOn ? next.quietStart : null,
      quietEnd: next.quietOn ? next.quietEnd : null,
      maxPushPerDay: Math.max(0, Math.min(50, Math.round(Number(next.maxPush) || 0))),
    })
    if (!res.ok) {
      setDraft(saved)
      return void toast.error(res.error)
    }
    setSaved(next)
    toast.success(c.saved)
    router.refresh()
  }

  const setGroup = (group: string, patch: { push?: boolean; email?: boolean }) =>
    void commit({ groups: draft.groups.map((g) => (g.group === group ? { ...g, ...patch } : g)) })

  const timeField = (label: string, value: string, onChange: (v: string) => void, testId: string, disabled = false) => (
    <TextField
      select
      label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      fullWidth={false}
      sx={{ width: 150 }}
      slotProps={{ htmlInput: { 'data-testid': testId }, select: { MenuProps: { slotProps: { paper: { sx: { maxHeight: 320 } } } } } }}
    >
      {(TIMES.includes(value) ? TIMES : [...TIMES, value].sort()).map((v) => (
        <MenuItem key={v} value={v} className="tnum">
          {v} {c.timeUnit}
        </MenuItem>
      ))}
    </TextField>
  )

  const offNote = (text: string) => (
    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.3, fontWeight: 400 }}>
      {text}
    </Typography>
  )

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 820 }}>
      <SectionCard title={c.device.title}>
        <PushToggle configured={settings.pushConfigured} publicKey={settings.vapidPublicKey} devices={settings.devices} />
      </SectionCard>

      <SectionCard title={c.digest.title} subtitle={c.digest.hint}>
        <Stack spacing={1.5}>
          {timeField(c.digest.time, draft.digestTime, (v) => void commit({ digestTime: v }), 'digest-time')}
          {!settings.emailConfigured && (
            <Typography variant="body2" color="text.secondary">
              {c.digest.emailOff}
            </Typography>
          )}
        </Stack>
      </SectionCard>

      <SectionCard title={c.quiet.title} subtitle={c.quiet.hint}>
        <Stack spacing={3}>
          <FormControlLabel
            control={
              <Switch
                checked={draft.quietOn}
                onChange={(e) => void commit({ quietOn: e.target.checked })}
                slotProps={{ input: { 'data-testid': 'quiet-toggle' } as object }}
              />
            }
            label={c.quiet.enable}
          />
          <Stack direction="row" spacing={2} sx={{ flexWrap: 'wrap', rowGap: 3 }}>
            {timeField(c.quiet.from, draft.quietStart, (v) => void commit({ quietStart: v }), 'quiet-start', !draft.quietOn)}
            {timeField(c.quiet.to, draft.quietEnd, (v) => void commit({ quietEnd: v }), 'quiet-end', !draft.quietOn)}
          </Stack>
          <NumberField
            label={c.quiet.max}
            value={draft.maxPush}
            onValueChange={(v) => setDraft((d) => ({ ...d, maxPush: v.replace(/\..*$/, '') }))}
            onBlur={() => {
              if (draft.maxPush !== saved.maxPush) void commit({})
            }}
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
          <Stack direction="row" sx={{ px: 2.5, py: 0.75, alignItems: 'flex-end', color: 'text.secondary', fontSize: '0.75rem', fontWeight: 600 }}>
            <Box sx={{ flex: 1 }} />
            <Box sx={{ width: 58, textAlign: 'center', display: { xs: 'none', sm: 'block' } }}>{c.matrix.inApp}</Box>
            <Box sx={{ width: 76, textAlign: 'center' }}>
              {c.matrix.push}
              {!settings.pushConfigured && offNote(c.matrix.pushOff)}
            </Box>
            <Box sx={{ width: 76, textAlign: 'center' }}>
              {c.matrix.email}
              {!settings.emailConfigured && offNote(c.matrix.emailOff)}
            </Box>
          </Stack>
          {draft.groups.map((g) => (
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
              <Box sx={{ width: 76, textAlign: 'center' }}>
                <Switch
                  size="small"
                  checked={settings.pushConfigured && g.push}
                  disabled={!settings.pushConfigured}
                  onChange={(e) => setGroup(g.group, { push: e.target.checked })}
                  slotProps={{ input: { 'aria-label': `${c.group[g.group].label} · ${c.matrix.push}` } }}
                />
              </Box>
              <Box sx={{ width: 76, textAlign: 'center' }}>
                <Switch
                  size="small"
                  checked={settings.emailConfigured && g.email}
                  disabled={!settings.emailConfigured}
                  onChange={(e) => setGroup(g.group, { email: e.target.checked })}
                  slotProps={{ input: { 'aria-label': `${c.group[g.group].label} · ${c.matrix.email}` } }}
                />
              </Box>
            </Stack>
          ))}
        </Box>
      </SectionCard>
    </Stack>
  )
}

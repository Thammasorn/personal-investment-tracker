'use client'
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined'
import CheckOutlinedIcon from '@mui/icons-material/CheckOutlined'
import ComputerOutlinedIcon from '@mui/icons-material/ComputerOutlined'
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined'
import PhoneIphoneOutlinedIcon from '@mui/icons-material/PhoneIphoneOutlined'
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import FormControlLabel from '@mui/material/FormControlLabel'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useLocale, useT } from '@/i18n/client'
import { formatDateTime } from '@/lib/format'
import { routes } from '@/lib/routes'
import { changePasswordAction, revokeOtherSessionsAction, revokeSessionAction, signOutEverywhereAction } from '@/server/settings/actions'
import type { PastelName } from '@/theme/tokens'
import { PastelChip, PastelIcon, SectionCard, useConfirm } from '@/ui'
import { settingsMessages } from './messages'
import { clearOfflineCache } from './swClient'

export type SessionItem = { id: string; current: boolean; userAgent: string | null; ipAddress: string | null; createdAt: string; lastActiveAt: string; expiresAt: string }

const MIN_PASSWORD = 8
/** rows shown before the rest is summarised in one line */
const MAX_SESSIONS_SHOWN = 5

/** "Safari · iPhone" from a user-agent string — enough to recognise your own devices. */
export function describeDevice(ua: string | null): { label: string | null; mobile: boolean } {
  if (!ua) return { label: null, mobile: false }
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'Mac'
          : /Windows/.test(ua)
            ? 'Windows'
            : /Linux/.test(ua)
              ? 'Linux'
              : null
  const browser = /Edg(e|A|iOS)?\//.test(ua)
    ? 'Edge'
    : /CriOS|Chrome\//.test(ua)
      ? 'Chrome'
      : /FxiOS|Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : null
  const label = [browser, os].filter(Boolean).join(' · ') || null
  return { label, mobile: /iPhone|iPad|Android|Mobile/.test(ua) }
}

function BulletList({ items, icon, tone }: { items: string[]; icon: ReactNode; tone: PastelName }) {
  return (
    <Stack component="ul" spacing={1.25} sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {items.map((item) => (
        <Stack key={item} component="li" direction="row" spacing={1.25} sx={{ alignItems: 'flex-start' }}>
          <PastelIcon tone={tone} size={22} sx={{ mt: '1px' }}>
            {icon}
          </PastelIcon>
          <Typography variant="body2">{item}</Typography>
        </Stack>
      ))}
    </Stack>
  )
}

function ChangePasswordCard() {
  const t = useT(settingsMessages)
  const s = t.security
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [revokeOthers, setRevokeOthers] = useState(true)
  const [busy, setBusy] = useState(false)
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({})
  const [touched, setTouched] = useState(false)

  const nextError = next.length > 0 && next.length < MIN_PASSWORD ? s.tooShort : next.length > 0 && next === current ? s.samePassword : null
  const againError = again.length > 0 && again !== next ? s.mismatch : null
  const ready = current.length > 0 && next.length >= MIN_PASSWORD && again === next && next !== current

  async function submit() {
    setTouched(true)
    if (!ready) return
    setBusy(true)
    setServerErrors({})
    const res = await changePasswordAction({ currentPassword: current, newPassword: next, revokeOtherSessions: revokeOthers })
    setBusy(false)
    if (!res.ok) {
      setServerErrors(res.fieldErrors ?? {})
      toast.error(res.error)
      return
    }
    setCurrent('')
    setNext('')
    setAgain('')
    setTouched(false)
    toast.success(s.passwordChanged)
  }

  return (
    <SectionCard title={s.passwordTitle} subtitle={s.passwordSubtitle}>
      <Stack
        spacing={3}
        component="form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        sx={{ maxWidth: 440 }}
      >
        <TextField
          label={s.currentPassword}
          type="password"
          size="medium"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          autoComplete="current-password"
          error={!!serverErrors.currentPassword || (touched && current.length === 0)}
          helperText={serverErrors.currentPassword}
          slotProps={{ htmlInput: { 'data-testid': 'password-current', maxLength: 128 } }}
        />
        <TextField
          label={s.newPassword}
          type="password"
          size="medium"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          autoComplete="new-password"
          error={!!nextError || !!serverErrors.newPassword}
          helperText={nextError ?? serverErrors.newPassword ?? s.newPasswordHelper}
          slotProps={{ htmlInput: { 'data-testid': 'password-new', maxLength: 128 } }}
        />
        <TextField
          label={s.confirmPassword}
          type="password"
          size="medium"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
          autoComplete="new-password"
          error={!!againError}
          helperText={againError ?? undefined}
          slotProps={{ htmlInput: { 'data-testid': 'password-confirm', maxLength: 128 } }}
        />
        <FormControlLabel
          control={<Checkbox checked={revokeOthers} onChange={(e) => setRevokeOthers(e.target.checked)} size="small" />}
          label={<Typography variant="body2">{s.revokeOthers}</Typography>}
        />
        <Box>
          <Button type="submit" variant="contained" loading={busy} disabled={!ready} data-testid="password-submit">
            {s.changePassword}
          </Button>
        </Box>
      </Stack>
    </SectionCard>
  )
}

function SessionRow({ session, onRevoke, busy }: { session: SessionItem; onRevoke: () => void; busy: boolean }) {
  const t = useT(settingsMessages)
  const s = t.security
  const locale = useLocale()
  const device = describeDevice(session.userAgent)
  const meta = [s.lastActive(formatDateTime(session.lastActiveAt, locale)), session.ipAddress ? `IP ${session.ipAddress}` : null].filter(Boolean).join(' · ')
  return (
    <Stack component="li" direction="row" spacing={1.5} sx={{ alignItems: 'center', px: 2.5, py: 1.25, borderTop: '1px solid var(--pt-border)' }} data-testid="session-row">
      <PastelIcon tone={session.current ? 'mint' : 'grey'} size={36}>
        {device.mobile ? <PhoneIphoneOutlinedIcon /> : <ComputerOutlinedIcon />}
      </PastelIcon>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 500 }} noWrap>
          {device.label ?? s.unknownDevice}
        </Typography>
        <Typography variant="caption" color="text.secondary" component="div" className="tnum" sx={{ overflowWrap: 'anywhere' }}>
          {meta}
        </Typography>
      </Box>
      {session.current ? (
        <PastelChip tone="mint">{s.thisDevice}</PastelChip>
      ) : (
        <Button size="small" color="inherit" onClick={onRevoke} disabled={busy} sx={{ flexShrink: 0 }} data-testid="session-revoke">
          {s.signOut}
        </Button>
      )}
    </Stack>
  )
}

function SessionsCard({ sessions: initial }: { sessions: SessionItem[] }) {
  const t = useT(settingsMessages)
  const s = t.security
  const confirm = useConfirm()
  const [sessions, setSessions] = useState(initial)
  const [shown, setShown] = useState(MAX_SESSIONS_SHOWN)
  const [busy, setBusy] = useState<string | null>(null)
  const others = sessions.filter((x) => !x.current).length

  async function revoke(id: string) {
    setBusy(id)
    const res = await revokeSessionAction({ id })
    setBusy(null)
    if (!res.ok) return void toast.error(res.error)
    setSessions((list) => list.filter((x) => x.id !== id))
    toast.success(s.signedOut)
  }

  async function signOutOthers() {
    const ok = await confirm({ title: s.signOutOthersConfirmTitle, message: s.signOutOthersConfirmBody, confirmLabel: s.signOutOthers, cancelLabel: t.cancel })
    if (!ok) return
    setBusy('others')
    const res = await revokeOtherSessionsAction()
    setBusy(null)
    if (!res.ok) return void toast.error(res.error)
    setSessions((list) => list.filter((x) => x.current))
    toast.success(s.signedOutOthers)
  }

  async function signOutAll() {
    const ok = await confirm({ title: s.signOutAllConfirmTitle, message: s.signOutAllConfirmBody, confirmLabel: s.signOutAll, cancelLabel: t.cancel, destructive: true })
    if (!ok) return
    setBusy('all')
    const res = await signOutEverywhereAction()
    if (!res.ok) {
      setBusy(null)
      toast.error(res.error)
      return
    }
    await clearOfflineCache()
    toast.success(s.signedOutAll)
    window.location.assign(routes.login())
  }

  return (
    <SectionCard title={s.sessionsTitle} subtitle={s.sessionsSubtitle} dense>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }} data-testid="session-list">
        {sessions.slice(0, shown).map((session) => (
          <SessionRow key={session.id} session={session} busy={busy !== null} onRevoke={() => void revoke(session.id)} />
        ))}
      </Box>
      {sessions.length > MAX_SESSIONS_SHOWN && (
        <Stack direction="row" spacing={1} sx={{ px: 2, py: 1, borderTop: '1px solid var(--pt-border)' }} data-testid="session-more">
          {shown < sessions.length && (
            <Button size="small" onClick={() => setShown((n) => (n === MAX_SESSIONS_SHOWN ? Math.min(sessions.length, 50) : n + 50))}>
              {shown === MAX_SESSIONS_SHOWN ? s.showAll(sessions.length) : s.showMore}
            </Button>
          )}
          {shown > MAX_SESSIONS_SHOWN && (
            <Button size="small" color="inherit" onClick={() => setShown(MAX_SESSIONS_SHOWN)}>
              {s.showLess}
            </Button>
          )}
        </Stack>
      )}
      <Stack spacing={1.5} sx={{ p: 2.5, borderTop: '1px solid var(--pt-border)' }}>
        <Typography variant="caption" color="text.secondary">
          {s.sessionInfo}
        </Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
          <Button variant="outlined" startIcon={<LogoutOutlinedIcon />} onClick={() => void signOutOthers()} loading={busy === 'others'} disabled={others === 0 || (busy !== null && busy !== 'others')} data-testid="signout-others">
            {s.signOutOthers}
          </Button>
          <Button color="error" onClick={() => void signOutAll()} loading={busy === 'all'} disabled={busy !== null && busy !== 'all'} data-testid="signout-all">
            {s.signOutAll}
          </Button>
        </Stack>
      </Stack>
    </SectionCard>
  )
}

/** /settings/security — D-17 (password, sessions) and SET-02 (what is never stored). */
export function SecurityPanel({ sessions }: { sessions: SessionItem[] }) {
  const t = useT(settingsMessages)
  const s = t.security
  return (
    <Grid container spacing={2}>
      <Grid size={{ xs: 12, lg: 6 }}>
        <Stack spacing={2}>
          <ChangePasswordCard />
          <SessionsCard sessions={sessions} />
        </Stack>
      </Grid>
      <Grid size={{ xs: 12, lg: 6 }}>
        <Stack spacing={2}>
          <SectionCard title={s.neverTitle} subtitle={s.neverSubtitle}>
            <BulletList items={s.neverItems} icon={<BlockOutlinedIcon />} tone="coral" />
          </SectionCard>
          <SectionCard title={s.keptTitle}>
            <BulletList items={s.keptItems} icon={<CheckOutlinedIcon />} tone="mint" />
          </SectionCard>
          <SectionCard title={s.lockTitle}>
            <BulletList items={s.lockItems} icon={<ShieldOutlinedIcon />} tone="accent" />
          </SectionCard>
        </Stack>
      </Grid>
    </Grid>
  )
}

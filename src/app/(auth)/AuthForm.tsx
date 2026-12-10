'use client'
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined'
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import InputAdornment from '@mui/material/InputAdornment'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { authErrorText } from './authErrors'
import { authMessages } from './messages'

const MIN_PASSWORD = 8

/** Email + password form for both sign-in and first-run owner setup (ACC-01, D-03). */
export function AuthForm({ mode }: { mode: 'login' | 'setup' }) {
  const router = useRouter()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const m = useT(authMessages)
  const t = m[mode]
  const setup = mode === 'setup'
  const mismatch = setup && again.length > 0 && again !== password

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (setup && password.length < MIN_PASSWORD) return setError(m.passwordTooShort)
    if (setup && again !== password) return setError(m.mismatch)
    setBusy(true)
    try {
      const res = await fetch(mode === 'login' ? '/api/auth/sign-in/email' : '/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(mode === 'login' ? { email, password } : { name: name || email.split('@')[0], email, password }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { code?: string }
        setError(authErrorText(m, mode, res.status, body.code))
        return
      }
      router.replace(routes.home())
      router.refresh()
    } catch {
      setError(m.offline)
    } finally {
      setBusy(false)
    }
  }

  const eye = (
    <InputAdornment position="end">
      <IconButton aria-label={show ? m.hidePassword : m.showPassword} onClick={() => setShow((v) => !v)} edge="end" data-testid="password-toggle">
        {show ? <VisibilityOffOutlinedIcon /> : <VisibilityOutlinedIcon />}
      </IconButton>
    </InputAdornment>
  )

  return (
    <Paper sx={{ p: { xs: 3, sm: 4 }, width: '100%', maxWidth: 420 }}>
      <Stack spacing={2.5} component="form" onSubmit={submit} noValidate>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <Box
            sx={{
              width: 44,
              height: 44,
              borderRadius: '50%',
              display: 'grid',
              placeItems: 'center',
              fontWeight: 700,
              fontSize: 22,
              color: 'var(--pt-accent-fg)',
              bgcolor: 'var(--pt-accent)',
              flexShrink: 0,
            }}
          >
            P
          </Box>
          <Box>
            <Typography variant="h4" component="h1">
              {t.title}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t.sub}
            </Typography>
          </Box>
        </Stack>
        {error && (
          <Alert severity="error" data-testid="auth-error">
            {error}
          </Alert>
        )}
        {setup && <TextField label={m.name} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" size="medium" />}
        <TextField
          label={m.email}
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          size="medium"
          autoFocus
        />
        <TextField
          label={m.password}
          type={show ? 'text' : 'password'}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          helperText={setup ? m.passwordHint : undefined}
          size="medium"
          slotProps={{ input: { endAdornment: eye }, htmlInput: { maxLength: 128 } }}
        />
        {setup && (
          <TextField
            label={m.confirmPassword}
            type={show ? 'text' : 'password'}
            required
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            autoComplete="new-password"
            error={mismatch}
            helperText={mismatch ? m.mismatch : undefined}
            size="medium"
            slotProps={{ htmlInput: { maxLength: 128, 'data-testid': 'password-confirm' } }}
          />
        )}
        <Button type="submit" variant="contained" size="large" loading={busy}>
          {t.submit}
        </Button>
        <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center' }}>
          {setup ? m.recoverSetup : m.recoverLogin}
        </Typography>
      </Stack>
    </Paper>
  )
}

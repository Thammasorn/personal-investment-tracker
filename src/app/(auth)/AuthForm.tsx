'use client'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { authMessages } from './messages'

/** Email + password form for both sign-in and first-run owner setup (ACC-01, D-03). */
export function AuthForm({ mode }: { mode: 'login' | 'setup' }) {
  const router = useRouter()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const m = useT(authMessages)
  const t = m[mode]

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const res = await fetch(mode === 'login' ? '/api/auth/sign-in/email' : '/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(mode === 'login' ? { email, password } : { name: name || email.split('@')[0], email, password }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string }
        setError(
          mode === 'login'
            ? m.wrongLogin
            : body.code === 'PASSWORD_TOO_SHORT'
              ? m.passwordTooShort
              : (body.message ?? m.setupFailed),
        )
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

  return (
    <Paper variant="outlined" sx={{ p: { xs: 3, sm: 4 }, width: '100%', maxWidth: 420, boxShadow: 'var(--pt-shadow)' }}>
      <Stack spacing={2.5} component="form" onSubmit={submit}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <Box
            sx={{
              width: 44,
              height: 44,
              borderRadius: '14px',
              display: 'grid',
              placeItems: 'center',
              fontWeight: 700,
              fontSize: 22,
              color: '#fff',
              background: 'linear-gradient(135deg, #8E9BF0 0%, #C3A6F0 55%, #F2A0BF 100%)',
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
        {error && <Alert severity="error">{error}</Alert>}
        {mode === 'setup' && (
          <TextField label={m.name} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" size="medium" />
        )}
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
          type="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          helperText={mode === 'setup' ? m.passwordHint : undefined}
          size="medium"
        />
        <Button type="submit" variant="contained" size="large" loading={busy}>
          {t.submit}
        </Button>
      </Stack>
    </Paper>
  )
}

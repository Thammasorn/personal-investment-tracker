'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import CheckOutlinedIcon from '@mui/icons-material/CheckOutlined'
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined'
import ExpandLessOutlinedIcon from '@mui/icons-material/ExpandLessOutlined'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import Collapse from '@mui/material/Collapse'
import Divider from '@mui/material/Divider'
import FormControlLabel from '@mui/material/FormControlLabel'
import FormGroup from '@mui/material/FormGroup'
import FormLabel from '@mui/material/FormLabel'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { API_SCOPES, type ApiScope } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDateTime, formatNumber } from '@/lib/format'
import { routes } from '@/lib/routes'
import { createTokenAction, revokeTokenAction } from '@/server/ai/actions'
import type { AuditView, TokenView } from '@/server/ai/tokens'
import { EmptyState, FormDialog, LinkButton, PageHeader, PastelChip, PastelIcon, SectionCard, useConfirm } from '@/ui'
import { settingsMessages } from '@/modules/settings/messages'
import { aiHubMessages, type AiHubMessages } from './hub-messages'
import { aiMessages } from './messages'
import { mcpCommand } from './prompts'

const EXPIRY = [30, 90, 180, 365, 0] as const

/** AI-16: the app's own URL (client only — empty during SSR, so the command never hydrates differently). */
const useOrigin = () =>
  useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => '',
  )

function CopyBlock({ text, label, testId }: { text: string; label: string; testId?: string }) {
  const t = useT(aiMessages)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(t.copied)
    } catch {
      toast.error('Clipboard unavailable')
    }
  }
  return (
    <Stack spacing={1}>
      <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: 'action.hover', fontFamily: 'monospace', fontSize: '0.8rem', wordBreak: 'break-all' }} data-testid={testId}>
        {text}
      </Box>
      <Button variant="outlined" size="small" onClick={copy} startIcon={<ContentCopyOutlinedIcon />} sx={{ alignSelf: 'flex-start' }}>
        {label}
      </Button>
    </Stack>
  )
}

/**
 * AI-16 (proposed): the three steps to connect Claude Code to the MCP endpoint. With a freshly created `token` the
 * command carries it and step 1 says whether its scopes cover every tool; without one it is the generic guide.
 */
function McpSteps({ token, scopes }: { token?: string; scopes?: ApiScope[] }) {
  const t = useT(aiMessages)
  const th = useT(aiHubMessages)
  const origin = useOrigin()
  // the address Claude Code must use can differ from the one in this browser (other machine, tunnel)
  const [url, setUrl] = useState<string | null>(null)
  const appUrl = url ?? origin
  const missing = scopes ? API_SCOPES.filter((s) => !scopes.includes(s)) : []
  const step1 = !token ? t.mcpStep1 : missing.length ? t.mcpStep1Missing(missing.join(', ')) : t.mcpStep1Done
  const steps = [step1, token ? t.mcpStep2Ready : t.mcpStep2, t.mcpStep3]
  return (
    <Stack spacing={2}>
      {steps.map((step, i) => (
        <Stack key={i} direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <PastelIcon tone={i === 0 && token ? (missing.length ? 'butter' : 'mint') : 'lavender'} size={28}>
            {i === 0 && token && !missing.length ? <CheckOutlinedIcon sx={{ fontSize: 16 }} /> : <span className="tnum">{i + 1}</span>}
          </PastelIcon>
          <Box sx={{ minWidth: 0, flex: 1, pt: 0.25 }}>
            <Typography variant="body2">{step}</Typography>
            {i === 1 && (
              <Stack spacing={1.5} sx={{ mt: 1.5 }}>
                <TextField size="small" fullWidth label={th.guide.appUrl} value={appUrl} onChange={(e) => setUrl(e.target.value)} helperText={th.guide.appUrlHelp.mcp} slotProps={{ htmlInput: { spellCheck: false } }} />
                <CopyBlock text={mcpCommand(appUrl, token ?? 'ptk_…')} label={t.copyCommand} testId={token ? 'mcp-command-token' : 'mcp-command'} />
              </Stack>
            )}
            {i === 2 && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                {t.mcpExample}
              </Typography>
            )}
          </Box>
        </Stack>
      ))}
    </Stack>
  )
}

function McpCard() {
  const t = useT(aiMessages)
  return (
    <SectionCard title={t.mcpTitle} subtitle={t.mcpSubtitle}>
      <Stack spacing={2}>
        <McpSteps />
        <Alert severity="info" icon={false}>
          {t.mcpNote}
        </Alert>
      </Stack>
    </SectionCard>
  )
}
const STATUS_TONE = { ACTIVE: 'mint', EXPIRED: 'butter', REVOKED: 'grey' } as const

/** NFR-04 in plain words: what Claude did and whether it worked (the raw call stays underneath). */
function auditResult(t: AiHubMessages, status: number): string {
  if (status < 300) return t.audit.ok
  if (status === 401) return t.audit.badToken
  if (status === 403) return t.audit.forbidden
  if (status === 400 || status === 422) return t.audit.invalid
  if (status === 429) return t.audit.rateLimited
  return status >= 500 ? t.audit.serverError : t.audit.failed
}
function auditWhat(t: AiHubMessages, a: Pick<AuditView, 'method' | 'path'>): string {
  const p = a.path
  if (p.startsWith('/api/ai/snapshot')) return t.audit.what.snapshot
  if (p.startsWith('/api/ai/reports')) return a.method === 'POST' ? t.audit.what.report : t.audit.what.reports
  if (p.startsWith('/api/ai/research-queue')) return t.audit.what.queue
  if (p.startsWith('/api/ai/prompt')) return t.audit.what.prompt
  if (p.startsWith('/api/ai/runs')) return t.audit.what.runs
  if (p.startsWith('/api/ai/notes')) return t.audit.what.notes
  if (p.includes('mcp')) return t.audit.what.mcp
  return t.audit.what.other
}

function CreateDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (fresh: FreshToken) => void }) {
  const t = useT(aiMessages)
  const [name, setName] = useState('Claude')
  // all four by default: the MCP connection (AI-16) needs every scope for its full tool set
  const [scopes, setScopes] = useState<ApiScope[]>([...API_SCOPES])
  const [expiry, setExpiry] = useState<number>(365)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async () => {
    setBusy(true)
    setError(null)
    const res = await createTokenAction({ name, scopes, expiresInDays: expiry || null })
    setBusy(false)
    if (!res.ok) return setError(res.error)
    onCreated({ token: res.data.token, scopes: res.data.view.scopes })
  }
  return (
    <FormDialog open={open} onClose={onClose} title={t.newToken} onSubmit={submit} submitLabel={t.create} cancelLabel={t.cancel} busy={busy} disabled={!name.trim() || scopes.length === 0}>
      <Stack spacing={3}>
        {error && <Alert severity="error">{error}</Alert>}
        <TextField label={t.tokenName} value={name} onChange={(e) => setName(e.target.value)} placeholder={t.tokenNameHint} fullWidth autoFocus slotProps={{ htmlInput: { maxLength: 60 } }} />
        <Box>
          <FormLabel component="legend" sx={{ mb: 0.5, fontSize: '0.85rem' }}>
            {t.scopes}
          </FormLabel>
          <FormGroup>
            {API_SCOPES.map((s) => (
              <FormControlLabel
                key={s}
                control={<Checkbox checked={scopes.includes(s)} onChange={(e) => setScopes(e.target.checked ? [...scopes, s] : scopes.filter((x) => x !== s))} />}
                label={
                  <Box>
                    <Typography variant="body2" sx={{ fontFamily: 'monospace', fontWeight: 600 }}>
                      {s}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {t.scopeHelp[s]}
                    </Typography>
                  </Box>
                }
                sx={{ alignItems: 'flex-start', '& .MuiCheckbox-root': { pt: 0.5 }, mb: 0.5 }}
              />
            ))}
          </FormGroup>
        </Box>
        <TextField select label={t.expiry} value={expiry} onChange={(e) => setExpiry(Number(e.target.value))} fullWidth>
          {EXPIRY.map((d) => (
            <MenuItem key={d} value={d}>
              {d ? t.expiryDays(d) : t.expiryNever}
            </MenuItem>
          ))}
        </TextField>
      </Stack>
    </FormDialog>
  )
}

type FreshToken = { token: string; scopes: ApiScope[] }

function ShowOnce({ fresh, onClose }: { fresh: FreshToken | null; onClose: () => void }) {
  const t = useT(aiMessages)
  const th = useT(aiHubMessages)
  const token = fresh?.token ?? null
  const [copied, setCopied] = useState(false)
  const [ack, setAck] = useState(false)
  // the token can never be shown again: closing needs a copy or an explicit "I have it"
  const safe = copied || ack
  const close = () => {
    if (!safe) return void toast.warning(th.tokenDialog.copyFirst)
    setCopied(false)
    setAck(false)
    onClose()
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(token ?? '')
      setCopied(true)
      toast.success(t.copied)
    } catch {
      toast.error('Clipboard unavailable')
    }
  }
  return (
    <FormDialog open={!!token} onClose={close} title={t.createdTitle} onSubmit={close} submitLabel={t.done} cancelLabel={t.close} disabled={!safe}>
      <Stack spacing={2}>
        <Alert severity="warning">{t.createdBody}</Alert>
        <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: 'action.hover', fontFamily: 'monospace', fontSize: '0.85rem', wordBreak: 'break-all' }} data-testid="new-token">
          {token}
        </Box>
        <Button variant="contained" onClick={copy} startIcon={copied ? <CheckOutlinedIcon /> : <ContentCopyOutlinedIcon />}>
          {copied ? t.copied : t.copy}
        </Button>
        <FormControlLabel control={<Checkbox checked={ack} onChange={(e) => setAck(e.target.checked)} />} label={th.tokenDialog.ack} />
        <Divider />
        <Box>
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            {t.mcpConnectTitle}
          </Typography>
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 1.5 }}>
            {t.mcpSubtitle}
          </Typography>
          {fresh && <McpSteps token={fresh.token} scopes={fresh.scopes} />}
        </Box>
        <Typography variant="caption" color="text.secondary">
          {th.tokenDialog.otherWays}
        </Typography>
      </Stack>
    </FormDialog>
  )
}

const AUDIT_PAGE = 10

/**
 * SET-01 page body: live tokens (revoked ones folded away), the MCP guide, and a one-line call
 * summary with the raw call history behind "ดูประวัติ" (NFR-04). `auditTotal` = all calls ever.
 */
export function TokensPanel({ tokens, audit, auditTotal = audit.length }: { tokens: TokenView[]; audit: AuditView[]; auditTotal?: number }) {
  const t = useT(aiMessages)
  const th = useT(aiHubMessages)
  const locale = useLocale()
  const router = useRouter()
  const confirm = useConfirm()
  const [creating, setCreating] = useState(false)
  const [fresh, setFresh] = useState<FreshToken | null>(null)
  const ts = useT(settingsMessages)
  const [showRevoked, setShowRevoked] = useState(false)
  const [showAudit, setShowAudit] = useState(false)
  const [auditPage, setAuditPage] = useState(0)

  const revoke = async (tok: TokenView) => {
    if (!(await confirm({ title: t.revokeConfirm(tok.name), destructive: true, confirmLabel: t.revoke }))) return
    const res = await revokeTokenAction({ id: tok.id })
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.revoked)
    router.refresh()
  }

  const live = tokens.filter((tok) => tok.status !== 'REVOKED')
  const revokedList = tokens.filter((tok) => tok.status === 'REVOKED')
  const tokenRow = (tok: TokenView) => (
    <Stack key={tok.id} direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ px: 2.5, py: 1.75, alignItems: { sm: 'center' }, opacity: tok.status === 'ACTIVE' ? 1 : 0.65 }} data-testid="token-row">
      <Stack direction="row" spacing={1.5} sx={{ flex: 1, minWidth: 0, alignItems: 'flex-start' }}>
        <PastelIcon tone="lilac" size={36}>
          <KeyOutlinedIcon />
        </PastelIcon>
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              {tok.name}
            </Typography>
            <Typography variant="caption" sx={{ fontFamily: 'monospace', color: 'text.secondary' }}>
              {tok.prefix}…
            </Typography>
            <PastelChip tone={STATUS_TONE[tok.status]}>{t.tokenStatus[tok.status]}</PastelChip>
          </Stack>
          <Stack direction="row" sx={{ mt: 0.5, flexWrap: 'wrap', gap: 0.5 }}>
            {tok.scopes.map((s) => (
              <PastelChip key={s} tone="accent" sx={{ fontFamily: 'monospace' }}>
                {s}
              </PastelChip>
            ))}
          </Stack>
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
            {t.lastUsed}: {tok.lastUsedAt ? formatDateTime(tok.lastUsedAt, locale) : t.never} · {t.expires}: {tok.expiresAt ? formatDateTime(tok.expiresAt, locale) : t.expiryNever} · {t.created}: {formatDateTime(tok.createdAt, locale)}
          </Typography>
        </Box>
      </Stack>
      {tok.status !== 'REVOKED' && (
        <Button color="error" variant="text" size="small" onClick={() => void revoke(tok)} sx={{ alignSelf: { xs: 'flex-end', sm: 'center' } }}>
          {t.revoke}
        </Button>
      )}
    </Stack>
  )

  const newButton = (
    <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={() => setCreating(true)}>
      {t.newToken}
    </Button>
  )

  return (
    <>
      <PageHeader title={ts.sections.tokens.title} subtitle={ts.tokens.subtitle} actions={tokens.length ? newButton : undefined} />
      <Stack spacing={2}>
        <SectionCard dense={tokens.length > 0}>
          {tokens.length === 0 ? (
            <EmptyState icon="🔑" title={t.noTokens} description={t.noTokensBody} action={newButton} />
          ) : (
            <Stack divider={<Divider />}>
              {live.map(tokenRow)}
              {revokedList.length > 0 && (
                <Box>
                  <Button size="small" color="inherit" onClick={() => setShowRevoked((v) => !v)} endIcon={showRevoked ? <ExpandLessOutlinedIcon /> : <ExpandMoreOutlinedIcon />} sx={{ mx: 1.5, my: 1 }} data-testid="tokens-revoked-toggle">
                    {ts.tokens.revokedFold(revokedList.length)}
                  </Button>
                  <Collapse in={showRevoked} unmountOnExit>
                    <Stack divider={<Divider />} sx={{ borderTop: '1px solid var(--pt-border)' }}>
                      {revokedList.map(tokenRow)}
                    </Stack>
                  </Collapse>
                </Box>
              )}
            </Stack>
          )}
        </SectionCard>

        <McpCard />

        <SectionCard title={t.auditTitle} subtitle={t.auditHint} dense>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ px: 2.5, pb: 2, alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
            <Typography variant="body2" className="tnum" data-testid="audit-summary">
              {audit.length === 0 ? ts.tokens.auditNone : ts.tokens.auditSummary(formatDateTime(audit[0]!.createdAt, locale), auditTotal)}
            </Typography>
            {audit.length > 0 && (
              <Button size="small" onClick={() => setShowAudit((v) => !v)} endIcon={showAudit ? <ExpandLessOutlinedIcon /> : <ExpandMoreOutlinedIcon />} sx={{ alignSelf: { xs: 'flex-start', sm: 'center' } }} data-testid="audit-toggle">
                {showAudit ? ts.tokens.auditHide : ts.tokens.auditShow}
              </Button>
            )}
          </Stack>
          <Collapse in={showAudit} unmountOnExit>
            <Stack divider={<Divider />} sx={{ borderTop: '1px solid var(--pt-border)' }}>
              {audit.slice(auditPage * AUDIT_PAGE, (auditPage + 1) * AUDIT_PAGE).map((a) => (
                <Stack key={a.id} direction="row" spacing={1.5} sx={{ px: 2.5, py: 1, alignItems: 'center' }}>
                    <PastelChip tone={a.status < 300 ? 'mint' : a.status < 500 ? 'butter' : 'coral'} sx={{ flexShrink: 0 }}>
                      {auditResult(th, a.status)}
                    </PastelChip>
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {auditWhat(th, a)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" component="div" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {formatDateTime(a.createdAt, locale)} · {a.tokenName ?? '—'}
                        {a.message ? ` · ${a.message}` : ''}
                      </Typography>
                      <Typography variant="caption" color="text.disabled" component="div" sx={{ fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {a.method} {a.path} · {a.status} · {t.bytes(formatNumber(a.payloadBytes, 0))}
                      </Typography>
                    </Box>
                  </Stack>
              ))}
            </Stack>
            {audit.length > AUDIT_PAGE && (
              <Stack direction="row" spacing={1} sx={{ px: 2, py: 1, alignItems: 'center', justifyContent: 'flex-end', borderTop: '1px solid var(--pt-border)' }}>
                <Typography variant="caption" color="text.secondary" className="tnum" sx={{ mr: 'auto', pl: 0.5 }}>
                  {ts.tokens.page(auditPage * AUDIT_PAGE + 1, Math.min(audit.length, (auditPage + 1) * AUDIT_PAGE), audit.length)}
                </Typography>
                <Button size="small" color="inherit" disabled={auditPage === 0} onClick={() => setAuditPage((p) => p - 1)}>
                  {ts.tokens.prev}
                </Button>
                <Button size="small" color="inherit" disabled={(auditPage + 1) * AUDIT_PAGE >= audit.length} onClick={() => setAuditPage((p) => p + 1)}>
                  {ts.tokens.next}
                </Button>
              </Stack>
            )}
          </Collapse>
        </SectionCard>
      </Stack>

      {creating && (
        <CreateDialog
          open
          onClose={() => setCreating(false)}
          onCreated={(tok) => {
            setCreating(false)
            setFresh(tok)
            router.refresh()
          }}
        />
      )}
      <ShowOnce fresh={fresh} onClose={() => setFresh(null)} />
    </>
  )
}

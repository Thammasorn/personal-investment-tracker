'use client'
import DataObjectOutlinedIcon from '@mui/icons-material/DataObjectOutlined'
import DeleteForeverOutlinedIcon from '@mui/icons-material/DeleteForeverOutlined'
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined'
import GavelOutlinedIcon from '@mui/icons-material/GavelOutlined'
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined'
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import FormControlLabel from '@mui/material/FormControlLabel'
import Grid from '@mui/material/Grid'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { deleteAccountAction } from '@/server/settings/actions'
import { pastel, type PastelName } from '@/theme/tokens'
import { FormDialog, PastelIcon, SectionCard } from '@/ui'
import { settingsMessages } from './messages'
import { clearOfflineCache } from './swClient'

function ExportOption({ href, icon, tone, title, helper, testId }: { href: string; icon: ReactNode; tone: PastelName; title: string; helper: string; testId: string }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, height: '100%', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
        <PastelIcon tone={tone}>{icon}</PastelIcon>
        <Typography variant="body2" color="text.secondary">
          {helper}
        </Typography>
      </Stack>
      <Box sx={{ mt: 'auto' }}>
        {/* a plain download link: the browser saves the file, no client-side navigation */}
        <Button component="a" href={href} download variant="outlined" startIcon={<DownloadOutlinedIcon />} data-testid={testId} fullWidth>
          {title}
        </Button>
      </Box>
    </Paper>
  )
}

function DeleteAccountDialog({ open, onClose, email }: { open: boolean; onClose: () => void; email: string }) {
  const t = useT(settingsMessages)
  const d = t.data
  const [typed, setTyped] = useState('')
  const [ack, setAck] = useState(false)
  const [busy, setBusy] = useState(false)
  const matches = typed.trim().toLowerCase() === email.trim().toLowerCase()
  const mismatch = typed.trim().length > 0 && !matches

  function close() {
    if (busy) return
    setTyped('')
    setAck(false)
    onClose()
  }

  async function submit() {
    if (!matches || !ack) return
    setBusy(true)
    const res = await deleteAccountAction({ confirmEmail: typed })
    if (!res.ok) {
      setBusy(false)
      toast.error(res.error)
      return
    }
    await clearOfflineCache()
    toast.success(d.deleted)
    // full reload on purpose: drops every in-memory copy of the data and lands on first-run setup
    window.location.assign(routes.setup())
  }

  return (
    <FormDialog
      open={open}
      onClose={close}
      title={d.deleteDialogTitle}
      onSubmit={submit}
      submitLabel={d.deleteConfirm}
      cancelLabel={t.cancel}
      busy={busy}
      disabled={!matches || !ack}
      maxWidth="xs"
      extraActions={
        <Button component="a" href={routes.exportData('json')} download size="small" startIcon={<DownloadOutlinedIcon />} disabled={busy}>
          {d.deleteExportFirst}
        </Button>
      }
    >
      <Alert severity="error" icon={<WarningAmberOutlinedIcon />}>
        {d.deleteDialogBody}
      </Alert>
      <Typography variant="body2">{d.deleteTypeEmail(email)}</Typography>
      <TextField
        label={d.deleteEmailLabel}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        size="medium"
        type="email"
        autoComplete="off"
        autoFocus
        error={mismatch}
        helperText={mismatch ? d.deleteEmailMismatch : undefined}
        slotProps={{ htmlInput: { 'data-testid': 'delete-email', autoCapitalize: 'none', spellCheck: false } }}
      />
      <FormControlLabel
        sx={{ alignItems: 'flex-start', mx: 0 }}
        control={<Checkbox checked={ack} onChange={(e) => setAck(e.target.checked)} size="small" sx={{ mt: -0.5 }} slotProps={{ input: { 'data-testid': 'delete-ack' } as object }} />}
        label={<Typography variant="body2">{d.deleteAck}</Typography>}
      />
    </FormDialog>
  )
}

/** /settings/data — RPT-04 export entry points and SET-03 account deletion (PDPA). */
export function DataPanel({ email }: { email: string }) {
  const t = useT(settingsMessages)
  const d = t.data
  const [open, setOpen] = useState(false)

  return (
    <Stack spacing={2}>
      <SectionCard title={d.exportTitle} subtitle={d.exportSubtitle}>
        <Grid container spacing={1.5}>
          <Grid size={{ xs: 12, sm: 6 }}>
            <ExportOption href={routes.exportData('json')} icon={<DataObjectOutlinedIcon />} tone="accent" title={d.exportJson} helper={d.exportJsonHelper} testId="export-json" />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <ExportOption href={routes.exportData('csv')} icon={<TableChartOutlinedIcon />} tone="mint" title={d.exportCsv} helper={d.exportCsvHelper} testId="export-csv" />
          </Grid>
        </Grid>
        <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1.5 }}>
          {d.exportNote}
        </Typography>
      </SectionCard>

      <SectionCard title={d.rightsTitle}>
        <Stack component="ul" spacing={1.25} sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {d.rightsItems.map((item) => (
            <Stack key={item} component="li" direction="row" spacing={1.25} sx={{ alignItems: 'flex-start' }}>
              <PastelIcon tone="sky" size={22} sx={{ mt: '1px' }}>
                <GavelOutlinedIcon />
              </PastelIcon>
              <Typography variant="body2">{item}</Typography>
            </Stack>
          ))}
        </Stack>
      </SectionCard>

      <SectionCard title={d.deleteTitle} subtitle={d.deleteSubtitle} sx={{ borderColor: pastel.coral.main }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
          {d.deleteWhat}
        </Typography>
        <Box component="ul" sx={{ m: 0, pl: 2.5, '& li': { mb: 0.5 } }}>
          {d.deleteItems.map((item) => (
            <Typography key={item} component="li" variant="body2">
              {item}
            </Typography>
          ))}
        </Box>
        <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1 }}>
          {d.deleteKeep}
        </Typography>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          sx={{ mt: 2, p: 1.5, borderRadius: '16px', bgcolor: pastel.coral.bg, alignItems: { sm: 'center' }, justifyContent: 'space-between' }}
        >
          <Typography variant="body2" sx={{ color: pastel.coral.fg, fontWeight: 500 }}>
            {d.deleteWarning}
          </Typography>
          <Button
            variant="contained"
            color="error"
            startIcon={<DeleteForeverOutlinedIcon />}
            onClick={() => setOpen(true)}
            data-testid="delete-account"
            sx={{ flexShrink: 0 }}
          >
            {d.deleteButton}
          </Button>
        </Stack>
      </SectionCard>

      <DeleteAccountDialog open={open} onClose={() => setOpen(false)} email={email} />
    </Stack>
  )
}

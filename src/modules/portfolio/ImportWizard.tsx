'use client'
/**
 * PORT-06 — CSV import wizard: file (or template) → column mapping (auto-detected, saved per
 * broker) → per-row validation preview → confirm as one batch. Past batches can be undone.
 */
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined'
import UndoOutlinedIcon from '@mui/icons-material/UndoOutlined'
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import FormControlLabel from '@mui/material/FormControlLabel'
import Grid from '@mui/material/Grid'
import IconButton from '@mui/material/IconButton'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import Step from '@mui/material/Step'
import StepLabel from '@mui/material/StepLabel'
import Stepper from '@mui/material/Stepper'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableContainer from '@mui/material/TableContainer'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import TextField from '@mui/material/TextField'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Fragment, useMemo, useRef, useState, type DragEvent } from 'react'
import { toast } from 'sonner'
import {
  buildTemplateCsv,
  CSV_FIELDS,
  DATE_FORMATS,
  detectDateFormat,
  detectMapping,
  parseCsvText,
  parseCsvType,
  type CsvColumnMapping,
  type CsvField,
  type DateFormat,
} from '@/domain/csv'
import { TRANSACTION_TYPES, type TransactionType } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDateTime, formatQty } from '@/lib/format'
import { routes } from '@/lib/routes'
import { commitImportAction, deleteMappingAction, previewImportAction, undoImportAction } from '@/server/portfolio/actions'
import type { ImportBatchView, ImportPreview, SavedMapping } from '@/server/portfolio/import'
import { EmptyState, PastelChip, SectionCard, useConfirm } from '@/ui'
import { portfolioMessages } from './messages'
import { TX_TONE } from './meta'

const MAX_ROWS = 5000
type Parsed = { fileName: string; headers: string[]; records: Record<string, string>[] }
type PortfolioOpt = { id: string; name: string; currency: string }

function download(name: string, text: string) {
  const blob = new Blob([`﻿${text}\n`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function ImportWizard({
  portfolios,
  mappings: initialMappings,
  batches,
  defaultPortfolioId,
}: {
  portfolios: PortfolioOpt[]
  mappings: SavedMapping[]
  batches: ImportBatchView[]
  defaultPortfolioId: string | null
}) {
  const t = useT(portfolioMessages)
  const locale = useLocale()
  const router = useRouter()
  const confirm = useConfirm()
  const fileInput = useRef<HTMLInputElement>(null)

  const [step, setStep] = useState(0)
  const [parsed, setParsed] = useState<Parsed | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [portfolioId, setPortfolioId] = useState(defaultPortfolioId ?? portfolios[0]?.id ?? '')
  const [mappings, setMappings] = useState(initialMappings)
  const [mappingId, setMappingId] = useState('')
  const [columns, setColumns] = useState<Partial<Record<CsvField, string>>>({})
  const [dateFormat, setDateFormat] = useState<DateFormat>('AUTO')
  const [typeMap, setTypeMap] = useState<Record<string, TransactionType>>({})
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [onlyErrors, setOnlyErrors] = useState(false)
  const [skipInvalid, setSkipInvalid] = useState(true)
  const [allowOversell, setAllowOversell] = useState(false)
  const [saveAs, setSaveAs] = useState('')
  const [remember, setRemember] = useState(false)
  const [busy, setBusy] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const mapping: CsvColumnMapping = { columns, dateFormat, typeMap }

  // only the mapped columns go to the server (keeps the payload small)
  const records = useMemo(() => {
    if (!parsed) return []
    const used = Object.values(columns).filter((c): c is string => !!c)
    return parsed.records.map((r) => Object.fromEntries(used.map((c) => [c, r[c] ?? ''])))
  }, [parsed, columns])

  // values of the type column we do not understand (asked for once each)
  const unknownTypes = useMemo(() => {
    const col = columns.type
    if (!parsed || !col) return []
    const seen = new Set<string>()
    for (const r of parsed.records) {
      const v = (r[col] ?? '').trim()
      if (v && parseCsvType(v) === null) seen.add(v)
    }
    return [...seen].slice(0, 30)
  }, [parsed, columns.type])

  const reset = () => {
    setStep(0)
    setParsed(null)
    setPreview(null)
    setMappingId('')
    setTypeMap({})
    setFieldErrors({})
    setRemember(false)
    setSaveAs('')
    setAllowOversell(false)
    if (fileInput.current) fileInput.current.value = ''
  }

  const readFile = async (file: File) => {
    const text = await file.text()
    const res = parseCsvText(text)
    if (res.headers.length === 0 || res.records.length === 0) {
      toast.error(t.impFileEmpty)
      return
    }
    if (res.records.length > MAX_ROWS) {
      toast.error(t.impFileTooBig)
      return
    }
    setParsed({ fileName: file.name, headers: res.headers, records: res.records })
    const detected = detectMapping(res.headers)
    // a saved mapping whose columns all exist in this file wins over auto-detect
    const saved = mappings.find((m) => Object.values(m.mapping.columns).every((c) => !c || res.headers.includes(c)) && Object.keys(m.mapping.columns).length > 0)
    if (saved) {
      applySaved(saved)
    } else {
      setMappingId('')
      setColumns(detected)
      setTypeMap({})
      setDateFormat(detected.date ? detectDateFormat(res.records.slice(0, 50).map((r) => r[detected.date!])) : 'AUTO')
    }
    setPreview(null)
    setStep(1)
  }

  const applySaved = (m: SavedMapping) => {
    setMappingId(m.id)
    setColumns(m.mapping.columns)
    setDateFormat((DATE_FORMATS as readonly string[]).includes(m.mapping.dateFormat ?? '') ? (m.mapping.dateFormat as DateFormat) : 'AUTO')
    setTypeMap(m.mapping.typeMap ?? {})
    setSaveAs(m.name)
  }

  const chooseMapping = (id: string) => {
    if (!parsed) return
    const m = mappings.find((x) => x.id === id)
    if (m) applySaved(m)
    else {
      setMappingId('')
      const detected = detectMapping(parsed.headers)
      setColumns(detected)
      setTypeMap({})
      setDateFormat('AUTO')
    }
  }

  const removeMapping = async (id: string) => {
    const res = await deleteMappingAction({ id })
    if (!res.ok) return toast.error(res.error)
    setMappings((ms) => ms.filter((m) => m.id !== id))
    if (mappingId === id) setMappingId('')
    toast.success(t.deleted)
  }

  const runPreview = async () => {
    setBusy(true)
    setFieldErrors({})
    const res = await previewImportAction({ portfolioId: portfolioId || null, records, mapping, fileName: parsed?.fileName })
    setBusy(false)
    if (!res.ok) {
      setFieldErrors(res.fieldErrors ?? {})
      toast.error(res.error)
      return
    }
    setPreview(res.data)
    setOnlyErrors(res.data.invalid > 0)
    setSkipInvalid(true)
    setStep(2)
  }

  const commit = async () => {
    setBusy(true)
    const res = await commitImportAction({
      portfolioId: portfolioId || null,
      records,
      mapping,
      fileName: parsed?.fileName,
      skipInvalid,
      allowOversell,
      saveMappingAs: remember && saveAs.trim() ? saveAs.trim() : null,
    })
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    toast.success(t.impDone(res.data.created, res.data.skipped))
    reset()
    router.refresh()
  }

  const undo = async (b: ImportBatchView) => {
    const ok = await confirm({ title: t.impUndoTitle, message: t.impUndoBody(b.remaining), confirmLabel: t.impUndo, cancelLabel: t.cancel, destructive: true })
    if (!ok) return
    const res = await undoImportAction({ id: b.id })
    if (!res.ok) return toast.error(res.error)
    toast.success(t.impUndone(res.data.removed))
    router.refresh()
  }

  const sample = (col: string | undefined) => {
    if (!col || !parsed) return ''
    return parsed.records.find((r) => r[col])?.[col] ?? ''
  }

  const multiPf = !!preview && new Set(preview.rows.map((r) => r.portfolioId)).size > 1
  const rows = preview ? (onlyErrors ? preview.rows.filter((r) => r.errors.length > 0) : preview.rows) : []
  const toImport = preview ? (skipInvalid ? preview.valid : preview.invalid === 0 ? preview.valid : 0) : 0

  /* ── step 1: file ── */
  const fileStep = (
    <Stack spacing={2}>
      <Box
        component="label"
        onDragOver={(e: DragEvent) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e: DragEvent) => {
          e.preventDefault()
          setDragOver(false)
          const f = e.dataTransfer.files[0]
          if (f) void readFile(f)
        }}
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 1,
          textAlign: 'center',
          p: { xs: 3, sm: 5 },
          border: '2px dashed',
          borderColor: dragOver ? 'primary.main' : 'var(--pt-border)',
          bgcolor: dragOver ? 'action.hover' : 'transparent',
          borderRadius: 4,
          cursor: 'pointer',
        }}
      >
        <UploadFileOutlinedIcon sx={{ fontSize: 40, color: 'primary.main' }} />
        <Typography sx={{ fontWeight: 600 }}>{t.impDrop}</Typography>
        <Typography variant="body2" color="text.secondary">
          {t.impDropHint}
        </Typography>
        <input
          ref={fileInput}
          type="file"
          accept=".csv,text/csv,text/plain"
          hidden
          data-testid="import-file"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void readFile(f)
          }}
        />
      </Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'center' } }}>
        <Button variant="outlined" startIcon={<DownloadOutlinedIcon />} onClick={() => download('portracker-template.csv', buildTemplateCsv())} sx={{ flexShrink: 0 }}>
          {t.impTemplate}
        </Button>
        <Typography variant="body2" color="text.secondary">
          {t.impTemplateHint}
        </Typography>
      </Stack>
    </Stack>
  )

  /* ── step 2: mapping ── */
  const mapStep = parsed && (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        {t.impFileRead(parsed.fileName, parsed.records.length, parsed.headers.length)}
      </Typography>
      <Grid container rowSpacing={3} columnSpacing={2}>
        <Grid size={{ xs: 12, sm: 4 }}>
          <TextField select fullWidth size="small" label={t.impDefaultPortfolio} helperText={t.impDefaultPortfolioHelp} value={portfolioId} onChange={(e) => setPortfolioId(e.target.value)}>
            {portfolios.map((p) => (
              <MenuItem key={p.id} value={p.id}>
                {p.name} · {p.currency}
              </MenuItem>
            ))}
          </TextField>
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'flex-start' }}>
            <TextField select fullWidth size="small" label={t.impSavedMapping}
              value={mappingId}
              onChange={(e) => chooseMapping(e.target.value)}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
            >
              <MenuItem value="">{t.impSavedNone}</MenuItem>
              {mappings.map((m) => (
                <MenuItem key={m.id} value={m.id}>
                  {m.name}
                </MenuItem>
              ))}
            </TextField>
            {mappingId && (
              <Tooltip title={t.impDeleteMapping}>
                <IconButton size="small" onClick={() => removeMapping(mappingId)} aria-label={t.impDeleteMapping} sx={{ mt: 0.5 }}>
                  <DeleteOutlineOutlinedIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
          </Stack>
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <TextField select fullWidth size="small" label={t.impDateFormat} value={dateFormat} onChange={(e) => setDateFormat(e.target.value as DateFormat)}>
            {DATE_FORMATS.map((f) => (
              <MenuItem key={f} value={f}>
                {t.impDateFormats[f]}
              </MenuItem>
            ))}
          </TextField>
        </Grid>
      </Grid>
      <Alert severity="info" variant="outlined">
        {t.impMapIntro}
      </Alert>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, columnGap: 3, rowGap: 1.25 }}>
        {CSV_FIELDS.map((f) => (
          <Stack key={f} direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <Typography variant="body2" sx={{ width: { xs: 96, sm: 120 }, flexShrink: 0, fontWeight: f === 'date' || f === 'type' ? 600 : 400 }}>
              {t.csvField[f]}
              {(f === 'date' || f === 'type') && ' *'}
            </Typography>
            <TextField
              select
              size="small"
              value={columns[f] ?? ''}
              onChange={(e) => setColumns((c) => ({ ...c, [f]: e.target.value || undefined }))}
              error={!!fieldErrors[f]}
              sx={{ flex: 1, minWidth: 0 }}
              slotProps={{ select: { displayEmpty: true }, htmlInput: { 'data-testid': `map-${f}` } }}
            >
              <MenuItem value="">{t.impNotMapped}</MenuItem>
              {parsed.headers.map((h) => (
                <MenuItem key={h} value={h}>
                  {h}
                </MenuItem>
              ))}
            </TextField>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ width: { xs: 70, sm: 110 }, flexShrink: 0 }} title={sample(columns[f])}>
              {sample(columns[f])}
            </Typography>
          </Stack>
        ))}
      </Box>
      {unknownTypes.length > 0 && (
        <Box sx={{ p: 2, borderRadius: 3, bgcolor: 'var(--pt-butter-bg)' }}>
          <Typography variant="subtitle2">{t.impTypeMap}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            {t.impTypeMapHelp}
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.25 }}>
            {unknownTypes.map((v) => (
              <Stack key={v} direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                <Typography variant="body2" noWrap sx={{ width: 120, flexShrink: 0, fontWeight: 600 }} title={v}>
                  “{v}”
                </Typography>
                <TextField
                  select
                  size="small"
                  value={typeMap[v] ?? ''}
                  onChange={(e) =>
                    setTypeMap((m) => {
                      const next = { ...m }
                      if (e.target.value) next[v] = e.target.value as TransactionType
                      else delete next[v]
                      return next
                    })
                  }
                  sx={{ flex: 1, bgcolor: 'background.paper' }}
                  slotProps={{ select: { displayEmpty: true } }}
                >
                  <MenuItem value="">{t.impTypeSkip}</MenuItem>
                  {TRANSACTION_TYPES.map((ty) => (
                    <MenuItem key={ty} value={ty}>
                      {t.txType[ty]}
                    </MenuItem>
                  ))}
                </TextField>
              </Stack>
            ))}
          </Box>
        </Box>
      )}
      <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between' }}>
        <Button color="inherit" onClick={reset}>
          {t.impStartOver}
        </Button>
        <Button variant="contained" loading={busy} disabled={!columns.date || !columns.type} onClick={runPreview} data-testid="import-preview">
          {t.impPreviewBtn}
        </Button>
      </Stack>
    </Stack>
  )

  /* ── step 3: preview ── */
  const previewStep = preview && (
    <Stack spacing={2}>
      <Alert severity={preview.invalid > 0 ? 'warning' : 'success'} variant="outlined" data-testid="import-summary">
        {t.impSummary(preview.valid, preview.invalid)}
        {preview.newInstruments.length > 0 && (
          <Typography variant="body2" sx={{ mt: 0.5 }}>
            {t.impNewInstruments(preview.newInstruments.join(', '))}
          </Typography>
        )}
      </Alert>
      {preview.invalid > 0 && (
        <FormControlLabel control={<Checkbox checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} />} label={t.impOnlyErrors} />
      )}
      <TableContainer sx={{ maxHeight: 420, border: '1px solid var(--pt-border)', borderRadius: 3 }}>
        <Table size="small" stickyHeader sx={{ '& td, & th': { py: 0.75 } }}>
          <TableHead>
            <TableRow>
              <TableCell>{t.impLine}</TableCell>
              <TableCell>{t.date}</TableCell>
              <TableCell>{t.txTypeLabel}</TableCell>
              <TableCell>{t.hSymbol}</TableCell>
              <TableCell align="right" sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                {t.txQty}
              </TableCell>
              <TableCell align="right" sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                {t.txPrice} / {t.txAmount}
              </TableCell>
              {multiPf && <TableCell sx={{ display: { xs: 'none', lg: 'table-cell' } }}>{t.txPortfolio}</TableCell>}
              <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>{t.csvField.status}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.slice(0, 500).map((r) => {
              const bad = r.errors.length > 0
              const cells = { borderBottom: bad ? 0 : undefined }
              return (
                <Fragment key={r.line}>
                  <TableRow sx={bad ? { bgcolor: 'var(--pt-coral-bg)' } : undefined}>
                    <TableCell className="tnum" sx={cells}>
                      {r.line}
                    </TableCell>
                    <TableCell className="tnum" sx={{ ...cells, whiteSpace: 'nowrap' }}>
                      {r.date ?? '–'}
                    </TableCell>
                    <TableCell sx={cells}>{r.type ? <PastelChip tone={TX_TONE[r.type]}>{t.txTypeShort[r.type]}</PastelChip> : '–'}</TableCell>
                    <TableCell sx={{ ...cells, fontWeight: 600 }}>
                      {r.symbol ?? ''}
                      {r.isNewInstrument && (
                        <PastelChip tone="sky" sx={{ ml: 0.5 }}>
                          {t.impNewInstrument}
                        </PastelChip>
                      )}
                    </TableCell>
                    <TableCell align="right" className="tnum" sx={{ ...cells, display: { xs: 'none', sm: 'table-cell' } }}>
                      {r.quantity ? formatQty(r.quantity) : ''}
                    </TableCell>
                    <TableCell align="right" className="tnum" sx={{ ...cells, display: { xs: 'none', sm: 'table-cell' } }}>
                      {r.price ?? r.amount ?? ''}
                    </TableCell>
                    {multiPf && <TableCell sx={{ ...cells, display: { xs: 'none', lg: 'table-cell' } }}>{r.portfolioName ?? ''}</TableCell>}
                    <TableCell sx={{ ...cells, display: { xs: 'none', sm: 'table-cell' } }}>
                      {bad ? <PastelChip tone="coral">{t.impRowIssues(r.errors.length)}</PastelChip> : <PastelChip tone="mint">{t.impStatusOk}</PastelChip>}
                    </TableCell>
                  </TableRow>
                  {bad && (
                    <TableRow sx={{ bgcolor: 'var(--pt-coral-bg)' }}>
                      <TableCell colSpan={8} sx={{ pt: '0 !important', color: 'error.main', fontSize: '0.78rem' }}>
                        {r.errors.map((e) => `${t.csvError[e.code]}${e.value ? ` (${e.value})` : ''}`).join(' · ')}
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              )
            })}
          </TableBody>
        </Table>
      </TableContainer>
      <Stack spacing={0.5}>
        {preview.invalid > 0 && (
          <FormControlLabel control={<Checkbox checked={skipInvalid} onChange={(e) => setSkipInvalid(e.target.checked)} />} label={t.impSkipInvalid} />
        )}
        <FormControlLabel control={<Checkbox checked={allowOversell} onChange={(e) => setAllowOversell(e.target.checked)} />} label={t.impAllowOversell} />
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 2, sm: 1.5 }} sx={{ alignItems: { sm: 'center' } }}>
          <FormControlLabel control={<Checkbox checked={remember} onChange={(e) => setRemember(e.target.checked)} />} label={t.impSaveMapping} />
          {remember && <TextField size="small" label={t.impMappingName} value={saveAs} onChange={(e) => setSaveAs(e.target.value)} slotProps={{ htmlInput: { maxLength: 60 } }} />}
        </Stack>
      </Stack>
      <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between' }}>
        <Button color="inherit" onClick={() => setStep(1)}>
          {t.back}
        </Button>
        <Button variant="contained" loading={busy} disabled={toImport === 0} onClick={commit} data-testid="import-commit">
          {t.impConfirm(toImport)}
        </Button>
      </Stack>
    </Stack>
  )

  return (
    <Grid container spacing={2}>
      <Grid size={{ xs: 12, lg: 8.5 }}>
        <SectionCard>
          <Stepper activeStep={step} alternativeLabel sx={{ mb: 3 }}>
            {[t.impStepFile, t.impStepMap, t.impStepPreview].map((l) => (
              <Step key={l}>
                <StepLabel>{l}</StepLabel>
              </Step>
            ))}
          </Stepper>
          {step === 0 ? fileStep : step === 1 ? mapStep : previewStep}
        </SectionCard>
      </Grid>
      <Grid size={{ xs: 12, lg: 3.5 }}>
        <SectionCard title={t.impHistory} dense>
          {batches.length === 0 ? (
            <EmptyState compact icon="📂" title={t.impHistoryEmpty} />
          ) : (
            <Stack>
              {batches.map((b) => (
                <Stack key={b.id} direction="row" spacing={1} sx={{ alignItems: 'center', px: 2.5, py: 1.25, borderTop: '1px solid var(--pt-border)' }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap title={b.fileName ?? ''}>
                      {b.fileName ?? 'CSV'}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      {formatDateTime(b.createdAt, locale)} · {t.impBatchRows(b.remaining, b.rowCount)}
                    </Typography>
                    {b.remaining > 0 && (
                      <Box component={Link} href={routes.transactions({ batch: b.id })} sx={{ fontSize: '0.78rem', color: 'primary.main', textDecoration: 'none' }}>
                        {t.impViewBatch}
                      </Box>
                    )}
                  </Box>
                  {b.remaining > 0 && (
                    <Tooltip title={t.impUndo}>
                      <IconButton size="small" onClick={() => undo(b)} aria-label={t.impUndo} data-testid="import-undo">
                        <UndoOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                </Stack>
              ))}
            </Stack>
          )}
        </SectionCard>
      </Grid>
    </Grid>
  )
}


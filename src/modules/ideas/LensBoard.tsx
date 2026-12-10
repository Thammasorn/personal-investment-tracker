'use client'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import StarBorderOutlinedIcon from '@mui/icons-material/StarBorderOutlined'
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Collapse from '@mui/material/Collapse'
import Link from '@mui/material/Link'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import Checkbox from '@mui/material/Checkbox'
import FormControlLabel from '@mui/material/FormControlLabel'
import Typography from '@mui/material/Typography'
import NextLink from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { LENSES, type Lens, type LensFit, type LensResult } from '@/domain/lenses'
import { MAX_STYLES } from '@/domain/stock-ideas'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import { AiViewChip, type AiViewData } from '@/modules/ai/ResearchChips'
import { refreshFundamentalsAction, saveIdeaStylesAction } from '@/server/ideas/actions'
import type { LensRow } from '@/server/ideas/lenses'
import { EmptyState, SectionCard } from '@/ui/Cards'
import { FormDialog } from '@/ui/FormDialog'
import { PastelChip } from '@/ui/Chips'
import { LinkButton } from '@/ui/LinkButton'
import { CheckDots, FIT_TONE, LENS_TONE, LensChecklist } from './LensChecklist'
import { ideasMessages, type IdeasMessages } from './messages'

const FIT_ORDER: Record<LensFit, number> = { STRONG: 0, PARTIAL: 1, WEAK: 2, NO_DATA: 3 }

/** Best fit first; among equals the larger share of known checks passed, then A–Z. */
export function rankRows(rows: LensRow[], lens: Lens): { row: LensRow; result: LensResult }[] {
  return rows
    .flatMap((row) => {
      const result = row.lenses.find((l) => l.lens === lens)
      return result ? [{ row, result }] : []
    })
    .sort(
      (a, b) =>
        FIT_ORDER[a.result.fit] - FIT_ORDER[b.result.fit] ||
        b.result.passed / Math.max(1, b.result.known) - a.result.passed / Math.max(1, a.result.known) ||
        b.result.passed - a.result.passed ||
        a.row.symbol.localeCompare(b.row.symbol),
    )
}

/** What a lens says about one instrument: fit, score, dots — and the checklist on demand. */
export function LensResultBlock({ row, result, t, defaultOpen = false }: { row: LensRow; result: LensResult; t: IdeasMessages; defaultOpen?: boolean }) {
  const locale = useLocale()
  const router = useRouter()
  const [open, setOpen] = useState(defaultOpen)
  const [pending, start] = useTransition()
  const unknown = result.total - result.known
  const needsStatements = row.fundamentals.available && !row.fundamentals.asOf && result.lens !== 'MOMENTUM'

  const fetchStatements = () =>
    start(async () => {
      const res = await refreshFundamentalsAction({ instrumentId: row.instrumentId })
      if (!res.ok) return void toast.error(res.error)
      toast.success(t.lens.fetched)
      router.refresh()
    })

  return (
    <Box>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.75 }}>
        <PastelChip tone={FIT_TONE[result.fit]}>{t.lens.fit[result.fit]}</PastelChip>
        <CheckDots checks={result.checks} />
        <Typography variant="caption" color="text.secondary" className="tnum">
          {t.lens.score(result.passed, result.known)}
          {unknown > 0 ? ` · ${t.lens.unknown(unknown)}` : ''}
        </Typography>
        <Box sx={{ flex: 1 }} />
        <Button
          size="small"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          data-testid={`lens-toggle-${row.symbol}-${result.lens}`}
          endIcon={<ExpandMoreOutlinedIcon sx={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />}
        >
          {open ? t.lens.hideChecks : t.lens.showChecks}
        </Button>
      </Stack>
      <Collapse in={open} unmountOnExit>
        <Box sx={{ mt: 1 }}>
          <LensChecklist checks={result.checks} />
          {row.fundamentals.available && result.lens !== 'MOMENTUM' && (
            <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
              <Typography variant="caption" color="text.secondary">
                {row.fundamentals.asOf ? t.lens.statementsAsOf(formatDate(row.fundamentals.asOf, locale)) : t.lens.noStatements}
              </Typography>
              {needsStatements && (
                <Button size="small" variant="outlined" loading={pending} onClick={fetchStatements}>
                  {t.lens.fetchStatements}
                </Button>
              )}
            </Stack>
          )}
        </Box>
      </Collapse>
    </Box>
  )
}

function Explainer({ lens, t }: { lens: Lens; t: IdeasMessages }) {
  const [open, setOpen] = useState(false)
  const e = t.explainer[lens]
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontWeight: 700 }}>{t.lens.name[lens]}</Typography>
          <Typography variant="body2" color="text.secondary">
            {t.lens.tagline[lens]}
          </Typography>
        </Box>
        <Button size="small" onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid="lens-explain" sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
          {open ? t.ai.less : t.lens.explain}
        </Button>
      </Stack>
      <Collapse in={open} unmountOnExit>
        <Stack spacing={1.25} sx={{ mt: 1.5 }}>
          {(['what', 'evidence', 'pitfalls'] as const).map((k) => (
            <Box key={k}>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
                {t.lens[k]}
              </Typography>
              <Typography variant="body2" sx={{ lineHeight: 1.65 }}>
                {e[k]}
              </Typography>
            </Box>
          ))}
        </Stack>
      </Collapse>
    </Paper>
  )
}

/** "ตั้งค่าสไตล์": pick up to MAX_STYLES lenses, saved on ตกลง (not on every tap). */
function StyleDialog({ open, onClose, mine, onSave, t }: { open: boolean; onClose: () => void; mine: Lens[]; onSave: (next: Lens[]) => Promise<boolean>; t: IdeasMessages }) {
  const [draft, setDraft] = useState<Lens[]>(mine)
  const [busy, setBusy] = useState(false)
  const toggle = (l: Lens) =>
    setDraft((d) => {
      if (d.includes(l)) return d.filter((x) => x !== l)
      if (d.length >= MAX_STYLES) {
        toast.error(t.styles.max(MAX_STYLES))
        return d
      }
      return [...d, l]
    })
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={t.styles.open}
      submitLabel={t.styles.save}
      cancelLabel={t.styles.cancel}
      busy={busy}
      maxWidth="xs"
      onSubmit={async () => {
        setBusy(true)
        const ok = await onSave(draft)
        setBusy(false)
        if (ok) onClose()
      }}
    >
      <Typography variant="body2" color="text.secondary">
        {t.styles.dialogHint}
      </Typography>
      <Stack data-testid="style-picker">
        {LENSES.map((l) => (
          <FormControlLabel
            key={l}
            data-testid={`style-${l}`}
            control={<Checkbox checked={draft.includes(l)} onChange={() => toggle(l)} />}
            label={
              <Box sx={{ py: 0.5 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {t.lens.name[l]}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t.lens.tagline[l]}
                </Typography>
              </Box>
            }
          />
        ))}
      </Stack>
    </FormDialog>
  )
}

/**
 * IDEA-01 / IDEA-03 / IDEA-05: "my styles" (a dialog) + one tab per lens (`?lens=`) with the owner's stocks
 * ranked by how many checks pass. Facts only — Claude's view sits next to them as a chip.
 */
export function LensBoard({ rows, styles, aiViews }: { rows: LensRow[]; styles: Lens[]; aiViews: Record<string, AiViewData> }) {
  const t = useT(ideasMessages)
  const router = useRouter()
  const params = useSearchParams()
  const raw = params.get('lens')?.toUpperCase()
  const [mine, setMine] = useState<Lens[]>(styles)
  const fallback = mine[0] ?? 'MOMENTUM'
  const lens: Lens = (LENSES as readonly string[]).includes(raw ?? '') ? (raw as Lens) : fallback
  const ranked = rankRows(rows, lens)
  const [styleOpen, setStyleOpen] = useState(false)

  const saveStyles = async (next: Lens[]): Promise<boolean> => {
    if (next.length > MAX_STYLES) {
      toast.error(t.styles.max(MAX_STYLES))
      return false
    }
    const res = await saveIdeaStylesAction({ styles: next })
    if (!res.ok) {
      toast.error(res.error)
      return false
    }
    setMine(next)
    toast.success(t.styles.saved)
    router.refresh()
    return true
  }

  return (
    <SectionCard
      title={t.lens.title}
      subtitle={t.lens.subtitle}
      id="lenses"
      action={
        <Button size="small" variant="outlined" color="inherit" startIcon={<TuneOutlinedIcon />} onClick={() => setStyleOpen(true)} data-testid="style-open">
          {t.styles.open}
        </Button>
      }
    >
      <Stack spacing={2}>
        <StyleDialog key={String(styleOpen)} open={styleOpen} onClose={() => setStyleOpen(false)} mine={mine} onSave={saveStyles} t={t} />

        <Tabs value={lens} onChange={(_e, v: Lens) => window.history.replaceState(null, '', routes.ideas(v))} variant="scrollable" scrollButtons={false}>
          {LENSES.map((l) => (
            <Tab
              key={l}
              value={l}
              data-testid={`lens-tab-${l}`}
              label={
                <Stack spacing={0} sx={{ alignItems: 'flex-start', textAlign: 'left', lineHeight: 1.2 }}>
                  <Stack direction="row" spacing={0.5} component="span" sx={{ alignItems: 'center' }}>
                    <span>{t.lens.name[l]}</span>
                    {mine.includes(l) && <StarBorderOutlinedIcon sx={{ fontSize: 14 }} titleAccess={t.styles.mine} />}
                  </Stack>
                  <Box component="span" sx={{ fontSize: '0.7rem', fontWeight: 400, opacity: 0.75 }}>
                    {t.lens.sub[l]}
                  </Box>
                </Stack>
              }
            />
          ))}
        </Tabs>

        <Explainer key={lens} lens={lens} t={t} />

        {rows.length === 0 ? (
          <EmptyState icon="🔭" title={t.lens.empty} description={t.lens.emptyHint} action={<LinkButton href={routes.following()} variant="contained">{t.lens.emptyCta}</LinkButton>} compact />
        ) : ranked.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {t.lens.notApplicable}
          </Typography>
        ) : (
          // two columns from md, tighter rows — a row is a name, a fit chip and the dots
          <Box data-testid="lens-rows" sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.25, alignItems: 'start' }}>
            {ranked.map(({ row, result }) => (
              <Paper key={`${lens}:${row.instrumentId}`} variant="outlined" sx={{ px: 2, py: 1.5 }} data-testid="lens-row" data-symbol={row.symbol} data-fit={result.fit}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', justifyContent: 'space-between', mb: 0.75 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
                      <Link component={NextLink} href={routes.instrument(row.instrumentId)} underline="hover" color="inherit" sx={{ fontWeight: 700, fontSize: '1.05rem' }}>
                        {row.symbol}
                      </Link>
                      {row.held && <PastelChip tone="grey">{t.lens.held}</PastelChip>}
                      {row.followed && !row.held && <PastelChip tone="pink">{t.lens.followed}</PastelChip>}
                    </Stack>
                    <Typography variant="caption" color="text.secondary" noWrap component="div">
                      {row.name}
                    </Typography>
                  </Box>
                  <AiViewChip view={aiViews[row.instrumentId]} />
                </Stack>
                <LensResultBlock row={row} result={result} t={t} />
              </Paper>
            ))}
          </Box>
        )}
      </Stack>
    </SectionCard>
  )
}

export { LENS_TONE }

'use client'
/**
 * AI-15 (proposed): the instrument page card — today's advice and news, the top-down view of the
 * latest FULL analysis (industry cycle, flows, leader / laggard, valuation vs peers; fund metrics
 * for funds), risks, 30-day advice history, follow-ups and the per-instrument instructions.
 */
import EditNoteOutlinedIcon from '@mui/icons-material/EditNoteOutlined'
import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { INSTRUCTION_MAX_CHARS } from '@/domain/ai-research'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { saveInstrumentInstructionAction } from '@/server/ai/actions'
import type { AnalysisView, InstrumentAnalysis } from '@/server/ai/research'
import { AiDisclaimer, FormDialog, LinkButton, PastelChip, ReadableText, SectionCard, SortCell, useTableView } from '@/ui'
import { pastel } from '@/theme/tokens'
import { AddFollowUpButton, FollowUpList } from './FollowUpList'
import { AskAiButton } from './AskAiButton'
import { RISK_TONE } from './labels'
import { ActionChip, FlowChip, PositionChip, RiskChip, StageChip, ValuationChip } from './ResearchChips'
import { researchMessages, type ResearchMessages } from './research-messages'
import { Glyph } from '@/ui/Glyph'

const num = (n: number | undefined | null, dp = 1) => (n === undefined || n === null ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: dp }))

function Tile({ label, children, hint }: { label: string; children: ReactNode; hint?: string | null }) {
  return (
    <Box sx={{ p: 1.5, borderRadius: 2.5, bgcolor: 'action.hover', height: '100%' }}>
      <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 0.5 }}>
        {label}
      </Typography>
      <Box>{children}</Box>
      {hint && (
        <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.75, lineHeight: 1.45 }}>
          {hint}
        </Typography>
      )}
    </Box>
  )
}

function Sub({ children }: { children: ReactNode }) {
  return (
    <Typography variant="subtitle2" sx={{ mb: 1, mt: 0.5 }}>
      {children}
    </Typography>
  )
}

function TopDown({ full, t, locale }: { full: AnalysisView | null; t: ResearchMessages; locale: 'th' | 'en' }) {
  if (!full) {
    return (
      <Typography variant="body2" color="text.secondary">
        {t.noTopDown}
      </Typography>
    )
  }
  const td = full.topDown
  const fund = full.fund
  return (
    <Stack spacing={1.5}>
      <Typography variant="caption" color="text.secondary">
        {t.topDownFrom(formatDate(full.asOf, locale))}
      </Typography>
      {fund ? (
        <Grid container spacing={1}>
          <Grid size={{ xs: 6 }}>
            <Tile label={t.fundCategory}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {fund.category ?? '—'}
              </Typography>
            </Tile>
          </Grid>
          <Grid size={{ xs: 6 }}>
            <Tile label={t.fundRank}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {fund.peer_rank ?? '—'}
              </Typography>
            </Tile>
          </Grid>
          <Grid size={{ xs: 6 }}>
            <Tile label={t.fundFee}>
              <Typography className="tnum" variant="body2" sx={{ fontWeight: 600 }}>
                {fund.fee_pct !== undefined ? formatPct(fund.fee_pct, { dp: 2 }) : '—'}
              </Typography>
            </Tile>
          </Grid>
          <Grid size={{ xs: 6 }}>
            <Tile label={t.fundDrawdown}>
              <Typography className="tnum" variant="body2" sx={{ fontWeight: 600 }}>
                {fund.max_drawdown_pct !== undefined ? formatPct(fund.max_drawdown_pct, { dp: 1 }) : '—'}
              </Typography>
            </Tile>
          </Grid>
          {(fund.underlying || fund.master_fund) && (
            <Grid size={{ xs: 12 }}>
              <Tile label={t.fundUnderlying}>
                <Typography variant="body2">{[fund.underlying, fund.master_fund].filter(Boolean).join(' · ')}</Typography>
              </Tile>
            </Grid>
          )}
          {fund.aum_trend && (
            <Grid size={{ xs: 12 }}>
              <Tile label={t.fundAum}>
                <FlowChip value={fund.aum_trend} />
              </Tile>
            </Grid>
          )}
        </Grid>
      ) : null}
      {td ? (
        <>
          {td.industry && (
            <Typography variant="body2">
              <b>{t.industry}:</b> {td.industry}
            </Typography>
          )}
          <Grid container spacing={1}>
            <Grid size={{ xs: 6 }}>
              <Tile label={t.stageLabel} hint={td.stage_evidence}>
                <StageChip value={td.stage} />
              </Tile>
            </Grid>
            <Grid size={{ xs: 6 }}>
              <Tile label={t.flowLabel} hint={td.flow_evidence}>
                <FlowChip value={td.flow} />
              </Tile>
            </Grid>
            <Grid size={{ xs: 6 }}>
              <Tile label={t.positionLabel} hint={td.position_evidence}>
                <PositionChip value={td.position} />
              </Tile>
            </Grid>
            <Grid size={{ xs: 6 }}>
              <Tile label={t.valuationLabel} hint={td.valuation_evidence}>
                <ValuationChip value={td.valuation_vs_peers} />
              </Tile>
            </Grid>
          </Grid>
          {(td.fair_value !== undefined || td.metrics) && (
            <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 2, rowGap: 0.5 }}>
              {Object.entries(td.metrics ?? {})
                .filter(([, v]) => v !== undefined)
                .slice(0, 6)
                .map(([k, v]) => (
                  <Typography key={k} variant="caption" className="tnum">
                    <b>{k.toUpperCase().replace(/_/g, ' ')}</b> {num(v, 2)}
                  </Typography>
                ))}
              {td.fair_value !== undefined && (
                <Typography variant="caption" className="tnum">
                  <b>{t.fairValue}</b> {num(td.fair_value, 2)}
                  {td.upside_pct !== undefined && ` (${formatPct(td.upside_pct, { dp: 1, sign: true })})`}
                </Typography>
              )}
            </Stack>
          )}
        </>
      ) : null}
      {(td?.peers?.length || fund?.peers?.length) ? <Peers rows={(td?.peers ?? fund?.peers)!} fund={!!fund && !td?.peers?.length} t={t} /> : null}
    </Stack>
  )
}

function Peers({ rows, fund, t }: { rows: NonNullable<NonNullable<AnalysisView['topDown']>['peers']>; fund: boolean; t: ResearchMessages }) {
  const view = useTableView(rows, {
    sort: {
      symbol: (p) => p.symbol,
      return1y: (p) => p.return_1y_pct,
      fee: (p) => p.fee_pct,
      pe: (p) => p.pe,
      fwdPe: (p) => p.fwd_pe,
      growth: (p) => p.growth_pct,
    },
  })
  return (
    <Box>
      <Sub>{t.peers}</Sub>
      <Box sx={{ overflowX: 'auto' }}>
        <Table size="small" sx={{ '& td, & th': { px: 1, whiteSpace: 'nowrap' } }}>
          <TableHead>
            <TableRow>
              <SortCell view={view} col="symbol">
                {t.peerSymbol}
              </SortCell>
              {fund ? (
                <>
                  <SortCell view={view} col="return1y" align="right">
                    {t.peerReturn}
                  </SortCell>
                  <SortCell view={view} col="fee" align="right">
                    {t.peerFee}
                  </SortCell>
                </>
              ) : (
                <>
                  <SortCell view={view} col="pe" align="right">
                    {t.peerPe}
                  </SortCell>
                  <SortCell view={view} col="fwdPe" align="right">
                    {t.peerFwdPe}
                  </SortCell>
                  <SortCell view={view} col="growth" align="right">
                    {t.peerGrowth}
                  </SortCell>
                </>
              )}
            </TableRow>
          </TableHead>
          <TableBody>
            {view.rows.map((p) => (
              <TableRow key={p.symbol}>
                <TableCell sx={{ fontWeight: 600 }}>{p.symbol}</TableCell>
                {fund ? (
                  <>
                    <TableCell align="right" className="tnum">
                      {p.return_1y_pct !== undefined ? formatPct(p.return_1y_pct, { dp: 1 }) : '—'}
                    </TableCell>
                    <TableCell align="right" className="tnum">
                      {p.fee_pct !== undefined ? formatPct(p.fee_pct, { dp: 2 }) : '—'}
                    </TableCell>
                  </>
                ) : (
                  <>
                    <TableCell align="right" className="tnum">
                      {num(p.pe)}
                    </TableCell>
                    <TableCell align="right" className="tnum">
                      {num(p.fwd_pe)}
                    </TableCell>
                    <TableCell align="right" className="tnum">
                      {p.growth_pct !== undefined ? formatPct(p.growth_pct, { dp: 0 }) : '—'}
                    </TableCell>
                  </>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
    </Box>
  )
}

function InstructionButton({ instrumentId, current }: { instrumentId: string; current: string | null }) {
  const t = useT(researchMessages)
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(current ?? '')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    const res = await saveInstrumentInstructionAction({ instrumentId, text: text.trim() || null })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(text.trim() ? t.instructionSaved : t.instructionCleared)
    setOpen(false)
    router.refresh()
  }
  return (
    <>
      <Button size="small" variant={current ? 'outlined' : 'text'} startIcon={<EditNoteOutlinedIcon />} onClick={() => setOpen(true)}>
        {current ? t.instructionActive : t.instructionButton}
      </Button>
      <FormDialog open={open} onClose={() => setOpen(false)} title={t.instructionTitle} onSubmit={save} busy={busy}>
        <Typography variant="body2" color="text.secondary">
          {t.instructionHint}
        </Typography>
        <TextField
          label={t.instructionLabel}
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, INSTRUCTION_MAX_CHARS))}
          multiline
          minRows={4}
          fullWidth
          helperText={`${text.length} / ${INSTRUCTION_MAX_CHARS}`}
        />
      </FormDialog>
    </>
  )
}

export function AiAnalysisCard({ instrumentId, symbol, data }: { instrumentId: string; symbol: string; data: InstrumentAnalysis }) {
  const t = useT(researchMessages)
  const locale = useLocale()
  const a = data.latest
  const full = data.lastFull
  const action = (
    <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 0.75 }}>
      <InstructionButton instrumentId={instrumentId} current={data.instruction} />
      {data.ask.researchable && <AskAiButton instrumentId={instrumentId} symbol={symbol} ask={data.ask} />}
    </Stack>
  )

  return (
    <SectionCard title={t.cardTitle} action={action} id="ai-analysis">
      {!a ? (
        <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <Typography variant="body2" color="text.secondary">
            {t.cardEmpty}
          </Typography>
          {data.ask.connection === 'NONE' && (
            <LinkButton href={routes.aiPrompts()} size="small" variant="outlined">
              {t.cardEmptyCta}
            </LinkButton>
          )}
        </Stack>
      ) : (
        <Stack spacing={2.5}>
          {/* headline */}
          <Box sx={{ p: 2, borderRadius: 3, bgcolor: pastel.accent.bg }}>
            <Stack direction="row" sx={{ flexWrap: 'wrap', alignItems: 'center', columnGap: 1, rowGap: 0.75, mb: 1 }}>
              <ActionChip action={a.action} size="medium" />
              {a.prevAction && a.prevAction !== a.action && <PastelChip tone="coral">{t.changedFrom(t.action[a.prevAction])}</PastelChip>}
              {a.conviction !== null && (
                <Typography variant="caption" color="text.secondary" className="tnum">
                  {t.conviction} {t.convictionOf(a.conviction)}
                </Typography>
              )}
              {a.riskLevel && <RiskChip value={a.riskLevel} />}
              <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
                {t.depth[a.depth]} · {formatDate(a.asOf, locale)}
              </Typography>
            </Stack>
            <Typography sx={{ fontWeight: 600, lineHeight: 1.5 }}>{a.headline}</Typography>
            {a.recommendationId && (
              <Box sx={{ mt: 1 }}>
                <LinkButton href={routes.inbox(data.latestActionItemId ?? undefined)} size="small" variant="contained">
                  {t.openInbox}
                </LinkButton>
              </Box>
            )}
          </Box>

          <Grid container spacing={2.5}>
            <Grid size={{ xs: 12, md: 6 }}>
              <Stack spacing={2}>
                <Box>
                  <Sub>{t.newsToday}</Sub>
                  {a.news.length === 0 ? (
                    <Typography variant="body2" color="text.secondary">
                      {t.noNews}
                    </Typography>
                  ) : (
                    <Stack spacing={1.25}>
                      {a.news.map((n, i) => (
                        <Stack key={i} direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                          <Box sx={{ pt: 0.25 }}>
                            <Glyph icon={n.impact === 'POS' ? '🟢' : n.impact === 'NEG' ? '🔴' : '⚪'} />
                          </Box>
                          <Box sx={{ minWidth: 0 }}>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                              {n.url && /^https?:\/\//.test(n.url) ? (
                                <a href={n.url} target="_blank" rel="noreferrer noopener" style={{ color: 'inherit' }}>
                                  {n.title} <OpenInNewOutlinedIcon sx={{ fontSize: 12, verticalAlign: 'baseline' }} />
                                </a>
                              ) : (
                                n.title
                              )}
                            </Typography>
                            {n.summary && (
                              <Typography variant="caption" color="text.secondary" component="div">
                                {n.date ? `${formatDate(n.date, locale, 'dayMonth')} · ` : ''}
                                {n.summary}
                              </Typography>
                            )}
                          </Box>
                        </Stack>
                      ))}
                    </Stack>
                  )}
                </Box>
                {(a.rationale || a.thesisCheck) && (
                  <Stack spacing={1.5}>
                    {a.rationale && (
                      <Box>
                        <Sub>{t.rationale}</Sub>
                        <ReadableText text={a.rationale} />
                      </Box>
                    )}
                    {a.thesisCheck && (
                      <Box>
                        <Sub>{t.thesisCheck}</Sub>
                        <ReadableText text={a.thesisCheck} />
                      </Box>
                    )}
                  </Stack>
                )}
                {(a.risks.length > 0 || (a.depth === 'NEWS' && (full?.risks.length ?? 0) > 0)) && (
                  <Box>
                    <Sub>{t.risks}</Sub>
                    <Stack spacing={0.75}>
                      {(a.risks.length ? a.risks : full!.risks).map((r, i) => (
                        <Stack key={i} direction="row" spacing={1} sx={{ alignItems: 'baseline' }}>
                          <PastelChip tone={r.level ? RISK_TONE[r.level] : 'grey'}>{r.type ? t.riskType[r.type] : t.riskType.OTHER}</PastelChip>
                          <Typography variant="body2">{r.text}</Typography>
                        </Stack>
                      ))}
                    </Stack>
                  </Box>
                )}
              </Stack>
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <Sub>{t.topDown}</Sub>
              <TopDown full={a.depth === 'FULL' ? a : full} t={t} locale={locale} />
            </Grid>
          </Grid>

          {data.history.length > 1 && (
            <Box>
              <Sub>{t.history}</Sub>
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
                {[...data.history].reverse().map((h, i, arr) => {
                  const changed = i > 0 && arr[i - 1]!.action !== h.action
                  return (
                    <Stack key={h.asOf} spacing={0.25} sx={{ alignItems: 'center', opacity: changed || i === arr.length - 1 ? 1 : 0.6 }}>
                      <ActionChip action={h.action} />
                      <Typography variant="caption" color="text.secondary" className="tnum" sx={{ fontSize: '0.68rem' }}>
                        {formatDate(h.asOf, locale, 'dayMonth')}
                      </Typography>
                    </Stack>
                  )
                })}
              </Stack>
            </Box>
          )}

          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
            <LinkButton href={routes.aiReport(a.reportId)} size="small" variant="text">
              {t.openReport}
            </LinkButton>
            {a.sources.length > 0 && (
              <Typography variant="caption" color="text.secondary">
                {t.sources}:{' '}
                {a.sources.slice(0, 5).map((u, i) => (
                  <a key={u} href={u} target="_blank" rel="noreferrer noopener" style={{ color: 'inherit', marginRight: 6 }}>
                    [{i + 1}]
                  </a>
                ))}
              </Typography>
            )}
          </Stack>
        </Stack>
      )}

      <Box sx={{ mt: 2.5 }}>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
          <Typography variant="subtitle2">{t.followUpsTitle}</Typography>
          <AddFollowUpButton instrumentId={instrumentId} />
        </Stack>
        <FollowUpList items={data.followUps} />
      </Box>

      {a && (
        <Box sx={{ mt: 2 }}>
          <AiDisclaimer dense locale={locale} />
        </Box>
      )}
    </SectionCard>
  )
}

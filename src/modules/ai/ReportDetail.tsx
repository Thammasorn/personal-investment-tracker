'use client'
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined'
import EditNoteOutlinedIcon from '@mui/icons-material/EditNoteOutlined'
import LaunchOutlinedIcon from '@mui/icons-material/LaunchOutlined'
import Box from '@mui/material/Box'
import Divider from '@mui/material/Divider'
import Grid from '@mui/material/Grid'
import LinearProgress from '@mui/material/LinearProgress'
import MuiLink from '@mui/material/Link'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import ButtonBase from '@mui/material/ButtonBase'
import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatDateTime, formatNumber } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { RecommendationView, ReportDetail as Detail } from '@/server/ai/reports'
import { AiDisclaimer, EmptyState, KeyValue, LinkButton, PageHeader, PastelChip, PastelIcon, ReadableText, SectionCard, SeverityChip, StatusChip } from '@/ui'
import { KIND_TONE, STATUS_TONE, TYPE_ICON, TYPE_TONE, kindLabel, marketLabel, metricText, signalLabel, typeLabel } from './labels'
import { RecDecision } from './RecDecision'
import { askMessages } from './ask-messages'
import { MarkdownView } from './MarkdownView'
import { aiMessages } from './messages'
import { periodText } from './ReportList'
import { ActionChip } from './ResearchChips'
import { researchMessages } from './research-messages'
import { Glyph } from '@/ui/Glyph'

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function SourceLinks({ urls, max, mt = 1 }: { urls: string[]; /** show this many, then "+N แหล่ง" */ max?: number; mt?: number }) {
  const t = useT(aiMessages)
  const [all, setAll] = useState(false)
  if (urls.length === 0) return null
  const shown = all || !max || urls.length <= max ? urls : urls.slice(0, max)
  return (
    <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, mt }}>
      {shown.map((u) => (
        <MuiLink key={u} href={u} target="_blank" rel="noopener noreferrer" underline="none" title={u}>
          <PastelChip tone="sky" icon={<LaunchOutlinedIcon />}>
            {hostOf(u)}
          </PastelChip>
        </MuiLink>
      ))}
      {shown.length < urls.length && (
        <ButtonBase onClick={() => setAll(true)} sx={{ borderRadius: 999 }}>
          <PastelChip tone="grey">{t.moreSources(urls.length - shown.length)}</PastelChip>
        </ButtonBase>
      )}
    </Stack>
  )
}

/** AI confidence 0–1 as "มั่นใจ n/5" — in words too, not only the bar's colour. */
export const confidenceOutOf5 = (value: number) => Math.min(5, Math.max(1, Math.round(value * 5)))

function Confidence({ value, label }: { value: number | null; label: string }) {
  const t = useT(aiMessages)
  if (value === null) return null
  const pct = Math.round(value * 100)
  const n = confidenceOutOf5(value)
  return (
    <Box sx={{ mt: 1.5 }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', mb: 0.5 }}>
        <Typography variant="caption" color="text.secondary">
          {label}
        </Typography>
        <Typography variant="caption" className="tnum" sx={{ fontWeight: 600 }}>
          {t.confidenceOf(n)} · {pct}%
        </Typography>
      </Stack>
      <LinearProgress
        variant="determinate"
        value={pct}
        aria-label={t.confidenceAria(pct, n)}
        sx={{ height: 8, borderRadius: 99, bgcolor: 'var(--pt-grey-bg)', '& .MuiLinearProgress-bar': { borderRadius: 99, bgcolor: pct >= 70 ? 'var(--pt-mint)' : pct >= 40 ? 'var(--pt-butter)' : 'var(--pt-coral)' } }}
      />
    </Box>
  )
}

function targetLine(r: RecommendationView): string | null {
  const t = r.target as { from?: string; to?: string; symbol?: string; amount_thb?: number; units?: number; pct?: number }
  const parts: string[] = []
  if (t.from && t.to) parts.push(`${t.from} → ${t.to}`)
  else if (t.symbol) parts.push(t.symbol)
  if (typeof t.amount_thb === 'number') parts.push(`≈ ${formatNumber(t.amount_thb, 0)} บาท`)
  if (typeof t.units === 'number') parts.push(`${formatNumber(t.units, 4)} หน่วย`)
  if (typeof t.pct === 'number') parts.push(`${formatNumber(t.pct, 1)}%`)
  return parts.length ? parts.join(' · ') : null
}

function RecCard({ r, index }: { r: RecommendationView; index: number }) {
  const t = useT(aiMessages)
  const locale = useLocale()
  const line = targetLine(r)
  return (
    <Paper id={`rec-${index + 1}`} variant="outlined" sx={{ p: 2, scrollMarginTop: 80 }}>
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, alignItems: 'center' }}>
        <PastelChip tone={KIND_TONE[r.kind] ?? 'grey'}>{kindLabel(r.kind, locale)}</PastelChip>
        <SeverityChip severity={r.severity} locale={locale} />
        {r.action && <PastelChip tone={STATUS_TONE[r.action.status]}>{t.status[r.action.status]}</PastelChip>}
      </Stack>
      <Typography variant="subtitle1" sx={{ mt: 1, fontWeight: 700, lineHeight: 1.4 }}>
        {r.title}
      </Typography>
      {line && (
        <Typography variant="body2" color="text.secondary" className="tnum" sx={{ mt: 0.25 }}>
          {line}
        </Typography>
      )}
      {r.rationale && (
        <Box sx={{ mt: 1.25 }}>
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 0.5 }}>
            {t.rationale}
          </Typography>
          <ReadableText text={r.rationale} />
        </Box>
      )}
      {r.risks && (
        <Box sx={{ mt: 1, p: 1.25, borderRadius: 2, bgcolor: 'var(--pt-peach-bg)', color: 'var(--pt-peach-fg)' }}>
          <Typography variant="caption" component="div" sx={{ fontWeight: 600, mb: 0.5 }}>
            <Glyph icon="⚠️" /> {t.risks}
          </Typography>
          <ReadableText text={r.risks} />
        </Box>
      )}
      <Confidence value={r.confidence} label={t.confidence} />
      <SourceLinks urls={r.sources} />
      <Stack direction="row" sx={{ mt: 1.5, alignItems: 'flex-end', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
        {r.symbol && r.priceAtRec !== null ? (
          <Typography variant="caption" color="text.secondary" className="tnum">
            {t.priceAtRec}: {r.instrumentId ? <Link href={routes.instrument(r.instrumentId)}>{r.symbol}</Link> : r.symbol} {formatNumber(r.priceAtRec, r.priceAtRec < 10 ? 4 : 2)}
          </Typography>
        ) : (
          <span />
        )}
        {/* AI-05: decide right here — same decision as the inbox card */}
        <RecDecision r={r} />
      </Stack>
    </Paper>
  )
}

export function ReportDetail({ report, askAi }: { report: Detail; /** AI-18: the "ถาม AI เรื่องนี้" card of this report (a server component) */ askAi?: ReactNode }) {
  const ta = useT(askMessages)
  const t = useT(aiMessages)
  const tr = useT(researchMessages)
  const locale = useLocale()
  const r = report
  return (
    <>
      <Box sx={{ mb: 1 }}>
        <LinkButton href={routes.ai()} size="small" startIcon={<ArrowBackOutlinedIcon />} sx={{ ml: -1 }}>
          {t.back}
        </LinkButton>
      </Box>
      <PageHeader
        icon={
          <PastelIcon tone={TYPE_TONE[r.type]} size={40}>
            {TYPE_ICON[r.type]}
          </PastelIcon>
        }
        title={typeLabel(r.type, locale)}
        subtitle={periodText(r, locale)}
        actions={
          r.notePageId ? (
            <LinkButton href={routes.note(r.notePageId)} variant="outlined" startIcon={<EditNoteOutlinedIcon />}>
              {t.openNote}
            </LinkButton>
          ) : undefined
        }
      />
      <Stack spacing={2}>
        <AiDisclaimer locale={locale} />
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, md: 8 }}>
            <Stack spacing={2}>
              <SectionCard title={t.summary} tone={TYPE_TONE[r.type]}>
                <Box component="ol" sx={{ m: 0, pl: 2.5, '& li': { mb: 0.75 } }}>
                  {r.summary.map((s, i) => (
                    <li key={i}>
                      <Typography variant="body1" sx={{ fontWeight: 500 }}>
                        {s}
                      </Typography>
                    </li>
                  ))}
                </Box>
              </SectionCard>

              {r.questionAnswers.length > 0 && (
                <SectionCard title={ta.answeredHere} subtitle={ta.answeredHereHint}>
                  <Stack spacing={2} divider={<Box sx={{ borderTop: 1, borderColor: 'divider' }} />}>
                    {r.questionAnswers.map((a) => (
                      <Box key={a.id} data-testid="report-answer">
                        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5, mb: 0.75 }}>
                          <PastelChip tone="grey">{ta.scope[a.scopeType]}</PastelChip>
                          {a.scopeLabel && (
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                              {a.scopeLabel}
                            </Typography>
                          )}
                        </Stack>
                        <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.75, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                          {a.question}
                        </Typography>
                        <ReadableText text={a.answer} />
                        <LinkButton href={a.href} size="small" sx={{ mt: 0.5, ml: -0.75 }}>
                          {ta.openThread}
                        </LinkButton>
                      </Box>
                    ))}
                  </Stack>
                </SectionCard>
              )}

              {(r.type !== 'QUESTION_ANSWERS' || r.recommendations.length > 0) && (
                <SectionCard title={t.recommendations} subtitle={r.recommendations.length ? t.recommendationsHint : undefined}>
                  {r.recommendations.length === 0 ? (
                    <EmptyState compact icon="🌿" title={t.noRecs} />
                  ) : (
                    <Stack spacing={1.5}>
                      {r.recommendations.map((rec, i) => (
                        <RecCard key={rec.id} r={rec} index={i} />
                      ))}
                    </Stack>
                  )}
                </SectionCard>
              )}

              {r.portfolioFindings.length > 0 && (
                <SectionCard title={t.portfolioFindings}>
                  <Stack divider={<Divider flexItem />} spacing={1.25}>
                    {r.portfolioFindings.map((f, i) => (
                      <Box key={i}>
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
                          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                            {f.portfolioId ? (
                              <Link href={routes.portfolio(f.portfolioId)}>{f.label}</Link>
                            ) : (
                              <Box component="span" title={t.portfolioGoneHint} sx={{ color: 'text.secondary' }}>
                                {t.portfolioGone}
                              </Box>
                            )}
                          </Typography>
                          {f.status && <StatusChip status={f.status} locale={locale} />}
                        </Stack>
                        <Box sx={{ mt: 0.5 }}>
                          <ReadableText text={f.finding} />
                        </Box>
                        {Object.keys(f.metrics).length > 0 && (
                          <Stack direction="row" sx={{ mt: 0.75, flexWrap: 'wrap', gap: 0.75 }}>
                            {Object.entries(f.metrics).map(([k, v]) => (
                              <PastelChip key={k} tone="grey">
                                <span className="tnum">{metricText(k, v, locale)}</span>
                              </PastelChip>
                            ))}
                          </Stack>
                        )}
                      </Box>
                    ))}
                  </Stack>
                </SectionCard>
              )}

              {r.holdingFindings.length > 0 && (
                <SectionCard title={t.holdingFindings}>
                  <Stack divider={<Divider flexItem />} spacing={1.25}>
                    {r.holdingFindings.map((h, i) => (
                      <Box key={i}>
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
                          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                            {h.instrumentId ? <Link href={routes.instrument(h.instrumentId)}>{h.symbol}</Link> : h.symbol}
                          </Typography>
                          {h.market && <PastelChip tone="grey">{marketLabel(h.market, locale)}</PastelChip>}
                          {h.signal && <PastelChip tone="butter">{signalLabel(h.signal, locale)}</PastelChip>}
                        </Stack>
                        <Box sx={{ mt: 0.5 }}>
                          <ReadableText text={h.finding} />
                        </Box>
                        <SourceLinks urls={h.sources} />
                      </Box>
                    ))}
                  </Stack>
                </SectionCard>
              )}

              {r.assetAnalyses.length > 0 && (
                <SectionCard
                  title={tr.assetsTitle}
                  action={
                    <LinkButton href={routes.aiAssets()} size="small">
                      {tr.assetsNav} →
                    </LinkButton>
                  }
                >
                  <Stack divider={<Divider flexItem />} spacing={1}>
                    {r.assetAnalyses.map((a, i) => (
                      <Stack key={i} direction="row" spacing={1.25} sx={{ alignItems: 'flex-start' }}>
                        <Box sx={{ width: 96, flexShrink: 0 }}>
                          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                            {a.instrumentId ? <Link href={routes.instrument(a.instrumentId)}>{a.symbol}</Link> : a.symbol}
                          </Typography>
                          {a.depth === 'FULL' && (
                            <Typography variant="caption" color="text.secondary">
                              {tr.depth.FULL}
                            </Typography>
                          )}
                        </Box>
                        <ActionChip action={a.action} />
                        <Typography variant="body2" sx={{ minWidth: 0 }}>
                          {a.headline}
                        </Typography>
                      </Stack>
                    ))}
                  </Stack>
                </SectionCard>
              )}

              {r.allocationReview && (
                <SectionCard
                  title={tr.levelsTitle}
                  action={
                    <LinkButton href={routes.aiPortfolio()} size="small">
                      {tr.portfolioNav} →
                    </LinkButton>
                  }
                >
                  <Stack spacing={1.25}>
                    {(r.allocationReview.levels ?? []).map((l, i) => (
                      <Stack key={i} direction="row" spacing={1} sx={{ alignItems: 'baseline', flexWrap: 'wrap', rowGap: 0.5 }}>
                        {l.verdict && <StatusChip status={l.verdict} locale={locale} />}
                        <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                          {l.level === 'TOTAL' ? tr.levelTotal : (r.portfolioFindings.find((f) => f.ref === l.portfolio_ref)?.label ?? t.portfolioGone)}
                        </Typography>
                        <Typography variant="body2">{l.headline}</Typography>
                      </Stack>
                    ))}
                    {(r.allocationReview.rotation_plan ?? []).length > 0 && (
                      <Box>
                        <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                          {tr.rotationTitle}
                        </Typography>
                        {r.allocationReview.rotation_plan!.map((x, i) => (
                          <Typography key={i} variant="body2">
                            • <b>{x.from?.symbol ?? x.from?.label ?? (x.from?.portfolio_ref ? (r.portfolioFindings.find((f) => f.ref === x.from?.portfolio_ref)?.label ?? t.portfolioGone) : '?')} → {x.to?.symbol ?? x.to?.category ?? x.to?.label ?? '?'}</b> ({x.priority === 'NOW' ? tr.rotationNow : tr.rotationPrepare}) — {x.reason}
                          </Typography>
                        ))}
                      </Box>
                    )}
                  </Stack>
                </SectionCard>
              )}

              {r.followUps.length > 0 && (
                <SectionCard title={tr.followUpsTitle} subtitle={tr.followUpsHint}>
                  <Stack spacing={0.75}>
                    {r.followUps.map((f, i) => (
                      <Typography key={i} variant="body2">
                        <span className="tnum" style={{ fontWeight: 600 }}>
                          {formatDate(f.dueDate, locale, 'dayMonth')}
                        </span>
                        {f.symbol && ` · ${f.symbol}`} — {f.task}
                      </Typography>
                    ))}
                  </Stack>
                </SectionCard>
              )}

              {r.watchlistSignals.length > 0 && (
                <SectionCard title={t.buyPlans} subtitle={t.buyPlansHint}>
                  <Stack divider={<Divider flexItem />} spacing={1.25}>
                    {r.watchlistSignals.map((w, i) => (
                      <Box key={i}>
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
                          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                            {w.instrumentId ? <Link href={routes.instrument(w.instrumentId)}>{w.symbol}</Link> : w.symbol}
                          </Typography>
                          <PastelChip tone={w.met === true ? 'mint' : w.met === false ? 'coral' : 'grey'}>
                            {w.met === true ? t.signalMet : w.met === false ? t.signalNotMet : t.signalUnknown}
                          </PastelChip>
                          {w.value && (
                            <Typography variant="caption" color="text.secondary" className="tnum">
                              {w.value}
                            </Typography>
                          )}
                        </Stack>
                        {w.note && (
                          <Typography variant="body2" sx={{ mt: 0.5, whiteSpace: 'pre-line' }}>
                            {w.note}
                          </Typography>
                        )}
                        <SourceLinks urls={w.sources} />
                      </Box>
                    ))}
                  </Stack>
                </SectionCard>
              )}

              {r.bodyMarkdown?.trim() && (
                <SectionCard title={t.fullAnalysis}>
                  <MarkdownView markdown={r.bodyMarkdown} />
                </SectionCard>
              )}

              {askAi}
            </Stack>
          </Grid>

          <Grid size={{ xs: 12, md: 4 }}>
            <Stack spacing={2}>
              {r.marketContext && (
                <SectionCard title={t.marketContext}>
                  <ReadableText text={r.marketContext} />
                </SectionCard>
              )}
              <SectionCard title={t.sources}>
                {r.sources.length ? (
                  <SourceLinks urls={r.sources} max={8} mt={0} />
                ) : (
                  <Typography variant="body2" color="text.secondary">
                    {t.noSources}
                  </Typography>
                )}
              </SectionCard>
              <SectionCard>
                <KeyValue label={t.received} value={formatDateTime(r.receivedAt, locale)} />
                {r.generatedAt && <KeyValue label={t.generated} value={formatDateTime(r.generatedAt, locale)} />}
                {r.periodStart && <KeyValue label={t.period} value={periodText(r, locale)} />}
                {r.notePageId && (
                  <>
                    <Divider sx={{ my: 1.5 }} />
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                      {t.noteHint}
                    </Typography>
                    <LinkButton href={routes.note(r.notePageId)} variant="outlined" fullWidth startIcon={<EditNoteOutlinedIcon />}>
                      {t.openNote}
                    </LinkButton>
                  </>
                )}
              </SectionCard>
            </Stack>
          </Grid>
        </Grid>
      </Stack>
    </>
  )
}

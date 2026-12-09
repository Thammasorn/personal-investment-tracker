'use client'
import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import FormControlLabel from '@mui/material/FormControlLabel'
import Grid from '@mui/material/Grid'
import LinearProgress from '@mui/material/LinearProgress'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import type { ReactNode } from 'react'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatDateTime, formatMoney, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { HygieneStepItem, MonthlyReviewData } from '@/server/review/data'
import type { HygieneDecision, HygieneEntry } from '@/server/review/state'
import type { PastelName } from '@/theme/tokens'
import { DataAsOf, EmptyState, LinkButton, Money, PastelChip, SectionCard } from '@/ui'
import { AiViewChip } from '@/modules/ai/ResearchChips'
import { reviewMessages } from './messages'
import { ResultCard } from './ResultCard'
import { useReviewSession } from './useReviewSession'
import { ReviewDone, WizardShell } from './WizardShell'
import { Glyph } from '@/ui/Glyph'

const VERDICT_TONE: Record<string, PastelName> = { ACHIEVED: 'mint', ON_TRACK: 'mint', AT_RISK: 'butter', BEHIND: 'coral', OVERDUE: 'coral' }
const DECISIONS: HygieneDecision[] = ['KEEP', 'ADD', 'TRIM']

function Unavailable() {
  const t = useT(reviewMessages)
  return <Alert severity="info">{t.unavailable}</Alert>
}

function Row({ children }: { children: ReactNode }) {
  return <Box sx={{ py: 1.25, borderTop: '1px solid', borderColor: 'divider', '&:first-of-type': { borderTop: 0, pt: 0 } }}>{children}</Box>
}

/** REV-02 — 15-minute monthly review: goals → drift → hygiene → tax funds → buckets → IPS → finish. */
export function MonthlyWizard({ data }: { data: MonthlyReviewData }) {
  const t = useT(reviewMessages)
  const locale = useLocale()
  const steps = t.mSteps
  const { period } = data
  const s = useReviewSession('MONTHLY', period.periodKey, data.session?.state, steps.length)
  const subtitle = t.periodMonth(formatDate(period.start, locale, 'monthYear'))

  if (data.session?.completedAt) {
    return (
      <>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 700, mb: 0.5 }}>
          {t.monthlyTitle}
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          {subtitle}
        </Typography>
        <ReviewDone
          completedAt={formatDateTime(data.session.completedAt, locale)}
          notePageId={data.session.notePageId}
          noteHref={data.session.notePageId ? routes.note(data.session.notePageId) : null}
          hubHref={routes.review()}
        />
      </>
    )
  }

  const hygieneState = s.state.hygiene ?? []
  const decisionFor = (h: HygieneStepItem) => hygieneState.find((x) => x.instrumentId === h.instrumentId && x.portfolioId === h.portfolioId)
  function setHygiene(h: HygieneStepItem, patch: Partial<Pick<HygieneEntry, 'decision' | 'note'>>, persist: boolean) {
    const cur = decisionFor(h)
    const decision = patch.decision ?? cur?.decision
    if (!decision) return
    const entry: HygieneEntry = {
      instrumentId: h.instrumentId,
      portfolioId: h.portfolioId,
      symbol: h.symbol,
      decision,
      note: (patch.note ?? cur?.note)?.slice(0, 500) || undefined,
    }
    const rest = hygieneState.filter((x) => !(x.instrumentId === h.instrumentId && x.portfolioId === h.portfolioId))
    s.update({ hygiene: [...rest, entry] }, persist)
  }

  const body = (() => {
    switch (s.state.step) {
      case 0:
        return (
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, md: 5 }}>
              <ResultCard title={t.monthResult(formatDate(`${data.resultMonth}-01`, locale, 'monthYear'))} result={data.result} />
            </Grid>
            <Grid size={{ xs: 12, md: 7 }}>
              <SectionCard
                title={t.goalsTitle}
                action={
                  <LinkButton href={routes.goals()} size="small" endIcon={<ChevronRightOutlinedIcon />}>
                    {t.openPage}
                  </LinkButton>
                }
                sx={{ height: '100%' }}
              >
                {data.goals === null ? (
                  <Unavailable />
                ) : data.goals.length === 0 ? (
                  <EmptyState compact icon="🎯" title={t.goalsEmpty} action={<LinkButton href={routes.goals()}>{t.goalsCta}</LinkButton>} />
                ) : (
                  data.goals.map((g) => (
                    <Row key={g.id}>
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 0.5 }}>
                        <Typography variant="subtitle2" noWrap>
                          {g.icon ? <Glyph icon={g.icon} sx={{ mr: 0.5 }} /> : null}
                          {g.name}
                        </Typography>
                        <PastelChip tone={VERDICT_TONE[g.verdict] ?? 'grey'} size="small">
                          {t.verdict[g.verdict] ?? g.verdict}
                        </PastelChip>
                      </Stack>
                      <LinearProgress variant="determinate" value={Math.min(100, Math.max(0, g.progressPct))} sx={{ height: 8, borderRadius: 4, mb: 0.5 }} />
                      <Typography variant="caption" color="text.secondary" component="div" data-private>
                        {t.goalLine(formatMoney(g.currentValueThb, { dp: 0 }), formatMoney(g.targetAmount, { dp: 0 }), formatDate(g.targetDate, locale, 'monthYear'))}
                        {' · '}
                        {formatPct(g.progressPct, { dp: 0 })}
                        {g.extraMonthlyNeeded > 0 ? ` · ${t.extraNeeded(formatMoney(g.extraMonthlyNeeded, { dp: 0 }))}` : ''}
                      </Typography>
                    </Row>
                  ))
                )}
              </SectionCard>
            </Grid>
          </Grid>
        )
      case 1:
        return (
          <SectionCard title={t.driftTitle} subtitle={t.driftHelp}>
            {data.drift === null ? (
              <Unavailable />
            ) : data.drift.length === 0 ? (
              <EmptyState compact icon="⚖️" title={t.driftEmpty} />
            ) : (
              data.drift.map((d) => (
                <Row key={d.portfolioId}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, gap: 1 }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        <Typography variant="subtitle2">{d.portfolioName}</Typography>
                        {d.hasTargets && (
                          <PastelChip tone={d.outOfBand ? 'coral' : 'mint'} size="small">
                            {d.outOfBand && d.worst
                              ? t.driftOut(d.worst.label, formatPct(d.worst.driftPct, { dp: 1, sign: true }))
                              : t.driftOk(formatPct(d.bandPct, { dp: 0 }))}
                          </PastelChip>
                        )}
                      </Stack>
                      <Typography variant="caption" color="text.secondary" component="div" data-private>
                        {!d.hasTargets
                          ? t.driftNoTargets
                          : d.needsTrades
                            ? t.driftTrades(formatMoney(d.totalSellThb, { dp: 0 }), formatMoney(d.totalBuyThb, { dp: 0 }))
                            : ''}
                      </Typography>
                    </Box>
                    <LinkButton href={routes.strategy(d.portfolioId)} size="small" variant={d.outOfBand ? 'contained' : 'text'} endIcon={<ChevronRightOutlinedIcon />}>
                      {t.openStrategy}
                    </LinkButton>
                  </Stack>
                </Row>
              ))
            )}
          </SectionCard>
        )
      case 2: {
        const items = data.hygiene
        const decidedCount = items ? items.filter((h) => decisionFor(h)).length : 0
        return (
          <SectionCard
            title={t.hygieneTitle}
            subtitle={t.hygieneHelp}
            action={
              <LinkButton href={routes.hygiene()} size="small" endIcon={<ChevronRightOutlinedIcon />}>
                {t.openHygiene}
              </LinkButton>
            }
          >
            {data.tooMany.map((m) => (
              <Alert key={m.portfolioName} severity="warning" sx={{ mb: 1.5 }}>
                {t.tooMany(m.portfolioName, m.holdingCount, m.maxHoldings === null ? '–' : String(m.maxHoldings))}
              </Alert>
            ))}
            {items === null ? (
              <Unavailable />
            ) : items.length === 0 ? (
              <EmptyState compact icon="🧹" title={t.hygieneEmpty} />
            ) : (
              <>
                <Typography variant="body2" sx={{ mb: 1, fontWeight: 500 }}>
                  {t.hygieneDecided(decidedCount, items.length)}
                </Typography>
                {items.map((h) => {
                  const cur = decisionFor(h)
                  return (
                    <Row key={`${h.portfolioId}:${h.instrumentId}`}>
                      <Stack direction={{ xs: 'column', md: 'row' }} sx={{ gap: 1.5, justifyContent: 'space-between' }} data-testid="hygiene-item">
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Stack direction="row" useFlexGap spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
                            <Typography variant="subtitle2">{h.symbol}</Typography>
                            <Typography variant="caption" color="text.secondary">
                              {h.portfolioName} · {t.weight(formatPct(h.weightPct, { dp: 1 }))}
                            </Typography>
                          </Stack>
                          {h.reasons.map((r, i) => (
                            <Typography key={i} variant="caption" color="text.secondary" component="div">
                              • {r[locale]}
                            </Typography>
                          ))}
                          <Box sx={{ mt: 0.5 }}>
                            {h.ai ? (
                              <AiViewChip view={h.ai} />
                            ) : (
                              <Typography variant="caption" color="text.secondary" component="div">
                                <Glyph icon="✨" /> {t.aiPending}
                              </Typography>
                            )}
                          </Box>
                        </Box>
                        <Stack spacing={1} sx={{ minWidth: { md: 300 } }}>
                          <ToggleButtonGroup
                            exclusive
                            size="small"
                            color="primary"
                            fullWidth
                            value={cur?.decision ?? null}
                            onChange={(_, v: HygieneDecision | null) => v && setHygiene(h, { decision: v }, true)}
                            sx={{ '& .MuiToggleButton-root': { textTransform: 'none' } }}
                          >
                            {DECISIONS.map((d) => (
                              <ToggleButton key={d} value={d} data-testid={`hygiene-${d}`}>
                                {t.hygieneChoice[d]}
                              </ToggleButton>
                            ))}
                          </ToggleButtonGroup>
                          {cur && (
                            <TextField
                              size="small"
                              placeholder={t.reasonNote}
                              value={cur.note ?? ''}
                              onChange={(e) => setHygiene(h, { note: e.target.value }, false)}
                              onBlur={() => s.update({}, true)}
                            />
                          )}
                        </Stack>
                      </Stack>
                    </Row>
                  )
                })}
              </>
            )}
          </SectionCard>
        )
      }
      case 3: {
        const tax = data.tax
        return (
          <SectionCard
            title={t.taxTitle(tax?.taxYear ?? Number(data.today.slice(0, 4)))}
            action={
              <LinkButton href={routes.tax(tax?.taxYear)} size="small" endIcon={<ChevronRightOutlinedIcon />}>
                {t.openTax}
              </LinkButton>
            }
          >
            {!tax ? (
              <Alert severity="info">{t.taxUnavailable}</Alert>
            ) : !tax.hasConfig ? (
              <Alert severity="warning">{t.taxNoConfig}</Alert>
            ) : (
              <Stack spacing={1.5}>
                <Stack direction="row" useFlexGap spacing={4} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
                  <Box>
                    <Typography variant="caption" color="text.secondary">
                      {t.taxBought}
                    </Typography>
                    <Money value={tax.boughtTotal} dp={0} component="div" sx={{ fontSize: 22, fontWeight: 700 }} />
                  </Box>
                  <Box>
                    <Typography variant="caption" color="text.secondary">
                      {t.taxRoom}
                    </Typography>
                    <Money value={tax.totalRoom} dp={0} component="div" sx={{ fontSize: 22, fontWeight: 700 }} />
                  </Box>
                </Stack>
                {tax.totalSaving > 0 && (
                  <Typography variant="body2" data-private>
                    {t.taxSaving(formatMoney(tax.totalSaving, { dp: 0 }))}
                  </Typography>
                )}
                {tax.missingToGoal > 0 && (
                  <Typography variant="body2" color="text.secondary" data-private>
                    {t.taxMissing(formatMoney(tax.missingToGoal, { dp: 0 }))}
                  </Typography>
                )}
                {tax.rooms.map((r) => (
                  <Row key={r.fundType}>
                    <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 1 }}>
                      <Typography variant="body2" noWrap>
                        {r.label}
                      </Typography>
                      <Typography variant="body2" className="tnum" data-private sx={{ flexShrink: 0 }}>
                        {formatMoney(r.bought, { dp: 0 })} · {t.taxRoom} {formatMoney(r.room, { dp: 0 })}
                      </Typography>
                    </Stack>
                  </Row>
                ))}
              </Stack>
            )}
          </SectionCard>
        )
      }
      case 4:
        return (
          <SectionCard
            title={t.bucketsTitle}
            action={
              <LinkButton href={routes.buckets()} size="small" endIcon={<ChevronRightOutlinedIcon />}>
                {t.openBuckets}
              </LinkButton>
            }
          >
            {data.buckets === null ? (
              <Unavailable />
            ) : data.buckets.length === 0 ? (
              <EmptyState compact icon="🪣" title={t.bucketsEmpty} />
            ) : (
              data.buckets.map((b) => (
                <Row key={b.id}>
                  <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 0.5 }}>
                    <Typography variant="subtitle2" noWrap>
                      {b.icon ? <Glyph icon={b.icon} sx={{ mr: 0.5 }} /> : null}
                      {b.name}
                    </Typography>
                    <PastelChip tone={b.onTrack ? 'mint' : 'coral'} size="small">
                      {b.onTrack ? t.bucketOnTrack : t.bucketShort(formatMoney(b.projectedShortfall, { dp: 0 }))}
                    </PastelChip>
                  </Stack>
                  <LinearProgress variant="determinate" value={Math.min(100, Math.max(0, b.progressPct))} sx={{ height: 8, borderRadius: 4, mb: 0.5 }} />
                  <Typography variant="caption" color="text.secondary" component="div" data-private>
                    {formatMoney(b.balance, { dp: 0 })} / {formatMoney(b.targetAmount, { dp: 0 })} · {t.bucketDue(formatDate(b.dueDate, locale, 'medium'), b.monthsLeft)}
                  </Typography>
                  {b.contributionOverdue && (
                    <Typography variant="caption" sx={{ color: 'warning.main' }} component="div">
                      {t.bucketContribution}
                    </Typography>
                  )}
                  {b.glide !== 'NONE' && (
                    <Typography variant="caption" sx={{ color: b.glide === 'CRITICAL' ? 'error.main' : 'warning.main' }} component="div">
                      {t.bucketGlide}
                    </Typography>
                  )}
                </Row>
              ))
            )}
          </SectionCard>
        )
      case 5:
        return (
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, md: 6 }}>
              <SectionCard title={t.ipsTitle} subtitle={t.ipsHelp} sx={{ height: '100%' }}>
                <FormControlLabel
                  control={<Switch checked={!!s.state.ipsChange} onChange={(e) => s.update({ ipsChange: e.target.checked }, true)} />}
                  label={t.ipsSwitch}
                />
                {s.state.ipsChange && (
                  <Stack spacing={1} sx={{ mt: 1.5 }}>
                    {data.portfolios.map((p) => (
                      <LinkButton key={p.id} href={routes.strategy(p.id)} variant="outlined" endIcon={<ChevronRightOutlinedIcon />} sx={{ justifyContent: 'space-between' }}>
                        {p.name}
                      </LinkButton>
                    ))}
                  </Stack>
                )}
              </SectionCard>
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <SectionCard title={t.noteLabel} sx={{ height: '100%' }}>
                <TextField
                  multiline
                  minRows={4}
                  fullWidth
                  placeholder={t.notePlaceholder}
                  value={s.state.note ?? ''}
                  onChange={(e) => s.update({ note: e.target.value.slice(0, 5000) })}
                  onBlur={() => s.update({}, true)}
                  slotProps={{ htmlInput: { 'data-testid': 'review-note' } }}
                />
              </SectionCard>
            </Grid>
          </Grid>
        )
      default:
        return (
          <SectionCard title={t.finishTitle} subtitle={t.finishBody}>
            <Stack spacing={1}>
              {data.hygiene && data.hygiene.length > 0 && (
                <Typography variant="body2">{t.hygieneDecided(hygieneState.length, data.hygiene.length)}</Typography>
              )}
              {hygieneState.length > 0 && (
                <Stack direction="row" useFlexGap spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
                  {hygieneState.map((h) => (
                    <PastelChip key={`${h.portfolioId}:${h.instrumentId}`} tone={h.decision === 'TRIM' ? 'peach' : h.decision === 'ADD' ? 'sky' : 'mint'} size="small">
                      {h.symbol} · {t.hygieneChoice[h.decision]}
                    </PastelChip>
                  ))}
                </Stack>
              )}
              {s.state.ipsChange && <Typography variant="body2">{t.ipsSwitch}</Typography>}
              {s.state.note?.trim() && (
                <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap' }}>
                  “{s.state.note.trim()}”
                </Typography>
              )}
            </Stack>
          </SectionCard>
        )
    }
  })()

  return (
    <>
      <WizardShell
        title={t.monthlyTitle}
        subtitle={subtitle}
        minutes={15}
        steps={steps}
        step={s.state.step}
        onStep={s.goTo}
        onFinish={() => void s.finish(t.finishedToast)}
        finishing={s.finishing}
      >
        {body}
      </WizardShell>
      <Box sx={{ mt: 1.5 }}>
        <DataAsOf date={data.priceAsOf} locale={locale} />
      </Box>
    </>
  )
}

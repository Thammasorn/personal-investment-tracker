/**
 * AI-01 — anonymised portfolio snapshot for Claude (`GET /api/ai/snapshot`).
 *
 * No personal data: no user name / e-mail, no account numbers, no institution names; free texts
 * written by the user (portfolio / bucket / goal labels, thesis notes) are scrubbed of e-mails,
 * long digit runs and the owner's name. Portfolios and buckets carry a stable `ref`
 * ("us-stock-1") and their `id`; a report may use either as `portfolio_ref` / `bucket_ref`.
 *
 * Module summaries (tax, buckets, goals, watch) are optional: a module that fails or does not
 * expose its contract yet is left out and named in `notes`.
 */
import { desc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { aiReports, user } from '@/db/schema'
import {
  SNAPSHOT_VERSION,
  portfolioRefs,
  scrubText,
  type AiSnapshot,
  type SnapshotBucket,
  type SnapshotExposureLevel,
  type SnapshotExposures,
  type SnapshotGoal,
  type SnapshotGoalChance,
  type SnapshotPortfolio,
  type SnapshotTax,
} from '@/domain/ai-report'
import { frameworkText, resolveResearchSettings } from '@/domain/ai-research'
import { todayBkk, yearOf } from '@/domain/dates'
import type { ExposureLevel } from '@/domain/exposure'
import { eventTiming } from '@/domain/goal-plan'
import { listActions } from '@/server/core/inbox'
import { macroForAi } from '@/server/market/macro'
import { getSettings } from '@/server/core/settings'
import { computeValuation, type Valuation } from '@/server/core/valuation'

const r2 = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? 0 : Math.round(n * 100) / 100)
const r2n = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? null : Math.round(n * 100) / 100)

async function optional<T>(name: string, notes: string[], fn: () => Promise<T | null | undefined>): Promise<T | null> {
  try {
    const out = await fn()
    if (out === null || out === undefined) notes.push(`${name}: not available`)
    return out ?? null
  } catch (e) {
    console.warn(`[ai/snapshot] ${name} unavailable`, e)
    notes.push(`${name}: not available`)
    return null
  }
}

export async function buildSnapshot(userId: string, opts: { valuation?: Valuation } = {}): Promise<AiSnapshot> {
  const notes: string[] = []
  const [valuation, settings, owner] = await Promise.all([
    opts.valuation ?? computeValuation(userId),
    getSettings(userId),
    db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, userId)),
  ])
  const names = [owner[0]?.name ?? '', ...(owner[0]?.name ?? '').split(/\s+/).filter((p) => p.length >= 3)]
  const scrub = (s: string | null | undefined) => scrubText(s, names)
  const today = valuation.today
  const refs = portfolioRefs(valuation.portfolios)

  /* ── optional module summaries ── */
  const [drift, policies, health, theses, taxSummary, taxPlanner, monitor, buckets, goals] = await Promise.all([
    optional('drift', notes, async () => (await import('@/server/goals')).getDriftReports?.(userId, valuation)),
    optional('ips', notes, async () => (await import('@/server/goals')).getCurrentPolicies?.(userId)),
    optional('health', notes, async () => (await import('@/server/watch')).getHealthReport?.(userId, valuation)),
    optional('thesis', notes, async () => (await import('@/server/watch')).listTheses?.(userId, valuation)),
    optional('tax', notes, async () => (await import('@/server/tax')).getTaxSummary?.(userId, yearOf(today))),
    optional('tax_lots', notes, async () => (await import('@/server/tax')).getTaxPlanner?.(userId, yearOf(today))),
    optional('tax_funds', notes, async () => (await import('@/server/tax/monitor')).buildFundMonitor?.(userId, valuation, settings)),
    optional('buckets', notes, async () => (await import('@/server/buckets')).getBucketSummaries?.(userId)),
    optional('goals', notes, async () => (await import('@/server/goals')).getGoalSummaries?.(userId, valuation)),
  ])
  // GOAL-09: the Monte Carlo of each goal (a failure leaves `monte_carlo` null)
  const goalRisk = goals?.length
    ? await optional('goal_risk', notes, async () => (await import('@/server/goals')).getGoalRiskModels?.(userId, goals, valuation, settings))
    : undefined
  const watch = await optional('watchlist', notes, async () => (await import('@/server/watch/ai-contract')).getWatchlistForAi?.(userId))
  const [exposure, followUps] = await Promise.all([
    optional('exposures', notes, async () => (await import('@/server/watch/exposure')).getExposure?.(userId, { valuation })),
    optional('follow_ups', notes, async () => {
      // GOAL-10: goal review requests are answered by GOAL_PLAN_REVIEW only (via goal-context)
      const f = await import('./followups')
      return (await f.listFollowUps(userId, { status: ['OPEN'] })).filter((x) => !f.isGoalRequest(x))
    }),
  ])

  const healthBy = new Map((health?.rows ?? []).map((h) => [`${h.portfolioId}:${h.instrumentId}`, h.score]))
  const thesisBy = new Map((theses ?? []).filter((t) => t.thesis).map((t) => [t.instrumentId, t.thesis!]))
  const driftBy = new Map((drift ?? []).map((d) => [d.portfolioId, d]))
  const hygieneBy = new Map((health?.hygiene ?? []).map((h) => [h.portfolioId, h.flags]))

  // GOAL-08: goals and portfolios point at each other — a goal owns a share of a portfolio
  const goalRefs = new Map((goals ?? []).map((g, i) => [g.id, `goal-${i + 1}`]))
  const bucketPortfolio = new Map((buckets ?? []).map((b) => [b.id, b.portfolioId]))
  const bucketBacked = new Set(bucketPortfolio.values())
  const fundedPortfolio = (l: { kind: 'PORTFOLIO' | 'BUCKET'; id: string }) => (l.kind === 'PORTFOLIO' ? l.id : (bucketPortfolio.get(l.id) ?? null))
  const goalsOf = (portfolioId: string): SnapshotPortfolio['goals'] =>
    (goals ?? []).flatMap((g) =>
      g.links
        .filter((l) => fundedPortfolio(l) === portfolioId && (l.kind === 'PORTFOLIO' || l.valueThb > 0))
        .map((l) => ({ goal_ref: goalRefs.get(g.id)!, label: scrub(g.name), share_pct: l.sharePct ?? 100, value_thb: r2(l.valueThb) })),
    )

  const portfolios: SnapshotPortfolio[] = valuation.portfolios.map((p) => {
    const ips = policies?.get(p.id) ?? null
    const funds = goalsOf(p.id)
    const d = driftBy.get(p.id)
    const symbolOf = new Map(p.holdings.map((h) => [h.instrumentId, h.symbol]))
    return {
      ref: refs.get(p.id)!,
      id: p.id,
      type: p.type,
      label: scrub(p.name),
      currency: p.currency,
      value_thb: r2(p.valueThb),
      cost_thb: r2(p.costThb),
      weight_of_total_pct: r2(p.weightOfTotalPct),
      unrealized_pct: r2(p.unrealizedPct),
      drawdown_pct: r2(p.drawdownPct),
      ytd_pct: r2(p.ytd.pct),
      cash: r2(p.cash),
      price_as_of: p.priceAsOf,
      ips: ips
        ? {
            objective: scrub(ips.objective),
            horizon_months: ips.horizonMonths,
            rebalance_band_pct: ips.rebalanceBandPct,
            drawdown_limit_pct: ips.drawdownLimitPct,
            max_holdings: ips.maxHoldings,
            monthly_dca_thb: ips.monthlyDca,
            targets: (d?.hasTargets ? d.items : []).length
              ? d!.items.map((it) => ({
                  label: it.label,
                  symbol: it.kind === 'INSTRUMENT' ? (symbolOf.get(it.key) ?? it.label) : null,
                  target_pct: r2(it.targetPct),
                  actual_pct: r2n(it.actualPct),
                  drift_pct: r2n(it.driftPct),
                }))
              : ips.targetAllocation.map((t) => ({
                  label: t.label ?? (t.kind === 'INSTRUMENT' ? (symbolOf.get(t.key) ?? 'instrument') : t.key),
                  symbol: t.kind === 'INSTRUMENT' ? (symbolOf.get(t.key) ?? null) : null,
                  target_pct: r2(t.targetPct),
                  actual_pct: null,
                  drift_pct: null,
                })),
          }
        : null,
      drift: d?.hasTargets ? { out_of_band: d.outOfBand, max_abs_drift_pct: r2(d.maxAbsDriftPct) } : null,
      goals: funds,
      // a sinking-fund bucket's money already has a purpose even without a goal
      unassigned_pct: !goals || (bucketBacked.has(p.id) && funds.length === 0) ? null : r2(Math.max(0, 100 - funds.reduce((x, f) => x + f.share_pct, 0))),
      hygiene_flags: (hygieneBy.get(p.id) ?? []).map((f) => ({
        type: f.type,
        overlap_kind: f.overlapKind ?? null,
        symbols: f.symbols,
        reason: f.reason.th,
      })),
      holdings: p.holdings.map((h) => {
        const th = thesisBy.get(h.instrumentId)
        return {
          symbol: h.symbol,
          market: h.market,
          asset_class: h.assetClass,
          currency: h.currency,
          sector: h.sector,
          fund_type: h.fundType,
          quantity: h.quantity,
          avg_cost: h.avgCost,
          price: h.price,
          price_date: h.priceDate,
          weight_pct: r2(h.weightPct),
          value_thb: r2(h.valueThb),
          unrealized_pct: r2(h.unrealizedPct),
          drawdown_pct: r2(h.drawdownPct),
          health_score: healthBy.get(`${p.id}:${h.instrumentId}`) ?? null,
          thesis: th
            ? {
                role: th.role,
                reason: scrub(th.reason),
                target_price: th.targetPrice,
                exit_condition: scrub(th.exitCondition),
                next_review_date: th.nextReviewDate,
              }
            : null,
        }
      }),
    }
  })

  let tax: SnapshotTax | null = null
  if (taxSummary) {
    tax = {
      tax_year: taxSummary.taxYear,
      has_config: taxSummary.hasConfig,
      marginal_rate_pct: r2(taxSummary.marginalRatePct),
      total_room_thb: r2(taxSummary.totalRoom),
      rooms: taxSummary.rooms.map((x) => ({ fund_type: x.fundType, cap_thb: r2n(x.cap), bought_thb: r2(x.bought), room_thb: r2(x.room) })),
      cutoff_date: taxSummary.cutoffDate,
      lots: (taxPlanner?.lots ?? []).map((l) => ({
        symbol: l.symbol,
        fund_type: l.fundType,
        units: l.units,
        value_thb: r2(l.valueThb),
        acquired: l.originDate,
        eligible_sell_date: l.eligibleDate,
        status: l.status,
      })),
      funds: (monitor?.funds ?? []).map((f) => ({
        symbol: f.symbol,
        fund_type: f.fundType,
        amc: f.amc,
        value_thb: r2(f.valueThb),
        unrealized_pct: r2(f.unrealizedPct),
        drawdown_pct: r2(f.drawdownPct),
        return_3m_pct: r2n(f.perf?.ret3m),
        return_6m_pct: r2n(f.perf?.ret6m),
        return_1y_pct: r2n(f.perf?.ret1y),
        switch_signal: f.signal.triggered,
        switch_reasons: f.signal.reasons.map((r) => r.code),
        peers: f.peers.map((p) => ({
          symbol: p.symbol,
          same_type: p.sameType,
          return_3m_pct: r2n(p.perf?.ret3m),
          return_6m_pct: r2n(p.perf?.ret6m),
          return_1y_pct: r2n(p.perf?.ret1y),
        })),
      })),
    }
  }

  const bucketList: SnapshotBucket[] = (buckets ?? [])
    .filter((b) => !b.archived)
    .map((b, i) => ({
      ref: `bucket-${i + 1}`,
      id: b.id,
      purpose: b.purpose,
      label: scrub(b.name),
      portfolio_ref: b.portfolioId ? (refs.get(b.portfolioId) ?? null) : null,
      target_thb: r2(b.targetAmount),
      balance_thb: r2(b.balance),
      due_date: b.dueDate,
      months_left: b.monthsLeft,
      monthly_contribution_thb: r2(b.monthlyContribution),
      projected_shortfall_thb: r2(b.projectedShortfall),
      safe_thb: r2(b.safe),
      volatile_thb: r2(b.volatile),
      idle_cash_thb: r2(b.idleCash),
      volatile_pct: r2(b.volatilePct),
      ladder: { min_months: b.rung.minMonths, max_months: b.rung.maxMonths, max_risky_pct: b.rung.maxRiskyPct, allowed: b.rung.allowedAssetClasses },
      glide_down: b.glide.severity,
    }))

  const chanceOf = async (g: NonNullable<typeof goals>[number]): Promise<SnapshotGoalChance | null> => {
    const m = goalRisk?.get(g.id)
    if (!m) return null
    const { goalChance } = await import('@/server/goals')
    const c = goalChance(g, m, today, { paths: 1000 })
    return {
      success_pct: c.successPct,
      p10_thb: c.p10Thb,
      p50_thb: c.p50Thb,
      p90_thb: c.p90Thb,
      required_monthly_for_confidence_thb: c.requiredMonthlyForConfidence,
      confidence_pct: m.confidencePct,
      event_shortfall_pct: c.eventShortfallPct,
      expected_return_pct: m.returnPct,
      vol_pct: m.volPct,
      risk_cap_vol_pct: m.riskCapPct,
      over_cap: c.overCap,
      mix: m.mix.map((x) => ({ group: x.group, weight_pct: r2(x.weightPct) })),
    }
  }
  const chances = new Map(await Promise.all((goals ?? []).map(async (g) => [g.id, await chanceOf(g)] as const)))
  const goalList: SnapshotGoal[] = (goals ?? []).map((g) => ({
    ref: goalRefs.get(g.id)!,
    id: g.id,
    label: scrub(g.name),
    category: g.category,
    target_thb: r2(g.targetAmount),
    target_date: g.targetDate,
    current_thb: r2(g.currentValueThb),
    funding: g.links.map((l) => {
      const pf = fundedPortfolio(l)
      return { kind: l.kind, label: scrub(l.name), portfolio_ref: pf ? (refs.get(pf) ?? null) : null, share_pct: l.sharePct ?? 100, value_thb: r2(l.valueThb) }
    }),
    progress_pct: r2(g.progressPct),
    verdict: g.verdict,
    required_monthly_thb: r2(g.requiredMonthly),
    monthly_contribution_thb: r2(g.monthlyContribution),
    monthly_now_thb: r2(g.monthlyNow),
    expected_return_pct: g.expectedReturnPct,
    contribution_growth_pct: g.plan.contributionGrowthPct,
    projected_thb: r2(g.projectedValueThb),
    shortfall_date: g.shortfallDate,
    planned_events: g.plan.events
      .map((e) => ({ e, timing: eventTiming(e, today) }))
      .filter((x) => x.timing.status !== 'PAST')
      .map(({ e, timing }) => ({
        label: scrub(e.name),
        kind: e.kind,
        date: e.date,
        lump_sum_thb: e.date > today ? r2(e.lumpSum) : 0,
        monthly_thb: r2(e.monthly),
        monthly_from: e.monthly !== 0 ? (e.monthlyFrom ?? e.date) : null,
        instalments_left: e.monthly !== 0 ? timing.left : 0,
        status: timing.status,
      })),
    monte_carlo: chances.get(g.id) ?? null,
  }))

  const level = (l: ExposureLevel, ref: string | null): SnapshotExposureLevel => ({
    level: ref ? 'PORTFOLIO' : 'TOTAL',
    portfolio_ref: ref,
    value_thb: r2(l.valueThb),
    effective_holdings: l.effectiveHoldings,
    top5_pct: l.top5Pct,
    dimensions: Object.fromEntries(
      Object.entries(l.dimensions).map(([k, list]) => [k, list.slice(0, 10).map((s) => ({ key: s.key, weight_pct: s.weightPct, via_pct: s.viaPct }))]),
    ) as SnapshotExposureLevel['dimensions'],
    flags: l.flags.map((f) => ({ dimension: f.dimension, key: f.key, weight_pct: f.weightPct, limit_pct: f.limitPct })),
  })
  const exposures: SnapshotExposures | null = exposure
    ? {
        thresholds: {
          max_single_name_pct: exposure.thresholds.maxSingleNamePct,
          max_sector_pct: exposure.thresholds.maxSectorPct,
          max_country_pct: exposure.thresholds.maxCountryPct,
          max_currency_pct: exposure.thresholds.maxCurrencyPct,
        },
        levels: [level(exposure.total, null), ...exposure.portfolios.map((p) => level(p.level, refs.get(p.id) ?? p.id))],
        look_through: exposure.total.lookThrough.slice(0, 15).map((r) => ({ key: r.key, total_pct: r.totalPct, direct_pct: r.directPct, via: r.via })),
        unknown_composition: exposure.total.unknownComposition.map((u) => ({ symbol: u.symbol, weight_pct: u.weightPct })),
      }
    : null

  const [open, recent, usMacro] = await Promise.all([
    listActions(userId, { status: ['OPEN'], limit: 30 }),
    db
      .select({ reportId: aiReports.reportId, type: aiReports.type, receivedAt: aiReports.receivedAt })
      .from(aiReports)
      .where(eq(aiReports.userId, userId))
      .orderBy(desc(aiReports.receivedAt))
      .limit(5),
    macroForAi(today).catch((e) => {
      console.warn('[ai/snapshot] us macro unavailable', e)
      return null
    }),
  ])

  return {
    version: SNAPSHOT_VERSION,
    as_of: today,
    generated_at: new Date().toISOString(),
    base_currency: 'THB',
    usd_thb: valuation.usdThb,
    risk_level: settings.riskLevel ?? null,
    totals: {
      value_thb: r2(valuation.total.valueThb),
      cost_thb: r2(valuation.total.costThb),
      unrealized_pct: r2(valuation.total.unrealizedPct),
      ytd_pct: r2(valuation.total.ytd.pct),
    },
    portfolios,
    tax,
    buckets: bucketList,
    goals: goalList,
    open_actions: open.map((a) => ({ kind: a.kind, severity: a.severity, title: scrub(a.title) ?? '', source: a.source })),
    recent_reports: recent.map((r) => ({ report_id: r.reportId, type: r.type, received: todayBkk(r.receivedAt) })),
    watchlist: (watch ?? []).map((w) => ({
      symbol: w.symbol,
      market: w.market,
      name: w.name,
      status: w.status,
      match: w.match,
      planned_amount_thb: r2n(w.plannedAmountThb),
      last_price: w.lastPrice,
      price_date: w.priceDate,
      reason: scrub(w.reason),
      conditions: w.conditions.map((c) => ({ id: c.id, type: c.type, text: scrub(c.text) ?? '', state: c.state, current_value: c.currentValue })),
    })),
    follow_ups: (followUps ?? []).map((f) => ({
      id: f.id,
      key: f.key,
      symbol: f.symbol,
      due_date: f.dueDate,
      due: f.dueDate <= today,
      task: scrub(f.task) ?? '',
      reason: scrub(f.reason),
      check_depth: f.checkDepth,
    })),
    exposures,
    allocation_framework: frameworkText(resolveResearchSettings(settings.aiResearch), 'PORTFOLIO'),
    us_macro: usMacro,
    notes,
  }
}

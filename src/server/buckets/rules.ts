/**
 * Bucket rule evaluator (SINK-02, SINK-04, SINK-06, Flow B, BR-06) → Action Inbox.
 *
 *   BUCKET_CONTRIBUTION  contribution day passed, no deposit recorded this month
 *   BUCKET_SHORTFALL     projection on the due date is below the target
 *   GLIDE_DOWN           CRITICAL inside the minimum rung with volatile assets,
 *                        NORMAL above the rung's cap or when a stricter rung is ≤ 30 days away
 *   BUCKET_DUE           due within 14 days (or overdue): the amount to have ready
 *   BUCKET_PLACEMENT     meaningful idle cash outside the minimum rung → place it per the ladder
 *
 * Idempotent: every key starts with `bucket:<id>:`; anything no longer true is expired.
 */
import { diffDays } from '@/domain/dates'
import type { Locale } from '@/domain/enums'
import { D, toNum } from '@/domain/money'
import { PLACEMENT_MIN_IDLE } from '@/domain/sinking'
import { pick } from '@/i18n'
import { routes } from '@/lib/routes'
import { assetClassList } from '@/modules/buckets/labels'
import { resolveActions, upsertAction, type ActionDraft } from '@/server/core/inbox'
import type { RuleContext } from '@/server/core/rules'
import type { Settings } from '@/server/core/settings'
import { loadBucketStates, planFor, type BucketState } from './state'
import { bucketRuleTexts, ruleDate } from './texts'

export const BUCKET_KEY_PREFIX = 'bucket:'
const DUE_SOON_DAYS = 14
const GLIDE_HEADS_UP_DAYS = 30
const SHORTFALL_CRITICAL_DAYS = 30

export const bucketKeys = {
  contribution: (id: string, month: string) => `bucket:${id}:contribution:${month}`,
  shortfall: (id: string, dueDate: string) => `bucket:${id}:shortfall:${dueDate}`,
  glide: (id: string, dueDate: string, rungIndex: number) => `bucket:${id}:glide:${dueDate}:r${rungIndex}`,
  glideSoon: (id: string, dueDate: string, rungIndex: number) => `bucket:${id}:glide:${dueDate}:r${rungIndex}:soon`,
  due: (id: string, dueDate: string) => `bucket:${id}:due:${dueDate}`,
  placement: (id: string, month: string) => `bucket:${id}:placement:${month}`,
}

/** The action drafts that are true for one bucket right now. Pure given the state. */
export function draftsFor(s: BucketState, locale: Locale): ActionDraft[] {
  const t = pick(bucketRuleTexts, locale)
  const { bucket: b, schedule, split, glide } = s
  const ref = { bucketId: b.id, portfolioId: b.portfolioId ?? undefined, href: routes.bucket(b.id) }
  const n = (v: Parameters<typeof toNum>[0]) => toNum(v, 2)
  const month = s.today.slice(0, 7)
  const drafts: ActionDraft[] = []
  const symbolOf = new Map((s.pf?.holdings ?? []).map((h) => [h.instrumentId, h.symbol]))

  // Flow B step 1
  if (schedule.contributionOverdue && schedule.nextContributionDate) {
    drafts.push({
      source: 'RULE',
      kind: 'BUCKET_CONTRIBUTION',
      severity: 'NORMAL',
      title: t.contributionTitle(n(b.monthlyContribution), b.name),
      body: t.contributionBody(b.contributionDay),
      ref: { ...ref, href: `${routes.bucket(b.id)}?confirm=1` },
      payload: { amount: n(b.monthlyContribution), expectedDate: schedule.nextContributionDate },
      dedupeKey: bucketKeys.contribution(b.id, month),
      dueDate: schedule.nextContributionDate,
      notify: true,
    })
  }

  // SINK-02
  if (s.isShort && s.daysLeft >= 0) {
    drafts.push({
      source: 'RULE',
      kind: 'BUCKET_SHORTFALL',
      severity: s.daysLeft <= SHORTFALL_CRITICAL_DAYS ? 'CRITICAL' : 'NORMAL',
      title: t.shortfallTitle(b.name, n(schedule.shortfall)),
      body: t.shortfallBody({
        due: ruleDate(b.dueDate, locale),
        projected: n(schedule.projectedAtDue),
        target: n(b.targetAmount),
        remaining: schedule.remainingContributions,
        extra: n(schedule.extraPerContribution),
      }),
      ref,
      payload: {
        shortfall: n(schedule.shortfall),
        projectedAtDue: n(schedule.projectedAtDue),
        target: n(b.targetAmount),
        remainingContributions: schedule.remainingContributions,
        extraPerContribution: n(schedule.extraPerContribution),
      },
      dedupeKey: bucketKeys.shortfall(b.id, b.dueDate),
      dueDate: b.dueDate,
    })
  }

  // SINK-06 / BR-06
  if (glide.severity !== 'NONE') {
    const symbols = glide.moves.map((m) => symbolOf.get(m.key) ?? m.assetClass).join(', ')
    const critical = glide.severity === 'CRITICAL'
    drafts.push({
      source: 'RULE',
      kind: 'GLIDE_DOWN',
      severity: glide.severity,
      title: critical ? t.glideCriticalTitle(b.name, n(glide.amountToMove)) : t.glideNormalTitle(b.name, n(glide.amountToMove)),
      body: critical
        ? s.daysLeft <= 0
          ? t.glideOverdueBody(symbols)
          : t.glideCriticalBody({ days: s.daysLeft, symbols, shock: s.shockPct, loss: n(glide.volatile.times(s.shockPct).div(100)) })
        : t.glideNormalBody({ pct: toNum(glide.volatilePct, 1), cap: toNum(glide.capPct, 1), months: Math.floor(s.months) }),
      ref,
      payload: {
        amountToMove: n(glide.amountToMove),
        volatilePct: toNum(glide.volatilePct, 2),
        capPct: toNum(glide.capPct, 2),
        moves: glide.moves.map((m) => ({ instrumentId: m.key, symbol: symbolOf.get(m.key) ?? null, move: n(m.move), reason: m.reason })),
      },
      dedupeKey: bucketKeys.glide(b.id, b.dueDate, s.rung.index),
      dueDate: b.dueDate,
    })
  } else if (s.upcoming && s.upcoming.glide.amountToMove.gt(0)) {
    const days = Math.max(0, diffDays(s.today, s.upcoming.date))
    if (days <= GLIDE_HEADS_UP_DAYS) {
      drafts.push({
        source: 'RULE',
        kind: 'GLIDE_DOWN',
        severity: 'NORMAL',
        title: t.glideSoonTitle(b.name, n(s.upcoming.glide.amountToMove)),
        body: t.glideSoonBody({ days, date: ruleDate(s.upcoming.date, locale), cap: toNum(s.upcoming.rung.maxRiskyPct, 1) }),
        ref,
        payload: { amountToMove: n(s.upcoming.glide.amountToMove), by: s.upcoming.date, capPct: toNum(s.upcoming.rung.maxRiskyPct, 2) },
        dedupeKey: bucketKeys.glideSoon(b.id, b.dueDate, s.upcoming.rung.index),
        dueDate: s.upcoming.date,
      })
    }
  }

  // due soon / overdue
  if (s.daysLeft <= DUE_SOON_DAYS) {
    const target = D(b.targetAmount)
    const overdue = s.daysLeft < 0
    drafts.push({
      source: 'RULE',
      kind: 'BUCKET_DUE',
      severity: 'NORMAL',
      title: overdue ? t.overdueTitle(b.name, -s.daysLeft) : t.dueTitle(b.name, s.daysLeft, n(target)),
      body: overdue
        ? t.overdueBody
        : t.dueBody({
            cash: n(split.cash),
            placed: n(split.earning),
            short: n(Math.max(0, toNum(target.minus(split.total), 2))),
          }),
      ref: overdue ? { ...ref, href: `${routes.bucket(b.id)}?pay=1` } : ref,
      payload: { target: n(target), cash: n(split.cash), placed: n(split.earning), balance: n(split.total) },
      dedupeKey: bucketKeys.due(b.id, b.dueDate),
      dueDate: b.dueDate,
      notify: true,
    })
  }

  // SINK-04 nudge — never inside the minimum rung (BR-06: there is nothing better than safe cash-like assets there)
  const minIdle = Math.max(PLACEMENT_MIN_IDLE, toNum(b.monthlyContribution, 2))
  if (!s.rung.isMinimum && split.cash.gte(minIdle)) {
    const plan = planFor(s, split.cash, 'IDLE_CASH', true)
    if (plan.mode !== 'HOLD_CASH' && plan.extraVsBaseline > 0) {
      drafts.push({
        source: 'RULE',
        kind: 'BUCKET_PLACEMENT',
        severity: 'INFO',
        title: t.placementTitle(b.name, plan.amount),
        body: t.placementBody({
          months: Math.floor(s.months),
          classes: assetClassList([...plan.safeClasses, ...plan.volatileClasses], locale),
          extra: plan.extraVsBaseline,
          volatile: plan.volatileAmount > 0,
          cap: plan.capPct,
        }),
        ref,
        payload: {
          amount: plan.amount,
          safeAmount: plan.safeAmount,
          volatileAmount: plan.volatileAmount,
          safeClasses: plan.safeClasses,
          volatileClasses: plan.volatileClasses,
          expectedReturn: plan.expectedReturn,
          worstCaseLoss: plan.worstCaseLoss,
        },
        dedupeKey: bucketKeys.placement(b.id, month),
      })
    }
  }
  return drafts
}

/** Upserts what is true and expires what is not, for all of the user's buckets. */
export async function syncBucketActions(userId: string, states: BucketState[], settings: Pick<Settings, 'locale'>): Promise<string[]> {
  const keys: string[] = []
  for (const s of states) {
    if (s.bucket.archivedAt) continue
    for (const draft of draftsFor(s, settings.locale)) {
      await upsertAction(userId, draft)
      keys.push(draft.dedupeKey)
    }
  }
  await resolveActions(userId, BUCKET_KEY_PREFIX, keys)
  return keys
}

export async function evaluate(ctx: RuleContext): Promise<void> {
  const states = await loadBucketStates(ctx.userId, { today: ctx.today, valuation: ctx.valuation, settings: ctx.settings })
  await syncBucketActions(ctx.userId, states, ctx.settings)
}

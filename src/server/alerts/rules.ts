/**
 * Rule evaluator of the ALERT module (ALERT-01): turns the user's own alert rules into
 * action items / notifications.
 *
 *   PRICE_ABOVE / PRICE_BELOW   price reached the level            → PRICE_ALERT
 *   DRAWDOWN_PCT                instrument or portfolio fell X% from its peak → PRICE_ALERT / DRAWDOWN
 *   DAILY_CHANGE_PCT            moved ±X% in one day               → PRICE_ALERT (FYI)
 *   DIVIDEND_XD                 XD date within N days for a holding → DIVIDEND (FYI)
 *
 * Re-arming (so a rule does not fire on every run):
 *  - level rules (price / drawdown) fire once per *episode*: after firing they are disarmed
 *    (`params._armed = false`) and only re-arm when the value has moved back across the
 *    level by a small margin (1 % of the price, 10 % of the drawdown threshold).
 *  - daily rules are keyed by the date of the data (`alert:<rule>:<target>:<date>`), so
 *    they fire at most once per day / per XD date.
 * Open items whose condition is no longer true are expired via `resolveActions`.
 *
 * Rules with `origin = 'IPS_DEFAULT'` (ALERT-05) mirror the IPS and are evaluated by the
 * module that owns the condition (drift / drawdown / DCA in GOAL …) — not here.
 */
import { and, eq, gte, inArray, like, lte, sql } from 'drizzle-orm'
import { db } from '@/db'
import { actionItems, alertRules, dividendEvents, instruments } from '@/db/schema'
import { addDays, diffDays, type ISODate } from '@/domain/dates'
import type { AlertRuleType, Currency, Locale, Severity } from '@/domain/enums'
import { D } from '@/domain/money'
import { formatDate, formatMoney, formatNumber, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { resolveActions, upsertAction, type ActionDraft } from '@/server/core/inbox'
import { getLatestPrices } from '@/server/core/prices'
import type { RuleContext } from '@/server/core/rules'

export const USER_RULE_TYPES = ['PRICE_ABOVE', 'PRICE_BELOW', 'DAILY_CHANGE_PCT', 'DRAWDOWN_PCT', 'DIVIDEND_XD'] as const satisfies readonly AlertRuleType[]
export type UserRuleType = (typeof USER_RULE_TYPES)[number]

type Rule = typeof alertRules.$inferSelect
type Draft = Omit<ActionDraft, 'dedupeKey' | 'source' | 'notify'>

/** price must come back across the level by this fraction before a price rule re-arms */
const PRICE_REARM = 0.01
/** drawdown must shrink below this fraction of the threshold before a drawdown rule re-arms */
const DRAWDOWN_REARM = 0.9
/** a "daily change" on data older than this is yesterday's news */
const FRESH_DAYS = 4

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

export const ruleKeyPrefix = (ruleId: string) => `alert:${ruleId}:`

type Quote = {
  instrumentId: string
  symbol: string
  name: string
  currency: Currency
  price: number
  priceDate: ISODate | null
  dayChangePct: number | null
  /** ≤ 0; null when unknown */
  drawdownPct: number | null
  /** total units held across portfolios (0 = not held) */
  quantity: number
  /** portfolio holding the largest position */
  portfolioId: string | null
}

async function loadQuotes(ctx: RuleContext, instrumentIds: string[]): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>()
  const best = new Map<string, number>()
  for (const p of ctx.valuation.portfolios) {
    for (const h of p.holdings) {
      const cur = out.get(h.instrumentId)
      if (!cur) {
        out.set(h.instrumentId, {
          instrumentId: h.instrumentId,
          symbol: h.symbol,
          name: h.name,
          currency: h.currency,
          price: h.price,
          priceDate: h.priceDate,
          dayChangePct: h.prevClose ? h.dayChangePct : null,
          drawdownPct: h.peakPrice ? h.drawdownPct : null,
          quantity: h.quantity,
          portfolioId: p.id,
        })
        best.set(h.instrumentId, h.valueThb)
      } else {
        cur.quantity = D(cur.quantity).plus(h.quantity).toNumber()
        if (h.drawdownPct < (cur.drawdownPct ?? 0)) cur.drawdownPct = h.drawdownPct
        if (h.valueThb > (best.get(h.instrumentId) ?? 0)) {
          cur.portfolioId = p.id
          best.set(h.instrumentId, h.valueThb)
        }
      }
    }
  }

  // instruments the user watches with a rule but does not hold
  const missing = [...new Set(instrumentIds)].filter((id) => !out.has(id))
  if (missing.length) {
    const [rows, latest, peaks] = await Promise.all([
      db.select().from(instruments).where(inArray(instruments.id, missing)),
      getLatestPrices(missing, ctx.today),
      db.execute<{ instrument_id: string; peak: string }>(sql`
        SELECT instrument_id, max(close)::text AS peak FROM price_history
        WHERE instrument_id IN (${sql.join(missing.map((id) => sql`${id}::uuid`), sql`, `)})
          AND date >= ${addDays(ctx.today, -365)}::date
        GROUP BY instrument_id`),
    ])
    const peakBy = new Map((peaks as unknown as { instrument_id: string; peak: string }[]).map((r) => [r.instrument_id, D(r.peak)]))
    for (const inst of rows) {
      const q = latest.get(inst.id)
      if (!q) continue
      const peak = peakBy.get(inst.id)
      out.set(inst.id, {
        instrumentId: inst.id,
        symbol: inst.symbol,
        name: inst.name,
        currency: inst.currency,
        price: q.close.toNumber(),
        priceDate: q.date,
        dayChangePct: q.prevClose && q.prevClose.gt(0) ? q.close.div(q.prevClose).minus(1).times(100).toDecimalPlaces(2).toNumber() : null,
        drawdownPct: peak && peak.gt(0) && q.close.lt(peak) ? q.close.minus(peak).div(peak).times(100).toDecimalPlaces(2).toNumber() : peak ? 0 : null,
        quantity: 0,
        portfolioId: null,
      })
    }
  }
  return out
}

/* ───────────── wording (Thai first; English when the user's locale is en) ───────────── */

const price = (q: Quote, v: number = q.price) => formatMoney(v, { currency: q.currency, dp: v < 10 ? 4 : 2 })

const TEXT = {
  th: {
    priceAbove: (q: Quote, target: number) => ({
      title: `${q.symbol} ขึ้นถึง ${price(q, target)} แล้ว`,
      body: `ราคาล่าสุด ${price(q)} ถึงระดับที่คุณตั้งเตือนไว้ (${price(q, target)} ขึ้นไป) — เปิดดูแผนของตัวนี้แล้วตัดสินใจว่าจะทำตามที่ตั้งใจไว้หรือถือต่อ`,
    }),
    priceBelow: (q: Quote, target: number) => ({
      title: `${q.symbol} ลงถึง ${price(q, target)} แล้ว`,
      body: `ราคาล่าสุด ${price(q)} ลงมาถึงระดับที่คุณตั้งเตือนไว้ (${price(q, target)} ลงไป) — เปิดดูแผนของตัวนี้แล้วตัดสินใจว่าจะซื้อเพิ่ม ถือต่อ หรือลดความเสี่ยง`,
    }),
    drawdownInstrument: (q: Quote, dd: number, limit: number) => ({
      title: `${q.symbol} ลงจากจุดสูงสุด ${formatPct(Math.abs(dd), { dp: 1 })}`,
      body: `เกินระดับ ${formatPct(limit, { dp: 0 })} ที่คุณตั้งเตือนไว้ (ราคาล่าสุด ${price(q)}) — ลองทบทวนว่าเหตุผลที่ซื้อยังเป็นจริงอยู่ไหม ก่อนตัดสินใจถือต่อหรือลดน้ำหนัก`,
    }),
    drawdownPortfolio: (name: string, dd: number, limit: number) => ({
      title: `พอร์ต ${name} ลดลงจากจุดสูงสุด ${formatPct(Math.abs(dd), { dp: 1 })}`,
      body: `เกินระดับ ${formatPct(limit, { dp: 0 })} ที่คุณตั้งเตือนไว้ — เปิดดูว่าตัวไหนเป็นตัวฉุด แล้วตัดสินใจตามแผนที่วางไว้ ไม่ต้องรีบขายตามอารมณ์`,
    }),
    dailyInstrument: (q: Quote, pct: number) => ({
      title: `${q.symbol} ${pct >= 0 ? 'ขึ้น' : 'ลง'} ${formatPct(Math.abs(pct), { dp: 1 })} ในวันเดียว`,
      body: `ราคาล่าสุด ${price(q)} เปลี่ยนแปลงมากกว่าระดับที่คุณตั้งเตือนไว้ — แจ้งให้ทราบ ไม่จำเป็นต้องทำอะไรถ้าแผนยังเหมือนเดิม`,
    }),
    dailyPortfolio: (name: string, pct: number) => ({
      title: `พอร์ต ${name} ${pct >= 0 ? 'ขึ้น' : 'ลง'} ${formatPct(Math.abs(pct), { dp: 1 })} ในวันเดียว`,
      body: 'เปลี่ยนแปลงมากกว่าระดับที่คุณตั้งเตือนไว้ — แจ้งให้ทราบ ไม่จำเป็นต้องทำอะไรถ้าแผนยังเหมือนเดิม',
    }),
    xd: (q: Quote, date: string, days: number, est: string | null) => ({
      title: `${q.symbol} ขึ้น XD ${date}${days === 0 ? ' (วันนี้)' : ` (อีก ${days} วัน)`}`,
      body: `คุณถืออยู่ ${formatNumber(q.quantity, 4)} หน่วย${est ? ` คาดว่าจะได้ปันผลประมาณ ${est} ก่อนหักภาษี` : ''} — ต้องถือไว้จนถึงวันก่อน XD จึงจะได้ปันผลรอบนี้`,
    }),
  },
  en: {
    priceAbove: (q: Quote, target: number) => ({
      title: `${q.symbol} reached ${price(q, target)}`,
      body: `Latest price ${price(q)} hit your alert level (${price(q, target)} or higher). Check your plan for it and decide whether to act or keep holding.`,
    }),
    priceBelow: (q: Quote, target: number) => ({
      title: `${q.symbol} fell to ${price(q, target)}`,
      body: `Latest price ${price(q)} hit your alert level (${price(q, target)} or lower). Check your plan and decide whether to add, hold or reduce risk.`,
    }),
    drawdownInstrument: (q: Quote, dd: number, limit: number) => ({
      title: `${q.symbol} is ${formatPct(Math.abs(dd), { dp: 1 })} below its peak`,
      body: `That is beyond your ${formatPct(limit, { dp: 0 })} alert (latest price ${price(q)}). Re-read why you bought it before deciding to hold or trim.`,
    }),
    drawdownPortfolio: (name: string, dd: number, limit: number) => ({
      title: `${name} is ${formatPct(Math.abs(dd), { dp: 1 })} below its peak`,
      body: `That is beyond your ${formatPct(limit, { dp: 0 })} alert. See what is dragging it down and follow your plan — no need to sell in a hurry.`,
    }),
    dailyInstrument: (q: Quote, pct: number) => ({
      title: `${q.symbol} ${pct >= 0 ? 'rose' : 'fell'} ${formatPct(Math.abs(pct), { dp: 1 })} in one day`,
      body: `Latest price ${price(q)} moved more than your alert level. For your information — nothing to do if your plan has not changed.`,
    }),
    dailyPortfolio: (name: string, pct: number) => ({
      title: `${name} ${pct >= 0 ? 'rose' : 'fell'} ${formatPct(Math.abs(pct), { dp: 1 })} in one day`,
      body: 'It moved more than your alert level. For your information — nothing to do if your plan has not changed.',
    }),
    xd: (q: Quote, date: string, days: number, est: string | null) => ({
      title: `${q.symbol} goes ex-dividend ${date}${days === 0 ? ' (today)' : ` (in ${days} day${days === 1 ? '' : 's'})`}`,
      body: `You hold ${formatNumber(q.quantity, 4)} units${est ? `, about ${est} before tax` : ''}. Keep them until the day before XD to receive this dividend.`,
    }),
  },
}

/* ───────────── evaluation ───────────── */

type EvalState = {
  ctx: RuleContext
  locale: Locale
  quotes: Map<string, Quote>
  dividends: { instrumentId: string; xdDate: ISODate; amountPerUnit: string; currency: Currency }[]
}

/** A level rule's view of the world right now. */
type LevelCheck = { hit: boolean; cleared: boolean; draft: Draft } | null

function severityOf(rule: Rule, normal: Severity): Severity {
  return rule.params.urgent === true ? 'CRITICAL' : normal
}

function checkLevel(rule: Rule, s: EvalState): LevelCheck {
  const t = TEXT[s.locale]
  if (rule.type === 'PRICE_ABOVE' || rule.type === 'PRICE_BELOW') {
    const target = num(rule.params.price)
    const q = rule.instrumentId ? s.quotes.get(rule.instrumentId) : undefined
    if (!q || target === null || target <= 0) return null
    const above = rule.type === 'PRICE_ABOVE'
    const hit = above ? q.price >= target : q.price <= target
    const cleared = above ? q.price < target * (1 - PRICE_REARM) : q.price > target * (1 + PRICE_REARM)
    const text = above ? t.priceAbove(q, target) : t.priceBelow(q, target)
    return {
      hit,
      cleared,
      draft: {
        kind: 'PRICE_ALERT',
        severity: severityOf(rule, 'NORMAL'),
        ...text,
        ref: { instrumentId: q.instrumentId, portfolioId: q.portfolioId ?? undefined, href: routes.instrument(q.instrumentId) },
        payload: { ruleId: rule.id, ruleType: rule.type, symbol: q.symbol, price: q.price, targetPrice: target, currency: q.currency, priceDate: q.priceDate },
      },
    }
  }
  if (rule.type === 'DRAWDOWN_PCT') {
    const limit = num(rule.params.pct)
    if (limit === null || limit <= 0) return null
    if (rule.portfolioId) {
      const p = s.ctx.valuation.portfolios.find((x) => x.id === rule.portfolioId)
      if (!p || !p.hasTransactions) return null
      const dd = Math.abs(p.drawdownPct)
      return {
        hit: dd >= limit,
        cleared: dd < limit * DRAWDOWN_REARM,
        draft: {
          kind: 'DRAWDOWN',
          severity: severityOf(rule, 'NORMAL'),
          ...t.drawdownPortfolio(p.name, p.drawdownPct, limit),
          ref: { portfolioId: p.id, href: routes.portfolio(p.id) },
          payload: { ruleId: rule.id, ruleType: rule.type, portfolio: p.name, drawdownPct: p.drawdownPct, limitPct: limit, valueThb: p.valueThb },
        },
      }
    }
    const q = rule.instrumentId ? s.quotes.get(rule.instrumentId) : undefined
    if (!q || q.drawdownPct === null) return null
    const dd = Math.abs(q.drawdownPct)
    return {
      hit: dd >= limit,
      cleared: dd < limit * DRAWDOWN_REARM,
      draft: {
        kind: 'PRICE_ALERT',
        severity: severityOf(rule, 'NORMAL'),
        ...t.drawdownInstrument(q, q.drawdownPct, limit),
        ref: { instrumentId: q.instrumentId, portfolioId: q.portfolioId ?? undefined, href: routes.instrument(q.instrumentId) },
        payload: { ruleId: rule.id, ruleType: rule.type, symbol: q.symbol, price: q.price, drawdownPct: q.drawdownPct, limitPct: limit, currency: q.currency, priceDate: q.priceDate },
      },
    }
  }
  return null
}

/** Drafts (with their dedupe keys) that are true right now for a date-keyed rule. */
function checkDaily(rule: Rule, s: EvalState): { key: string; draft: Draft }[] {
  const t = TEXT[s.locale]
  const today = s.ctx.today
  const out: { key: string; draft: Draft }[] = []

  if (rule.type === 'DAILY_CHANGE_PCT') {
    const limit = num(rule.params.pct)
    if (limit === null || limit <= 0) return out
    if (rule.portfolioId) {
      const p = s.ctx.valuation.portfolios.find((x) => x.id === rule.portfolioId)
      const move = p?.lastMove
      if (p && move?.date && diffDays(move.date, today) <= FRESH_DAYS && Math.abs(move.pct) >= limit) {
        out.push({
          key: `${ruleKeyPrefix(rule.id)}${p.id}:${move.date}`,
          draft: {
            kind: 'PRICE_ALERT',
            severity: severityOf(rule, 'INFO'),
            ...t.dailyPortfolio(p.name, move.pct),
            ref: { portfolioId: p.id, href: routes.portfolio(p.id) },
            payload: { ruleId: rule.id, ruleType: rule.type, portfolio: p.name, changePct: move.pct, changeThb: move.pnlThb, thresholdPct: limit, date: move.date },
          },
        })
      }
      return out
    }
    const targets = rule.instrumentId
      ? [s.quotes.get(rule.instrumentId)].filter((q): q is Quote => !!q)
      : [...s.quotes.values()].filter((q) => q.quantity > 0)
    for (const q of targets) {
      if (q.dayChangePct === null || !q.priceDate || diffDays(q.priceDate, today) > FRESH_DAYS) continue
      if (Math.abs(q.dayChangePct) < limit) continue
      out.push({
        key: `${ruleKeyPrefix(rule.id)}${q.instrumentId}:${q.priceDate}`,
        draft: {
          kind: 'PRICE_ALERT',
          severity: severityOf(rule, 'INFO'),
          ...t.dailyInstrument(q, q.dayChangePct),
          ref: { instrumentId: q.instrumentId, portfolioId: q.portfolioId ?? undefined, href: routes.instrument(q.instrumentId) },
          payload: { ruleId: rule.id, ruleType: rule.type, symbol: q.symbol, price: q.price, changePct: q.dayChangePct, thresholdPct: limit, currency: q.currency, priceDate: q.priceDate },
        },
      })
    }
    return out
  }

  if (rule.type === 'DIVIDEND_XD') {
    const days = Math.max(0, Math.min(60, num(rule.params.daysBefore) ?? 7))
    const until = addDays(today, days)
    for (const d of s.dividends) {
      if (rule.instrumentId && d.instrumentId !== rule.instrumentId) continue
      if (d.xdDate < today || d.xdDate > until) continue
      const q = s.quotes.get(d.instrumentId)
      if (!q || q.quantity <= 0) continue
      const est = D(d.amountPerUnit).times(q.quantity)
      out.push({
        key: `${ruleKeyPrefix(rule.id)}${d.instrumentId}:${d.xdDate}`,
        draft: {
          kind: 'DIVIDEND',
          severity: severityOf(rule, 'INFO'),
          ...t.xd(q, formatDate(d.xdDate, s.locale, 'dayMonth'), diffDays(today, d.xdDate), est.gt(0) ? formatMoney(est.toNumber(), { currency: d.currency }) : null),
          ref: { instrumentId: q.instrumentId, portfolioId: q.portfolioId ?? undefined, href: routes.instrument(q.instrumentId) },
          payload: { ruleId: rule.id, ruleType: rule.type, symbol: q.symbol, xdDate: d.xdDate, quantity: q.quantity, amountPerUnit: Number(d.amountPerUnit), estimatedAmount: est.toDecimalPlaces(2).toNumber(), currency: d.currency },
          dueDate: d.xdDate,
        },
      })
    }
  }
  return out
}

/** Cards of rules that no longer exist (deleted together with their instrument / portfolio) go away. */
async function expireOrphans(userId: string, liveRuleIds: Set<string>): Promise<void> {
  const open = await db
    .select({ key: actionItems.dedupeKey })
    .from(actionItems)
    .where(and(eq(actionItems.userId, userId), like(actionItems.dedupeKey, 'alert:%'), inArray(actionItems.status, ['OPEN', 'SNOOZED'])))
  const dead = new Set(open.map((a) => a.key.split(':')[1] ?? '').filter((id) => id && !liveRuleIds.has(id)))
  for (const id of dead) await resolveActions(userId, ruleKeyPrefix(id), [])
}

export async function evaluate(ctx: RuleContext): Promise<void> {
  const rules = await db
    .select()
    .from(alertRules)
    .where(and(eq(alertRules.userId, ctx.userId), eq(alertRules.origin, 'USER'), inArray(alertRules.type, [...USER_RULE_TYPES])))
  await expireOrphans(ctx.userId, new Set(rules.map((r) => r.id)))
  if (rules.length === 0) return

  const quotes = await loadQuotes(ctx, rules.map((r) => r.instrumentId).filter((id): id is string => !!id))
  const heldIds = [...quotes.values()].filter((q) => q.quantity > 0).map((q) => q.instrumentId)
  const needsDividends = rules.some((r) => r.enabled && r.type === 'DIVIDEND_XD')
  const dividends =
    needsDividends && heldIds.length
      ? await db
          .select({
            instrumentId: dividendEvents.instrumentId,
            xdDate: dividendEvents.xdDate,
            amountPerUnit: dividendEvents.amountPerUnit,
            currency: dividendEvents.currency,
          })
          .from(dividendEvents)
          .where(and(inArray(dividendEvents.instrumentId, heldIds), gte(dividendEvents.xdDate, ctx.today), lte(dividendEvents.xdDate, addDays(ctx.today, 60))))
      : []
  const state: EvalState = { ctx, locale: ctx.settings.locale, quotes, dividends }

  for (const rule of rules) {
    const prefix = ruleKeyPrefix(rule.id)
    if (!rule.enabled) {
      await resolveActions(ctx.userId, prefix, [])
      continue
    }

    if (rule.type === 'DAILY_CHANGE_PCT' || rule.type === 'DIVIDEND_XD') {
      const hits = checkDaily(rule, state)
      let created = false
      for (const h of hits) {
        const res = await upsertAction(ctx.userId, { ...h.draft, source: 'RULE', dedupeKey: h.key, notify: true })
        created ||= res.created
      }
      await resolveActions(ctx.userId, prefix, hits.map((h) => h.key))
      if (created) await db.update(alertRules).set({ lastTriggeredAt: new Date() }).where(eq(alertRules.id, rule.id))
      continue
    }

    const check = checkLevel(rule, state)
    if (!check) continue // no data for the target right now → leave things as they are
    const armed = rule.params._armed !== false
    const episodeKey = typeof rule.params._key === 'string' ? rule.params._key : null

    if (armed) {
      if (check.hit) {
        const key = `${prefix}${ctx.today}`
        await upsertAction(ctx.userId, { ...check.draft, source: 'RULE', dedupeKey: key, notify: true })
        await db
          .update(alertRules)
          .set({ params: { ...rule.params, _armed: false, _key: key }, lastTriggeredAt: new Date() })
          .where(eq(alertRules.id, rule.id))
        await resolveActions(ctx.userId, prefix, [key])
      } else {
        await resolveActions(ctx.userId, prefix, [])
      }
    } else if (check.cleared) {
      const { _armed: _a, _key: _k, ...params } = rule.params
      await db.update(alertRules).set({ params }).where(eq(alertRules.id, rule.id))
      await resolveActions(ctx.userId, prefix, [])
    } else if (episodeKey) {
      // still inside the same episode: keep the one card, refresh its numbers while it is true
      if (check.hit) await upsertAction(ctx.userId, { ...check.draft, source: 'RULE', dedupeKey: episodeKey })
      await resolveActions(ctx.userId, prefix, [episodeKey])
    }
  }
}

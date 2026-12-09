/**
 * Daily digest (ALERT-03): ONE message a day at the user's `digestTime` (Asia/Bangkok) —
 * total value and latest move, number of open actions and the top three — by push and, when
 * `SMTP_URL` is set, by email. Called every few minutes by the scheduler / external cron;
 * idempotent per user per Bangkok day (a `DAILY_DIGEST` notification row is the receipt,
 * claimed under an advisory lock so concurrent runs cannot both send).
 */
import { and, eq, gte, isNull, ne, sql } from 'drizzle-orm'
import { db } from '@/db'
import { notifications, user } from '@/db/schema'
import { todayBkk } from '@/domain/dates'
import { routes } from '@/lib/routes'
import { countOpenActions, listActions } from '@/server/core/inbox'
import { getSettings } from '@/server/core/settings'
import { computeValuation } from '@/server/core/valuation'
import { buildDigest, type DigestContent } from './digest-content'
import { flushDeferredPushes } from './dispatch'
import { appUrl, escapeHtml, isEmailConfigured, sendEmailToUser } from './email'
import { DIGEST_KIND, bkkDayStart, channelsFor, hhmmBkk, isDigestDue } from './prefs'
import { sendPushToUser } from './push'

export type DigestOutcome = 'SENT' | 'NOT_DUE' | 'ALREADY_SENT' | 'NOTHING_TO_SAY'

/** Sends the user's digest for the Bangkok day of `now` unless it already went out. */
export async function sendDigest(userId: string, now: Date = new Date()): Promise<DigestOutcome> {
  const dayStart = bkkDayStart(now)
  const already = async (q: Pick<typeof db, 'select'> = db) => {
    const [row] = await q
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.kind, DIGEST_KIND), gte(notifications.createdAt, dayStart)))
      .limit(1)
    return !!row
  }
  if (await already()) return 'ALREADY_SENT'

  const today = todayBkk(now)
  const [settings, valuation, open, top] = await Promise.all([
    getSettings(userId),
    computeValuation(userId, { today }),
    countOpenActions(userId),
    listActions(userId, { limit: 3 }),
  ])
  const hasPortfolios = valuation.portfolios.some((p) => p.hasTransactions)
  if (!hasPortfolios && open.total === 0) return 'NOTHING_TO_SAY'

  const content = buildDigest({
    locale: settings.locale,
    today,
    hasPortfolios,
    totalValueThb: valuation.total.valueThb,
    lastMove: valuation.total.lastMove,
    openActions: open.total,
    criticalActions: open.critical,
    topTitles: top.map((a) => a.title),
    hideAmounts: settings.privacyMode,
  })

  // claim today's digest: lock → re-check → insert the receipt row
  const digestId = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`digest:${userId}`}))`)
    if (await already(tx)) return null
    const [row] = await tx
      .insert(notifications)
      .values({
        userId,
        kind: DIGEST_KIND,
        severity: 'INFO',
        title: content.title,
        body: content.lines.join('\n'),
        href: open.total > 0 ? routes.inbox() : routes.home(),
        createdAt: now,
        digestedAt: now,
      })
      .returning({ id: notifications.id })
    return row!.id
  })
  if (!digestId) return 'ALREADY_SENT'

  // everything that was waiting is now covered by this digest
  await db
    .update(notifications)
    .set({ digestedAt: now })
    .where(and(eq(notifications.userId, userId), isNull(notifications.digestedAt), ne(notifications.id, digestId)))

  const channels = channelsFor(settings.notificationPrefs, DIGEST_KIND)
  if (channels.includes('PUSH')) {
    const res = await sendPushToUser(userId, {
      title: content.title,
      body: content.body,
      href: open.total > 0 ? routes.inbox() : routes.home(),
      tag: `digest-${today}`,
    })
    if (res.sent > 0) await db.update(notifications).set({ pushedAt: now }).where(eq(notifications.id, digestId))
  }
  if (channels.includes('EMAIL') && isEmailConfigured()) {
    await sendEmailToUser(userId, { subject: `Portracker · ${content.title}`, text: digestText(content), html: digestHtml(content) })
  }
  return 'SENT'
}

function digestText(c: DigestContent): string {
  return `${c.title}\n\n${c.lines.join('\n')}\n\n${appUrl(routes.home())}`
}

function digestHtml(c: DigestContent): string {
  const items = c.lines
    .map((l) =>
      l.startsWith('•')
        ? `<div style="padding:2px 0 2px 12px;color:#444">${escapeHtml(l)}</div>`
        : `<div style="padding:4px 0;font-weight:600">${escapeHtml(l)}</div>`,
    )
    .join('')
  return `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:16px">
  <h2 style="font-size:18px;margin:0 0 12px">${escapeHtml(c.title)}</h2>
  <div style="background:#f1f1f4;border-radius:20px;padding:16px;line-height:1.6;color:#15161a">${items}</div>
  <p style="margin-top:16px"><a href="${appUrl(routes.home())}" style="color:#15161a;font-weight:600">เปิด Portracker</a></p>
</div>`
}

/**
 * Scheduler entry: for every user, first retry urgent pushes that were held back by quiet
 * hours, then send the digest when its time has come.
 */
export async function runDigestIfDue(now: Date = new Date()): Promise<{ sent: number }> {
  const users = await db.select({ id: user.id }).from(user)
  const nowHHmm = hhmmBkk(now)
  let sent = 0
  for (const u of users) {
    try {
      await flushDeferredPushes(u.id, now)
      const settings = await getSettings(u.id)
      if (!isDigestDue({ nowHHmm, digestTime: settings.digestTime, quietStart: settings.quietStart, quietEnd: settings.quietEnd })) continue
      if ((await sendDigest(u.id, now)) === 'SENT') sent++
    } catch (err) {
      console.error('[digest] failed for user', u.id, err)
    }
  }
  return { sent }
}

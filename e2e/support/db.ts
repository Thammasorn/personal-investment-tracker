/**
 * Test-only clean-up of rows the app deliberately never deletes (AI reports, cancelled drafts,
 * archived buckets, revoked tokens…), so every spec leaves the demo data as it found it.
 * Everything else a spec does is undone through the UI. Rows are matched by ids / unique names
 * that the spec itself created — nothing seeded is ever touched.
 */
import { existsSync } from 'node:fs'
import postgres from 'postgres'
import { DEMO_EMAIL } from './env'

let sqlClient: postgres.Sql | null = null

function sql(): postgres.Sql {
  if (sqlClient) return sqlClient
  if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env')
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is not set (needed by the e2e clean-up)')
  sqlClient = postgres(url, { max: 1, onnotice: () => {} })
  return sqlClient
}

export async function closeDb(): Promise<void> {
  await sqlClient?.end({ timeout: 5 })
  sqlClient = null
}

async function demoUserId(): Promise<string> {
  const [row] = await sql()<{ id: string }[]>`select id from "user" where email = ${DEMO_EMAIL}`
  if (!row) throw new Error(`demo user ${DEMO_EMAIL} not found`)
  return row.id
}

/** Flow C: the report, its recommendations, action items, drafts, journal lines, note page and notification. */
export async function deleteAiReport(reportId: string): Promise<void> {
  const db = sql()
  const userId = await demoUserId()
  const [rep] = await db<{ id: string; note_page_id: string | null }[]>`
    select id, note_page_id from ai_reports where user_id = ${userId} and report_id = ${reportId}`
  if (!rep) return
  const actions = await db<{ id: string }[]>`
    select id from action_items where user_id = ${userId} and ref->>'aiReportId' = ${rep.id}`
  const actionIds = actions.map((a) => a.id)
  if (actionIds.length) {
    await db`delete from transactions where user_id = ${userId} and action_item_id in ${db(actionIds)} and status <> 'CONFIRMED'`
    await db`delete from journal_entries where user_id = ${userId} and ref->>'actionItemId' in ${db(actionIds)}`
    await db`delete from action_items where user_id = ${userId} and id in ${db(actionIds)}`
  }
  await db`delete from note_pages where user_id = ${userId} and (ai_report_id = ${rep.id} or id = ${rep.note_page_id ?? rep.id})`
  await db`delete from notifications where user_id = ${userId} and href like ${'%' + rep.id + '%'}`
  await db`delete from ai_reports where id = ${rep.id}`
}

/** Flow C: the API token and its audit-log lines. */
export async function deleteApiToken(name: string): Promise<void> {
  const db = sql()
  const userId = await demoUserId()
  const toks = await db<{ id: string }[]>`select id from api_tokens where user_id = ${userId} and name = ${name}`
  if (!toks.length) return
  const ids = toks.map((t) => t.id)
  await db`delete from ai_audit_logs where token_id in ${db(ids)}`
  await db`delete from api_tokens where id in ${db(ids)}`
}

/** Flow B: a temporary bucket with its own portfolio (→ transactions, snapshots cascade) and its action items. */
export async function deleteBucketByName(name: string): Promise<void> {
  const db = sql()
  const userId = await demoUserId()
  const rows = await db<{ id: string; portfolio_id: string | null }[]>`
    select id, portfolio_id from buckets where user_id = ${userId} and name = ${name}`
  for (const b of rows) {
    await db`delete from action_items where user_id = ${userId} and (ref->>'bucketId' = ${b.id} or dedupe_key like ${'%' + b.id + '%'})`
    await db`delete from notifications where user_id = ${userId} and href like ${'%' + b.id + '%'}`
    await db`delete from buckets where id = ${b.id}`
    if (b.portfolio_id) {
      await db`delete from journal_entries where user_id = ${userId} and ref->>'portfolioId' = ${b.portfolio_id}`
      await db`delete from portfolios where user_id = ${userId} and id = ${b.portfolio_id}`
    }
  }
}

/** Flow D: draft transactions (never confirmed) created for an action item after `since`. */
export async function deleteDraftsOfAction(actionItemId: string, since: Date): Promise<void> {
  const db = sql()
  const userId = await demoUserId()
  await db`delete from transactions where user_id = ${userId} and action_item_id = ${actionItemId}
           and status in ('CANCELLED', 'PENDING_CONFIRM') and created_at >= ${since}`
}

/**
 * Flow D: what a temporary buy plan leaves behind once deleted through the UI — its WATCHLIST_HIT
 * action (expired, kept by the app) and the notification it raised — or the whole plan when the
 * spec failed before deleting it. Matched by the plan id and/or its unique note.
 */
export async function deleteBuyPlanResidue(opts: { planId?: string | null; note?: string }): Promise<void> {
  const db = sql()
  const userId = await demoUserId()
  const ids = new Set<string>(opts.planId ? [opts.planId] : [])
  if (opts.note) {
    for (const r of await db<{ id: string }[]>`select id from watchlist_items where user_id = ${userId} and note = ${opts.note}`) ids.add(r.id)
  }
  for (const id of ids) {
    const actions = await db<{ id: string }[]>`select id from action_items where user_id = ${userId} and dedupe_key like ${'watchlist:' + id + ':%'}`
    for (const a of actions) await db`delete from notifications where user_id = ${userId} and href like ${'%' + a.id + '%'}`
    await db`delete from notifications where user_id = ${userId} and href like ${'%' + id + '%'}`
    await db`delete from action_items where user_id = ${userId} and dedupe_key like ${'watchlist:' + id + ':%'}`
    await db`delete from watchlist_items where user_id = ${userId} and id = ${id}`
  }
}

/** Safety net after a failed spec: put an action item back to OPEN (what the UI's "เปิดใหม่" does). */
export async function reopenAction(id: string): Promise<void> {
  await sql()`update action_items set status = 'OPEN', snoozed_until = null, decided_at = null where id = ${id} and status <> 'OPEN'`
}

/** Status of an action item (to assert a spec restored it). */
export async function actionStatus(id: string): Promise<string | null> {
  const [row] = await sql()<{ status: string }[]>`select status from action_items where id = ${id}`
  return row?.status ?? null
}

import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { count, eq, getTableColumns, getTableName } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTestDb } from '../../../../tests/helpers/db'
import { addTx, makeAllocation, makeInstrument, makePortfolio, setPrice } from '../../../../tests/helpers/factories'
import { db } from '@/db'
import {
  account,
  actionItems,
  aiAuditLogs,
  alertRules,
  apiTokens,
  files,
  goals,
  instruments,
  notePages,
  notifications,
  portfolioSnapshots,
  portfolios,
  priceHistory,
  pushSubscriptions,
  riskAssessments,
  session,
  taxYearConfigs,
  transactions,
  user,
  userSettings,
  verification,
} from '@/db/schema'
import { DEFAULT_THRESHOLDS } from '@/domain/defaults'
import { seedUserDefaults } from '@/server/core/defaults'
import { getSettings } from '@/server/core/settings'
import {
  completeOnboarding,
  deleteAccount,
  getProfile,
  listRiskAssessments,
  listSessionsForUser,
  resetThresholds,
  saveRiskAssessment,
  updateProfile,
  updateThresholds,
  userOwnedTables,
} from '../service'

const t = useTestDb()

const rowsOf = async (table: Parameters<typeof getTableColumns>[0], userId: string) => {
  const col = getTableColumns(table).userId!
  const [r] = await db.select({ n: count() }).from(table).where(eq(col, userId))
  return r!.n
}

describe('profile (ACC-05, SET-04, D-12, D-13)', () => {
  it('ACC-05 / SET-04: updates name, language and birth year; getProfile reflects them', async () => {
    const userId = await t.user()
    const res = await updateProfile(userId, { name: '  คุณทดสอบ  ', locale: 'en', birthYear: 1995 })
    expect(res.costMethodChanged).toBe(false)
    const p = await getProfile(userId)
    expect(p).toMatchObject({ name: 'คุณทดสอบ', locale: 'en', birthYear: 1995, baseCurrency: 'THB', costMethod: 'WAVG' })
    await updateProfile(userId, { birthYear: null })
    expect((await getProfile(userId)).birthYear).toBeNull()
  })

  it('ACC-05 / D-13: THB is the only display currency in Release 1', async () => {
    const userId = await t.user()
    await expect(updateProfile(userId, { baseCurrency: 'USD' })).rejects.toMatchObject({ code: 'VALIDATION' })
    await updateProfile(userId, { baseCurrency: 'THB' })
    expect((await getSettings(userId)).baseCurrency).toBe('THB')
  })

  it('SET-04: rejects an empty name and an impossible birth year without changing anything', async () => {
    const userId = await t.user()
    await expect(updateProfile(userId, { name: '   ' })).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(updateProfile(userId, { birthYear: 1800 })).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(updateProfile(userId, { birthYear: 2999 })).rejects.toMatchObject({ code: 'VALIDATION' })
    const p = await getProfile(userId)
    expect(p.name).toBe('Test User')
    expect(p.birthYear).toBeNull()
  })

  it('BR-02: changing the cost method rebuilds snapshots with the new cost basis', async () => {
    const userId = await t.user()
    const pf = await makePortfolio(userId)
    const inst = await makeInstrument()
    await setPrice(inst.id, '2026-01-05', 100)
    await addTx(userId, pf.id, 'BUY', '2026-01-05', { instrumentId: inst.id, quantity: 10, price: 100 })
    await addTx(userId, pf.id, 'BUY', '2026-02-02', { instrumentId: inst.id, quantity: 10, price: 200 })
    await addTx(userId, pf.id, 'SELL', '2026-03-02', { instrumentId: inst.id, quantity: 10, price: 250 })

    const latestCost = async () => {
      const rows = await db.select().from(portfolioSnapshots).where(eq(portfolioSnapshots.portfolioId, pf.id))
      rows.sort((a, b) => a.date.localeCompare(b.date))
      return rows.length ? Number(rows.at(-1)!.costThb) : null
    }
    expect(await latestCost()).toBeNull() // nothing built yet

    // WAVG → WAVG is not a change: no rebuild
    const same = await updateProfile(userId, { costMethod: 'WAVG' })
    expect(same).toEqual({ costMethodChanged: false, snapshotRows: 0 })
    expect(await latestCost()).toBeNull()

    // WAVG → FIFO: the 10 units left are the second lot (10 × 200)
    const toFifo = await updateProfile(userId, { costMethod: 'FIFO' })
    expect(toFifo.costMethodChanged).toBe(true)
    expect(toFifo.snapshotRows).toBeGreaterThan(0)
    expect(await latestCost()).toBeCloseTo(2000, 2)

    // back to WAVG: average cost 150 × 10
    const toWavg = await updateProfile(userId, { costMethod: 'WAVG' })
    expect(toWavg.costMethodChanged).toBe(true)
    expect(await latestCost()).toBeCloseTo(1500, 2)
    expect((await getSettings(userId)).costMethod).toBe('WAVG')
  })
})

describe('thresholds (SET-04)', () => {
  it('SET-04: a partial patch merges over earlier overrides and the defaults', async () => {
    const userId = await t.user()
    await updateThresholds(userId, { minWeightPct: 3 })
    const merged = await updateThresholds(userId, { thesisStaleDays: 60 })
    expect(merged).toEqual({ ...DEFAULT_THRESHOLDS, minWeightPct: 3, thesisStaleDays: 60 })

    const s = await getSettings(userId)
    expect(s.thresholds).toEqual({ minWeightPct: 3, thesisStaleDays: 60 }) // only the overrides are stored
    expect(s.resolvedThresholds.defaultDrawdownPct).toBe(DEFAULT_THRESHOLDS.defaultDrawdownPct)
  })

  it('SET-04: setting a value back to its default drops the override', async () => {
    const userId = await t.user()
    await updateThresholds(userId, { minWeightPct: 3, fundDrawdownPct: 12 })
    await updateThresholds(userId, { minWeightPct: DEFAULT_THRESHOLDS.minWeightPct })
    expect((await getSettings(userId)).thresholds).toEqual({ fundDrawdownPct: 12 })
  })

  it('SET-04: out-of-range, fractional-day and non-numeric values are rejected as a whole', async () => {
    const userId = await t.user()
    await updateThresholds(userId, { minWeightPct: 3 })
    await expect(updateThresholds(userId, { minWeightPct: 4, defaultDrawdownPct: 500 })).rejects.toMatchObject({
      code: 'VALIDATION',
      fieldErrors: { defaultDrawdownPct: expect.any(String) },
    })
    await expect(updateThresholds(userId, { thesisStaleDays: 30.5 })).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(updateThresholds(userId, { aiStaleGraceDays: Number.NaN })).rejects.toMatchObject({ code: 'VALIDATION' })
    expect((await getSettings(userId)).thresholds).toEqual({ minWeightPct: 3 }) // untouched by the failed patches
  })

  it('SET-04: unknown keys are ignored; "ค่าเริ่มต้น" clears every override', async () => {
    const userId = await t.user()
    await updateThresholds(userId, { minWeightPct: 3, somethingElse: 99 } as Record<string, unknown>)
    expect((await getSettings(userId)).thresholds).toEqual({ minWeightPct: 3 })
    expect(await resetThresholds(userId)).toEqual({ ...DEFAULT_THRESHOLDS })
    expect((await getSettings(userId)).thresholds).toEqual({})
  })
})

describe('risk profile (ACC-03)', () => {
  const answers = (choice: number) =>
    Object.fromEntries(
      ['age', 'horizon', 'income', 'emergency', 'share', 'experience', 'goal', 'drop20', 'maxLoss', 'tradeoff'].map((k) => [k, choice]),
    )

  it('ACC-03: saving an assessment stores the row and sets the risk level', async () => {
    const userId = await t.user()
    const saved = await saveRiskAssessment(userId, answers(3))
    expect(saved).toMatchObject({ score: 30, level: 4 })
    expect((await getSettings(userId)).riskLevel).toBe(4)
    const [row] = await db.select().from(riskAssessments).where(eq(riskAssessments.userId, userId))
    expect(row).toMatchObject({ score: 30, level: 4, answers: answers(3) })
  })

  it('ACC-03: it can be retaken — history is kept newest first and the level follows the latest', async () => {
    const userId = await t.user()
    await saveRiskAssessment(userId, answers(1))
    await new Promise((r) => setTimeout(r, 15))
    await saveRiskAssessment(userId, answers(4))
    const history = await listRiskAssessments(userId)
    expect(history.map((h) => h.level)).toEqual([5, 1])
    expect((await getSettings(userId)).riskLevel).toBe(5)
  })

  it('ACC-03: an incomplete sheet is rejected and nothing is stored', async () => {
    const userId = await t.user()
    const partial: Record<string, unknown> = answers(2)
    delete partial.goal
    await expect(saveRiskAssessment(userId, partial)).rejects.toMatchObject({ code: 'VALIDATION' })
    expect(await listRiskAssessments(userId)).toEqual([])
    expect((await getSettings(userId)).riskLevel).toBeNull()
  })

  it('ACC-03: assessments are scoped to their owner', async () => {
    const a = await t.user()
    const b = await t.user()
    await saveRiskAssessment(a, answers(2))
    expect(await listRiskAssessments(b)).toEqual([])
  })
})

describe('onboarding + sessions', () => {
  it('onboarding: finishing sets onboardingDone', async () => {
    const userId = await t.user()
    expect((await getSettings(userId)).onboardingDone).toBe(false)
    await completeOnboarding(userId)
    expect((await getSettings(userId)).onboardingDone).toBe(true)
  })

  it('D-17: lists only active sessions of the owner, current device first, without tokens', async () => {
    const userId = await t.user()
    const other = await t.user()
    const future = new Date(Date.now() + 86_400_000)
    await db.insert(session).values([
      { id: 's-old', userId, token: 'tok-old', expiresAt: new Date(Date.now() - 1000) },
      { id: 's-phone', userId, token: 'tok-phone', expiresAt: future, userAgent: 'iPhone' },
      { id: 's-mac', userId, token: 'tok-mac', expiresAt: future, userAgent: 'Mac' },
      { id: 's-other', userId: other, token: 'tok-other', expiresAt: future },
    ])
    const list = await listSessionsForUser(userId, 's-mac')
    expect(list.map((s) => s.id).sort()).toEqual(['s-mac', 's-phone'])
    expect(list[0]).toMatchObject({ id: 's-mac', current: true })
    expect(JSON.stringify(list)).not.toContain('tok-')
  })

  it('D-17: loading the list prunes the owner\'s expired sessions (and nobody else\'s)', async () => {
    const userId = await t.user()
    const other = await t.user()
    const past = new Date(Date.now() - 1000)
    await db.insert(session).values([
      { id: 'p-old1', userId, token: 'p-tok-1', expiresAt: past },
      { id: 'p-old2', userId, token: 'p-tok-2', expiresAt: past },
      { id: 'p-live', userId, token: 'p-tok-3', expiresAt: new Date(Date.now() + 86_400_000), ipAddress: '10.0.0.7' },
      { id: 'p-other', userId: other, token: 'p-tok-4', expiresAt: past },
    ])
    const list = await listSessionsForUser(userId, null)
    expect(list).toEqual([expect.objectContaining({ id: 'p-live', ipAddress: '10.0.0.7' })])
    const left = await db.select({ id: session.id }).from(session)
    const ids = left.map((r) => r.id)
    expect(ids).not.toContain('p-old1')
    expect(ids).not.toContain('p-old2')
    expect(ids).toContain('p-other')
  })
})

describe('delete account (SET-03)', () => {
  let uploads = ''
  const prevUploadDir = process.env.UPLOAD_DIR
  beforeAll(async () => {
    uploads = await fs.mkdtemp(path.join(os.tmpdir(), 'pt-uploads-'))
    process.env.UPLOAD_DIR = uploads
  })
  afterAll(async () => {
    process.env.UPLOAD_DIR = prevUploadDir
    await fs.rm(uploads, { recursive: true, force: true })
  })

  /** A user with rows in as many owned tables as possible + two uploaded files on disk. */
  async function populate(userId: string, tag: string) {
    await seedUserDefaults(userId) // tax year configs + fund rules
    const [goal] = await db.insert(goals).values({ userId, name: 'เกษียณ', targetAmount: '1000000', targetDate: '2050-01-01' }).returning()
    const pf = await makePortfolio(userId)
    await makeAllocation(userId, pf.id, goal!.id)
    const inst = await makeInstrument()
    await setPrice(inst.id, '2026-01-05', 100)
    await addTx(userId, pf.id, 'BUY', '2026-01-05', { instrumentId: inst.id, quantity: 10, price: 100 })
    await updateProfile(userId, { costMethod: 'FIFO' }) // builds snapshots
    await saveRiskAssessment(userId, { age: 2, horizon: 2, income: 2, emergency: 2, share: 2, experience: 2, goal: 2, drop20: 2, maxLoss: 2, tradeoff: 2 })
    const [page] = await db.insert(notePages).values({ userId, title: 'ไอเดีย' }).returning()
    const keys = [`${tag}/2026/a.png`, `${tag}-b.pdf`]
    for (const [i, storageKey] of keys.entries()) {
      await fs.mkdir(path.dirname(path.join(uploads, storageKey)), { recursive: true })
      await fs.writeFile(path.join(uploads, storageKey), `bytes-${i}`)
      await db.insert(files).values({ userId, pageId: page!.id, storageKey, originalName: `f${i}`, mime: 'image/png', sizeBytes: 7, kind: i === 0 ? 'IMAGE' : 'ATTACHMENT' })
    }
    await db.insert(actionItems).values({ userId, source: 'SYSTEM', kind: 'TEST', title: 'ทดสอบ', dedupeKey: `k-${tag}` })
    await db.insert(notifications).values({ userId, kind: 'TEST', title: 'ทดสอบ' })
    await db.insert(pushSubscriptions).values({ userId, endpoint: `https://push.example/${tag}`, keys: { p256dh: 'p', auth: 'a' } })
    await db.insert(apiTokens).values({ userId, name: 'claude', prefix: 'pt_abc', tokenHash: `hash-${tag}`, scopes: [] })
    await db.insert(aiAuditLogs).values({ userId, method: 'GET', path: '/api/ai/snapshot', status: 200 }) // no FK → not covered by the cascade
    await db.insert(alertRules).values({ userId, type: 'PRICE_ABOVE', instrumentId: inst.id, params: { price: 150 } })
    await db.insert(session).values({ id: `sess-${tag}`, userId, token: `tok-${tag}`, expiresAt: new Date(Date.now() + 86_400_000) })
    await db.insert(account).values({ id: `acc-${tag}`, userId, accountId: userId, providerId: 'credential', password: 'hash' })
    return { pf, inst, keys }
  }

  it('SET-03: removes every row of the user in every table, the uploaded files, and nothing of anyone else', async () => {
    const victim = await t.user({ email: 'victim@example.com' })
    const bystander = await t.user({ email: 'bystander@example.com' })
    const v = await populate(victim, 'victim')
    const b = await populate(bystander, 'bystander')
    await db.insert(verification).values({ id: 'ver-1', identifier: 'victim@example.com', value: 'x', expiresAt: new Date(Date.now() + 1000) })

    // sanity: the fixture really touches the tables we claim to clean
    const owned = userOwnedTables()
    expect(owned.length).toBeGreaterThanOrEqual(20)
    const before = Object.fromEntries(await Promise.all(owned.map(async (tbl) => [getTableName(tbl), await rowsOf(tbl, victim)] as const)))
    for (const name of ['user_settings', 'risk_assessments', 'goals', 'portfolios', 'goal_allocations', 'transactions', 'note_pages', 'files', 'action_items', 'notifications', 'push_subscriptions', 'api_tokens', 'ai_audit_logs', 'alert_rules', 'tax_year_configs', 'tax_fund_rules', 'session', 'account']) {
      expect(before[name], `fixture should have rows in ${name}`).toBeGreaterThan(0)
    }
    const bystanderBefore = Object.fromEntries(await Promise.all(owned.map(async (tbl) => [getTableName(tbl), await rowsOf(tbl, bystander)] as const)))

    const res = await deleteAccount(victim)
    expect(res).toMatchObject({ filesRemoved: 2, filesMissing: 0 })

    // every table with a user_id column — found by reflection, so future tables are covered too
    for (const tbl of owned) expect(await rowsOf(tbl, victim), `rows left in ${getTableName(tbl)}`).toBe(0)
    expect(await db.select().from(user).where(eq(user.id, victim))).toEqual([])
    expect(await db.select().from(verification).where(eq(verification.identifier, 'victim@example.com'))).toEqual([])
    // children that hang off the user's rows rather than the user id
    expect(await db.select().from(portfolioSnapshots).where(eq(portfolioSnapshots.portfolioId, v.pf.id))).toEqual([])
    expect(await db.select().from(transactions).where(eq(transactions.portfolioId, v.pf.id))).toEqual([])

    // files on disk
    for (const k of v.keys) await expect(fs.stat(path.join(uploads, k))).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(fs.stat(path.join(uploads, 'victim'))).rejects.toMatchObject({ code: 'ENOENT' }) // emptied folders go too
    for (const k of b.keys) expect((await fs.stat(path.join(uploads, k))).isFile()).toBe(true)

    // the other account is untouched
    for (const tbl of owned) expect(await rowsOf(tbl, bystander), `bystander rows in ${getTableName(tbl)}`).toBe(bystanderBefore[getTableName(tbl)])
    expect(await db.select().from(portfolios).where(eq(portfolios.id, b.pf.id))).toHaveLength(1)
    expect((await db.select().from(taxYearConfigs).where(eq(taxYearConfigs.userId, bystander))).length).toBeGreaterThan(0)
    expect((await db.select().from(userSettings).where(eq(userSettings.userId, bystander))).length).toBe(1)

    // shared market data is not personal data and stays
    expect(await db.select().from(instruments).where(eq(instruments.id, v.inst.id))).toHaveLength(1)
    expect((await db.select().from(priceHistory).where(eq(priceHistory.instrumentId, v.inst.id))).length).toBeGreaterThan(0)
  })

  it('SET-03: a storage key that points outside UPLOAD_DIR is never followed', async () => {
    const userId = await t.user()
    const outside = path.join(os.tmpdir(), `pt-outside-${Date.now()}.txt`)
    await fs.writeFile(outside, 'keep me')
    await db.insert(files).values({ userId, storageKey: `../${path.basename(outside)}`, originalName: 'x', mime: 'text/plain', sizeBytes: 7, kind: 'ATTACHMENT' })
    const res = await deleteAccount(userId)
    expect(res.filesRemoved).toBe(0)
    expect(await fs.readFile(outside, 'utf8')).toBe('keep me')
    await fs.rm(outside)
  })

  it('SET-03: missing files do not block the deletion; an unknown user is reported', async () => {
    const userId = await t.user()
    await db.insert(files).values({ userId, storageKey: 'gone/never-written.png', originalName: 'x', mime: 'image/png', sizeBytes: 1, kind: 'IMAGE' })
    expect(await deleteAccount(userId)).toMatchObject({ filesRemoved: 0, filesMissing: 1 })
    await expect(deleteAccount(userId)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

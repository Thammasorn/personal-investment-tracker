/**
 * Flow D — monthly hygiene of the US stocks (requirements §5): WATCH-02/03 hygiene flags, buy plans
 * WATCH-07…14 (the seeded READY KO plan → accept its WATCHLIST_HIT → PENDING_CONFIRM BUY draft →
 * cancel → reopen the action), and a temporary plan built from a template condition (WATCH-16)
 * that is deleted again.
 */
import { expect, test } from '@playwright/test'
import { dashboardMessages } from '@/modules/dashboard/messages'
import { portfolioMessages } from '@/modules/portfolio/messages'
import { watchMessages } from '@/modules/watch/messages'
import { actionStatus, closeDb, deleteBuyPlanResidue, deleteDraftsOfAction, reopenAction } from './support/db'
import { expectNoNextError, expectToast, stamp, trackPageErrors } from './support/ui'

const t = watchMessages.th
const td = dashboardMessages.th
const tp = portfolioMessages.th

test.afterAll(closeDb)

test('WATCH-02/WATCH-03: the hygiene tab lists flags per stock portfolio', async ({ page }) => {
  const errors = trackPageErrors(page)
  await page.goto('/watch?tab=hygiene')
  await expect(page.getByTestId('watch')).toBeVisible()
  await expect(page.getByTestId('watch-tab-hygiene')).toHaveAttribute('aria-selected', 'true')
  const flags = page.getByTestId('hygiene-flags').first()
  await expect(flags).toBeVisible()
  await expect(page.getByText(t.hygiene.flagsTotal).first()).toBeVisible()
  // at least one flag group; the rule only flags — merge / cut / keep is Claude's (AI chip or "no AI view yet")
  await expect(flags).toContainText(new RegExp(Object.values(t.hygiene.type).join('|')))
  await expect(flags).toContainText('✨')

  // WATCH-02 — the health table is one tab away
  await page.getByTestId('watch-tab-health').click()
  // rendered twice (desktop table + phone cards) — only one of them shows at a given width
  const row = page.getByTestId('health-row').filter({ visible: true }).first()
  await expect(row).toBeVisible()
  // the ticker leads to the stock page (price, thesis, AI research), like the holdings table of a portfolio
  await expect(row.getByRole('link').first()).toHaveAttribute('href', /^\/instruments\//)
  await expectNoNextError(page)
  errors.check()
})

test('WATCH-07…WATCH-14: READY KO plan → accept its inbox item → PENDING_CONFIRM BUY draft → cancel', async ({ page }) => {
  const errors = trackPageErrors(page)
  await page.goto('/watch?tab=watchlist')
  const ko = page.getByTestId('buy-plan').filter({ has: page.getByRole('link', { name: 'KO', exact: true }) })
  await expect(ko).toHaveAttribute('data-status', 'READY')
  await expect(ko).toContainText(t.plan.status.READY!)
  await expect(ko).toContainText(t.plan.readyNow)
  await expect(ko.getByTestId('buy-condition').first()).toBeVisible()

  // the WATCHLIST_HIT action in the inbox
  await page.goto('/inbox')
  const card = page.getByTestId('inbox-card').filter({ hasText: 'เงื่อนไขซื้อ KO ครบแล้ว' })
  await expect(card).toHaveCount(1)
  const id = (await card.getAttribute('data-action-id'))!
  expect(await actionStatus(id)).toBe('OPEN')
  const since = new Date(Date.now() - 5_000)
  try {
    await card.click()
    const detail = page.getByTestId('action-detail')
    await expect(detail).toContainText('KO')
    await detail.getByTestId('decide-accept').click()
    await expectToast(page, td.inbox.aiDraft.title)
    await expect.poll(() => actionStatus(id)).toBe('ACCEPTED')
    // the draft can be confirmed right here in the detail
    await expect(detail.getByTestId('pending-draft')).toHaveCount(1)

    // BR-08 — a BUY draft waits for confirmation; nothing was bought
    await page.goto('/transactions?status=PENDING_CONFIRM')
    const draft = page.getByTestId('pending-draft').filter({ hasText: /ร่างจากแผนซื้อ: เงื่อนไขซื้อ KO/ })
    await expect(draft).toHaveCount(1)
    await expect(draft).toContainText(tp.txTypeShort.BUY)
    await draft.getByTestId('pending-cancel').click()
    await page.getByRole('dialog').getByRole('button', { name: tp.pendingCancel }).click()
    await expectToast(page, tp.cancelledDraft)
    await expect(page.getByTestId('pending-draft').filter({ hasText: /ร่างจากแผนซื้อ: เงื่อนไขซื้อ KO/ })).toHaveCount(0)

    // cancelling its only draft puts the action back in "ต้องทำ" by itself
    await expect.poll(() => actionStatus(id)).toBe('OPEN')
    await page.goto(`/inbox?action=${id}`)
    await expect(page.getByTestId('action-detail').getByTestId('decide-accept')).toBeVisible()

    // the plan is still READY (no confirmed BUY → not BOUGHT)
    await page.goto('/watch?tab=watchlist')
    await expect(page.getByTestId('buy-plan').filter({ has: page.getByRole('link', { name: 'KO', exact: true }) })).toHaveAttribute('data-status', 'READY')
    await expectNoNextError(page)
    errors.check()
  } finally {
    await reopenAction(id)
    await deleteDraftsOfAction(id, since)
  }
})

test('WATCH-07/WATCH-08/WATCH-16: create a temporary buy plan from a template condition, then delete it', async ({ page }) => {
  const errors = trackPageErrors(page)
  const note = stamp('e2e-plan')
  let planId: string | null = null
  try {
    await page.goto('/watch?tab=watchlist')
    await page.getByTestId('watch-add').click()
    const editor = page.getByTestId('buy-plan-editor')
    await expect(editor).toBeVisible()

    const picker = page.getByRole('dialog').getByRole('combobox').first()
    await picker.fill('NVDA')
    await page.getByRole('option', { name: /NVDA/ }).first().click()
    await editor.getByLabel(t.plan.fReason).fill(note)

    // template "ย่อ 10% จากจุดสูงสุด" → one condition, described in plain Thai
    await editor.getByTestId('buy-template-DIP_10').click()
    await expect(editor.getByTestId('buy-condition-draft')).toHaveCount(1)
    await expect(editor.getByTestId('buy-plan-preview')).toContainText('10')
    await page.getByRole('dialog').getByRole('button', { name: t.save, exact: true }).click()
    await expectToast(page, t.saved)

    const plan = page.getByTestId('buy-plan').filter({ hasText: note })
    await expect(plan).toHaveCount(1)
    planId = ((await plan.getAttribute('id')) ?? '').replace(/^plan-/, '') || null
    await expect(plan.getByRole('link', { name: 'NVDA', exact: true })).toBeVisible()
    await expect(plan.getByTestId('buy-condition')).toHaveCount(1)

    // delete it (menu → ลบแผน → confirm)
    await plan.getByRole('button', { name: `${t.plan.more} NVDA` }).click()
    await page.getByRole('menuitem', { name: t.plan.remove }).click()
    await expect(page.getByRole('dialog')).toContainText(t.plan.removeTitle)
    await page.getByRole('dialog').getByRole('button', { name: t.delete, exact: true }).click()
    await expectToast(page, t.removed)
    await expect(page.getByTestId('buy-plan').filter({ hasText: note })).toHaveCount(0)
    await expectNoNextError(page)
    errors.check()
  } finally {
    // the plan may have gone READY at once (NVDA can be 10% below its high) → expired action + notification
    await deleteBuyPlanResidue({ planId, note })
  }
})

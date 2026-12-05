/**
 * Flow B — monthly money into a sinking fund (requirements §5): SINK-01 bucket, SINK-02 balance vs
 * target / projection, SINK-04 placement suggestion after a confirmed contribution, SINK-06 glide-down.
 * The seeded "ลดหย่อนปลายปี" bucket is only read; a uniquely named bucket is created, funded,
 * archived through the UI and then purged (bucket + its portfolio + transactions + action items).
 */
import { expect, test } from '@playwright/test'
import { bucketMessages } from '@/modules/buckets/messages'
import { closeDb, deleteBucketByName } from './support/db'
import { expectNoNextError, expectToast, stamp, trackPageErrors } from './support/ui'

const t = bucketMessages.th
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

test.afterAll(closeDb)

test('SINK-01/SINK-02/SINK-06: the ลดหย่อนปลายปี bucket shows balance vs target and the glide-down card', async ({ page }) => {
  const errors = trackPageErrors(page)
  await page.goto('/buckets')
  await expect(page.getByRole('heading', { name: t.title, level: 1 })).toBeVisible()
  await page.getByRole('link', { name: /ลดหย่อนปลายปี/ }).first().click()
  await page.waitForURL(/\/buckets\/[0-9a-f-]{36}$/)

  await expect(page.getByRole('heading', { name: /ลดหย่อนปลายปี/, level: 1 })).toBeVisible()
  // SINK-02 — what is there now vs the target, progress, expected-now and projection facts
  await expect(page.getByText(t.balance, { exact: true })).toBeVisible()
  await expect(page.getByText(new RegExp(`^${esc(t.of)} ฿[\\d,]+$`)).first()).toBeVisible()
  await expect(page.getByRole('progressbar').first()).toBeVisible()
  await expect(page.getByText(t.expectedNow, { exact: true })).toBeVisible()
  await expect(page.getByText(t.projected, { exact: true })).toBeVisible()

  // SINK-06 — due in a few weeks with a volatile position: the glide-down card asks to move money
  const glide = page.locator('#glide')
  await expect(glide).toContainText(t.glideTitle)
  await expect(glide).not.toContainText(t.glideOkTitle)
  await expect(glide).toContainText(t.glideMoveRow)
  await expectNoNextError(page)
  errors.check()
})

test('SINK-01/SINK-04 / Flow B: create a bucket, confirm the monthly contribution, see where to put it, archive it', async ({ page }) => {
  const errors = trackPageErrors(page)
  const name = stamp('e2e-bucket')
  try {
    await page.goto('/buckets')
    await page.getByRole('button', { name: t.newBucket }).first().click()
    const form = page.getByRole('dialog')
    await expect(form).toContainText(t.createTitle)
    await form.getByLabel(new RegExp(`^${esc(t.fName)}`)).fill(name)
    await form.getByLabel(new RegExp(`^${esc(t.fTarget)}`)).fill('36000')
    await form.getByLabel(new RegExp(`^${esc(t.fMonthly)}`)).fill('3000')
    await form.getByRole('button', { name: t.save }).click()
    await expectToast(page, t.created)
    await page.waitForURL(/\/buckets\/[0-9a-f-]{36}$/)
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()

    // Flow B step 2 — "เงินเข้าแล้ว" → DEPOSIT → placement suggestion (SINK-04) with a worst case
    await page.getByRole('button', { name: new RegExp(`^${esc(t.confirmDeposit)}`) }).click()
    const confirm = page.getByRole('dialog')
    await expect(confirm).toContainText(t.confirmTitle)
    await expect(confirm.getByLabel(new RegExp(`^${esc(t.confirmAmount)}`))).toHaveValue(/3,?000/)
    await confirm.getByRole('button', { name: t.confirmSubmit }).click()
    const done = page.getByRole('dialog')
    await expect(done).toContainText(t.confirmDoneTitle)
    await expect(done).toContainText(t.confirmDoneBalance)
    await expect(done).toContainText(t.planTitle)
    await expect(done).toContainText(t.planSafeLine)
    await expect(done).toContainText(t.planWorst)
    await done.getByRole('button', { name: t.confirmLater }).click()
    await expect(page.getByRole('dialog')).toBeHidden()

    // the bucket now holds the contribution
    await expect(page.getByText(t.balance, { exact: true })).toBeVisible()
    await expect(page.getByText(/^฿3,000$/).first()).toBeVisible()

    // archive through the UI (the app keeps the rows; the purge below removes them)
    await page.getByRole('button', { name: t.edit, exact: true }).click()
    await page.getByRole('menuitem', { name: t.archive }).click()
    await expect(page.getByRole('dialog')).toContainText(t.archiveTitle)
    await page.getByRole('dialog').getByRole('button', { name: t.archive }).click()
    await page.waitForURL(/\/buckets$/)
    await expectToast(page, /เก็บเข้าคลังแล้ว/)
    await expectNoNextError(page)
    errors.check()
  } finally {
    await deleteBucketByName(name)
  }
})

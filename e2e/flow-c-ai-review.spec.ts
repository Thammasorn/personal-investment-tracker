/**
 * Flow C — AI weekly review → action (requirements §5): SET-01 token, AI-02 ingest (201, then 200 on
 * the same report_id), AI-04 report page, AI-08 disclaimer, AI-05 accept → BR-08 PENDING_CONFIRM
 * drafts, cancel them, revoke the token. Everything the spec created (token, report, its action
 * item, cancelled drafts, note page, notification) is purged afterwards.
 */
import { expect, request, test } from '@playwright/test'
import { aiHubMessages } from '@/modules/ai/hub-messages'
import { aiMessages } from '@/modules/ai/messages'
import { dashboardMessages } from '@/modules/dashboard/messages'
import { portfolioMessages } from '@/modules/portfolio/messages'
import { closeDb, deleteAiReport, deleteApiToken } from './support/db'
import { APP_URL } from './support/env'
import { expectNoNextError, expectToast, stamp, trackPageErrors } from './support/ui'

const t = aiMessages.th
const th = aiHubMessages.th
const td = dashboardMessages.th
const tp = portfolioMessages.th
/** <AiDisclaimer> text (src/ui/Notices.tsx) */
const DISCLAIMER = 'ไม่ใช่คำแนะนำการลงทุนจากผู้ได้รับอนุญาต'
// the seeded tax-fund portfolio holds K-TNZ-ThaiESG; B-TOP-THAIESG is a same-type peer with a NAV
const FROM = 'K-TNZ-ThaiESG'
const TO = 'B-TOP-THAIESG'

test.afterAll(closeDb)

test('AI-02/AI-04/AI-05/AI-08/BR-08 / Flow C: token → POST report (idempotent) → read it → accept → drafts → cancel → revoke', async ({ page }) => {
  const errors = trackPageErrors(page)
  const tokenName = stamp('e2e-token')
  const reportId = stamp('e2e-report')
  const summary = `สรุปทดสอบ ${reportId}`
  const api = await request.newContext({ baseURL: APP_URL })
  try {
    // SET-01 — create a token; the full value is shown exactly once
    await page.goto('/settings/tokens')
    await page.getByRole('button', { name: t.newToken }).first().click()
    const create = page.getByRole('dialog')
    await create.getByLabel(t.tokenName, { exact: true }).fill(tokenName)
    await expect(create.getByRole('checkbox', { name: /ai:write/ })).toBeChecked()
    await create.getByRole('button', { name: t.create, exact: true }).click()
    const shown = page.getByTestId('new-token')
    await expect(shown).toHaveText(/^ptk_\S{20,}$/)
    const token = (await shown.textContent())!.trim()
    // the token is never shown again, so the dialog only closes after "I have it"
    await expect(page.getByRole('dialog').getByRole('button', { name: t.done })).toBeDisabled()
    await page.getByRole('dialog').getByRole('checkbox', { name: th.tokenDialog.ack }).check()
    await page.getByRole('dialog').getByRole('button', { name: t.done }).click()
    await expect(page.getByTestId('token-row').filter({ hasText: tokenName })).toContainText(t.tokenStatus.ACTIVE)

    // AI-02 — ingest a small §11 report with one SWITCH_FUND recommendation
    const report = {
      report_id: reportId,
      type: 'WEEKLY_PORTFOLIO_REVIEW',
      summary: [summary, 'กองลดหย่อนหนึ่งกองแพ้กองเทียบเคียงต่อเนื่อง'],
      recommendations: [
        {
          kind: 'SWITCH_FUND',
          severity: 'NORMAL',
          target: { from: FROM, to: TO, amount_thb: 5000 },
          rationale: 'ทดสอบ e2e: กองต้นทางแพ้กองเทียบเคียงประเภทเดียวกัน',
          risks: 'ทดสอบ e2e',
          confidence: 0.6,
          sources: ['https://www.sec.or.th/'],
        },
      ],
    }
    const headers = { authorization: `Bearer ${token}` }
    const first = await api.post('/api/ai/reports', { headers, data: report })
    expect(first.status(), await first.text()).toBe(201)
    const created = (await first.json()) as { status: string; id: string; action_items: number; url: string }
    expect(created.status).toBe('created')
    expect(created.action_items).toBe(1)
    const again = await api.post('/api/ai/reports', { headers, data: report })
    expect(again.status()).toBe(200)
    expect(((await again.json()) as { id: string }).id).toBe(created.id)

    // AI-04 / AI-08 — the report is listed on /ai and its page shows the disclaimer
    await page.goto('/ai')
    await expect(page.getByText(DISCLAIMER)).toBeVisible()
    await page.getByRole('link', { name: new RegExp(summary) }).click()
    await page.waitForURL(new RegExp(`/ai/${created.id}$`))
    await expect(page.getByText(summary)).toBeVisible()
    await expect(page.getByText(DISCLAIMER)).toBeVisible()
    await expect(page.getByText(t.recommendations, { exact: true })).toBeVisible()
    await expect(page.getByText(new RegExp(`${FROM} → ${TO}`)).first()).toBeVisible()

    // AI-05 — accept it from the inbox → drafts are prepared (BR-08: nothing is ordered)
    await page.getByRole('link', { name: t.openAction }).first().click()
    await page.waitForURL(/\/inbox\?action=/)
    const detail = page.getByTestId('action-detail')
    await expect(detail).toContainText(`${FROM} → ${TO}`)
    await expect(detail.getByText(DISCLAIMER)).toBeVisible()
    await detail.getByTestId('decide-accept').click()
    await expect(page.getByTestId('ai-draft-notice')).toContainText(td.inbox.aiDraft.title)
    await page.getByTestId('ai-draft-notice').getByRole('link', { name: td.inbox.aiDraft.cta }).click()
    await page.waitForURL(/\/transactions\?status=PENDING_CONFIRM/)

    // the linked SWITCH_OUT + SWITCH_IN drafts wait under "รอยืนยัน"
    const draft = page.getByTestId('pending-draft').filter({ hasText: FROM }).filter({ hasText: TO })
    await expect(draft).toHaveCount(1)
    await expect(draft).toContainText(tp.txSource.AI_DRAFT)

    // cancel the drafts
    await draft.getByTestId('pending-cancel').click()
    await expect(page.getByRole('dialog')).toContainText(tp.cancelDraftTitle)
    await page.getByRole('dialog').getByRole('button', { name: tp.pendingCancel }).click()
    await expectToast(page, tp.cancelledDraft)
    await expect(page.getByTestId('pending-draft').filter({ hasText: FROM }).filter({ hasText: TO })).toHaveCount(0)

    // revoke the token → the API refuses it from now on
    await page.goto('/settings/tokens')
    const row = page.getByTestId('token-row').filter({ hasText: tokenName })
    await row.getByRole('button', { name: t.revoke }).click()
    await expect(page.getByRole('dialog')).toContainText(tokenName)
    await page.getByRole('dialog').getByRole('button', { name: t.revoke }).click()
    await expectToast(page, t.revoked)
    await expect(row).toContainText(t.tokenStatus.REVOKED)
    const refused = await api.post('/api/ai/reports', { headers, data: { ...report, report_id: `${reportId}-after-revoke` } })
    expect(refused.status()).toBe(401)
    await expectNoNextError(page)
    errors.check()
  } finally {
    await api.dispose()
    await deleteAiReport(reportId)
    await deleteAiReport(`${reportId}-after-revoke`)
    await deleteApiToken(tokenName)
  }
})

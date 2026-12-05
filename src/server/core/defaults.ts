/** First-run data for a new owner: settings row + editable tax defaults (D-11). Idempotent. */
import { db } from '@/db'
import { taxFundRules, taxYearConfigs, userSettings } from '@/db/schema'
import {
  DEFAULT_TAX_BRACKETS,
  DEFAULT_TAX_FUND_RULES,
  DEFAULT_TAX_GROUP_CAPS,
  DEFAULT_TAX_YEARS,
  TAX_SEED_NOTE,
} from '@/domain/defaults'

export async function seedUserDefaults(userId: string): Promise<void> {
  await db.insert(userSettings).values({ userId }).onConflictDoNothing()
  for (const taxYear of DEFAULT_TAX_YEARS) await seedTaxYear(userId, taxYear)
}

/** Creates the default config for one tax year if the user has none (never overwrites edits). */
export async function seedTaxYear(userId: string, taxYear: number): Promise<void> {
  await db
    .insert(taxYearConfigs)
    .values({
      userId,
      taxYear,
      brackets: DEFAULT_TAX_BRACKETS,
      groupCaps: DEFAULT_TAX_GROUP_CAPS,
      verified: false,
      notes: TAX_SEED_NOTE,
    })
    .onConflictDoNothing()
  for (const r of DEFAULT_TAX_FUND_RULES) {
    await db
      .insert(taxFundRules)
      .values({
        userId,
        taxYear,
        fundType: r.fundType,
        label: r.label,
        pctCap: String(r.pctCap),
        thbCap: String(r.thbCap),
        groupCapKey: r.groupCapKey,
        holdingRule: r.holdingRule,
        continuityNote: r.continuityNote,
        notes: r.notes,
      })
      .onConflictDoNothing()
  }
}

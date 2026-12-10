/** Small presentation helpers shared by the tax module's server and client components. */
import type { HoldingRule } from '@/domain/tax'
import type { Locale } from '@/domain/enums'
import type { PastelName } from '@/theme/tokens'
import type { TaxMessages } from './messages'

export function groupLabel(key: string, t: TaxMessages): string {
  if (key === 'RETIREMENT') return t.groupRETIREMENT
  const auto = /^GROUP_(\d+)$/.exec(key)
  return auto ? t.groupAuto(Number(auto[1])) : t.groupOther(key)
}

/** Next internal key for a new shared-cap group — the user never sees or types it. */
export function nextGroupKey(existing: string[]): string {
  let n = 1
  while (existing.includes(`GROUP_${n}`)) n++
  return `GROUP_${n}`
}

/** "1234567.5" → "1,234,567.5" for a NumberField value (the field strips commas on input). */
export function withCommas(v: string): string {
  if (!v) return v
  const [int = '', dec] = v.split('.')
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return dec === undefined ? grouped : `${grouped}.${dec}`
}

export function holdingRuleText(rule: HoldingRule, t: TaxMessages): string {
  if (rule.type === 'YEARS_FROM_PURCHASE') return t.holdYEARS(rule.years)
  if (rule.type === 'AGE_AND_YEARS') return t.holdAGE(rule.minAge, rule.years)
  return t.holdNONE
}

const TYPE_TONES: PastelName[] = ['lavender', 'mint', 'peach', 'sky', 'pink', 'lilac']
/** Stable pastel per fund type, in the order the rules are listed. */
export function fundTypeTone(fundType: string, order: string[]): PastelName {
  const i = order.indexOf(fundType)
  return TYPE_TONES[(i >= 0 ? i : fundType.length) % TYPE_TONES.length]!
}

/**
 * ACC-04 quick-add list for "other deductions". Only names and the group they usually belong
 * to — no amounts or caps (those are the user's own figures and the year's config).
 */
export const DEDUCTION_PRESETS: { key: string; th: string; en: string; group?: string }[] = [
  { key: 'SOCIAL_SECURITY', th: 'ประกันสังคม', en: 'Social security' },
  { key: 'LIFE_INSURANCE', th: 'ประกันชีวิต', en: 'Life insurance' },
  { key: 'HEALTH_INSURANCE', th: 'ประกันสุขภาพ', en: 'Health insurance' },
  { key: 'PVD', th: 'กองทุนสำรองเลี้ยงชีพ (PVD)', en: 'Provident fund (PVD)', group: 'RETIREMENT' },
  { key: 'PENSION_INSURANCE', th: 'ประกันชีวิตแบบบำนาญ', en: 'Pension insurance', group: 'RETIREMENT' },
  { key: 'GPF', th: 'กบข.', en: 'Government pension fund', group: 'RETIREMENT' },
  { key: 'HOME_LOAN', th: 'ดอกเบี้ยบ้าน', en: 'Home-loan interest' },
  { key: 'PARENT_HEALTH_INSURANCE', th: 'ประกันสุขภาพพ่อแม่', en: 'Parents’ health insurance' },
  { key: 'PARENT', th: 'อุปการะพ่อแม่', en: 'Parent allowance' },
  { key: 'SPOUSE', th: 'คู่สมรส', en: 'Spouse allowance' },
  { key: 'CHILD', th: 'บุตร', en: 'Child allowance' },
  { key: 'DONATION', th: 'เงินบริจาค', en: 'Donations' },
]

export const presetLabel = (p: { th: string; en: string }, locale: Locale) => (locale === 'en' ? p.en : p.th)

/** Birth years are stored and shown in CE; a Buddhist-era year typed by habit is converted. */
export const fromDisplayYear = (value: number) => (value > 2400 ? value - 543 : value)

/** `?year=` → a Gregorian tax year, or the fallback when missing / out of range. */
export function parseTaxYear(raw: string | string[] | undefined, fallback: number): number {
  const v = Number(Array.isArray(raw) ? raw[0] : raw)
  return Number.isInteger(v) && v >= 2000 && v <= 2100 ? v : fallback
}

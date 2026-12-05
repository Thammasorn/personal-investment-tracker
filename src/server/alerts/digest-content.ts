/** Text of the daily digest (ALERT-03) — pure, so the wording can be unit-tested. */
import type { ISODate } from '@/domain/dates'
import type { Locale } from '@/domain/enums'
import { formatDate, formatMoney, formatPct } from '@/lib/format'

export type DigestInput = {
  locale: Locale
  today: ISODate
  hasPortfolios: boolean
  totalValueThb: number
  /** latest day on which the value moved (weekend → Friday) */
  lastMove: { pnlThb: number; pct: number; date: ISODate | null }
  openActions: number
  criticalActions: number
  topTitles: string[]
  /** privacy mode → never put amounts on the lock screen */
  hideAmounts: boolean
}

export type DigestContent = {
  title: string
  /** one line for the push notification */
  body: string
  /** the same content as separate lines (email / in-app) */
  lines: string[]
}

const L = {
  th: {
    title: 'สรุปพอร์ตวันนี้',
    total: (v: string) => `มูลค่ารวม ${v}`,
    moveToday: (m: string) => `วันนี้ ${m}`,
    moveOn: (d: string, m: string) => `ล่าสุด (${d}) ${m}`,
    flat: 'ยังไม่มีการเคลื่อนไหวล่าสุด',
    todo: (n: number) => `มี ${n} เรื่องรอคุณ`,
    urgent: (n: number) => `เร่งด่วน ${n} เรื่อง`,
    nothing: 'วันนี้ไม่มีอะไรต้องทำ ✅',
    more: (n: number) => `และอีก ${n} เรื่อง`,
    start: 'เริ่มบันทึกพอร์ตแรกเพื่อดูสรุปประจำวัน',
  },
  en: {
    title: 'Your portfolio today',
    total: (v: string) => `Total ${v}`,
    moveToday: (m: string) => `Today ${m}`,
    moveOn: (d: string, m: string) => `Latest (${d}) ${m}`,
    flat: 'No recent movement',
    todo: (n: number) => `${n} item${n === 1 ? '' : 's'} waiting for you`,
    urgent: (n: number) => `${n} urgent`,
    nothing: 'Nothing to do today ✅',
    more: (n: number) => `and ${n} more`,
    start: 'Add your first portfolio to get a daily summary',
  },
}

export function buildDigest(input: DigestInput): DigestContent {
  const t = L[input.locale] ?? L.th
  const lines: string[] = []

  if (input.hasPortfolios) {
    const pct = formatPct(input.lastMove.pct, { sign: true })
    const move = input.hideAmounts ? pct : `${formatMoney(input.lastMove.pnlThb, { sign: true, dp: 0 })} (${pct})`
    if (!input.hideAmounts) lines.push(t.total(formatMoney(input.totalValueThb, { dp: 0 })))
    if (!input.lastMove.date || Math.abs(input.lastMove.pnlThb) < 0.005) lines.push(t.flat)
    else if (input.lastMove.date === input.today) lines.push(t.moveToday(move))
    else lines.push(t.moveOn(formatDate(input.lastMove.date, input.locale, 'dayMonth'), move))
  } else {
    lines.push(t.start)
  }

  if (input.openActions > 0) {
    const shown = input.topTitles.slice(0, 3)
    const rest = input.openActions - shown.length
    const head = input.criticalActions > 0 ? `${t.todo(input.openActions)} · ${t.urgent(input.criticalActions)}` : t.todo(input.openActions)
    lines.push(head)
    shown.forEach((title) => lines.push(`• ${title}`))
    if (rest > 0) lines.push(t.more(rest))
  } else {
    lines.push(t.nothing)
  }

  // push body: headline numbers, then the to-do summary on one line
  const numbers = lines.filter((l) => !l.startsWith('•')).slice(0, input.hasPortfolios ? (input.hideAmounts ? 1 : 2) : 1)
  const todo =
    input.openActions > 0
      ? `${t.todo(input.openActions)}: ${input.topTitles.slice(0, 3).join(' · ')}${input.openActions > 3 ? ` ${t.more(input.openActions - Math.min(3, input.topTitles.length))}` : ''}`
      : t.nothing
  return { title: t.title, body: [...numbers, todo].join(' · '), lines }
}

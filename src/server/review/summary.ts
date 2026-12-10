/**
 * Markdown summary of a finished review — the body of the REVIEW note page (NOTE-14). Pure.
 * Written in Thai (the app's primary voice); English UI users still get Thai note content,
 * like every other system-generated note.
 */
import { formatDate, formatMoney, formatPct } from '@/lib/format'
import type { MonthlyReviewData, WeeklyReviewData } from './data'
import type { ReviewPeriod } from './periods'
import type { HygieneDecision, ReviewState } from './state'

export const VERDICT_TH: Record<string, string> = {
  ACHIEVED: 'ถึงเป้าแล้ว',
  ON_TRACK: 'ตามแผน',
  AT_RISK: 'เสี่ยงไม่ถึงเป้า',
  BEHIND: 'ช้ากว่าแผน',
  OVERDUE: 'เลยกำหนด',
}

export const HYGIENE_DECISION_TH: Record<HygieneDecision, string> = { KEEP: 'เก็บไว้', ADD: 'เพิ่มน้ำหนัก', TRIM: 'ลด / ขายรวม' }

const INBOX_DECISION_TH: Record<string, string> = { ACCEPT: 'รับ', REJECT: 'ปฏิเสธ', SNOOZE: 'เลื่อน', DONE: 'ทำแล้ว' }

const thb = (v: number) => formatMoney(v, { dp: 0 })
const pct = (v: number) => formatPct(v, { dp: 2, sign: true })

export function reviewTitle(period: ReviewPeriod): string {
  if (period.kind === 'WEEKLY') {
    return `ทบทวนประจำสัปดาห์ ${formatDate(period.start, 'th', 'dayMonth')} – ${formatDate(period.end, 'th', 'medium')}`
  }
  return `ทบทวนประจำเดือน ${formatDate(period.start, 'th', 'monthYear')}`
}

function resultLines(r: WeeklyReviewData['result']): string[] {
  if (!r || !r.to) return ['- ยังไม่มีข้อมูลมูลค่าพอร์ตในช่วงนี้']
  const out = [`- มูลค่ารวม ${thb(r.valueThb)} · กำไร/ขาดทุน ${thb(r.pnlThb)} (${pct(r.pct)})`]
  for (const p of r.portfolios) if (p.valueThb > 0 || p.pnlThb !== 0) out.push(`  - ${p.name}: ${thb(p.pnlThb)} (${pct(p.pct)})`)
  return out
}

function noteSection(state: ReviewState): string[] {
  const note = state.note?.trim()
  return ['## บันทึกของฉัน', note ? note : '_ไม่ได้เขียนบันทึก_']
}

export function weeklyMarkdown(data: WeeklyReviewData, state: ReviewState): string {
  const decided = state.decided ?? []
  const decidedIds = new Set(decided.map((d) => d.id))
  // counted like the inbox badge: open items that need a decision (INFO = FYI only)
  const stillOpen = data.inbox.filter((i) => i.status === 'OPEN' && i.severity !== 'INFO' && !decidedIds.has(i.id))
  const lines: string[] = ['## ผลสัปดาห์นี้', ...resultLines(data.result), '', '## Action Inbox']
  if (decided.length === 0) lines.push('- ไม่ได้ตัดสินใจรายการใดระหว่างทบทวน')
  for (const d of decided) lines.push(`- ${INBOX_DECISION_TH[d.decision] ?? d.decision}: ${d.title}`)
  lines.push(`- ยังค้างอยู่ ${stillOpen.length} รายการ`)
  lines.push('', '## สรุปจาก AI')
  if (data.ai && data.ai.summary.length) for (const s of data.ai.summary) lines.push(`- ${s}`)
  else lines.push('- ยังไม่มีรายงาน AI ประจำสัปดาห์')
  lines.push('', ...noteSection(state))
  return lines.join('\n')
}

export function monthlyMarkdown(data: MonthlyReviewData, state: ReviewState): string {
  const lines: string[] = [`## ผลเดือน ${formatDate(`${data.resultMonth}-01`, 'th', 'monthYear')}`, ...resultLines(data.result), '']

  lines.push('## ความคืบหน้าเป้าหมาย')
  if (!data.goals?.length) lines.push('- ยังไม่มีเป้าหมาย')
  for (const g of data.goals ?? []) {
    const extra = g.extraMonthlyNeeded > 0 ? ` · ต้องออมเพิ่ม ${thb(g.extraMonthlyNeeded)}/เดือน` : ''
    lines.push(`- ${g.name}: ${formatPct(g.progressPct, { dp: 0 })} ของ ${thb(g.targetAmount)} · ${VERDICT_TH[g.verdict] ?? g.verdict}${extra}`)
  }

  lines.push('', '## สัดส่วนพอร์ตเทียบเป้า')
  const checked = (data.drift ?? []).filter((d) => d.hasTargets)
  if (checked.length === 0) lines.push('- ยังไม่มีพอร์ตที่ตั้งสัดส่วนเป้าหมายในแนวทางการลงทุน')
  for (const d of checked) {
    lines.push(
      d.outOfBand
        ? `- ${d.portfolioName}: หลุดกรอบ ±${d.bandPct}% (${d.worst?.label ?? ''} ${pct(d.worst?.driftPct ?? 0)}) — ขาย ${thb(d.totalSellThb)} / ซื้อ ${thb(d.totalBuyThb)}`
        : `- ${d.portfolioName}: อยู่ในกรอบ (เบี่ยงสูงสุด ${formatPct(d.maxAbsDriftPct, { dp: 1 })})`,
    )
  }

  lines.push('', '## หุ้นรายตัวที่ควรตัดสินใจ')
  const decisions = state.hygiene ?? []
  if (decisions.length === 0) lines.push(data.hygiene?.length ? '- ไม่ได้ตัดสินใจรายตัว' : '- ไม่มีตัวที่ถูกตั้งข้อสังเกต')
  for (const h of decisions) lines.push(`- ${h.symbol}: ${HYGIENE_DECISION_TH[h.decision]}${h.note ? ` — ${h.note}` : ''}`)

  if (data.tax) {
    lines.push('', `## กองทุนลดหย่อน ปี ${data.tax.taxYear}`)
    if (!data.tax.hasConfig) lines.push('- ยังไม่มีกฎภาษีของปีนี้')
    else {
      lines.push(`- ซื้อแล้ว ${thb(data.tax.boughtTotal)} · ซื้อได้อีก ${thb(data.tax.totalRoom)} (ประหยัดภาษีเพิ่มได้ราว ${thb(data.tax.totalSaving)})`)
      if (data.tax.missingToGoal > 0) lines.push(`- ยังขาดจากแผน ${thb(data.tax.missingToGoal)}`)
    }
  }

  lines.push('', '## เงินพักรอจ่าย (Buckets)')
  if (!data.buckets?.length) lines.push('- ยังไม่มี bucket')
  for (const b of data.buckets ?? []) {
    const status = b.onTrack ? 'ตามแผน' : `อาจขาด ${thb(b.projectedShortfall)}`
    lines.push(`- ${b.name}: ${thb(b.balance)} / ${thb(b.targetAmount)} · ครบกำหนด ${formatDate(b.dueDate, 'th', 'medium')} · ${status}`)
  }

  lines.push('', '## แนวทางการลงทุน (IPS)', state.ipsChange ? '- ต้องปรับแนวทางการลงทุน — ไปแก้ในหน้ากลยุทธ์' : '- ยังไม่ต้องปรับแนวทางการลงทุน')
  lines.push('', ...noteSection(state))
  return lines.join('\n')
}
